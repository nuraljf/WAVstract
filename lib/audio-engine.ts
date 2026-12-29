// WAVstract audio engine (WAV-16) — web-first.
//
// The whole chain lives here: a decoded PCM buffer is played through a single
// `AudioBufferSourceNode`, and the speed/pitch slider maps DIRECTLY onto that
// node's `playbackRate`. Because the buffer source does NO pitch correction,
// changing the rate moves speed and pitch together — the slowed+reverb /
// nightcore behaviour the design calls for.
//
// One global Player is shared by the list preview AND the timeline, so
// "add to timeline" never restarts playback (no audio cut, WAV-9 / WAV-15).
//
// Native (iOS/Android) is a no-op stub for now — Phase 1 is web-first. A native
// build would swap this for expo-audio with `shouldCorrectPitch: false`.

export const isAudioSupported =
  typeof window !== "undefined" &&
  typeof (window.AudioContext ?? (window as any).webkitAudioContext) !== "undefined";

// ---- AudioContext singleton -------------------------------------------------

let _ctx: AudioContext | null = null;

export function getCtx(): AudioContext {
  if (!_ctx) {
    const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
    // "interactive" asks for the smallest output buffer — makes play/pause and
    // rate changes audible sooner (the default can add 100ms+ on some devices).
    try {
      _ctx = new Ctor({ latencyHint: "interactive" });
    } catch {
      _ctx = new Ctor();
    }
    declarePlaybackSession();
    // Coming back from the lock screen / app switcher: iOS hands the page
    // back with the context suspended (or WebKit's "interrupted") — kick it
    // straight back to life so playback resumes where the render left off.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && _ctx && _ctx.state !== "running") {
        void _ctx.resume();
      }
    });
  }
  return _ctx;
}

// WebKit's Audio Session API (iOS 16.4+): declare the page as media playback
// so the ringer switch is ignored AND Web Audio keeps rendering while the
// screen is locked / Safari is backgrounded. No-op elsewhere.
function declarePlaybackSession() {
  try {
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    /* non-fatal */
  }
}

// ---- iOS silent-switch unlock + background keep-alive ------------------------
// A silent looping <audio> element does two jobs on iOS:
//   1. elevates the audio session from "ambient" (muted by the ringer switch)
//      to "playback" (ignores it);
//   2. keeps that session ALIVE under the lock screen, which keeps the Web
//      Audio graph rendering — without it, locking the phone interrupts the
//      context and every buffer sound goes silent while element sounds play
//      on (the "only some sounds play in the background" split, WAV-61).
// Must start inside a user gesture, so we call it from the first play().
// The old data-URI wav had a ZERO-length data chunk — no samples, so iOS never
// counted it as active audio. Generate one second of REAL silence instead.
function silentWavUrl(): string {
  const sr = 8000;
  const n = sr; // 1s of 8-bit mono
  const bytes = new Uint8Array(44 + n);
  const dv = new DataView(bytes.buffer);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i);
  };
  str(0, "RIFF");
  dv.setUint32(4, 36 + n, true);
  str(8, "WAVE");
  str(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr, true); // byte rate (8-bit mono = sample rate)
  dv.setUint16(32, 1, true); // block align
  dv.setUint16(34, 8, true); // bits per sample
  str(36, "data");
  dv.setUint32(40, n, true);
  bytes.fill(0x80, 44); // unsigned 8-bit midpoint = silence
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

let _silent: HTMLAudioElement | null = null;
let _unlocked = false;

function unlockIOS() {
  if (_unlocked || typeof Audio === "undefined") return;
  _unlocked = true;
  declarePlaybackSession();
  try {
    _silent = new Audio(silentWavUrl());
    _silent.loop = true;
    void _silent.play().catch(() => {});
  } catch {
    /* non-fatal */
  }
}

// ---- Decode + peaks ---------------------------------------------------------

// What the Player can play back. A "buffer" source is fully decoded PCM (best:
// real waveform + analyser). An "element" source is the original file played
// through an <audio>/<video> tag — the only way to handle formats Web Audio's
// decodeAudioData can't demux (notably video containers: .mp4 / .mov).
export type PlayableSource =
  | { kind: "buffer"; buffer: AudioBuffer }
  | { kind: "element"; url: string; duration: number };

export type Extracted = {
  source: PlayableSource;
  duration: number;
  peaks: number[];
  hasRealWaveform: boolean; // false → peaks are a placeholder (couldn't read PCM)
};

// decodeAudioData has both a modern promise form and an old callback form;
// older iOS Safari only has the callback form. Support both.
function decodeAudioData(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybe = ctx.decodeAudioData(data, resolve, reject) as unknown as Promise<AudioBuffer> | undefined;
    if (maybe && typeof maybe.then === "function") maybe.then(resolve, reject);
  });
}

/** A readable reason for the diagnostics table. WebKit has been seen to reject
 *  decodeAudioData with `null`, which String() turned into the literal "null". */
function describeDecodeError(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { name?: string; message?: string };
    const text = [e.name, e.message].filter(Boolean).join(": ");
    if (text) return text.slice(0, 300);
  }
  return (typeof err === "string" && err) || "decode failed";
}

// Safari's decodeAudioData rejects some perfectly-good MP3s over their
// METADATA: a big or odd ID3v2 block (tikwm/TikTok files ship embedded cover
// art) makes it bail before the first audio frame, so those sounds fell to the
// element path — where the volume/bass manipulators can't reach (WAV-61).
// When a decode fails, strip everything before the first MPEG frame sync
// (skipping ID3v2 blocks properly — the sync scan alone would trip on 0xFF
// bytes inside tag artwork) and decode again. Covers MP3 and ADTS/AAC syncs.
function mpegSyncOffset(bytes: Uint8Array): number {
  let off = 0;
  // skip any chained ID3v2 blocks (10-byte header, syncsafe 28-bit size)
  while (
    off + 10 <= bytes.length &&
    bytes[off] === 0x49 && bytes[off + 1] === 0x44 && bytes[off + 2] === 0x33
  ) {
    const size =
      ((bytes[off + 6] & 0x7f) << 21) | ((bytes[off + 7] & 0x7f) << 14) |
      ((bytes[off + 8] & 0x7f) << 7) | (bytes[off + 9] & 0x7f);
    const footer = bytes[off + 5] & 0x10 ? 10 : 0;
    off += 10 + size + footer;
  }
  // then a bounded scan for the frame sync word (junk/padding tolerance)
  const limit = Math.min(bytes.length - 1, off + 512 * 1024);
  for (let i = off; i < limit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) return i;
  }
  return -1;
}

/** Last line of decode defense (WAV-61 round 2): a WASM build of mpg123.
 *  Safari's CoreAudio-backed decodeAudioData rejects MP3s that every other
 *  decoder accepts, and those sounds fell to element playback where the
 *  volume/bass manipulators can't reach. mpg123 is an INDEPENDENT decoder
 *  implementation, so whatever quirk CoreAudio hates, it doesn't.
 *
 *  Loaded lazily from public/vendor/ as a plain UMD script — NOT via
 *  import("mpg123-decoder"): the npm entry drags in @eshaz/web-worker, whose
 *  Node shim has a runtime-dynamic import() that Turbopack's client-SSR pass
 *  refuses to bundle. The vendored file is the package's own self-contained
 *  dist build (wasm inlined); refresh it from
 *  node_modules/mpg123-decoder/dist/ when updating the dependency. */
type Mpg123Module = {
  MPEGDecoder: new () => {
    ready: Promise<void>;
    decode(data: Uint8Array): {
      channelData: Float32Array[];
      samplesDecoded: number;
      sampleRate: number;
    };
    free(): void;
  };
};

let mpg123Promise: Promise<Mpg123Module> | null = null;

function loadMpg123(): Promise<Mpg123Module> {
  if (!mpg123Promise) {
    mpg123Promise = new Promise<Mpg123Module>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/vendor/mpg123-decoder.min.js";
      s.async = true;
      s.onload = () => {
        const mod = (window as unknown as Record<string, Mpg123Module | undefined>)[
          "mpg123-decoder"
        ];
        if (mod?.MPEGDecoder) resolve(mod);
        else reject(new Error("mpg123 global missing after script load"));
      };
      s.onerror = () => {
        mpg123Promise = null; // transient network failure — allow a retry later
        reject(new Error("mpg123 script failed to load"));
      };
      document.head.appendChild(s);
    });
  }
  return mpg123Promise;
}

async function decodeWithMpg123(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  const { MPEGDecoder } = await loadMpg123();
  const decoder = new MPEGDecoder();
  await decoder.ready;
  try {
    const { channelData, samplesDecoded, sampleRate } = decoder.decode(new Uint8Array(data));
    if (!samplesDecoded || samplesDecoded <= 0 || channelData.length === 0) {
      throw new Error("mpg123 produced no samples");
    }
    const buffer = ctx.createBuffer(channelData.length, samplesDecoded, sampleRate);
    for (let c = 0; c < channelData.length; c++) {
      // views over WASM memory — copied into the buffer BEFORE decoder.free()
      buffer.copyToChannel(channelData[c] as Float32Array<ArrayBuffer>, c);
    }
    return buffer;
  } finally {
    decoder.free();
  }
}

// Debug lever (same spirit as ?glass=fb): ?decode=mpg123 forces every MP3
// through the WASM path so it can be exercised on engines whose native
// decoder would otherwise always win.
const forceMpg123 = () =>
  typeof window !== "undefined" && window.location.search.includes("decode=mpg123");

/** Retry path after a native decode failure: ID3-strip retry, then mpg123. */
async function decodeRetry(
  ctx: AudioContext,
  data: ArrayBuffer,
  original: unknown,
): Promise<AudioBuffer> {
  const sync = mpegSyncOffset(new Uint8Array(data));
  if (sync > 0) {
    try {
      return await decodeAudioData(ctx, data.slice(sync));
    } catch {
      /* still not it — WASM next */
    }
  }
  if (sync >= 0) {
    try {
      return await decodeWithMpg123(ctx, data);
    } catch {
      /* not an MPEG stream after all — report the ORIGINAL failure */
    }
  }
  throw original;
}

/** decodeAudioData with two fallbacks: the ID3-strip retry, then mpg123.
 *  decodeAudioData DETACHES the ArrayBuffer it is given, so a retry needs fresh
 *  bytes. Callers pass `reread` (file.arrayBuffer / blob.arrayBuffer), letting
 *  the first attempt consume `data` directly — no full defensive copy on the
 *  happy path. Without `reread` the old copy-safe behaviour is kept.
 *  mp4-family containers skip the retries — neither fallback means anything
 *  to them. */
async function decodeSmart(
  ctx: AudioContext,
  data: ArrayBuffer,
  reread?: () => Promise<ArrayBuffer>,
): Promise<AudioBuffer> {
  const head = new Uint8Array(data, 0, Math.min(12, data.byteLength));
  const mp4ish =
    head.length >= 8 &&
    head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70; // "ftyp"
  if (mp4ish) {
    // MP4/M4A: decodeAudioData is the ONLY correct decoder here. NEVER hand
    // these bytes to mpg123 as a "fallback": mpg123 is an MPEG-layer-3 decoder
    // and it will happily "decode" AAC/MP4 payloads into full-scale noise —
    // that shipped once and every affected sound played as cutting static. A
    // container Safari rejects stays on the element path (clean audio, no
    // >100% boost) until the import is transcoded to MP3/WAV upstream.
    return decodeAudioData(ctx, data);
  }
  if (forceMpg123()) return decodeWithMpg123(ctx, data);
  if (!reread) {
    try {
      return await decodeAudioData(ctx, data.slice(0));
    } catch (err) {
      return decodeRetry(ctx, data, err);
    }
  }
  try {
    return await decodeAudioData(ctx, data);
  } catch (err) {
    let fresh: ArrayBuffer;
    try {
      fresh = await reread();
    } catch {
      throw err;
    }
    return decodeRetry(ctx, fresh, err);
  }
}

// A video container by MIME type, or by extension when iOS gives no type.
function isVideoFile(file: File): boolean {
  if (file.type) return file.type.startsWith("video");
  return /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(file.name);
}

// Duration of a media file via a throwaway element (metadata only). On iOS a
// detached/headless <video> often never fires its events, so we attach it
// hidden, set playsInline, and time out rather than hang forever.
function mediaDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") return resolve(0);
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    (el as any).playsInline = true;
    el.style.display = "none";
    let done = false;
    const finish = (d: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.remove();
      resolve(Number.isFinite(d) && d > 0 ? d : 0);
    };
    el.onloadedmetadata = () => finish(el.duration);
    el.onerror = () => finish(0);
    const timer = setTimeout(() => finish(el.duration || 0), 4000);
    document.body.appendChild(el);
    el.src = url;
  });
}

/**
 * Turn a picked file into something playable. ALWAYS tries a full PCM decode
 * first — video containers too: decodeAudioData demuxes the audio track of
 * most (mp4/AAC etc.), and a decoded buffer plays through the full Web Audio
 * chain, so >100% volume, real waveforms and BPM detection work (element
 * sources get none of those — they never enter the graph, WAV-22). The
 * media element is the
 * FALLBACK for files the decoder rejects or that are too big to hold as PCM
 * (the same size/duration caps as the background analysis). Web only.
 */
export async function extractAudio(file: File): Promise<Extracted> {
  if (file.size <= ANALYSIS_MAX_BYTES) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = await decodeSmart(getCtx(), arrayBuffer, () => file.arrayBuffer());
      if (buffer.duration <= ANALYSIS_MAX_DURATION) {
        return {
          source: { kind: "buffer", buffer },
          duration: buffer.duration,
          peaks: computePeaks(buffer, 90),
          hasRealWaveform: true,
        };
      }
    } catch (err) {
      // Container the decoder can't demux — fall through to the element path.
      console.warn("[audio] PCM decode failed, using element playback", file.name, err);
    }
  }
  const url = URL.createObjectURL(file);
  const duration = await mediaDuration(url);
  return {
    source: { kind: "element", url, duration },
    duration,
    peaks: syntheticPeaks(90),
    hasRealWaveform: false,
  };
}

/**
 * Turn downloaded cloud bytes into something playable (WAV-27). Mirrors
 * extractAudio — video bytes included — so cloud video rows also come back as
 * full-chain buffers (hertz + >100% volume work). Returns real peaks when PCM
 * decode succeeds (upgrades synthetic ones); element path is the fallback.
 */
export async function sourceFromBlob(
  blob: Blob,
  mime: string | null,
  knownDuration: number,
): Promise<{
  source: PlayableSource;
  duration: number;
  peaks: number[] | null;
  /** Set when the element fallback was caused by a DECODE failure — the
   *  caller reports it to the cloud diagnostics table (WAV-61 r2), because
   *  these are exactly the sounds whose volume/bass manipulators go dead. */
  decodeError?: string;
}> {
  let decodeError: string | undefined;
  if (blob.size <= ANALYSIS_MAX_BYTES) {
    try {
      const buffer = await decodeSmart(getCtx(), await blob.arrayBuffer(), () => blob.arrayBuffer());
      if (buffer.duration <= ANALYSIS_MAX_DURATION) {
        return {
          source: { kind: "buffer", buffer },
          duration: buffer.duration,
          peaks: computePeaks(buffer, 90),
        };
      }
    } catch (err) {
      // fall through to the element path
      decodeError = describeDecodeError(err);
      console.warn("[audio] cloud PCM decode failed, using element playback", mime, err);
    }
  }
  const url = URL.createObjectURL(blob);
  const duration = knownDuration > 0 ? knownDuration : await mediaDuration(url);
  return { source: { kind: "element", url, duration }, duration, peaks: null, decodeError };
}

// Placeholder waveform for element sources (no PCM to measure). A calm, fading
// shape so the Timeline still renders a scrubbable track instead of a flat line;
// live movement still comes from the analyser while it plays (WAV-17). Exported
// for cloud library rows whose stored peaks are missing (WAV-27).
export function syntheticPeaks(count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0;
    const envelope = Math.sin(t * Math.PI); // fade in + out
    const ripple = 0.55 + 0.45 * Math.sin(t * Math.PI * 13);
    out.push(0.22 + 0.6 * envelope * ripple);
  }
  return out;
}

/** Per-bar pseudo-music oscillation — the shared fallback meter for sources
 *  with no analyser signal (WAV-25/31). Mismatched frequencies/phases so it
 *  reads as music, not a metronome. */
export function syntheticLevels(n: number): number[] {
  const t = performance.now() / 1000;
  return Array.from({ length: n }, (_, i) =>
    0.3 + 0.7 * Math.abs(Math.sin(t * (2.1 + (i % 4) * 0.9) + i * 1.9)));
}

function setPreservesPitch(el: HTMLMediaElement, v: boolean) {
  const a = el as any;
  a.preservesPitch = v;
  a.mozPreservesPitch = v;
  a.webkitPreservesPitch = v;
}

/** Downsample a buffer to `count` normalized loudness peaks (0..1). */
export function computePeaks(buffer: AudioBuffer, count = 90): number[] {
  const channel = buffer.getChannelData(0);
  const block = Math.max(1, Math.floor(channel.length / count));
  const peaks: number[] = [];
  let max = 0;
  for (let i = 0; i < count; i++) {
    const start = i * block;
    let peak = 0;
    for (let j = 0; j < block && start + j < channel.length; j++) {
      const v = Math.abs(channel[start + j]);
      if (v > peak) peak = v;
    }
    peaks.push(peak);
    if (peak > max) max = peak;
  }
  // Normalize so the loudest bar is 1.0 (keeps quiet tracks visible).
  return max > 0 ? peaks.map((p) => p / max) : peaks;
}

// ---- Element-source band analysis (WAV-33) ----------------------------------
// iOS/macOS Safari has no HTMLMediaElement.captureStream(), so element/video
// sources there never get a live analyser — rows danced to the synthetic
// groove instead of the actual audio. Fallback: decode the file's audio track
// ONCE in the background (decodeAudioData demuxes most video containers'
// audio), precompute a coarse per-band energy timeline, and let levels()
// sample it at the element's live position. The same decode also yields the
// REAL waveform peaks, replacing the synthetic sparkline for video sources.

type BandTimeline = {
  bands: number;
  bucketSec: number;
  buckets: number;
  data: Float32Array; // [bucket * bands + band], normalized 0..1
  peaks: number[]; // real 90-bar waveform from the decoded PCM
};

const ANALYSIS_BANDS = 9;
const ANALYSIS_BUCKET_SEC = 0.08; // ~12.5 buckets/s — beat-level resolution
const ANALYSIS_MAX_BYTES = 100 * 1024 * 1024; // never read a huge video into RAM
const ANALYSIS_MAX_BYTES_BLIND = 25 * 1024 * 1024; // unknown duration = stricter
const ANALYSIS_MAX_DURATION = 15 * 60; // decoded PCM is ~23MB/min — cap it

// Keyed by source object-URL, so re-selecting the same Sound costs nothing.
// "failed" sticks: undecodable codecs aren't re-attempted every play.
const analysisCache = new Map<string, BandTimeline | "pending" | "failed">();

/** Drop a source URL's cached band timeline. Called when a sound's element
 *  source is released for good (row deleted / hydration evicted, WAV-61) —
 *  the timeline holds a Float32Array per track and would otherwise outlive
 *  its revoked object URL. */
export function releaseAnalysis(url: string) {
  analysisCache.delete(url);
}

/** 9 parallel RBJ bandpass filters (log-spaced ~55Hz → ~11kHz) + per-bucket
 *  RMS, normalized per band. Chunked with setTimeout yields — this runs WHILE
 *  the sound is playing and must never hitch the UI. */
async function bandTimelineFromBuffer(buffer: AudioBuffer): Promise<BandTimeline> {
  const n = buffer.length;
  const sr = buffer.sampleRate;
  const B = ANALYSIS_BANDS;

  const mono = new Float32Array(n);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i];
  }
  if (buffer.numberOfChannels > 1) {
    const inv = 1 / buffer.numberOfChannels;
    for (let i = 0; i < n; i++) mono[i] *= inv;
  }

  const buckets = Math.max(1, Math.ceil(buffer.duration / ANALYSIS_BUCKET_SEC));
  const perBucket = sr * ANALYSIS_BUCKET_SEC;
  const data = new Float32Array(buckets * B);
  const counts = new Float32Array(buckets);

  // RBJ bandpass coefficients (constant skirt, Q 0.9 → wide musical bands)
  const cb0 = new Float64Array(B), cb2 = new Float64Array(B);
  const ca1 = new Float64Array(B), ca2 = new Float64Array(B);
  for (let b = 0; b < B; b++) {
    const fc = Math.min(55 * Math.pow(2, (b * 7.65) / (B - 1)), sr * 0.45);
    const w0 = (2 * Math.PI * fc) / sr;
    const alpha = Math.sin(w0) / (2 * 0.9);
    const a0 = 1 + alpha;
    cb0[b] = alpha / a0;
    cb2[b] = -alpha / a0;
    ca1[b] = (-2 * Math.cos(w0)) / a0;
    ca2[b] = (1 - alpha) / a0;
  }
  const x1 = new Float64Array(B), x2 = new Float64Array(B);
  const y1 = new Float64Array(B), y2 = new Float64Array(B);

  const CHUNK = 65536; // ~1.4s of 48k audio ≈ a few ms of work per slice
  for (let s = 0; s < n; s += CHUNK) {
    const end = Math.min(s + CHUNK, n);
    for (let i = s; i < end; i++) {
      const x = mono[i];
      let k = (i / perBucket) | 0;
      if (k >= buckets) k = buckets - 1;
      counts[k]++;
      const row = k * B;
      for (let b = 0; b < B; b++) {
        const y = cb0[b] * x + cb2[b] * x2[b] - ca1[b] * y1[b] - ca2[b] * y2[b];
        x2[b] = x1[b];
        x1[b] = x;
        y2[b] = y1[b];
        y1[b] = y;
        data[row + b] += y * y;
      }
    }
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  // bucket RMS → per-band 95th-percentile normalize → perceptual lift
  for (let b = 0; b < B; b++) {
    const col = new Float32Array(buckets);
    for (let k = 0; k < buckets; k++) {
      col[k] = counts[k] > 0 ? Math.sqrt(data[k * B + b] / counts[k]) : 0;
    }
    const sorted = Float32Array.from(col).sort();
    const ref = sorted[Math.min(buckets - 1, Math.floor(buckets * 0.95))] || 0;
    for (let k = 0; k < buckets; k++) {
      const v = ref > 0 ? Math.min(col[k] / ref, 1) : 0;
      data[k * B + b] = Math.pow(v, 0.75);
    }
  }

  return {
    bands: B,
    bucketSec: ANALYSIS_BUCKET_SEC,
    buckets,
    data,
    peaks: computePeaks(buffer, 90),
  };
}

/** Bilinear sample (time × band) of the timeline, resampled to n bars. */
function sampleBandTimeline(tl: BandTimeline, t: number, n: number): number[] {
  const pos = Math.max(0, t) / tl.bucketSec;
  let k0 = pos | 0;
  if (k0 > tl.buckets - 1) k0 = tl.buckets - 1;
  const k1 = Math.min(tl.buckets - 1, k0 + 1);
  const tf = Math.min(1, Math.max(0, pos - k0));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = n > 1 ? (i * (tl.bands - 1)) / (n - 1) : 0;
    const b0 = p | 0;
    const b1 = Math.min(tl.bands - 1, b0 + 1);
    const bf = p - b0;
    const v0 = tl.data[k0 * tl.bands + b0] * (1 - bf) + tl.data[k0 * tl.bands + b1] * bf;
    const v1 = tl.data[k1 * tl.bands + b0] * (1 - bf) + tl.data[k1 * tl.bands + b1] * bf;
    out.push(v0 + (v1 - v0) * tf);
  }
  return out;
}

/** Downsample an analyser's frequency bins to n bars (0..1) + the raw peak. */
function readFreq(
  analyser: AnalyserNode,
  freq: Uint8Array<ArrayBuffer>,
  n: number,
): { bars: number[]; peak: number } {
  analyser.getByteFrequencyData(freq);
  const step = Math.max(1, Math.floor(freq.length / n));
  const bars: number[] = [];
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = 0; j < step; j++) {
      const v = freq[i * step + j] ?? 0;
      if (v > m) m = v;
    }
    if (m > peak) peak = m;
    bars.push(m / 255);
  }
  return { bars, peak };
}

/**
 * Cover art: first frame of a video file, else null (caller shows the music
 * glyph). Returns a data URL. Web only.
 */
export async function extractCover(file: File): Promise<string | null> {
  if (!isVideoFile(file) || typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    (video as any).playsInline = true; // iOS won't decode frames otherwise
    video.crossOrigin = "anonymous";
    video.preload = "metadata";
    video.style.display = "none";
    let done = false;
    const finish = (r: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      video.remove();
      resolve(r);
    };
    const grab = () => {
      try {
        // Square center-crop thumbnail (what the 44px row shows anyway). The old
        // code exported a FULL-RESOLUTION PNG data URL (often 0.5–2 MB) and
        // stored it in the row — tiny JPEGs keep covers light on the wire.
        const size = 88;
        const vw = video.videoWidth || size;
        const vh = video.videoHeight || size;
        const s = Math.min(vw, vh);
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const g = canvas.getContext("2d");
        if (!g) return finish(null);
        g.drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, size, size);
        finish(canvas.toDataURL("image/jpeg", 0.82));
      } catch {
        finish(null);
      }
    };
    video.onloadeddata = () => {
      // seek a hair past 0 so we don't grab a black pre-roll frame
      try {
        video.currentTime = Math.min(0.1, (video.duration || 1) / 2);
      } catch {
        grab();
      }
    };
    video.onseeked = grab;
    video.onerror = () => finish(null);
    // iOS can silently never fire any of the above — never hang the upload.
    const timer = setTimeout(() => finish(null), 4000);
    document.body.appendChild(video);
    video.src = url;
  });
}

// ---- Player -----------------------------------------------------------------

type EndedCb = () => void;
type TickCb = (position: number) => void;
type DurationCb = (duration: number) => void;

// Speed/pitch changes GLIDE instead of snapping: the audible rate chases the
// slider's target exponentially — ~95% of the way in ~135ms whatever the
// distance, so a drag reads as instant AND never clicks/zippers. Steps are
// applied per frame with the position math re-anchored (applyRate).
const RATE_TAU = 0.045; // seconds — exponential smoothing time constant
const RATE_EPS = 0.002;

class Player {
  private mode: "buffer" | "element" = "buffer";

  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;

  // element-mode backing. The element plays DIRECTLY (never through
  // createMediaElementSource): on iOS Safari that node fails to capture the
  // element's own output, so the song played twice slightly offset (the
  // "doubled / echo" bug, WAV-22) and rate changes stalled the pipeline.
  private el: HTMLMediaElement | null = null;
  private elDuration = 0;

  // Live levels for element sources (WAV-31): captureStream() hands us a COPY
  // of the element's audio — the element itself keeps playing to the speakers,
  // so unlike createMediaElementSource this cannot double the output. The copy
  // feeds an analyser that is connected to NOTHING downstream (read-only tap).
  // Browsers without captureStream simply keep the synthetic meter.
  private elAnalyser: AnalyserNode | null = null;
  private elTap: MediaStreamAudioSourceNode | null = null;
  private elFreq: Uint8Array<ArrayBuffer> | null = null;
  private elTapLive = false; // any real signal observed yet?

  // Precomputed band timeline (WAV-33) — the live-meter source on browsers
  // without captureStream (iOS/macOS Safari). Sampled at el.currentTime.
  private elAnalysis: BandTimeline | null = null;
  private elUrl: string | null = null;

  private gain: GainNode | null = null;
  private bassShelf: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freq: Uint8Array<ArrayBuffer> | null = null;

  private rate = 1;
  private targetRate = 1;
  private rampRaf: number | null = null;
  private volume = 1;

  // The three manipulators (studio 4b):
  //   • Speed & Pitch — a rate multiplier (speed and pitch move together).
  //   • BPM — ALSO a rate multiplier, but expressed as a tempo target against
  //     the track's DETECTED base BPM (lib/bpm.ts): bpmRatio = bpm / baseBpm.
  //     Pure rate change = zero artifacts on any audio, and it works on
  //     media-element fallbacks too. The audible rate is the PRODUCT of both.
  //   • Volume — linear gain (1.0 = 100% … 10.0 = 1000%); buffer sources route
  //     through a GainNode so >100% actually amplifies (elements clamp at 1,
  //     WAV-22).
  private speedRatio = 1;
  private bpmRatio = 1;

  private startCtxTime = 0; // ctx.currentTime when the current source started
  private startOffset = 0; // buffer position (s) at that moment / paused position
  private playing = false;
  private stoppingManually = false;

  onEnded: EndedCb | null = null;
  onTick: TickCb | null = null;
  // Fired when an element source learns its REAL duration from the media
  // pipeline (loadedmetadata/durationchange). The upfront metadata probe can be
  // wrong/zero on iOS, which made the timeline outlive the audio (WAV-22).
  onDuration: DurationCb | null = null;
  // Fired when background analysis of an element source completes — hands the
  // REAL waveform peaks to whoever owns the sound list (WAV-33).
  onPeaks: ((url: string, peaks: number[]) => void) | null = null;

  get duration(): number {
    return this.mode === "element" ? this.elDuration : (this.buffer?.duration ?? 0);
  }
  get isPlaying(): boolean {
    return this.playing;
  }
  get speed(): number {
    return this.rate;
  }

  /** Poke the audio pipeline synchronously inside a user gesture — iOS only
   *  honors play() while the tap's activation is alive, and the local/cloud
   *  paths decode asynchronously before actually playing (WAV-52). */
  warmup() {
    if (!isAudioSupported) return;
    unlockIOS();
    void getCtx().resume();
  }

  /** Current playback position in seconds (rate-aware). Buffer sources loop
   *  natively (see play()), so the position wraps modulo the duration. */
  get currentTime(): number {
    if (this.mode === "element") {
      return this.el ? clamp(this.el.currentTime, 0, this.duration) : 0;
    }
    if (!this.buffer) return 0;
    if (!this.playing) return clamp(this.startOffset, 0, this.duration);
    const d = this.duration;
    if (d <= 0) return 0;
    const elapsed = (getCtx().currentTime - this.startCtxTime) * this.rate;
    const pos = this.startOffset + elapsed;
    return pos < d ? clamp(pos, 0, d) : pos % d;
  }

  private ensureGain(): GainNode {
    if (!this.gain) {
      const ctx = getCtx();
      this.gain = ctx.createGain();
      this.gain.gain.value = this.volume;
      // gain → bass shelf → limiter → analyser → destination.
      // The shelf is the "deeper as it gets louder" half of the volume slider
      // (see setVolume); it sits BEFORE the limiter so the added low-end
      // energy is caught and glued rather than clipped. The limiter tames the
      // 1000% ceiling: a raw 10× gain pushes badly clipped samples into the
      // output (harsh, and enough to crash the iOS tab's audio pipeline) —
      // compressed hard at the top it stays LOUD but controlled.
      this.bassShelf = ctx.createBiquadFilter();
      this.bassShelf.type = "lowshelf";
      this.bassShelf.frequency.value = 110; // kick/808 territory
      this.bassShelf.gain.value = 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      // analyser reads POST-limit, so row meters show what's actually heard
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 64; // 32 frequency bins — plenty for a tiny row meter
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.gain.connect(this.bassShelf);
      this.bassShelf.connect(limiter);
      limiter.connect(this.analyser);
      this.analyser.connect(ctx.destination);
    }
    return this.gain;
  }

  /** Whether levels() is currently producing REAL data — buffer sources
   *  always, element sources once the captureStream tap has seen signal OR
   *  the background band analysis has landed (WAV-33). */
  get hasLiveLevels(): boolean {
    return this.mode === "buffer" || this.elTapLive || this.elAnalysis !== null;
  }

  /** Kick (or adopt) the background analysis for an element source. Cached
   *  per object-URL: re-selecting the same Sound costs nothing. */
  private startElementAnalysis(url: string, knownDuration: number) {
    const cached = analysisCache.get(url);
    if (cached === "pending" || cached === "failed") return;
    if (cached) {
      this.adoptAnalysis(url, cached);
      return;
    }
    if (knownDuration > ANALYSIS_MAX_DURATION) {
      analysisCache.set(url, "failed");
      return;
    }
    analysisCache.set(url, "pending");
    void (async () => {
      try {
        const blob = await (await fetch(url)).blob();
        const cap = knownDuration > 0 ? ANALYSIS_MAX_BYTES : ANALYSIS_MAX_BYTES_BLIND;
        if (blob.size > cap) throw new Error("file too large to analyze");
        const buffer = await decodeSmart(getCtx(), await blob.arrayBuffer(), () => blob.arrayBuffer());
        if (buffer.duration > ANALYSIS_MAX_DURATION) throw new Error("too long");
        const tl = await bandTimelineFromBuffer(buffer);
        analysisCache.set(url, tl);
        this.adoptAnalysis(url, tl);
      } catch {
        // undecodable container/codec or too big — the synthetic meter stays
        analysisCache.set(url, "failed");
      }
    })();
  }

  private adoptAnalysis(url: string, tl: BandTimeline) {
    if (this.elUrl === url) this.elAnalysis = tl;
    this.onPeaks?.(url, tl.peaks);
  }

  /** Try to attach the read-only analyser tap to the playing element. Audio
   *  tracks can appear only after playback starts, so this is retried from
   *  play(). No-ops where captureStream is unsupported (the synthetic meter
   *  stays in charge there). */
  private ensureElementTap() {
    if (this.elAnalyser || !this.el) return;
    try {
      const anyEl = this.el as any;
      const stream: MediaStream | undefined =
        anyEl.captureStream?.() ?? anyEl.mozCaptureStream?.();
      if (!stream || stream.getAudioTracks().length === 0) return;
      const ctx = getCtx();
      this.elTap = ctx.createMediaStreamSource(stream);
      this.elAnalyser = ctx.createAnalyser();
      this.elAnalyser.fftSize = 64;
      this.elFreq = new Uint8Array(this.elAnalyser.frequencyBinCount);
      this.elTap.connect(this.elAnalyser); // tap only — NEVER to destination
    } catch {
      /* unsupported / not ready — synthetic fallback remains */
    }
  }

  /** Live frequency magnitudes (0..1), downsampled to `n` bars. Empty when
   *  idle or when no analyser is available (callers fall back to synthetic). */
  levels(n = 9): number[] {
    if (!this.playing) return [];
    if (this.mode === "element") {
      // captureStream tap first (Chrome/Firefox) — only trusted once it has
      // demonstrably carried signal: some browsers expose a silent stream.
      if (this.elAnalyser && this.elFreq) {
        const { bars, peak } = readFreq(this.elAnalyser, this.elFreq, n);
        if (peak > 10) this.elTapLive = true;
        if (this.elTapLive) return bars;
      }
      // No tap (iOS/macOS Safari): ride the precomputed band timeline at the
      // element's live position — real reactivity without a live pipeline.
      if (this.elAnalysis && this.el) {
        return sampleBandTimeline(this.elAnalysis, this.el.currentTime, n);
      }
      return [];
    }
    if (!this.analyser || !this.freq) return [];
    return readFreq(this.analyser, this.freq, n).bars;
  }

  /** Load a new source (resets position to 0, stops any current playback). */
  load(source: PlayableSource) {
    this.stopRamp();
    this.rate = this.targetRate; // settle any mid-glide value before switching
    this.stopSource();
    this.teardownElement();
    this.startOffset = 0;
    this.playing = false;

    if (source.kind === "buffer") {
      this.mode = "buffer";
      this.buffer = source.buffer;
      this.elDuration = 0;
      return;
    }

    // element mode: play the original file straight through a media element.
    this.mode = "element";
    this.buffer = null;
    this.elDuration = source.duration;
    this.elUrl = source.url;
    // band timeline for the live meter where captureStream doesn't exist
    // (cached per URL — repeat selections are free)
    this.startElementAnalysis(source.url, source.duration);

    const el = document.createElement("video");
    el.preload = "auto";
    (el as any).playsInline = true; // iOS: don't hijack into fullscreen
    el.style.display = "none";
    el.loop = true; // playback loops forever (user pauses to stop)
    setPreservesPitch(el, false); // rate changes pitch too (slowed / nightcore)
    el.playbackRate = this.rate;
    el.volume = clamp(this.volume, 0, 1); // elements can't exceed unity gain
    el.onended = () => {
      // with loop=true this never fires; kept as a safety net
      this.playing = false;
      this.onTick?.(this.duration);
      this.onEnded?.();
    };
    // The media pipeline is the only honest source of duration for element
    // files — adopt it as soon as (and whenever) it's known.
    const adoptDuration = () => {
      const d = el.duration;
      if (Number.isFinite(d) && d > 0 && Math.abs(d - this.elDuration) > 0.05) {
        this.elDuration = d;
        this.onDuration?.(d);
      }
    };
    el.onloadedmetadata = adoptDuration;
    el.ondurationchange = adoptDuration;
    if (typeof document !== "undefined") document.body.appendChild(el);
    el.src = source.url;
    this.el = el;
  }

  play(offset?: number) {
    unlockIOS();
    const ctx = getCtx();
    void ctx.resume();

    if (this.mode === "element") {
      if (!this.el) return;
      let off = offset ?? this.el.currentTime;
      if (!Number.isFinite(off)) off = 0;
      if (off >= this.duration - 0.01) off = 0;
      try { this.el.currentTime = off; } catch { /* not seekable yet */ }
      // iOS resets preservesPitch behind our back on some pipeline restarts —
      // re-assert it with the rate every time we start.
      setPreservesPitch(this.el, false);
      this.el.playbackRate = this.rate;
      void this.el.play().catch(() => {});
      this.playing = true;
      // live-meter tap (WAV-31): tracks may only exist once playback runs
      this.ensureElementTap();
      setTimeout(() => this.ensureElementTap(), 350);
      setTimeout(() => this.ensureElementTap(), 1200);
      return;
    }

    if (!this.buffer) return;
    this.stopSource();

    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    // Loop in the AUDIO THREAD, not via onended → play(0): with the phone
    // locked, iOS freezes the page's JS, so a JS-driven restart meant a buffer
    // sound played to the end of the file in the background and then went
    // silent — short sounds died in seconds while long ones seemed to "work"
    // (WAV-61). A native loop keeps rendering forever with zero JS.
    source.loop = true;
    source.playbackRate.value = this.rate;
    source.connect(this.ensureGain());
    source.onended = () => {
      // loop=true means this only fires for a manual stop() — but keep the
      // natural-end branch as a safety net in case looping is ever disabled.
      if (this.stoppingManually) {
        this.stoppingManually = false;
        return;
      }
      this.playing = false;
      this.startOffset = this.duration;
      this.onTick?.(this.duration);
      this.onEnded?.();
    };

    let off = offset ?? this.currentTime;
    if (!Number.isFinite(off)) off = 0; // guards a NaN seek (e.g. web locationX)
    this.startOffset = clamp(off, 0, this.duration);
    // if we're at the very end, restart from 0
    if (this.startOffset >= this.duration - 0.01) this.startOffset = 0;
    this.startCtxTime = ctx.currentTime;
    source.start(0, this.startOffset);
    this.source = source;
    this.playing = true;
  }

  pause() {
    if (!this.playing) return;
    if (this.mode === "element") {
      this.el?.pause();
      this.playing = false;
      return;
    }
    this.startOffset = this.currentTime;
    this.stopSource();
    this.playing = false;
  }

  toggle() {
    this.playing ? this.pause() : this.play();
  }

  seek(t: number) {
    if (!Number.isFinite(t)) return; // ignore a bad seek instead of crashing
    const pos = clamp(t, 0, this.duration);
    if (this.mode === "element") {
      if (this.el) {
        try { this.el.currentTime = pos; } catch { /* not seekable yet */ }
      }
      this.onTick?.(pos);
      return;
    }
    if (this.playing) {
      this.play(pos);
    } else {
      this.startOffset = pos;
      this.onTick?.(pos);
    }
  }

  /**
   * Apply a rate RIGHT NOW, without a restart — keeps the audio continuous. We
   * re-anchor the position math so currentTime stays correct across the change.
   */
  private applyRate(rate: number) {
    if (this.mode === "element") {
      if (this.el) {
        setPreservesPitch(this.el, false); // iOS: must hold across rate changes
        this.el.playbackRate = rate; // element tracks its own clock
      }
      this.rate = rate;
      return;
    }
    if (this.playing) {
      const pos = this.currentTime; // measured with the OLD rate
      this.startOffset = pos;
      this.startCtxTime = getCtx().currentTime;
      if (this.source) this.source.playbackRate.value = rate;
    }
    this.rate = rate;
  }

  private stopRamp() {
    if (this.rampRaf != null) {
      cancelAnimationFrame(this.rampRaf);
      this.rampRaf = null;
    }
  }

  /**
   * Glide speed+pitch smoothly to `rate` (see RATE_GLIDE_PER_SEC). Re-anchors
   * the position math every step, so currentTime stays exact through the bend.
   * `immediate` snaps (used when a new track adopts its natural 1.0x — a glide
   * would bleed the previous track's speed into the first beats).
   *
   * BUFFER sources only: iOS stalls a media element's pipeline on EVERY
   * playbackRate write, so a per-frame glide turns one small hiccup into a
   * long dropout (the audio stops until the glide lands). Element sources get
   * a single write per change — continuous playback beats a smooth bend.
   */
  setRate(rate: number, opts?: { immediate?: boolean }) {
    this.targetRate = rate;
    if (opts?.immediate || !this.playing || this.mode === "element") {
      this.stopRamp();
      this.applyRate(rate);
      return;
    }
    if (this.rampRaf != null) return; // glide already running; it chases targetRate
    let last = performance.now();
    const tick = (now: number) => {
      this.rampRaf = null;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const diff = this.targetRate - this.rate;
      if (!this.playing || this.mode === "element" || Math.abs(diff) <= RATE_EPS) {
        this.applyRate(this.targetRate);
        return;
      }
      // exponential chase: 1 - e^(-dt/τ) of the remaining distance each frame
      const k = 1 - Math.exp(-dt / RATE_TAU);
      const next = this.rate + diff * k;
      this.applyRate(Math.abs(this.targetRate - next) <= RATE_EPS ? this.targetRate : next);
      this.rampRaf = requestAnimationFrame(tick);
    };
    this.rampRaf = requestAnimationFrame(tick);
  }

  /** Speed & Pitch slider (0.4–1.6). Glides unless `immediate`. */
  setSpeed(speed: number, opts?: { immediate?: boolean }) {
    this.speedRatio = speed;
    this.setRate(this.speedRatio * this.bpmRatio, opts);
  }

  /** BPM slider — tempo target over the track's detected base:
   *  ratio = bpm / baseBpm. A pure rate multiplier (glides like speed). */
  setBpmRatio(ratio: number, opts?: { immediate?: boolean }) {
    this.bpmRatio = ratio;
    this.setRate(this.speedRatio * this.bpmRatio, opts);
  }

  /** Volume slider — percent, 100–1000. Buffer sources amplify through the
   *  gain node; element sources clamp at 100% (see manipulator notes above). */
  setVolumePct(pct: number) {
    this.setVolume(pct / 100);
  }

  /** New track adopts neutral settings for ALL THREE manipulators, instantly
   *  (a glide would bleed the previous track's sound into the first beats). */
  resetManipulators() {
    this.speedRatio = 1;
    this.bpmRatio = 1;
    this.setRate(1, { immediate: true });
    this.setVolume(1);
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 10);
    // Deeper as it gets louder: +6dB of low shelf (= 2× bass amplitude) per
    // +10% volume above 100, capped at +18dB (8×) — reached by 130%. Past the
    // cap the mix keeps getting LOUDER while staying that deep (more shelf
    // would only smear into mud and fight the limiter).
    const pctOver = Math.max(0, this.volume * 100 - 100);
    const bassDb = Math.min(18, pctOver * 0.6);
    if (this.gain) {
      // tiny time-constant ramp so a big volume jump never clicks
      try {
        const now = getCtx().currentTime;
        this.gain.gain.setTargetAtTime(this.volume, now, 0.03);
        this.bassShelf?.gain.setTargetAtTime(bassDb, now, 0.03);
      } catch {
        this.gain.gain.value = this.volume;
        if (this.bassShelf) this.bassShelf.gain.value = bassDb;
      }
    }
    if (this.el) this.el.volume = clamp(this.volume, 0, 1);
  }

  /** Fully drop the loaded sound (used when its row is deleted, WAV-24). */
  unload() {
    this.stopRamp();
    this.stopSource();
    this.teardownElement();
    this.buffer = null;
    this.elDuration = 0;
    this.startOffset = 0;
    this.playing = false;
  }

  private stopSource() {
    if (this.source) {
      this.stoppingManually = true;
      try {
        this.source.onended = null;
        this.source.stop();
      } catch {
        /* already stopped */
      }
      this.source.disconnect();
      this.source = null;
      this.stoppingManually = false;
    }
  }

  private teardownElement() {
    if (!this.el) return;
    try {
      this.elTap?.disconnect();
      this.elAnalyser?.disconnect();
    } catch {
      /* ignore */
    }
    this.elTap = null;
    this.elAnalyser = null;
    this.elFreq = null;
    this.elTapLive = false;
    this.elAnalysis = null;
    this.elUrl = null;
    try {
      this.el.pause();
      this.el.onended = null;
      this.el.onloadedmetadata = null;
      this.el.ondurationchange = null;
    } catch {
      /* ignore */
    }
    // iOS keeps a hard cap on simultaneously-open media pipelines; detach the
    // src and force a load so the decoder slot is actually released (a leaked
    // slot is one way "add a sound" silently stops working, WAV-22).
    try {
      this.el.removeAttribute("src");
      this.el.load();
    } catch {
      /* ignore */
    }
    this.el.remove();
    // Note: the source's object URL is intentionally NOT revoked — the same
    // Sound may be selected again later and reloaded from it.
    this.el = null;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// Single shared instance — list preview and timeline are two views of it.
export const player = new Player();
