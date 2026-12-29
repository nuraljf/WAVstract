// Link → audio extraction (WAV-58, the "Paste link..." bar). The browser can't
// fetch TikTok media itself (CORS + anti-bot), so this route runs server-side:
// it resolves the pasted link through the tikwm.com API (the same fallback the
// old Vite server.js used) and STREAMS the media bytes back, so the client can
// feed them straight into the normal ingest pipeline.
//
// ONE request, ONE resolve: the default response is multipart/form-data with
// three parts — `meta` (JSON: name/mime/duration), `audio` (the media bytes)
// and `cover` (the clip's cover art, fetched in parallel server-side). Before,
// an import resolved tikwm once for audio and AGAIN for the cover; on a cold
// serverless instance that second resolve hit tikwm's ~1 req/s rate limit and
// the client waited on a 1.5s retry. `part=cover` / the legacy raw-audio body
// remain for debugging and old clients.
//
// Only tikwm-resolved media URLs are ever fetched — the route is not an open
// proxy. yt-dlp (YouTube etc.) still needs a real server; later phase.

import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60; // big videos on a slow CDN can take a while

const TIKWM_API = "https://www.tikwm.com/api/";

// Resolutions are cached briefly (tikwm rate-limits aggressively, ~1 req/s),
// so re-importing the same link on a warm function skips the resolver.
const resolveCache = new Map<string, { at: number; data: TikwmData }>();
const RESOLVE_TTL_MS = 60_000;

type TikwmData = {
  title?: string;
  music?: string; // the clip's audio track (mp3) — preferred
  play?: string; // no-watermark video — fallback when there's no music url
  cover?: string;
  origin_cover?: string;
  duration?: number; // seconds
};

async function fetchWithTimeout(url: string, ms: number, ua?: string) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, {
      cache: "no-store",
      signal: ac.signal,
      headers: ua ? { "user-agent": ua } : undefined,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLink(url: string): Promise<TikwmData> {
  const hit = resolveCache.get(url);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.data;
  const res = await fetchWithTimeout(`${TIKWM_API}?url=${encodeURIComponent(url)}`, 15_000, "Mozilla/5.0");
  if (!res.ok) throw new Error("The link resolver is unavailable right now.");
  const json = (await res.json()) as { code?: number; msg?: string; data?: TikwmData };
  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || "That link couldn't be resolved.");
  }
  resolveCache.set(url, { at: Date.now(), data: json.data });
  if (resolveCache.size > 200) {
    const oldest = resolveCache.keys().next().value;
    if (oldest) resolveCache.delete(oldest);
  }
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
      const upstream = await fetchWithTimeout(cover, 15_000);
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
    const fallbackMime = data.music ? "audio/mpeg" : "video/mp4";
    const name = cleanTitle(data.title);
    const duration = typeof data.duration === "number" ? data.duration : 0;

    if (part !== "audio") {
      // legacy raw stream (part=anything-else)
      const upstream = await fetchWithTimeout(media, 45_000);
      if (!upstream.ok || !upstream.body) {
        return NextResponse.json({ error: "The audio couldn't be downloaded." }, { status: 502 });
      }
      return new Response(upstream.body, {
        headers: {
          "content-type": upstream.headers.get("content-type") ?? fallbackMime,
          "x-extract-name": encodeURIComponent(name),
          "x-extract-cover": data.cover || data.origin_cover ? "1" : "0",
          "cache-control": "no-store",
        },
      });
    }

    // ---- one multipart response: meta + audio + cover ----------------------
    // Start the audio and cover downloads together so the cover never adds a
    // serial round trip (and never needs a second tikwm resolve).
    const coverUrl = data.cover || data.origin_cover;
    const coverPromise: Promise<Response | null> = coverUrl
      ? fetchWithTimeout(coverUrl, 15_000).catch(() => null)
      : Promise.resolve(null);
    const audioRes = await fetchWithTimeout(media, 45_000);
    if (!audioRes.ok || !audioRes.body) {
      void coverPromise;
      return NextResponse.json({ error: "The audio couldn't be downloaded." }, { status: 502 });
    }
    const audioType = audioRes.headers.get("content-type") ?? fallbackMime;

    const boundary = `----wavstract${crypto.randomUUID().replace(/-/g, "")}`;
    const enc = new TextEncoder();
    const encStr = (s: string) => enc.encode(s);
    const CRLF = "\r\n";

    const head = encStr(
      `--${boundary}${CRLF}` +
        `Content-Disposition: form-data; name="meta"${CRLF}` +
        `Content-Type: application/json${CRLF}${CRLF}` +
        JSON.stringify({ name, mime: audioType, duration }) +
        `${CRLF}--${boundary}${CRLF}` +
        `Content-Disposition: form-data; name="audio"; filename="${data.music ? "audio.mp3" : "video.mp4"}"${CRLF}` +
        `Content-Type: ${audioType}${CRLF}${CRLF}`,
    );

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(head);
        try {
          const reader = audioRes.body!.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
        } catch (err) {
          controller.error(err);
          return;
        }
        // cover part — optional; a failed/slow cover never fails the import
        try {
          const coverRes = await coverPromise;
          if (coverRes && coverRes.ok && coverRes.body) {
            const ctype = coverRes.headers.get("content-type") ?? "image/jpeg";
            controller.enqueue(
              encStr(
                `${CRLF}--${boundary}${CRLF}` +
                  `Content-Disposition: form-data; name="cover"; filename="cover"${CRLF}` +
                  `Content-Type: ${ctype}${CRLF}${CRLF}`,
              ),
            );
            const cr = coverRes.body.getReader();
            for (;;) {
              const { done, value } = await cr.read();
              if (done) break;
              if (value) controller.enqueue(value);
            }
          }
        } catch {
          /* cover is optional — the audio part is already complete */
        }
        controller.enqueue(encStr(`${CRLF}--${boundary}--${CRLF}`));
        controller.close();
      },
      cancel() {
        // client went away — stop the upstream streams
        void audioRes.body?.cancel().catch(() => {});
        void coverPromise.then((r) => r?.body?.cancel()).catch(() => {});
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": `multipart/form-data; boundary=${boundary}`,
        "cache-control": "no-store",
        "x-extract-name": encodeURIComponent(name),
        "x-extract-cover": coverUrl ? "1" : "0",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
