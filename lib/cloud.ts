// Cloud library data layer (WAV-27) — ported from the Expo app's cloud.ts.
// Thin, promise-based helpers over the `sounds` table + public `audio` storage
// bucket. No auth in this build: paths are just the row id (the Expo version
// prefixed auth.uid()). Callers check `cloudEnabled` — use-studio decides WHEN
// to call.
//
// Load discipline (perf pass):
//   • listSounds() fetches METADATA ONLY (no cover, no peaks). Those two columns
//     are the only big ones (data-URL covers alone are ~2 MB for the local
//     library) and the table never needs them for rows that aren't on screen.
//     Visible rows fetch their own details in one batched getSoundDetails().
//   • downloadSound() is read-through cached: an in-memory LRU for the session
//     plus the Cache Storage API for the next launch, so re-playing a sound
//     whose decoded PCM was evicted (or after a reload) never re-downloads it.
import { supabase } from "./supabase";

export const cloudEnabled = supabase !== null;

function client() {
  if (!supabase) throw new Error("Cloud library is not configured");
  return supabase;
}

export type SoundOrigin = "local" | "tiktok";

/** Everything the audio table needs to paint a row. */
export type CloudSoundMeta = {
  id: string; // db uuid
  name: string;
  duration: number;
  favorite: boolean;
  file_path: string;
  mime: string | null;
  origin: SoundOrigin; // drives the library's section split
  created_at: string;
};

/** The full row, including the big lazy columns. */
export type CloudSound = CloudSoundMeta & {
  peaks: number[] | null;
  cover: string | null; // a public URL or a data URL, or null
};

const META_COLUMNS = "id,name,duration,favorite,file_path,mime,origin,created_at";

/** Upload a data-URL cover to the public bucket and return its public URL.
 *  Keeps the `sounds.cover` column tiny (a URL instead of a ~20 KB string) so
 *  the metadata list stays light. Falls back to the data URL if storage fails. */
async function storeCover(id: string, cover: string | null): Promise<string | null> {
  if (!cover || !cover.startsWith("data:")) return cover;
  try {
    const blob = await (await fetch(cover)).blob();
    const path = `cover-${id}`;
    const { error } = await client()
      .storage.from("audio")
      .upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: true });
    if (error) return cover;
    return client().storage.from("audio").getPublicUrl(path).data.publicUrl;
  } catch {
    return cover;
  }
}

/** Upload the original media file + insert its metadata row. Returns the row. */
export async function uploadSound(opts: {
  file: Blob;
  mime: string;
  name: string;
  duration: number;
  peaks: number[];
  cover: string | null;
  favorite: boolean;
  origin: SoundOrigin;
}): Promise<CloudSound> {
  const id = crypto.randomUUID();
  const filePath = id;

  const { error: upErr } = await client()
    .storage.from("audio")
    .upload(filePath, opts.file, {
      contentType: opts.mime || "application/octet-stream",
      upsert: false,
    });
  if (upErr) throw upErr;

  const cover = await storeCover(id, opts.cover);

  const { data, error } = await client()
    .from("sounds")
    .insert({
      id,
      name: opts.name,
      duration: opts.duration,
      peaks: opts.peaks,
      favorite: opts.favorite,
      cover,
      file_path: filePath,
      mime: opts.mime || null,
      origin: opts.origin,
    })
    .select()
    .single();
  if (error) {
    // metadata failed — don't leave orphaned files behind
    void client().storage.from("audio").remove([filePath]);
    if (cover && cover.startsWith("http")) {
      void client().storage.from("audio").remove([`cover-${id}`]);
    }
    throw error;
  }
  return data as CloudSound;
}

/** The library metadata, newest first. Fast — no cover, no peaks, no audio
 *  bytes. Paged with .range(): PostgREST silently caps un-ranged selects at
 *  1000 rows (WAV-61). `id` is a stable tiebreaker for rows created in the
 *  same instant so pages can never skip/duplicate a row. */
export async function listSounds(): Promise<CloudSoundMeta[]> {
  const PAGE = 1000;
  const fetchPage = async (from: number) => {
    const { data, error } = await client()
      .from("sounds")
      .select(META_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    return (data ?? []) as CloudSoundMeta[];
  };
  // The common case is ≤2000 rows: fetch page 1 and page 2 IN PARALLEL (the
  // second call is a ~0-row answer for a small library, and saves a full
  // round trip for the ~1300-row library). Beyond that, continue in pairs.
  const [p0, p1] = await Promise.all([fetchPage(0), fetchPage(PAGE)]);
  if (p0.length < PAGE) return p0;
  const out: CloudSoundMeta[] = [...p0, ...p1];
  if (p1.length < PAGE) return out;
  for (let from = PAGE * 2; ; from += PAGE) {
    const rows = await fetchPage(from);
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Lazy details for the rows actually on screen (or about to play). */
export async function getSoundDetails(
  ids: string[],
): Promise<{ id: string; cover: string | null; peaks: number[] | null }[]> {
  if (ids.length === 0) return [];
  const { data, error } = await client()
    .from("sounds")
    .select("id,cover,peaks")
    .in("id", ids);
  if (error) throw error;
  return (data ?? []) as { id: string; cover: string | null; peaks: number[] | null }[];
}

// ---- audio bytes, read-through cached -------------------------------------

const MEM_BUDGET = 48 * 1024 * 1024; // decoded PCM is downstream; this is just compressed bytes
const diskCache: Promise<Cache | null> =
  typeof caches !== "undefined"
    ? caches.open("wavstract-audio-v1").catch(() => null)
    : Promise.resolve(null);

const memCache = new Map<string, Blob>(); // insertion-ordered LRU
let memBytes = 0;

function memGet(filePath: string): Blob | null {
  const hit = memCache.get(filePath);
  if (!hit) return null;
  memCache.delete(filePath);
  memCache.set(filePath, hit);
  return hit;
}

function memSet(filePath: string, blob: Blob) {
  if (blob.size > MEM_BUDGET) return;
  const prev = memCache.get(filePath);
  if (prev) memBytes -= prev.size;
  memCache.set(filePath, blob);
  memBytes += blob.size;
  for (const [k, v] of memCache) {
    if (memBytes <= MEM_BUDGET || k === filePath) break;
    memCache.delete(k);
    memBytes -= v.size;
  }
}

async function diskGet(filePath: string): Promise<Blob | null> {
  const cache = await diskCache;
  if (!cache) return null;
  try {
    const res = await cache.match(`/__wav/${filePath}`);
    return res ? await res.blob() : null;
  } catch {
    return null;
  }
}

async function diskSet(filePath: string, blob: Blob) {
  const cache = await diskCache;
  if (!cache) return;
  try {
    await cache.put(`/__wav/${filePath}`, new Response(blob));
  } catch {
    /* quota / private mode — caching is best-effort */
  }
}

/** Drop a sound's cached bytes (row deleted for good). */
export function forgetSoundBytes(filePath: string) {
  const prev = memCache.get(filePath);
  if (prev) {
    memCache.delete(filePath);
    memBytes -= prev.size;
  }
  void diskCache.then((cache) => cache?.delete(`/__wav/${filePath}`)).catch(() => {});
}

/** Download the original media bytes for a sound (first play on this device).
 *  Memory → Cache Storage → network, writing through both on the way back. */
export async function downloadSound(
  filePath: string,
  mime: string | null,
): Promise<Blob> {
  let raw = memGet(filePath);
  if (!raw) {
    raw = await diskGet(filePath);
    if (!raw) {
      const { data, error } = await client().storage.from("audio").download(filePath);
      if (error) throw error;
      raw = data;
      void diskSet(filePath, raw);
    }
    memSet(filePath, raw);
  }
  // Re-wrap so the blob carries the original MIME (iOS <video> cares).
  return mime && raw.type !== mime ? new Blob([raw], { type: mime }) : raw;
}

/** Fire-and-forget diagnostics (WAV-61 r2): a sound that falls back to
 *  element playback because its DECODE failed is exactly a sound whose
 *  volume/bass manipulators go dead — and those failures only happen on
 *  devices we can't attach a debugger to (iOS Safari). Recording them in the
 *  cloud makes the next bug report a table query instead of a guess. */
export function reportDecodeFailure(info: {
  soundId: string;
  name: string;
  mime: string | null;
  bytes: number;
  error: string;
}): void {
  if (!supabase) return;
  void supabase
    .from("decode_failures")
    .insert({
      sound_id: info.soundId,
      name: info.name,
      mime: info.mime,
      bytes: info.bytes,
      error: info.error,
      ua: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
    })
    .then(({ error }) => {
      if (error) console.warn("[cloud] decode-failure report failed", error);
    });
}

export async function setFavorite(id: string, favorite: boolean): Promise<void> {
  const { error } = await client().from("sounds").update({ favorite }).eq("id", id);
  if (error) throw error;
}

export async function renameSound(id: string, name: string): Promise<void> {
  const { error } = await client().from("sounds").update({ name }).eq("id", id);
  if (error) throw error;
}

export async function deleteSound(id: string, filePath: string): Promise<void> {
  const { error } = await client().from("sounds").delete().eq("id", id);
  if (error) throw error;
  forgetSoundBytes(filePath);
  // cover-<id> exists for imported rows — remove it too so no orphan is left
  void client().storage.from("audio").remove([filePath, `cover-${id}`]);
}
