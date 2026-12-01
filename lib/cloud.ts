// Cloud library data layer (WAV-27) — ported from the Expo app's cloud.ts.
// Thin, promise-based helpers over the `sounds` table + public `audio` storage
// bucket. No auth in this build: paths are just the row id (the Expo version
// prefixed auth.uid()). Callers check `cloudEnabled` — use-studio decides WHEN
// to call. The yt-dlp link-extraction helper is NOT ported yet (needs the
// extract-media Edge Function, a later phase).
import { supabase } from "./supabase";

export const cloudEnabled = supabase !== null;

function client() {
  if (!supabase) throw new Error("Cloud library is not configured");
  return supabase;
}

export type SoundOrigin = "local" | "tiktok";

export type CloudSound = {
  id: string; // db uuid
  name: string;
  duration: number;
  peaks: number[] | null;
  favorite: boolean;
  cover: string | null; // data URL (video first frame), a public URL, or null
  file_path: string;
  mime: string | null;
  origin: SoundOrigin; // drives the library's section split
  created_at: string;
};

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

  const { data, error } = await client()
    .from("sounds")
    .insert({
      id,
      name: opts.name,
      duration: opts.duration,
      peaks: opts.peaks,
      favorite: opts.favorite,
      cover: opts.cover,
      file_path: filePath,
      mime: opts.mime || null,
      origin: opts.origin,
    })
    .select()
    .single();
  if (error) {
    // metadata failed — don't leave an orphaned file behind
    void client().storage.from("audio").remove([filePath]);
    throw error;
  }
  return data as CloudSound;
}

/** The library metadata, newest first. Fast — no audio bytes.
 *  Paged with .range(): PostgREST silently caps un-ranged selects at 1000
 *  rows, which cut the oldest ~200 TikTok favorites out of the library
 *  entirely (WAV-61). Loop until a short page = the whole table. */
export async function listSounds(): Promise<CloudSound[]> {
  const PAGE = 1000;
  const out: CloudSound[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client()
      .from("sounds")
      .select()
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as CloudSound[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Download the original media bytes for a sound (first play on this device). */
export async function downloadSound(
  filePath: string,
  mime: string | null,
): Promise<Blob> {
  const { data, error } = await client().storage.from("audio").download(filePath);
  if (error) throw error;
  // Re-wrap so the blob carries the original MIME (iOS <video> cares).
  return mime ? new Blob([data], { type: mime }) : data;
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
  void client().storage.from("audio").remove([filePath]);
}
