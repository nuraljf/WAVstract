# WAVstract — Project Context

## What it is

**WAVstract** is a browser-based audio extraction and playback studio, built mobile-first (primarily for phones). Its core purpose: let people **extract audio from videos** and then **manipulate the speed and pitch** of that audio in real time — built for the community of people who love **slowed + reverb** and **sped-up** versions of songs.

The name is a portmanteau of **WAV** (audio) + **extract**.

### The core use case
1. A user finds a song in a video — on YouTube, TikTok, Instagram, etc.
2. They paste the link (or upload a file) into WAVstract.
3. WAVstract extracts just the audio.
4. They drag a slider to slow the track down (for that dreamy "slowed + reverb" feel) or speed it up (for "nightcore"/sped-up edits).
5. Crucially, **speed and pitch are coupled** — slowing a track also drops its pitch, and speeding it up raises the pitch, exactly the way listeners of these edits expect. This is the whole point of the app.

---

## Key features

- **Audio extraction from links** — paste a YouTube / TikTok / Instagram URL and pull the audio out, server-side, via `yt-dlp`.
- **File upload** — bring in your own audio/video files directly.
- **Speed + pitch control** — a single slider (0x–2x) that changes playback speed *and* pitch together. This is the signature feature: it produces authentic slowed-down or sped-up versions of songs.
- **Volume control** — independent volume slider (0%–100%).
- **Waveform timeline** — a real waveform visualization with a live playhead and timestamp counter.
- **Library** — extracted/uploaded tracks are saved and listed. Each row supports play/pause, favoriting (heart), and swipe-to-delete.
- **Favorites** — heart a track to mark it.
- **Persistent storage** — tracks persist locally across sessions (IndexedDB).
- **Gapless preview → timeline handoff** — adding a previewing track to the timeline continues playback seamlessly with no audible gap.

---

## Why speed + pitch coupling matters (the technical heart)

The audience for WAVstract is people making/listening to **slowed + reverb** and **sped-up** edits. For those edits to sound right, pitch must move with speed:

- Slow a song to 0.8x → it gets lower and dreamier (slowed + reverb).
- Speed a song to 1.25x → it gets higher and brighter (nightcore / sped-up).

Standard HTML `<audio>` elements try to *preserve* pitch when you change `playbackRate`, which is the **opposite** of what this audience wants — and on iOS the `preservesPitch = false` flag is ignored entirely. So WAVstract uses the **Web Audio API** (`AudioBufferSourceNode`), where changing `playbackRate` *always* couples pitch to speed. This guarantees authentic slowed/sped-up sound on every device, including iPhones.

---

## Tech stack

- **Frontend:** React 18 + Vite, Framer Motion (`motion/react` v12) for animation, Tailwind CSS.
- **Audio engine:** Web Audio API — `AudioBufferSourceNode` (for pitch-coupled playback) + `GainNode` (volume), driven by a `requestAnimationFrame` tick loop for the playhead.
- **iOS audio handling:** a silent looping `HTMLAudioElement` is started on first user interaction to elevate the iOS audio session from "ambient" (silenced by the ringer switch) to "playback" (always audible) before resuming the `AudioContext`.
- **Persistence:** IndexedDB (`audioStorage.js`).
- **Extraction backend:** `yt-dlp` spawned server-side, streaming audio bytes directly to the browser via stdout (`-o -`) to avoid CDN 403s from user-agent mismatches. A `tikwm` API fallback handles TikTok if `yt-dlp` fails.
- **Dev server:** Vite with a custom middleware plugin (`/api/extract-link`).
- **Production server:** Express (`server.js`) serving the Vite build + the same `/api/extract-link` endpoint, with an SPA fallback.
- **Deployment:** Railway, configured via `nixpacks.toml` (installs `yt-dlp` + `ffmpeg`, builds the app, runs `node server.js`).

---

## UI / design language

- **Dark mode only.** Background `#0A0B10` (near-black navy). Cards `#111318`/`#12131a` with a `1px rgba(255,255,255,0.08)` hairline border and `16px` corner radius.
- **Primary accent:** electric blue `#1A62FF`. Secondary blue `#67A9FF`.
- **Text:** pure white for primary, `rgba(255,255,255,0.55)` for secondary/labels.
- **Type:** SF Pro / Inter.
- **Feel:** Linear + Vercel dark — precise, restrained, no text gradients.

### Layout (top to bottom)
1. **Waveform / timeline card** — dense white waveform bars, blue playhead dot, timestamp labels, a large `56px` blue circle play/pause button with a subtle blue glow, and a `00:00 / 00:48` monospaced time counter.
2. **Speed & pitch card** — large `1.0x` label, "Playback speed & pitch" subtitle, custom 0x–2x slider with tick marks and a compound thumb (16px blue outer circle + 12px white inner circle).
3. **Volume card** — identical style, `100%` label, "Volume Controller" subtitle.
4. **Bottom nav** — Volume / Control / Settings tabs.
5. **Extraction row** — a dark pill input ("Extract from link") with a search icon and `+` button, plus a wide blue "Extract audio from video" button with a folder/upload icon.
6. **Library action row** — folder + heart icon buttons.
7. **Audio track rows** — play icon, heart (red if favorited), filename, duration, blue `+` button to add to the timeline. Swipe left to reveal a white heart pill and a red Delete pill (rigid action group, iOS-style spring).

---

## Project structure (key files)

- `src/components/audio/AudioStudio.jsx` — top-level studio, manages playback handoff.
- `src/components/audio/AudioRow.jsx` — library row with swipe-to-reveal actions.
- `src/components/audio/SliderPanel.jsx` — speed/pitch + volume sliders (compound thumb).
- `src/lib/timelinePlayer.js` — Web Audio playback engine + iOS audio unlock.
- `src/lib/audioStorage.js` — IndexedDB persistence.
- `vite.config.js` — dev-server `/api/extract-link` middleware (yt-dlp streaming).
- `server.js` — production Express server.
- `nixpacks.toml` — Railway build/deploy config.

---

## Status

- Core extraction, playback, speed+pitch coupling, volume, library, favorites, and swipe interactions are all working.
- iOS-specific bugs (pitch not coupling, no sound after Web Audio rewrite, buggy swipe animation, slider thumb alignment, gapless handoff) have been fixed.
- Deployment to Railway is configured and ready (connect the GitHub repo `nuraljf/WAVstract` and generate a domain).

---

## One-line summary

> WAVstract is a mobile-first web app that extracts audio from videos and lets you slow it down or speed it up — with pitch coupled to speed — so you can make and listen to authentic slowed + reverb and sped-up versions of songs.
