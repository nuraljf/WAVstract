# WAVstract — Expo → Next.js migration

This repo is the **Next.js rewrite** of WAVstract. It replaces the old Vite app
(archived at `../wavstract-vite-archive`, GitHub `nuraljf/WAVstract`). The Expo
version (`../wavstract-studio`, GitHub `nuraljf/WAVstract-Studio`) is the design
+ audio-logic source of truth during the port.

## Stack
Next.js 16 (App Router, Turbopack) · React 19 · Tailwind v4 · `motion`
(Framer Motion) · `lucide-react`. Mirrors the `jarvis` project's conventions
(root `app/` `components/` `lib/`, `@/*` alias, `cn` util).

## Done (foundation — `npm run build` passes)
- `components/liquid-glass.tsx` — the ONE glass surface, copied verbatim from
  jarvis. Frost + Chromium refraction. Every glass thing uses this; only `radius`
  changes. Override fill locally via `style={{ ['--glass-fill']: 'var(--accent)' }}`.
- `app/globals.css` — dark theme + glass tokens (`--glass-fill`, `--glass-shadow`
  = the exact 4-layer Figma fingerprint, radii, `--accent`/`--danger`).
- `lib/utils.ts` — `cn`.
- `lib/audio-engine.ts` — **ported from wavstract-studio** (pure Web Audio; the
  RN `Platform` import stripped). Includes buffer + element(video) playback modes.
- `app/page.tsx` — temporary glass smoke-test, NOT the real screen.

## TODO (next session)
1. **Port `use-studio.tsx`** from `../wavstract-studio/src/lib/use-studio.tsx`.
   ⚠️ The user UPGRADED the studio — it's now ~706 lines and uses
   `react-native-reanimated` `SharedValue`s. Review that file first, then convert
   Reanimated shared values → React state / Framer Motion `useMotionValue`.
2. **Read the new design** — Figma `w5JZnDnTXRCFNTiaDgtpk8`, node **323-4** — and
   build the studio screen: Timeline card, SpeedSlider, AudioList rows, TabBar,
   Extract button — all as `<LiquidGlass>` surfaces + Tailwind. Animations in
   Framer Motion (NOT Reanimated). Tune `--glass-fill` to match the design.
3. **Persistence** — port IndexedDB from `../wavstract-vite-archive/src/lib/audioStorage.js`
   (works client-side, fine on Vercel).
4. **yt-dlp link extraction** — port `../wavstract-vite-archive/server.js` (TikTok
   tikwm fallback included). ⚠️ Can't run on Vercel serverless (no yt-dlp binary) —
   needs a container host (Railway/Render) OR keep the archived Railway service and
   call it from the Next frontend.
5. **Deploy** — Vercel for the frontend (zero-config). Create GitHub repo + connect.
