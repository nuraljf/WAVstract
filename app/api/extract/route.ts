// Link → audio extraction (WAV-58, the "Paste link..." bar). The browser can't
// fetch TikTok media itself (CORS + anti-bot), so this route runs server-side:
// it resolves the pasted link through the tikwm.com API (the same fallback the
// old Vite server.js used) and STREAMS the media bytes back, so the client can
// feed them straight into the normal ingest pipeline. `part=cover` streams the
// clip's cover art instead (proxied for the same CORS reason).
//
// Only tikwm-resolved media URLs are ever fetched — the route is not an open
// proxy. yt-dlp (YouTube etc.) still needs a real server; later phase.

import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60; // big videos on a slow CDN can take a while

const TIKWM_API = "https://www.tikwm.com/api/";

// One import hits this route twice (audio, then cover art). tikwm rate-limits
// aggressively (~1 req/s), so cache resolutions briefly — on a warm function
// the cover call reuses the audio call's resolve instead of re-hitting tikwm.
const resolveCache = new Map<string, { at: number; data: TikwmData }>();
const RESOLVE_TTL_MS = 60_000;

type TikwmData = {
  title?: string;
  music?: string; // the clip's audio track (mp3) — preferred
  play?: string; // no-watermark video — fallback when there's no music url
  cover?: string;
  origin_cover?: string;
};

async function resolveLink(url: string): Promise<TikwmData> {
  const hit = resolveCache.get(url);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.data;
  const res = await fetch(`${TIKWM_API}?url=${encodeURIComponent(url)}`, {
    headers: { "user-agent": "Mozilla/5.0" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error("The link resolver is unavailable right now.");
  const json = (await res.json()) as { code?: number; msg?: string; data?: TikwmData };
  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || "That link couldn't be resolved.");
  }
  resolveCache.set(url, { at: Date.now(), data: json.data });
  return json.data;
}

function cleanTitle(title: string | undefined): string {
  const cleaned = (title ?? "")
    .replace(/#[^\s#]+/g, "") // hashtags are noise in a library row
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return cleaned || "Extracted audio";
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  const part = req.nextUrl.searchParams.get("part") ?? "audio";
  if (!url || !/^https?:\/\/\S+$/i.test(url)) {
    return NextResponse.json({ error: "Paste a full link (https://...)." }, { status: 400 });
  }

  try {
    const data = await resolveLink(url);

    if (part === "cover") {
      const cover = data.cover || data.origin_cover;
      if (!cover) return NextResponse.json({ error: "No cover." }, { status: 404 });
      const upstream = await fetch(cover, { cache: "no-store" });
      if (!upstream.ok || !upstream.body) {
        return NextResponse.json({ error: "Cover fetch failed." }, { status: 502 });
      }
      return new Response(upstream.body, {
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "image/jpeg",
          "cache-control": "no-store",
        },
      });
    }

    const media = data.music || data.play;
    if (!media) {
      return NextResponse.json({ error: "Couldn't find audio in that link." }, { status: 404 });
    }
    const upstream = await fetch(media, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: "The audio couldn't be downloaded." }, { status: 502 });
    }
    return new Response(upstream.body, {
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? (data.music ? "audio/mpeg" : "video/mp4"),
        "x-extract-name": encodeURIComponent(cleanTitle(data.title)),
        "x-extract-cover": data.cover || data.origin_cover ? "1" : "0",
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
