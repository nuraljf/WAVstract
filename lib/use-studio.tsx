"use client";

// Studio state — holds the extracted sounds and drives the single shared audio
// Player. Components read from here via useStudio().
//
// Ported from the Expo app's src/lib/use-studio.tsx. The audio logic is kept
// IDENTICAL; the only structural change for the web rewrite is the per-frame
// playback head:
//
//   Expo : positionSV — a react-native-reanimated SharedValue<number>
//   Next : positionMV — a Framer Motion MotionValue<number>
//
// Both update every animation frame WITHOUT a React render (the Timeline reads
// the MotionValue directly to move the playhead / progress fill), while the
// `position` React state updates only when the displayed second changes (~1 Hz)
// to drive the mm:ss text.
//
// Cloud sync (Supabase, WAV-27) is LIVE in this build: extracts upload in the
// background, the library hydrates from the `sounds` table on load, and
// favorite/rename/delete write through. Audio bytes PREFETCH in the background
// right after the library loads (blob → sourceFromBlob, two at a time), so
// pressing a row plays instantly; a press that beats its prefetch is queued
// and fires the moment the bytes land. Everything degrades to guest/in-memory
// when the NEXT_PUBLIC_SUPABASE_* env vars are absent. Durable local
// persistence (IndexedDB) and link extraction (yt-dlp) remain later phases.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMotionValue, type MotionValue } from "motion/react";
import {
  extractAudio,
  extractCover,
  isAudioSupported,
  player,
  releaseAnalysis,
  sourceFromBlob,
  syntheticPeaks,
  type PlayableSource,
} from "./audio-engine";
import { detectBpm } from "./bpm";
import {
  cloudEnabled,
  deleteSound as cloudDelete,
  downloadSound as cloudDownload,
  listSounds as cloudList,
  renameSound as cloudRename,
  reportDecodeFailure,
  setFavorite as cloudSetFavorite,
  uploadSound as cloudUpload,
  type CloudSound,
  type SoundOrigin,
} from "./cloud";

export type { SoundOrigin };

export type Sound = {
  id: string;
  name: string;
  peaks: number[];
  duration: number;
  cover: string | null; // data URL (video first frame) or null → music glyph
  favorite: boolean; // heart action (filter-to-favorites, a later feature)
  source: PlayableSource | null; // null → cloud row not downloaded on this device yet
  remote: { id: string; filePath: string; mime: string | null } | null; // cloud row
  origin: SoundOrigin; // 'local' extract or 'tiktok' import — the section split
};

const DEFAULT_SPEED = 1.0;

type StudioState = {
  sounds: Sound[];
  activeId: string | null;
  timelineId: string | null;
  isPlaying: boolean;
  position: number; // seconds, React state (~1 Hz) — drives mm:ss text
  positionMV: MotionValue<number>; // seconds, per-frame — drives playhead/fill
  speed: number; // 0.4–1.6x
  volume: number; // 100–1000 (%)
  bpm: number; // current tempo target (BPM slider)
  baseBpm: number | null; // the ACTIVE track's detected tempo; null → detecting
  supported: boolean;
  timelineSound: Sound | null;
  activeSound: Sound | null;
  extract: () => void;
  importFromLink: (link: string) => Promise<void>;
  togglePlay: (id: string, keepPosition?: boolean) => void;
  addToTimeline: (id: string) => void;
  removeSound: (id: string) => void;
  toggleFavorite: (id: string) => void;
  renameSound: (id: string, name: string) => void;
  seek: (t: number) => void;
  setSpeed: (v: number) => void;
  setVolume: (pct: number) => void;
  setBpm: (v: number) => void;
};

const StudioContext = createContext<StudioState | null>(null);

let idCounter = 0;
const nextId = () => `snd_${idCounter++}_${Math.round(performance.now())}`;

// Fallback tempo when a track has no detectable beat (ambient, speech) — the
// BPM slider still works, just as a relative tempo around this neutral base.
const DEFAULT_BPM = 120;
// Detection results per sound id — replaying a sound never re-analyzes.
const bpmCache = new Map<string, number | null>();

// A library row as it arrives from the cloud: metadata only, no audio bytes.
// `source` stays null until the first play downloads + decodes the file.
function soundFromCloud(row: CloudSound): Sound {
  return {
    id: row.id,
    name: row.name,
    peaks: Array.isArray(row.peaks) && row.peaks.length > 0 ? row.peaks : syntheticPeaks(90),
    duration: row.duration,
    cover: row.cover,
    favorite: row.favorite,
    source: null,
    remote: { id: row.id, filePath: row.file_path, mime: row.mime },
    origin: row.origin === "tiktok" ? "tiktok" : "local",
  };
}

function baseName(filename: string): string {
  return filename.replace(/\.[^./\\]+$/, "");
}

// iOS Safari can garbage-collect a detached <input type=file> while the picker
// sheet is still open — `change` then never fires and the row never appears.
// Keeping the input referenced AND in the DOM for the picker's whole life makes
// the callback reliable.
let fileInput: HTMLInputElement | null = null;

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [timelineId, setTimelineId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [speed, setSpeedState] = useState(DEFAULT_SPEED);
  const [volume, setVolumeState] = useState(100);
  const [bpm, setBpmState] = useState(DEFAULT_BPM);
  const [baseBpm, setBaseBpm] = useState<number | null>(null);
  const baseBpmRef = useRef<number | null>(null);
  baseBpmRef.current = baseBpm;

  const positionMV = useMotionValue(0);
  const rafRef = useRef<number | null>(null);
  const lastSecRef = useRef(-1);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const timelineIdRef = useRef<string | null>(null);
  timelineIdRef.current = timelineId;
  // Mirror of `sounds` so ACTIONS never depend on the array identity — with a
  // 1400-row library, unstable callbacks re-rendered every mounted row on any
  // state change, which is what made presses feel late (WAV: press latency).
  const soundsRef = useRef<Sound[]>(sounds);
  soundsRef.current = sounds;

  const patchSound = useCallback((id: string, patch: Partial<Sound>) => {
    setSounds((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  // ---- cloud hydration (WAV-27) ----
  // Load the library metadata once on mount — rows appear immediately with
  // their stored waveform/cover; the audio bytes download on first play.
  // Anything extracted before the fetch lands stays on top (dedup by cloud id).
  useEffect(() => {
    if (!cloudEnabled) return;
    let cancelled = false;
    cloudList()
      .then((rows) => {
        if (cancelled) return;
        setSounds((prev) => {
          const known = new Set(prev.map((s) => s.remote?.id ?? s.id));
          return [...prev, ...rows.filter((r) => !known.has(r.id)).map(soundFromCloud)];
        });
      })
      .catch((err) => console.error("[studio] cloud library load failed", err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Push a position into BOTH the motion value (smooth visuals) and React state
  // (text). Used for discrete jumps: seek / pause / end / track switch.
  const syncPosition = useCallback(
    (t: number) => {
      positionMV.set(t);
      lastSecRef.current = Math.floor(t);
      setPosition(t);
    },
    [positionMV],
  );

  // ---- rAF position ticker (runs only while playing) ----
  const stopTicker = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startTicker = useCallback(() => {
    stopTicker();
    const tick = () => {
      const t = player.currentTime;
      positionMV.set(t);
      const sec = Math.floor(t);
      if (sec !== lastSecRef.current) {
        lastSecRef.current = sec;
        setPosition(t);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [stopTicker, positionMV]);

  const resetPlayback = useCallback(() => {
    player.unload();
    setActiveId(null);
    setIsPlaying(false);
    syncPosition(0);
    stopTicker();
  }, [stopTicker, syncPosition]);

  useEffect(() => {
    // natural end → loop: restart from 0 and keep going (element sources loop
    // natively; this handles decoded-buffer sources)
    player.onEnded = () => {
      player.play(0);
      syncPosition(0);
      setIsPlaying(true);
    };
    // element files report their REAL duration late (and the upfront probe can
    // be wrong on iOS) — adopt it on the active sound so the timeline, the
    // playhead and the audio all end together.
    player.onDuration = (d) => {
      const id = activeIdRef.current;
      if (!id) return;
      setSounds((prev) =>
        prev.map((s) =>
          s.id === id && Math.abs(s.duration - d) > 0.05 ? { ...s, duration: d } : s,
        ),
      );
    };
    // Background analysis of an element/video source finished — swap the
    // synthetic sparkline for the file's REAL waveform wherever it shows.
    player.onPeaks = (url, peaks) => {
      setSounds((prev) =>
        prev.map((s) =>
          s.source?.kind === "element" && s.source.url === url && s.peaks !== peaks
            ? { ...s, peaks }
            : s,
        ),
      );
    };
    return () => {
      player.onEnded = null;
      player.onDuration = null;
      player.onPeaks = null;
      stopTicker();
    };
  }, [stopTicker, syncPosition]);

  // ---- screen wake lock ----
  // While a sound is playing, ask the OS not to dim/lock the screen (on a
  // phone, auto-lock kills the page's audio). Held only while playing so a
  // paused app never burns battery. The OS silently releases the lock whenever
  // the app goes to the background — re-acquired on return if still playing.
  useEffect(() => {
    if (!isPlaying || typeof navigator === "undefined") return;
    type WakeLockSentinel = { release: () => Promise<void> };
    const wakeLock = (navigator as { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinel> } }).wakeLock;
    if (!wakeLock) return; // unsupported browser — nothing to hold
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const acquire = () => {
      wakeLock
        .request("screen")
        .then((l) => {
          if (done) void l.release();
          else lock = l;
        })
        .catch(() => {}); // denied (low battery mode etc.) — not fatal
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") acquire();
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
    };
  }, [isPlaying]);

  // ---- actions ----
  // Decode a picked file, add its row instantly, and resolve its cover. Cover
  // art is resolved separately and patched in so a slow/failed thumbnail (common
  // on iOS) never blocks the row from appearing. The ORIGINAL file bytes then
  // upload to the cloud library in the background (WAV-27) — playback never
  // waits on the network, and an upload failure just leaves the sound local.
  const ingestFile = useCallback(async (
    file: File,
    displayName: string,
    coverOverride?: string | null, // link imports pass the clip's cover art
    origin: SoundOrigin = "local",
  ) => {
    const id = nextId();
    const { source, duration, peaks } = await extractAudio(file);
    const sound: Sound = {
      id,
      name: displayName,
      peaks,
      duration,
      cover: coverOverride ?? null,
      favorite: false,
      source,
      remote: null,
      origin,
    };
    // The row appears in its UNSELECTED state — playback begins only when the
    // user presses the row.
    setSounds((prev) => [sound, ...prev]);

    void (async () => {
      let cover: string | null = coverOverride ?? null;
      if (coverOverride === undefined) {
        try {
          cover = await extractCover(file);
        } catch {
          /* thumbnail is optional */
        }
        if (cover) patchSound(id, { cover });
      }
      if (!cloudEnabled) return;
      try {
        const row = await cloudUpload({
          file,
          mime: file.type || "",
          name: displayName,
          duration,
          peaks,
          cover,
          favorite: false,
          origin,
        });
        patchSound(id, {
          remote: { id: row.id, filePath: row.file_path, mime: row.mime },
        });
      } catch (err) {
        console.error("[studio] cloud upload failed", err);
      }
    })();
  }, [patchSound]);

  const extract = useCallback(() => {
    if (!isAudioSupported || typeof document === "undefined") return;
    fileInput?.remove();
    const input = document.createElement("input");
    fileInput = input;
    input.type = "file";
    input.accept = "audio/*,video/*";
    input.style.display = "none";
    const cleanup = () => {
      input.remove();
      if (fileInput === input) fileInput = null;
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return cleanup();
      try {
        await ingestFile(file, baseName(file.name));
      } catch (err) {
        console.error("[studio] decode failed", err);
      } finally {
        cleanup();
      }
    };
    document.body.appendChild(input);
    input.click();
  }, [ingestFile]);

  // "Paste link..." import (WAV-58): resolve the link server-side (/api/extract
  // proxies tikwm), pull the audio bytes + cover art, and hand them to the
  // NORMAL ingest pipeline — so link imports decode, upload to the cloud
  // library, and behave exactly like picked files. Throws a user-readable
  // message on failure (the bar shows it).
  const importFromLink = useCallback(
    async (link: string) => {
      const res = await fetch(`/api/extract?url=${encodeURIComponent(link)}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Couldn't extract audio from that link.");
      }
      const name =
        decodeURIComponent(res.headers.get("x-extract-name") ?? "") || "Extracted audio";
      const mime = res.headers.get("content-type") ?? "audio/mpeg";
      const blob = await res.blob();

      let cover: string | null = null;
      if (res.headers.get("x-extract-cover") === "1") {
        // one retry: a cold serverless instance re-resolves through tikwm,
        // which rate-limits back-to-back calls (~1 req/s)
        for (let attempt = 0; attempt < 2 && !cover; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
          cover = await fetch(`/api/extract?url=${encodeURIComponent(link)}&part=cover`)
            .then((r) => (r.ok ? r.blob() : null))
            .then(
              (b) =>
                b &&
                new Promise<string | null>((resolve) => {
                  const fr = new FileReader();
                  fr.onload = () => resolve(fr.result as string);
                  fr.onerror = () => resolve(null);
                  fr.readAsDataURL(b);
                }),
            )
            .catch(() => null);
        }
      }

      const ext = mime.includes("mp4") ? ".mp4" : ".mp3";
      const file = new File([blob], `${name}${ext}`, { type: mime });
      // paste-link imports live on the EXTRACTED page — the TikTok page is
      // strictly the bulk favorites import
      await ingestFile(file, name, cover, "local");
    },
    [ingestFile],
  );

  // Switching to a different sound resets ALL THREE manipulators — each track
  // starts at its natural speed/volume/tempo, INSTANTLY (a glide here would
  // bleed the previous track's settings into the first beats of the new one).
  const resetManipulators = useCallback(() => {
    player.resetManipulators();
    setSpeedState(1);
    setVolumeState(100);
  }, []);

  const playLoaded = useCallback(
    (id: string, source: PlayableSource) => {
      resetManipulators();
      player.load(source);
      player.play(0);
      setActiveId(id);
      syncPosition(0);
      setIsPlaying(true);
      startTicker();

      // BPM base for this track: the slider "starts where the sound was
      // imported at" — its own detected tempo (lib/bpm.ts), cached per sound.
      // null base renders as "detecting"; sounds with no beat adopt the
      // neutral DEFAULT_BPM.
      setBaseBpm(null);
      setBpmState(DEFAULT_BPM);
      const adoptBase = (detected: number | null) => {
        if (activeIdRef.current !== id) return; // user already moved on
        const base = detected ?? DEFAULT_BPM;
        setBaseBpm(base);
        setBpmState(base);
      };
      if (source.kind === "buffer") {
        const cached = bpmCache.get(id);
        if (cached !== undefined) {
          adoptBase(cached);
        } else {
          void detectBpm(source.buffer).then((detected) => {
            bpmCache.set(id, detected);
            adoptBase(detected);
          });
        }
      } else {
        adoptBase(null); // element fallback: no PCM to analyze
      }
    },
    [startTicker, syncPosition, resetManipulators],
  );

  // Cloud rows hydrate (download + decode) via one shared path, used two ways:
  //   • PREFETCH — right after the library loads, the TOP of the library
  //     hydrates in the background, so pressing a fresh row plays instantly.
  //   • PRESS — pressing a row that's still mid-download flips its in-flight
  //     entry to `play: true`; the press isn't lost, the sound starts the
  //     moment the bytes land.
  //
  // Decoded PCM is BIG — ~10MB for an average 25s TikTok sound, more for the
  // longer local extracts. Hydrated sources are a hard memory budget on a
  // phone, not a free cache: the old "all locals + 12 tiktok" prefetch alone
  // decoded hundreds of MB, and every extra press piled ~10–20MB more on top
  // until iOS jetsammed the tab (the deep-scroll "refresh", WAV-61). Now at
  // most PREFETCH_BUDGET rows warm up front, and anything hydrated beyond
  // HYDRATED_CAP is evicted oldest-first (source dropped, metadata kept) once
  // it isn't the active/timeline sound. Evicted rows re-hydrate on press like
  // any cold row — they just don't re-PREFETCH (that would churn
  // download → evict → download forever).
  const PREFETCH_BUDGET = 10;
  const HYDRATED_CAP = 14;
  const hydratingRef = useRef<Map<string, { play: boolean }>>(new Map());
  const hydratedOrderRef = useRef<string[]>([]); // cloud-backed ids, oldest first
  const evictedRef = useRef<Set<string>>(new Set());

  const touchHydrated = useCallback((id: string) => {
    const order = hydratedOrderRef.current;
    const i = order.indexOf(id);
    if (i !== -1) order.splice(i, 1);
    order.push(id);
  }, []);

  const evictHydrated = useCallback((protectId?: string | null) => {
    const order = hydratedOrderRef.current;
    let excess = order.length - HYDRATED_CAP;
    if (excess <= 0) return;
    const keep = new Set([activeIdRef.current, timelineIdRef.current, protectId]);
    const evicted: string[] = [];
    for (const id of order) {
      if (excess <= 0) break;
      if (keep.has(id)) continue;
      evicted.push(id);
      excess--;
    }
    if (evicted.length === 0) return;
    for (const id of evicted) {
      order.splice(order.indexOf(id), 1);
      evictedRef.current.add(id);
    }
    setSounds((prev) =>
      prev.map((s) => {
        if (!s.source || !evicted.includes(s.id)) return s;
        if (s.source.kind === "element") {
          URL.revokeObjectURL(s.source.url);
          releaseAnalysis(s.source.url);
        }
        return { ...s, source: null };
      }),
    );
  }, []);

  const hydrateSound = useCallback(
    (sound: Sound, play: boolean) => {
      const remote = sound.remote;
      if (!remote || sound.source) return;
      const inFlight = hydratingRef.current.get(sound.id);
      if (inFlight) {
        if (play) inFlight.play = true; // upgrade a prefetch to a pressed play
        return;
      }
      const entry = { play };
      hydratingRef.current.set(sound.id, entry);
      void (async () => {
        try {
          const blob = await cloudDownload(remote.filePath, remote.mime);
          const { source, duration, peaks, decodeError } = await sourceFromBlob(
            blob,
            remote.mime,
            sound.duration,
          );
          // element fallback caused by a failed decode = a sound whose
          // volume/bass go dead — log it to the cloud diagnostics table
          if (decodeError) {
            reportDecodeFailure({
              soundId: remote.id,
              name: sound.name,
              mime: remote.mime,
              bytes: blob.size,
              error: decodeError,
            });
          }
          patchSound(sound.id, { source, duration, ...(peaks ? { peaks } : {}) });
          evictedRef.current.delete(sound.id); // warm again
          touchHydrated(sound.id);
          evictHydrated(sound.id);
          if (entry.play) playLoaded(sound.id, source);
        } catch (err) {
          console.error("[studio] cloud download failed", err);
          // the row was optimistically selected on press — release it
          if (entry.play && activeIdRef.current === sound.id) resetPlayback();
        } finally {
          hydratingRef.current.delete(sound.id);
        }
      })();
    },
    [patchSound, playLoaded, resetPlayback, touchHydrated, evictHydrated],
  );

  // Background prefetch, two at a time so a phone never decodes the whole
  // library at once: each completed hydration updates `sounds`, which re-runs
  // this effect and tops the in-flight count back up — until the budget's
  // worth of rows (from the top of the library) is warm.
  useEffect(() => {
    let budget = PREFETCH_BUDGET;
    let slots = 2 - hydratingRef.current.size;
    for (const s of sounds) {
      if (budget <= 0 || slots <= 0) break;
      if (!s.remote) continue;
      // Warm, warming, or evicted-after-warm rows ALL consume budget — an
      // evicted row must not shift the budget onto the next cold row, or the
      // prefetcher backfills what the LRU just dropped and the two grind
      // through the whole library download-by-download.
      if (s.source || hydratingRef.current.has(s.id) || evictedRef.current.has(s.id)) {
        budget--;
        continue;
      }
      hydrateSound(s, false);
      budget--;
      slots--;
    }
  }, [sounds, hydrateSound]);

  // keepPosition: the TIMELINE pauses in place; the TABLE treats a pause as
  // "unselect" and rewinds to 0 — no stored position outside the timeline.
  // Reads state through refs so the callback identity NEVER changes — memoized
  // rows keep their props stable and presses render instantly.
  const togglePlay = useCallback(
    (id: string, keepPosition = false) => {
      const sound = soundsRef.current.find((s) => s.id === id);
      if (!sound) return;
      // synchronously, while the tap's user-activation is alive — iOS only
      // honors play() inside the gesture, and decode below can be async.
      player.warmup();
      if (activeIdRef.current === id) {
        player.toggle();
        if (!player.isPlaying && !keepPosition) player.seek(0);
        if (!player.isPlaying) syncPosition(player.currentTime);
        const nowPlaying = player.isPlaying;
        setIsPlaying(nowPlaying);
        if (nowPlaying) startTicker();
        else stopTicker();
        return;
      }
      if (sound.source) {
        if (sound.remote) {
          touchHydrated(id); // freshest entry in the PCM budget
          evictHydrated(id);
        }
        playLoaded(id, sound.source);
        return;
      }
      // Not on this device yet — select the row IMMEDIATELY (it lights up on
      // the press, not when the network finishes), then play the moment its
      // hydration lands.
      setActiveId(id);
      setIsPlaying(false);
      syncPosition(0);
      hydrateSound(sound, true);
    },
    [startTicker, stopTicker, syncPosition, playLoaded, hydrateSound, touchHydrated, evictHydrated],
  );

  const addToTimeline = useCallback((id: string) => {
    // Pure pointer change — if this sound is the one currently playing, the
    // Player is untouched, so there's zero audio cut.
    setTimelineId(id);
  }, []);

  const removeSound = useCallback(
    (id: string) => {
      const order = hydratedOrderRef.current;
      const i = order.indexOf(id);
      if (i !== -1) order.splice(i, 1);
      evictedRef.current.delete(id);
      setSounds((prev) => {
        const snd = prev.find((s) => s.id === id);
        // element sources keep the picked file alive via an object URL — this
        // row is gone for good, so release it (and its cached band timeline).
        if (snd?.source?.kind === "element") {
          URL.revokeObjectURL(snd.source.url);
          releaseAnalysis(snd.source.url);
        }
        // fire-and-forget: the row is already gone locally either way
        if (snd?.remote) {
          void cloudDelete(snd.remote.id, snd.remote.filePath).catch((err) =>
            console.error("[studio] cloud delete failed", err),
          );
        }
        return prev.filter((s) => s.id !== id);
      });
      setTimelineId((t) => (t === id ? null : t));
      if (activeIdRef.current === id) resetPlayback();
    },
    [resetPlayback],
  );

  const toggleFavorite = useCallback((id: string) => {
    setSounds((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const favorite = !s.favorite;
        // fire-and-forget write-through; idempotent if dev double-invokes
        if (s.remote) {
          void cloudSetFavorite(s.remote.id, favorite).catch((err) =>
            console.error("[studio] cloud favorite failed", err),
          );
        }
        return { ...s, favorite };
      }),
    );
  }, []);

  // Rename sticks: empty/unchanged names are ignored, cloud rows write through.
  const renameSound = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSounds((prev) =>
      prev.map((s) => {
        if (s.id !== id || s.name === trimmed) return s;
        if (s.remote) {
          void cloudRename(s.remote.id, trimmed).catch((err) =>
            console.error("[studio] cloud rename failed", err),
          );
        }
        return { ...s, name: trimmed };
      }),
    );
  }, []);

  const seek = useCallback(
    (t: number) => {
      player.seek(t);
      syncPosition(player.currentTime);
    },
    [syncPosition],
  );

  const setSpeed = useCallback((v: number) => {
    player.setSpeed(v);
    setSpeedState(v);
  }, []);

  const setVolume = useCallback((pct: number) => {
    player.setVolumePct(pct);
    setVolumeState(pct);
  }, []);

  const setBpm = useCallback((v: number) => {
    setBpmState(v);
    player.setBpmRatio(v / (baseBpmRef.current ?? DEFAULT_BPM));
  }, []);

  const activeSound = useMemo(
    () => sounds.find((s) => s.id === activeId) ?? null,
    [sounds, activeId],
  );
  const timelineSound = useMemo(() => {
    // The timeline always shows the sound that is actually loaded/playing; the
    // explicit addToTimeline target is only a fallback for when nothing plays.
    const id = activeId ?? timelineId;
    return sounds.find((s) => s.id === id) ?? null;
  }, [sounds, activeId, timelineId]);

  // ---- lock screen / media keys (Media Session, WAV-61) ----
  // With background playback live, the OS treats the page as a media app —
  // hand it the active sound's name/cover and wire play/pause so the lock
  // screen and headphone controls actually work.
  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (activeSound) {
        ms.metadata = new MediaMetadata({
          title: activeSound.name,
          artist: "WAVstract",
          artwork: activeSound.cover ? [{ src: activeSound.cover }] : [],
        });
      }
      ms.playbackState = activeSound ? (isPlaying ? "playing" : "paused") : "none";
    } catch {
      /* odd/partial implementation — cosmetic only */
    }
    const on = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* action unsupported — fine */
      }
    };
    const id = activeSound?.id ?? null;
    // keepPosition=true: a lock-screen pause must not rewind the sound
    on("play", id ? () => togglePlayRef.current(id, true) : null);
    on("pause", id ? () => togglePlayRef.current(id, true) : null);
    return () => {
      on("play", null);
      on("pause", null);
    };
  }, [activeSound, isPlaying]);

  // Lock-screen scrubber: seed duration/position/rate ~1Hz while playing; the
  // OS extrapolates between updates using the playback rate.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== "function") return;
    try {
      const d = activeSound?.duration ?? 0;
      if (activeSound && Number.isFinite(d) && d > 0) {
        ms.setPositionState({
          duration: d,
          position: Math.min(Math.max(position, 0), d),
          playbackRate: player.speed > 0 ? player.speed : 1,
        });
      } else {
        ms.setPositionState();
      }
    } catch {
      /* cosmetic only */
    }
  }, [position, activeSound, isPlaying]);

  const value = useMemo<StudioState>(
    () => ({
      sounds,
      activeId,
      timelineId,
      isPlaying,
      position,
      positionMV,
      speed,
      volume,
      bpm,
      baseBpm,
      supported: isAudioSupported,
      timelineSound,
      activeSound,
      extract,
      importFromLink,
      togglePlay,
      addToTimeline,
      removeSound,
      toggleFavorite,
      renameSound,
      seek,
      setSpeed,
      setVolume,
      setBpm,
    }),
    [
      sounds, activeId, timelineId, isPlaying, position, positionMV, speed,
      volume, bpm, baseBpm, timelineSound, activeSound, extract, importFromLink,
      togglePlay, addToTimeline, removeSound, toggleFavorite, renameSound,
      seek, setSpeed, setVolume, setBpm,
    ],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioState {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside <StudioProvider>");
  return ctx;
}

/** m:ss formatter (timeline tick labels). */
export function fmtTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** mm:ss formatter (elapsed / total readout). */
export function fmtTimePad(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}
