"use client";

// Studio state — holds the extracted sounds and drives the single shared audio
// Player. Components read from here via useStudio() / useStudioControls().
//
// Ported from the Expo app's src/lib/use-studio.tsx. The audio logic is kept
// IDENTICAL; the structural changes for the web rewrite are:
//   • positionMV — a Framer Motion MotionValue updated every frame WITHOUT a
//     React render (Timeline draws the playhead / progress off it).
//   • SPLIT CONTEXTS — library/playback state (useStudio) is separate from the
//     manipulator values (useStudioControls) and toasts (useStudioToast), so
//     dragging a slider re-renders only the controls, never the 1000-row table.
//
// Cloud sync (Supabase, WAV-27) is LIVE in this build: extracts upload in the
// background, the library hydrates from the `sounds` table on load (metadata
// only — covers/peaks load lazily for visible rows), and favorite/rename/delete
// write through. Audio bytes PREFETCH for the rows on screen (two at a time),
// press-early hydrates immediately, and downloads are cached (memory + Cache
// Storage) so re-playing a sound never re-downloads it. Everything degrades to
// guest/in-memory when the NEXT_PUBLIC_SUPABASE_* env vars are absent.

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
  type Extracted,
  type PlayableSource,
} from "./audio-engine";
import { detectBpm } from "./bpm";
import {
  cloudEnabled,
  deleteSound as cloudDelete,
  downloadSound as cloudDownload,
  getSoundDetails,
  listSounds as cloudList,
  renameSound as cloudRename,
  reportDecodeFailure,
  setFavorite as cloudSetFavorite,
  uploadSound as cloudUpload,
  type CloudSoundMeta,
  type SoundOrigin,
} from "./cloud";

export type { SoundOrigin };

export type Sound = {
  id: string;
  name: string;
  peaks: number[];
  duration: number;
  cover: string | null; // data URL / public URL, or null → music glyph
  favorite: boolean;
  source: PlayableSource | null; // null → cloud row not downloaded on this device yet
  remote: { id: string; filePath: string; mime: string | null } | null; // cloud row
  origin: SoundOrigin; // 'local' extract or 'tiktok' import — the section split
  pending?: boolean; // optimistic row for an extract/import still in flight
};

export type ToastKind = "error" | "success" | "info";
export type StudioToast = { id: number; message: string; kind: ToastKind };

const DEFAULT_SPEED = 1.0;
// One shared placeholder waveform — rows without real peaks all point at it,
// so a 1300-row library allocates ONE 90-number array instead of 1300.
const PLACEHOLDER_PEAKS = syntheticPeaks(90);

type StudioState = {
  sounds: Sound[];
  activeId: string | null;
  timelineId: string | null;
  isPlaying: boolean;
  positionMV: MotionValue<number>; // seconds, per-frame — drives playhead/fill
  supported: boolean;
  timelineSound: Sound | null;
  activeSound: Sound | null;
  /** Bumps whenever a new row is prepended — StudioScreen reveals the table top. */
  importSeq: number;
  extract: () => void;
  importFromLink: (link: string) => Promise<void>;
  togglePlay: (id: string, keepPosition?: boolean) => void;
  addToTimeline: (id: string) => void;
  removeSound: (id: string) => void;
  toggleFavorite: (id: string) => void;
  renameSound: (id: string, name: string) => void;
  seek: (t: number) => void;
  /** Lazy cover/peaks for the rows currently on screen. */
  requestDetails: (ids: string[]) => void;
  /** Prefetch audio for the rows currently on screen (two at a time). */
  warmVisible: (ids: string[]) => void;
  /** The row most recently favorited — its heart plays the like-button burst. */
  lastFavoritedId: string | null;
};

type StudioControls = {
  speed: number; // 0.4–1.6x
  volume: number; // 100–1000 (%)
  bpm: number; // current tempo target (BPM slider)
  baseBpm: number | null; // the ACTIVE track's detected tempo; null → detecting
  detecting: boolean; // a track is active and its tempo is still being detected
  setSpeed: (v: number) => void;
  setVolume: (pct: number) => void;
  setBpm: (v: number) => void;
};

type StudioToastApi = {
  toast: StudioToast | null;
  notify: (message: string, kind?: ToastKind) => void;
  dismiss: () => void;
};

const StudioContext = createContext<StudioState | null>(null);
const StudioControlsContext = createContext<StudioControls | null>(null);
const StudioToastContext = createContext<StudioToastApi | null>(null);

let idCounter = 0;
const nextId = () => `snd_${idCounter++}_${Math.round(performance.now())}`;

// Fallback tempo when a track has no detectable beat (ambient, speech) — the
// BPM slider still works, just as a relative tempo around this neutral base.
const DEFAULT_BPM = 120;
// Detection results per sound id — replaying a sound never re-analyzes.
const bpmCache = new Map<string, number | null>();

// A library row as it arrives from the cloud: metadata only — no cover, no
// peaks (both are fetched lazily for visible rows by requestDetails).
function soundFromCloud(meta: CloudSoundMeta): Sound {
  return {
    id: meta.id,
    name: meta.name,
    peaks: PLACEHOLDER_PEAKS,
    duration: meta.duration,
    cover: null,
    favorite: meta.favorite,
    source: null,
    remote: { id: meta.id, filePath: meta.file_path, mime: meta.mime },
    origin: meta.origin === "tiktok" ? "tiktok" : "local",
  };
}

function baseName(filename: string): string {
  return filename.replace(/\.[^./\\]+$/, "");
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve((fr.result as string) ?? null);
    fr.onerror = () => resolve(null);
    fr.readAsDataURL(blob);
  });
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
  const [position, setPosition] = useState(0); // internal — Media Session only
  const [speed, setSpeedState] = useState(DEFAULT_SPEED);
  const [volume, setVolumeState] = useState(100);
  const [bpm, setBpmState] = useState(DEFAULT_BPM);
  const [baseBpm, setBaseBpm] = useState<number | null>(null);
  const [importSeq, setImportSeq] = useState(0);
  const [lastFavoritedId, setLastFavoritedId] = useState<string | null>(null);
  const [toast, setToast] = useState<StudioToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);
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

  // Forward ref so the library-load effect (declared before requestDetails)
  // can ask for the first screenful's details.
  const requestDetailsRef = useRef<(ids: string[]) => void>(() => {});

  // ---- toasts ----
  const dismiss = useCallback(() => setToast(null), []);
  const notify = useCallback((message: string, kind: ToastKind = "info") => {
    setToast({ id: Date.now(), message, kind });
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);
  useEffect(
    () => () => {
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // ---- cloud hydration (WAV-27) ----
  // Load the library METADATA once on mount — rows paint immediately; covers
  // and peaks arrive lazily for the visible window; audio bytes download on
  // demand (warm on screen, or immediately on press). Anything extracted before
  // the fetch lands stays on top (dedup by cloud id).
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
        // Fetch the first screenful's covers/peaks immediately — the visible
        // window's own request is debounced, this beats it by ~120ms.
        requestDetailsRef.current(rows.slice(0, 16).map((r) => r.id));
      })
      .catch((err) => {
        console.error("[studio] cloud library load failed", err);
        notify("Couldn't load your library — check your connection.", "error");
      });
    return () => {
      cancelled = true;
    };
  }, [notify]);

  // ---- lazy row details (cover + peaks), batched & debounced ----
  const detailRef = useRef<{
    done: Set<string>;
    asked: Set<string>;
    queue: Set<string>;
    timer: number | null;
  }>({ done: new Set(), asked: new Set(), queue: new Set(), timer: null });
  const pumpDetailsRef = useRef<() => void>(() => {});

  const pumpDetails = useCallback(() => {
    const st = detailRef.current;
    if (st.timer != null || st.queue.size === 0) return;
    st.timer = window.setTimeout(async () => {
      st.timer = null;
      const batch = [...st.queue].slice(0, 200);
      for (const id of batch) {
        st.queue.delete(id);
        st.asked.add(id);
      }
      if (batch.length === 0) return;
      const batchSet = new Set(batch);
      try {
        const rows = await getSoundDetails(batch);
        const byId = new Map(rows.map((r) => [r.id, r]));
        setSounds((prev) =>
          prev.map((s) => {
            if (!batchSet.has(s.id)) return s;
            const d = byId.get(s.id);
            if (!d) return s;
            const nextCover = d.cover ?? null;
            const nextPeaks =
              Array.isArray(d.peaks) && d.peaks.length > 0 ? d.peaks : null;
            const coverChanged = nextCover !== s.cover;
            const peaksChanged = !!nextPeaks && nextPeaks !== s.peaks;
            if (!coverChanged && !peaksChanged) return s;
            return {
              ...s,
              ...(coverChanged ? { cover: nextCover } : {}),
              ...(peaksChanged ? { peaks: nextPeaks } : {}),
            };
          }),
        );
        for (const id of batch) {
          st.done.add(id);
          st.asked.delete(id);
        }
      } catch (err) {
        console.warn("[studio] row details failed", err);
        // allow a retry the next time the row is requested
        for (const id of batch) st.asked.delete(id);
      } finally {
        if (st.queue.size > 0) pumpDetailsRef.current();
      }
    }, 40);
  }, []);
  pumpDetailsRef.current = pumpDetails;

  const requestDetails = useCallback(
    (ids: string[]) => {
      if (!cloudEnabled) return;
      const st = detailRef.current;
      let added = false;
      for (const id of ids) {
        if (!id || st.done.has(id) || st.asked.has(id) || st.queue.has(id)) continue;
        if (!/^[0-9a-f-]{36}$/i.test(id)) continue; // local rows have no cloud row to query
        st.queue.add(id);
        added = true;
      }
      if (added) pumpDetailsRef.current();
    },
    [],
  );
  requestDetailsRef.current = requestDetails;

  // Push a position into BOTH the motion value (smooth visuals) and React state
  // (lock-screen scrubber). Used for discrete jumps: seek / pause / end / switch.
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
  // The screen must not dim/lock while the app is open and being used (the
  // interface stays ready for the next tap, and a lock kills playback on a
  // phone). Held for as long as the page is VISIBLE — the OS releases the lock
  // whenever the app goes to the background, so re-acquire on return and on any
  // touch (a low-power-mode denial is retried on the next gesture too).
  useEffect(() => {
    if (typeof navigator === "undefined") return;
    type WakeLockSentinel = {
      release: () => Promise<void>;
      addEventListener?: (type: "release", cb: () => void) => void;
    };
    const wakeLock = (
      navigator as unknown as {
        wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinel> };
      }
    ).wakeLock;
    if (!wakeLock) return; // unsupported browser — nothing to hold
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = () => {
      if (stopped || lock || document.visibilityState !== "visible") return;
      wakeLock
        .request("screen")
        .then((l) => {
          if (stopped || document.visibilityState !== "visible") {
            void l.release().catch(() => {});
            return;
          }
          lock = l;
          l.addEventListener?.("release", () => {
            lock = null;
          });
        })
        .catch(() => {}); // denied (low battery mode etc.) — not fatal
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") acquire();
      else {
        const l = lock;
        lock = null;
        void l?.release().catch(() => {});
      }
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pointerdown", acquire, { passive: true });
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", acquire);
      void lock?.release().catch(() => {});
    };
  }, []);

  // ---- actions ----
  // Decode a picked file / link import, add its row, and resolve its cover. The
  // row is prepended IMMEDIATELY as a pending row (with the known name), so the
  // table answers the tap before any decode/network work finishes; decode then
  // fills in source → duration → peaks, and the ORIGINAL bytes upload to the
  // cloud in the background (WAV-27) — playback never waits on the network, and
  // an upload failure just leaves the sound local.
  const ingestFile = useCallback(
    async (
      file: File,
      displayName: string,
      coverOverride?: string | null, // link imports pass the clip's cover art
      origin: SoundOrigin = "local",
      opts?: { pendingId?: string; knownDuration?: number },
    ) => {
      const id = opts?.pendingId ?? nextId();
      if (!opts?.pendingId) {
        setSounds((prev) => [
          {
            id,
            name: displayName,
            peaks: PLACEHOLDER_PEAKS,
            duration: opts?.knownDuration ?? 0,
            cover: coverOverride ?? null,
            favorite: false,
            source: null,
            remote: null,
            origin,
            pending: true,
          },
          ...prev,
        ]);
        setImportSeq((n) => n + 1);
      } else {
        patchSound(id, {
          name: displayName || "Extracted audio",
          ...(coverOverride !== undefined ? { cover: coverOverride } : {}),
          ...(opts?.knownDuration ? { duration: opts.knownDuration } : {}),
        });
      }

      let extracted: Extracted;
      try {
        extracted = await extractAudio(file);
      } catch (err) {
        console.error("[studio] decode failed", err);
        setSounds((prev) => prev.filter((s) => s.id !== id));
        notify("Couldn't read that audio file.", "error");
        throw err;
      }
      const { source, duration, peaks } = extracted;
      patchSound(id, { source, duration, peaks, pending: false });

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
          // the server may have moved a data-URL cover to storage — adopt the URL
          if (row.cover && row.cover !== cover) patchSound(id, { cover: row.cover });
        } catch (err) {
          console.error("[studio] cloud upload failed", err);
          notify("Added on this device, but the cloud upload failed — it won't sync.", "error");
        }
      })();
    },
    [patchSound, notify],
  );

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
      } catch {
        /* ingestFile already removed the pending row + notified */
      } finally {
        cleanup();
      }
    };
    document.body.appendChild(input);
    input.click();
  }, [ingestFile]);

  // "Paste link..." import (WAV-58): resolve the link server-side (/api/extract
  // proxies tikwm) and get audio + cover + metadata in ONE round trip (the
  // route returns multipart/form-data). A pending row appears on the table the
  // instant the tap lands; it is filled in and uploaded through the normal
  // ingest pipeline. Throws a user-readable message on failure (already toasted).
  const importFromLink = useCallback(
    async (link: string) => {
      const pendingId = nextId();
      setSounds((prev) => [
        {
          id: pendingId,
          name: "Extracting audio…",
          peaks: PLACEHOLDER_PEAKS,
          duration: 0,
          cover: null,
          favorite: false,
          source: null,
          remote: null,
          origin: "local",
          pending: true,
        },
        ...prev,
      ]);
      setImportSeq((n) => n + 1);

      const ac = new AbortController();
      const timer = window.setTimeout(() => ac.abort(), 45_000);
      try {
        const res = await fetch(`/api/extract?url=${encodeURIComponent(link)}`, {
          signal: ac.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? "Couldn't extract audio from that link.");
        }

        let name = "Extracted audio";
        let mime = "audio/mpeg";
        let duration = 0;
        let blob: Blob;
        let cover: string | null = null;

        const ct = res.headers.get("content-type") ?? "";
        if (ct.startsWith("multipart/form-data")) {
          const fd = await res.formData();
          const metaRaw = fd.get("meta");
          let meta: { name?: string; mime?: string; duration?: number } | null = null;
          if (typeof metaRaw === "string") {
            try {
              meta = JSON.parse(metaRaw);
            } catch {
              /* malformed meta — headers/filename still cover us */
            }
          }
          const audioPart = fd.get("audio");
          if (!(audioPart instanceof Blob)) throw new Error("The audio couldn't be downloaded.");
          blob = audioPart;
          name = meta?.name || "Extracted audio";
          mime = meta?.mime || audioPart.type || "audio/mpeg";
          duration = Number(meta?.duration) || 0;
          const coverPart = fd.get("cover");
          if (coverPart instanceof Blob && coverPart.size > 0) {
            cover = await blobToDataUrl(coverPart);
          }
        } else {
          name =
            decodeURIComponent(res.headers.get("x-extract-name") ?? "") || "Extracted audio";
          mime = res.headers.get("content-type") ?? "audio/mpeg";
          blob = await res.blob();
          if (res.headers.get("x-extract-cover") === "1") {
            // legacy fallback (a cold instance may re-resolve through tikwm,
            // which rate-limits back-to-back calls ~1 req/s) — one retry
            for (let attempt = 0; attempt < 2 && !cover; attempt++) {
              if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
              cover = await fetch(
                `/api/extract?url=${encodeURIComponent(link)}&part=cover`,
              )
                .then((r) => (r.ok ? r.blob() : null))
                .then((b) => (b ? blobToDataUrl(b) : null))
                .catch(() => null);
            }
          }
        }

        const ext = mime.includes("mp4") ? ".mp4" : ".mp3";
        const file = new File([blob], `${name}${ext}`, { type: mime });
        // paste-link imports live on the EXTRACTED page — the TikTok page is
        // strictly the bulk favorites import
        await ingestFile(file, name, cover, "local", {
          pendingId,
          knownDuration: duration,
        });
      } catch (err) {
        setSounds((prev) => prev.filter((s) => s.id !== pendingId));
        const aborted = err instanceof DOMException && err.name === "AbortError";
        const msg = aborted
          ? "Extraction timed out — try again."
          : err instanceof Error
            ? err.message
            : "Couldn't extract audio from that link.";
        notify(msg, "error");
        throw err;
      } finally {
        window.clearTimeout(timer);
      }
    },
    [ingestFile, notify],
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
      // neutral DEFAULT_BPM. Detection is DEFERRED to idle time — running an
      // OfflineAudioContext render + peak histogram in the same tick as play()
      // stole the first beats' main thread and made presses feel heavy.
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
          const run = () => {
            void detectBpm(source.buffer).then((detected) => {
              bpmCache.set(id, detected);
              adoptBase(detected);
            });
          };
          const ric = (window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          }).requestIdleCallback;
          if (ric) ric(run, { timeout: 1200 });
          else window.setTimeout(run, 250);
        }
      } else {
        adoptBase(null); // element fallback: no PCM to analyze
      }
    },
    [startTicker, syncPosition, resetManipulators],
  );

  // Cloud rows hydrate (download + decode) via one shared path, used two ways:
  //   • PREFETCH — the rows ON SCREEN warm in the background (two at a time),
  //     so pressing them plays instantly.
  //   • PRESS — pressing a row that's still mid-download flips its in-flight
  //     entry to `play: true`; the press isn't lost, the sound starts the
  //     moment the bytes land.
  //
  // Decoded PCM is BIG — ~10MB for an average 25s TikTok sound, more for the
  // longer local extracts. Hydrated sources are a hard memory budget on a
  // phone, not a free cache (WAV-61): at most HYDRATED_CAP sources stay warm
  // and the oldest are evicted (source dropped, metadata kept) once they
  // aren't the active/timeline sound. Evicted rows re-hydrate on press like any
  // cold row — cheaply now that the compressed bytes are cached (cloud.ts) and
  // they don't re-PREFETCH (no download → evict → download churn).
  const WARM_CAP = 6;
  const HYDRATED_CAP = 14;
  const hydratingRef = useRef<Map<string, { play: boolean }>>(new Map());
  const hydratedOrderRef = useRef<string[]>([]); // cloud-backed ids, oldest first
  const evictedRef = useRef<Set<string>>(new Set());
  const reportedFailuresRef = useRef<Set<string>>(new Set());
  const warmQueueRef = useRef<string[]>([]);
  const pumpWarmRef = useRef<() => void>(() => {});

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
    const evictedSet = new Set(evicted);
    setSounds((prev) =>
      prev.map((s) => {
        if (!s.source || !evictedSet.has(s.id)) return s;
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
      if (!remote || sound.source || sound.pending) return;
      const inFlight = hydratingRef.current.get(sound.id);
      if (inFlight) {
        if (play) inFlight.play = true; // upgrade a prefetch to a pressed play
        return;
      }
      const qi = warmQueueRef.current.indexOf(sound.id);
      if (qi !== -1) warmQueueRef.current.splice(qi, 1);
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
          // volume/bass go dead — log it ONCE per sound per session so the
          // diagnostics table doesn't collect hundreds of duplicate rows
          if (decodeError && !reportedFailuresRef.current.has(sound.id)) {
            reportedFailuresRef.current.add(sound.id);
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
          if (entry.play) notify("Couldn't load that sound — check your connection.", "error");
        } finally {
          hydratingRef.current.delete(sound.id);
          pumpWarmRef.current();
        }
      })();
    },
    [patchSound, playLoaded, resetPlayback, touchHydrated, evictHydrated, notify],
  );

  const pumpWarm = useCallback(() => {
    const q = warmQueueRef.current;
    while (hydratingRef.current.size < 2 && q.length > 0) {
      const id = q.shift() as string;
      const s = soundsRef.current.find((x) => x.id === id);
      if (!s || !s.remote || s.source || s.pending) continue;
      if (hydratingRef.current.has(id) || evictedRef.current.has(id)) continue;
      hydrateSound(s, false);
    }
  }, [hydrateSound]);
  pumpWarmRef.current = pumpWarm;

  // Called by StudioScreen whenever the visible window changes. Only the rows
  // on screen compete for the warm budget, capped so the library never decodes
  // in bulk. Queued here, started two at a time by pumpWarm.
  const warmVisible = useCallback((ids: string[]) => {
    if (!cloudEnabled) return;
    const byId = new Map(soundsRef.current.map((s) => [s.id, s]));
    let warmCount = 0;
    for (const s of soundsRef.current) {
      if (s.source || hydratingRef.current.has(s.id)) warmCount++;
    }
    const room = Math.max(0, WARM_CAP - warmCount);
    const next: string[] = [];
    if (room > 0) {
      for (const id of ids) {
        if (next.length >= room) break;
        const s = byId.get(id);
        if (!s || !s.remote || s.source || s.pending) continue;
        if (hydratingRef.current.has(id) || evictedRef.current.has(id)) continue;
        if (!next.includes(id)) next.push(id);
      }
    }
    warmQueueRef.current = next;
    pumpWarmRef.current();
  }, []);

  // keepPosition: the TIMELINE pauses in place; the TABLE treats a pause as
  // "unselect" and rewinds to 0 — no stored position outside the timeline.
  // Reads state through refs so the callback identity NEVER changes — memoized
  // rows keep their props stable and presses render instantly.
  const togglePlay = useCallback(
    (id: string, keepPosition = false) => {
      const sound = soundsRef.current.find((s) => s.id === id);
      if (!sound || sound.pending) return;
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
      if (sound.remote) requestDetails([sound.remote.id]);
      hydrateSound(sound, true);
    },
    [
      startTicker,
      stopTicker,
      syncPosition,
      playLoaded,
      hydrateSound,
      touchHydrated,
      evictHydrated,
      requestDetails,
    ],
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
      const qi = warmQueueRef.current.indexOf(id);
      if (qi !== -1) warmQueueRef.current.splice(qi, 1);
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
    const cur = soundsRef.current.find((s) => s.id === id);
    if (!cur || cur.pending) return;
    const nextFav = !cur.favorite;
    if (nextFav) {
      setLastFavoritedId(id);
      // the burst is a moment, not a permanent state: clear it so a row that
      // remounts later (scrolling back) doesn't re-fire
      window.setTimeout(() => {
        setLastFavoritedId((prev) => (prev === id ? null : prev));
      }, 900);
    }
    setSounds((prev) =>
      prev.map((s) => {
        if (s.id !== id || s.pending) return s;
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
        if (s.id !== id || s.name === trimmed || s.pending) return s;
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

  const libValue = useMemo<StudioState>(
    () => ({
      sounds,
      activeId,
      timelineId,
      isPlaying,
      positionMV,
      supported: isAudioSupported,
      timelineSound,
      activeSound,
      importSeq,
      extract,
      importFromLink,
      togglePlay,
      addToTimeline,
      removeSound,
      toggleFavorite,
      renameSound,
      seek,
      requestDetails,
      warmVisible,
      lastFavoritedId,
    }),
    [
      sounds,
      activeId,
      timelineId,
      isPlaying,
      positionMV,
      timelineSound,
      activeSound,
      importSeq,
      extract,
      importFromLink,
      togglePlay,
      addToTimeline,
      removeSound,
      toggleFavorite,
      renameSound,
      seek,
      requestDetails,
      warmVisible,
      lastFavoritedId,
    ],
  );

  const controlsValue = useMemo<StudioControls>(
    () => ({
      speed,
      volume,
      bpm,
      baseBpm,
      detecting: activeId !== null && baseBpm === null,
      setSpeed,
      setVolume,
      setBpm,
    }),
    [speed, volume, bpm, baseBpm, activeId, setSpeed, setVolume, setBpm],
  );

  const toastValue = useMemo<StudioToastApi>(
    () => ({ toast, notify, dismiss }),
    [toast, notify, dismiss],
  );

  return (
    <StudioContext.Provider value={libValue}>
      <StudioControlsContext.Provider value={controlsValue}>
        <StudioToastContext.Provider value={toastValue}>
          {children}
        </StudioToastContext.Provider>
      </StudioControlsContext.Provider>
    </StudioContext.Provider>
  );
}

export function useStudio(): StudioState {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside <StudioProvider>");
  return ctx;
}

export function useStudioControls(): StudioControls {
  const ctx = useContext(StudioControlsContext);
  if (!ctx) throw new Error("useStudioControls must be used inside <StudioProvider>");
  return ctx;
}

export function useStudioToast(): StudioToastApi {
  const ctx = useContext(StudioToastContext);
  if (!ctx) throw new Error("useStudioToast must be used inside <StudioProvider>");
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
