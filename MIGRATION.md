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

## Done (studio screen — Linear WAV-56, 2026-06-24)
1. ✅ **Ported `use-studio.tsx`** (Reanimated → Framer Motion). Audio logic
   identical; `positionSV` (Reanimated `SharedValue`) → `positionMV` (Framer
   `useMotionValue`), per-frame, no React render. Cloud/IndexedDB/yt-dlp branches
   stripped for now (guest/in-memory) — `Sound` type shaped to re-add them later.
2. ✅ **Built the studio screen from Figma node 323-4** under `components/studio/`:
   `StudioScreen`, `Timeline` (scrub + playhead off the MotionValue), `SpeedSlider`
   (0.4–1.6×, 13 ticks), `AudioList` rows, `ExtractButton`, `FilterNest`, plus
   helpers `PressableScale` / `PopText` / `MorphPlayPause` / `Waveform` / `MiniWave`
   / `motion.ts`. Every glass surface is `<LiquidGlass>` (radius-only; `--glass-fill`
   overridden locally). Tuned `--glass-fill` → `rgba(0,0,0,0.2)` (design dark glass).
   Backdrop = the design's placeholder photo (downscaled `public/studio-bg.jpg`).
   `npm run build` clean; dev serves localhost:3000. **323-4 has NO app TabBar**
   (iOS home indicator + filter nest only); per-row swipe-edit isn't in this design.

## Done (cloud library + deploy — 2026-07-03)
4. ✅ **Cloud library** — ported `cloud.ts` from the Expo app (`lib/supabase.ts` +
   `lib/cloud.ts`, cloud branches re-added to `use-studio.tsx`). NEW Supabase
   project `wavstract` (ref `slgebdyhapcgoqzmuwtb`, org WAVstract, us-east-1):
   `sounds` table + public `audio` bucket. ⚠️ **No auth yet** — `use-auth.tsx`
   was NOT ported; RLS is permissive for the anon key (single shared personal
   library). Porting auth later means tightening the policies to auth.uid().
   Extracts upload in the background; audio bytes download lazily on first play
   (`sourceFromBlob`); favorite/delete write through. Guest/in-memory fallback
   when `NEXT_PUBLIC_SUPABASE_*` env vars are absent.
7. ✅ **Deploy** — Vercel project `wavstract` → https://wavstract.vercel.app
   (CLI-deployed from this dir; no GitHub remote yet, so re-deploy is
   `npx vercel deploy --prod`). Env vars set in production.
8. ✅ **iOS liquid glass** (2026-07-03) — WebKit can't do SVG filters inside
   backdrop-filter, so `components/glass-refraction.ts` (shared WebGL renderer)
   warps the STATIC backdrop (photo+gradient, registered by StudioScreen) through
   the same displacement maps into a canvas layered under each surface's tint.
   Live content behind glass gets frost blur only (not warped). Force-test the
   fallback in Chrome with `?glass=fb`. Shader verified pixel-exact vs the
   Chromium path's feDisplacementMap math.

## Done (2026-07 redesign + link import)
9. ✅ **Glass redesign 1:1** — new Figma pass (WAVstract 323-4): dark glass fill
   `rgba(40,40,42,0.2)`, inset glints blur 0.5→2 / white 50%→30%, ambient drop
   REMOVED from dark surfaces. Small blue play/add buttons keep the old bright
   fingerprint + drop via the new `bright` prop on `LiquidGlass`. Page bg
   `#111113`. Slider lane/tooltip on the dark token, tooltip drop removed.
10. ✅ **New backdrop** — `public/bg.jpg` (downscaled from the 100MB
   components/bg.png on E:), NO gradient overlay. glass-refraction spec updated.
11. ✅ **Paste link import (WAV-58, TikTok)** — `app/api/extract/route.ts`
   proxies tikwm (audio + cover parts, 60s resolve cache — tikwm rate-limits
   ~1/s), `PasteLinkBar` above the Extract button, `importFromLink` feeds the
   normal ingest pipeline (decode → cloud upload → cover). yt-dlp for
   YouTube/etc. still needs a real server — later phase.

## Done (2026-07-07: library pages + TikTok favorites import)
12. ✅ **Library pages** — filter nest is a page list (Figma 323-4): Extracted
   (folder: file extracts + paste links), Favorites (heart), TikTok (logo,
   `public/tiktok-icon.svg`). Selected = glass pill; unselected = bare icon at
   65%. Driven by `sounds.origin` ('local'|'tiktok'). Pages paginate 40 rows
   ("Show more"), favorited rows show an inline red heart, slider lane 25px,
   rate glide 2.0/s. Perf for 1400+ rows: row glass mounts only while lit,
   opaque fills skip the warp pipeline, prefetch capped (locals + 12 newest
   tiktok).
13. ✅ **TikTok favorites bulk import** — 1,190 of 1,469 favorites from the
   user's TikTok data export imported to the cloud library (276 dead sounds
   skipped; ~600MB of the 1GB free tier). Script: scratchpad import-favorites.mjs
   (tikwm music/info, resumable via import-state.json). Rows keep the original
   favorite date as created_at, covers stored as public storage objects
   (`cover-<id>`). ⚠️ deleting a tiktok row via the app removes the audio object
   but NOT its `cover-<id>` sibling (bulk-import rows only) — harmless orphans.

## Done (2026-07-09: studio 4)
14. ✅ **Three manipulators** (Figma 374:4/600/693) — segmented control
   (`AudioControls`, sliding accent pill via layoutId, crossfading sliders) over
   a generalized `ValueSlider` (13 detents, controlled): Volume 100–1000%
   (gain node; element sources clamp at 100%), Speed & Pitch 0.4–1.6x, Hertz
   440–880 (semitone detents, 440·2^(i/12)). Engine: rate = speed × hz/440,
   glide preserved; ALL THREE reset per track (player.resetManipulators).
   SpeedSlider deleted.
15. ✅ **Press latency fix** — provider actions read via soundsRef/activeIdRef
   (stable identities), AudioRow memoized with id-taking handlers, unhydrated
   presses select the row IMMEDIATELY (playback starts when bytes land).
16. ✅ **4 rows visible** — studio-4 rhythm (gap 6 / tighter slider gaps /
   extract py-14 / paste bar r34, caption line removed).
17. ✅ **Glass v2 (rdev/liquid-glass-react port)** — chromatic aberration
   (3-channel displacement split, `dispersion` default 2), backdrop
   `saturate(120%)` mirrored in the WebGL fallback shader (uSat), and a
   pointer-reactive specular ring driven by TWO global CSS vars
   (--lg-px/--lg-py, one rAF listener — zero React renders). Kept over rdev
   wholesale: our per-surface SDF maps, iOS WebGL fallback, opaque-fill skip,
   Figma fingerprint.
18. ✅ **Backdrop** — exposure-lowered wallpaper → public/bg.jpg (793×1600 q82).

## Done (2026-07-09b: frequency-only hertz)
19. ✅ **Hertz = true pitch shift** — Chris Wilson's "Jungle" granular shifter
   (BSD) ported into the buffer chain (source → PitchShifter → gain →
   analyser); dry/wet crossfade at 440 so neutral has zero grain artifacts.
   Range 367–528 (±3.2 st — the clean band), invisible magnets at
   396/417/432/440/444/528; playback rate untouched (Speed & Pitch owns it).
   VIDEO extracts now decode-first (extractAudio/sourceFromBlob try PCM on all
   containers, ≤100MB/≤15min; element playback is the fallback only) so hertz
   + >100% volume + real waveforms work on them too.
20. ✅ **Sliders** — hertz continuous + tickless + LOG scale (440 dead-centre,
   Figma 374:693); volume continuous + tickless; speed keeps its 13 detents.
   ValueSlider: min/max/anchor + optional detents + scale prop.
21. ✅ **Segment icons** — the design's reicon.dev assets exported from Figma
   → public/icons/ic-{volume,speed,hertz}.svg (lucide dropped there).

## Done (2026-07-11: BPM slider replaces Hertz)
22. ✅ **BPM slider** — hertz (granular shifter) removed entirely; the third
   manipulator is now a TEMPO control: `lib/bpm.ts` detects each track's BPM
   (offline 150Hz lowpass → descending-threshold peaks → interval histogram,
   70–180 fold, raw>200 excluded as picker artifacts, ×2 octave
   disambiguation, 0.055 confidence gate → null). Slider = detected base ±25%
   (log, base centred, magnet on base); engine rate = speed × bpm/baseBpm
   (pure rate = zero artifacts, works on element fallbacks too). Detection
   cached per sound id; no-beat tracks fall back to base 120. Headless test:
   scratchpad/test-bpm.ts (133/92/170/85 exact, blips+silence null).

## Done (2026-07-11b: smoothness + crash fixes)
23. ✅ **Infinite scroll** — IntersectionObserver sentinel (600px early) pages
   the next 40 rows in automatically; Show more button removed.
24. ✅ **iOS crash fixes** — deep TikTok scrolling was jetsamming the tab
   (every mounted row held a decoded ~720² cover ≈ 2MB): covers are now
   loading=lazy + decoding=async and rows use content-visibility:auto with
   contain-intrinsic-size 64px (offscreen rows unrendered). Volume-max crash:
   raw 10× gain clipped the output hard — a DynamicsCompressor limiter
   (‑3dB/12:1) now sits gain → limiter → analyser → destination.
25. ✅ **Instant glass** — displacement maps cached by geometry key (canvas +
   lazily-encoded dataURL, module Map, 80-entry backstop). Before: every
   hover re-ran the SDF loop + sync PNG encode + async feImage decode, so
   refraction appeared only after the hover fade ended.

## Done (2026-08-04: WAV-61 — background playback, memory budget, full library)
26. ✅ **Background playback for ALL sounds** — three-part fix: (a) buffer
   sources now `loop = true` (audio-thread looping; the old onended→play(0)
   JS restart froze under the lock screen, so short sounds died in seconds
   while long ones "worked"); (b) the iOS unlock wav had a ZERO-length data
   chunk — regenerated as 1s of real silence (blob URL), so the looping
   keep-alive element actually holds the audio session under lock;
   (c) `navigator.audioSession.type='playback'` (iOS 16.4+) + ctx.resume on
   visibilitychange. Media Session metadata/play/pause/position wired in
   use-studio — lock-screen controls show the active sound.
27. ✅ **Volume/bass on every sound** — Safari's decodeAudioData rejects some
   TikTok MP3s over their ID3v2 blocks (embedded cover art), dropping them to
   element playback where volume >100% + the bass shelf can't reach.
   `decodeSmart` retries a failed decode from the first MPEG frame sync
   (proper ID3v2 skip + bounded scan; ADTS too). Element fallbacks now
   console.warn so they're visible in remote inspector.
28. ✅ **Deep-scroll crash fixed (the "app refreshes" bug)** — two memory hogs:
   (a) hydrated PCM was UNBOUNDED (~10MB per 25s sound; old prefetch alone
   decoded all locals + 12 tiktok ≈ hundreds of MB, every press added more) —
   now PREFETCH_BUDGET=10 rows warm up front and an LRU (HYDRATED_CAP=14)
   evicts oldest sources (metadata kept; press re-hydrates; evicted rows
   consume prefetch budget so the prefetcher can't backfill-churn);
   (b) the grow-only 40-row paging is replaced by true WINDOWING — ~30
   mounted rows at any depth (74px fixed stride, exact spacer divs, rAF-
   throttled scroll handler), scrollbar spans the real library height.
29. ✅ **Full library loads** — PostgREST caps un-ranged selects at 1000 rows;
   the oldest ~224 of 1224 sounds never appeared. listSounds now pages via
   .range() until a short page.

## Done (2026-08-14: WAV-61 round 2 — scroll rework, WASM decode, solid bg)
30. ✅ **Deep-scroll reset, round 2** — the windowed table now uses ABSOLUTE
   rows in one constant-height container (react-window style) instead of
   flex-gap + resizing spacers (iOS momentum + mid-scroll child-height changes
   = known scroll jumps); rows' content-visibility removed (redundant once
   windowed, and CV:auto in momentum lists is another iOS jump source);
   scroller gets overscroll-y-contain; OVERSCAN 480→720. Scroll position +
   page persist in sessionStorage and restore on load — even a genuine tab
   teardown no longer dumps the user back at the top.
31. ✅ **Volume/bass, round 2 (the ~30%)** — decode chain is now native →
   ID3-strip retry → **mpg123 WASM** (independent decoder; immune to whatever
   CoreAudio rejects). Vendored as public/vendor/mpg123-decoder.min.js
   (UMD, wasm inlined, MIT) and script-tag-loaded on first decode failure —
   import("mpg123-decoder") breaks Turbopack's client-SSR pass via its
   @eshaz/web-worker Node shim, hence the vendoring; refresh the file from
   node_modules/mpg123-decoder/dist/ when bumping the dep. `?decode=mpg123`
   forces the WASM path (verified E2E on desktop). Failed decodes that still
   fall to element playback now report {sound, error, UA} to the new
   `decode_failures` table (permissive RLS like everything else) — next
   report is a SQL query, not a guess. Library sniff while diagnosing:
   ~93% ID3+MP3, ~7% M4A-with-audio/mpeg-mime, zero ADTS.
32. ✅ **Number pop retuned** — 500ms/70ms-stagger → 160ms/24ms, 6px rise,
   1px blur; while a slider thumb is HELD, PopText renders digits statically
   (`animate={!dragging}`) so the readout is legible mid-drag. First shipped
   as a time-between-changes heuristic (<140ms ⇒ skip) — real drags hitch
   past any threshold, the mode flapped, and the number FLICKERED; the
   explicit drag signal replaced it same-day.
33. ✅ **Solid backdrop** — #161618 everywhere (`--background`); the photo +
   registerGlassBackdrop are gone from StudioScreen. iOS glass keeps its
   native -webkit-backdrop-filter frost (warping a uniform color IS the
   color); the fallback renderer parks its rAF loop when nothing registers.

## Done (2026-12-29: performance, reliability + animation pass)

34. ✅ **Long-press menu — REAL root cause found & fixed.** The old `AudioActions`
    put its scrim + portalled panel inside an `AnimatePresence` whose direct child
    had no exit animation. After the first close the subtree never unmounted: an
    INVISIBLE full-screen scrim (`pointer-events-auto fixed inset-0 z-40`,
    opacity 0) stayed on top of the app and swallowed every later tap — rows
    stopped playing, long-presses stopped opening the menu, Paste/Extract
    stopped responding until reload ("intermittent"). Rewrote the menu as a
    self-managed mount lifecycle + Transitions.dev "Menu dropdown" CSS classes
    (no AnimatePresence); the panel/scrim now unmount 170ms after close. Also:
    rows capture the pointer on pointerdown (drift / scrim mounting under the
    finger can't cancel the hold), 12px move tolerance, pointerleave only
    cancels mouse pointers, the click that ends a long-press is swallowed (it
    used to also start playback), scrim clicks are ignored for 260ms after open,
    and the menu closes on scroll/resize. Pending rows are not playable.
35. ✅ **Library load slimmed** — `listSounds()` now selects metadata only (no
    `cover`/`peaks`); the list was 2.72 MB (data-URL covers ≈ 2.2 MB). Covers +
    peaks load lazily for the visible window in one batched `getSoundDetails()`
    (`requestDetails`, debounced 120ms; first 16 rows requested on load). Pages
    1+2 of the metadata list now fetch in parallel, and `id` is an ordering
    tiebreaker so paging can't skip/duplicate rows. New covers from file
    extracts (88×88 JPEG center-crop, was full-res PNG) and link imports upload
    to the `audio` bucket as `cover-<id>` and the row stores the public URL;
    delete removes the cover too.
36. ✅ **Extraction: one request, one resolve** — `/api/extract` now returns
    `multipart/form-data` with `meta` + `audio` + `cover` parts (cover fetched
    in PARALLEL with the audio server-side). Before: audio resolve, then a
    second request that re-resolved tikwm for the cover (cold lambdas lost the
    60s cache → rate-limited → 1.5s retry). Cold import: ~2.55s + 0.33s → ~2.45s
    total on the test link; `part=audio` (raw) and `part=cover` kept as fallbacks.
    Client: pending row appears at tap (0.04s), filled with title/cover/duration
    when the response lands (2.3s cold), no blocking on cover; 45s timeout.
37. ✅ **Import feedback** — imports prepend a pending row (Transitions.dev
    skeleton + spinner), switch to the Extracted page and scroll to the top (a
    row added above a scrolled-away viewport, or on a page it doesn't show on,
    looked like a failed import); errors now surface as a Transitions.dev toast
    instead of console-only (clipboard empty/unavailable, import errors, upload
    failures, library load failure).
38. ✅ **Playback speed & loading** — audio bytes are read-through cached (48 MB
    in-memory LRU + Cache Storage `wavstract-audio-v1`), so re-playing an evicted
    row / after reload doesn't re-download; `sourceFromBlob`/`extractAudio` no
    longer copy the whole ArrayBuffer before decode (re-read from blob/file on
    the retry path); prefetch now warms the rows ON SCREEN (top 6, 2 concurrent)
    instead of the top of the whole library; BPM detection is deferred to idle
    (was stealing the main thread in the same tick as play); rate glide is now
    exponential (~95% in ~135ms, was 2.0/s ≈ 600ms full sweep);
    AudioContext requests `latencyHint: "interactive"`; decode-failure reports
    are deduped once per sound per session (the 4 undecodable .mov files had
    produced ~350 duplicate rows); decodeFailure error text no longer "null".
39. ✅ **Slider / render isolation** — `StudioProvider` now exposes 3 contexts:
    library/playback (`useStudio`), manipulators (`useStudioControls`), toasts
    (`useStudioToast`). Dragging a slider re-renders only AudioControls; the 1 Hz
    position state is gone from context (Timeline derives the elapsed second
    from `positionMV` itself). AudioList is memoized + every row handler is
    stable (`useCallback`), so hydrating one row doesn't re-render the window.
    Measured 60 fps during a continuous slider drag.
40. ✅ **Wake lock** — held for as long as the page is VISIBLE (was only while
    playing), re-acquired on visibilitychange + pointerdown after OS release.
41. ✅ **Animations — Transitions.dev only** (`app/transitions.css`, tokens +
    classes from the library; existing retuned recipes kept):
    • numbers: PopText (number pop-in) wired into the slider readout, static
      mid-drag; NumberSubtle (number-subtle-change) for the elapsed readout
    • favouriting: LikeHeart (like-button — fill + pop + 8-dot burst, seeded per
      burst) on favorite rows; bursts only for the just-favorited row
    • dropdown: AudioActions = menu-dropdown (origin-aware scale 0.97→1 +
      opacity, 250/150ms, data-origin follows the flip) + scrim fade on same clock
    • table switching: tabs-sliding pill in FilterNest + page-side-by-side enter
      (8px slide + 3px blur + fade, direction-aware) on the table wrapper
    • segmented controls: tabs-sliding pill + icon-swap in AudioControls and
      ExtractActions; FilterNest icons too
    • playback: play/pause = icon-swap (MorphPlayPause rewritten, no motion/react)
    • pending rows: skeleton-reveal (pulse → cross-blur reveal) + spinner;
      ExtractActions paste shows a spinner while importing
    • micro-interactions: button-press-and-hover retuned onto `.btn-surface`
      (press 0.97/0.95 icon in 80ms, release 150ms; hover in 120/out 200); focus
      ring for keyboard; toast open/close; reduced-motion guards throughout
42. ✅ **Play button bug** — the timeline play button always showed ▶ even while
    playing; it now shows the pause glyph (aria-label toggles too).
43. ✅ **A11y** — sliders are role=slider with aria values + arrow/Home/End keys;
    FilterNest/AudioControls roles; covers `draggable=false`.

44. ✅ **Number pop-in — real recipe + adaptive speed.** `PopText` now implements
    the transitions.dev "Number pop-in" drum for real (old glyph leaves upward
    in a slot, new glyph rises from below, pulls back and springs past 1.0,
    blur resolves, last two characters stagger 1×/2×) and plays on EVERY change
    and on first appearance — including live slider drags (it used to render
    statically while the thumb was held, so the pop was never seen). Timing
    scales with the gap since the previous change: ≥480ms full recipe (600ms),
    130–480ms interpolated (shorter travel, less blur, less stagger), <130ms a
    120ms micro-rise "tick" with no blur and no fade-from-zero so digits stay
    legible while scrubbing. A snapshot ref keeps the transition DOM stable
    across re-renders of an unchanged value. The elapsed-time readout now uses
    PopText too (NumberSubtle deleted); both readouts use tabular-nums.
45. ✅ **Action-menu dropdown — real menu-dropdown.** The panel was mounting as
    `.is-closing` (scale 0.99) so the open was effectively a fade. Now the
    resting state is plain `.t-dropdown` (scale 0.92 → 1, origin-aware at the
    row corner, 250ms open / 150ms close on cubic-bezier(.22,1,.36,1)) with a
    proper `is-closing` state; the last row rect is kept so the 150ms
    scale-down + fade actually plays before unmount (it used to vanish the
    instant `anchor` went null). Pre-scale widened 0.97 → 0.92 because 3% on a
    127px panel is ~4px.
46. ✅ **App icon / branding** — the W mark (provided SVG + 2000px image):
    `app/icon.svg` (vector tab icon, #111113 tile), `app/icon.png` (512),
    `app/apple-icon.png` (180, iOS home screen), regenerated `app/favicon.ico`,
    `app/manifest.ts` (standalone, 192/512 + maskable), `themeColor` #111113,
    `applicationName` + `appleWebApp` title/status bar in layout metadata.
47. ✅ **Timeline playhead removed** (Figma edit) — the 2px accent bar over the
    waveform is gone; the accent progress clip is the only position marker.

## TODO (next phases)
3. **Persistence** — port IndexedDB from `../wavstract-vite-archive/src/lib/audioStorage.js`
   (re-add the `sync`/`file`/local-store branches to `use-studio.tsx`).
4b. **Auth** — port `use-auth.tsx` from the Expo app + per-user RLS.
5. **yt-dlp link extraction** — port `../wavstract-vite-archive/server.js` (TikTok
   tikwm fallback). ⚠️ No yt-dlp on Vercel serverless — needs Railway/Render.
6. **Reactive gradient backdrop** (replaces the placeholder photo), Save WAV,
   Library/Settings tabs, Filter logic.
7. **Deploy** — Vercel for the frontend (zero-config). Create GitHub repo + connect.
