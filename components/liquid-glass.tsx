"use client";

/**
 * LiquidGlass — the ONE foundational surface.
 *
 * Every glass thing in the app (icon buttons, the timeline card, list rows,
 * the value tooltip) is THIS primitive. Only `radius`/size change between uses.
 *
 * ┌─ Figma source ──────────────────────────────────────────────────────────┐
 * │ Design system file : rjizQjmzOnyYXm6VnEkxuR ("my design system")          │
 * │ Component           : "default icon buton"                                │
 * │ States              : idle 59:70 · hover 59:82                            │
 * │ To resync: paste a node link from this file and the fingerprint below     │
 * │ (glassShadow + fill/fillHover) is regenerated from get_design_context.    │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * It composes three things the Figma fingerprint alone doesn't carry:
 *   • Frost      — backdrop-filter: blur(frost px)
 *   • Refraction — a rim warp built from a canvas displacement map fed through an
 *                  SVG <feDisplacementMap>, layered into the same backdrop-filter
 *                  (Chromium-only). On Safari/Firefox — i.e. EVERY iOS browser —
 *                  the same map drives a WebGL fallback (glass-refraction.ts)
 *                  that warps the screen's static backdrop into a canvas layered
 *                  under the tint. Live content behind the surface isn't warped
 *                  there (it still gets the frost blur); the wallpaper is.
 *                  Append ?glass=fb to any URL to force the fallback in Chrome.
 *   • Light      — two white inner-shadow corner glints sitting on one diagonal
 *                  that flip to the other diagonal on hover, for a true Apple
 *                  "lit glass" feel (matches the Figma fingerprint exactly).
 *   • Dispersion — chromatic aberration at the rim (ported from
 *                  rdev/liquid-glass-react): R/G/B are displaced at slightly
 *                  different scales and screen-blended back together. Our SDF
 *                  map is neutral in the centre, so the split only shows at
 *                  the edges — no edge mask needed.
 *   • Saturation — backdrop saturate() in the same chain (rdev technique),
 *                  mirrored in the iOS WebGL fallback shader.
 *   • Specular   — a 1.5px ring shine that tracks the pointer IN REAL TIME via
 *                  two global CSS vars (--lg-px/--lg-py, rAF-throttled): zero
 *                  React renders, every surface reacts at once (rdev's border
 *                  layers, made O(1)).
 *
 * Parameters (WAV-57) mirror the design's liquid-glass controls:
 *   refraction (80) · depth (20) · dispersion (2) · splay (0) · frost (4) ·
 *   saturation (120)
 *
 * Interactive surfaces (buttons) animate on hover/press WITHOUT any size change:
 *   - fill         : `fill` → `fillHover`   (default black-20% → white-10%)
 *   - corner glints: the two white inner-shadow highlights flip diagonal — the
 *                    resting "\" (top-left + bottom-right) sweeps to "/" (top-
 *                    right + bottom-left). This IS the Figma "default icon buton"
 *                    component (idle 59:70 / hover 59:82); see glassShadow().
 *
 * The crop bug (WAV-57) is fixed permanently by sizing the displacement map +
 * filter region to the element's BORDER box, not its content box — padded
 * surfaces (timeline, Filter pill) used to leave an un-frosted band.
 */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { motion, type HTMLMotionProps } from "motion/react";

import { cn } from "@/lib/utils";
import { registerGlassSurface } from "@/components/glass-refraction";

export const GLASS_ACCENT = "#3597E2";
export const GLASS_ACCENT_HOVER = "#5CADE8";
export const GLASS_DANGER = "#FF4343";
export const GLASS_DANGER_HOVER = "#FF6A6A";

export type LiquidGlassProps = Omit<HTMLMotionProps<"div">, "children"> & {
  children?: ReactNode;
  /** Corner radius in px. Canonical Figma values: 50 / 34 / 20. Default 34. */
  radius?: number;
  /** Frost — backdrop blur in px. Default 4. */
  frost?: number;
  /** Refraction scale — how hard the rim warps the backdrop. Default 80. */
  refraction?: number;
  /** Glass thickness — widens the refractive rim band + the bevel. Default 20. */
  depth?: number;
  /** Chromatic aberration at the rim (RGB split), rdev-style. Default 2. */
  dispersion?: number;
  /** Backdrop saturate() percentage (rdev technique). Default 120. */
  saturation?: number;
  /** How softly the warp spreads. Default 0 (tight). */
  splay?: number;
  /** Surface fill (concrete color so it can animate). Default black 20%. */
  fill?: string;
  /** Surface fill while hovered/pressed. Default white 10%. */
  fillHover?: string;
  /** Track hover/press and animate the light + fill. Buttons set this. */
  interactive?: boolean;
  /** Bright fingerprint (glint blur 0.5, white 50%, ambient drop) — the small
   *  blue accent buttons keep this; everything else uses the soft default. */
  bright?: boolean;
};

const clamp8 = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n | 0);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// Global pointer tracker for the specular ring shine (rdev's mouse-reactive
// border, made O(1)): ONE rAF-throttled listener writes two CSS vars on the
// root element; every surface's gradient reads them via calc(). No React
// renders, no per-surface listeners — 40+ mounted surfaces react in realtime.
let specularInstalled = false;
function installSpecularTracker() {
  if (specularInstalled || typeof window === "undefined") return;
  specularInstalled = true;
  let raf: number | null = null;
  let px = 0;
  let py = 0;
  const write = () => {
    raf = null;
    const nx = (px / window.innerWidth) * 2 - 1; // -1 .. 1 across the screen
    const ny = (py / window.innerHeight) * 2 - 1;
    document.documentElement.style.setProperty("--lg-px", nx.toFixed(3));
    document.documentElement.style.setProperty("--lg-py", ny.toFixed(3));
  };
  window.addEventListener(
    "pointermove",
    (e) => {
      px = e.clientX;
      py = e.clientY;
      if (raf == null) raf = requestAnimationFrame(write);
    },
    { passive: true },
  );
}

// The ring shine itself: a 1.5px border band (xor mask) whose gradient angle
// and stops follow the pointer vars. Screen-blended so it only ever adds light.
const SPECULAR_STYLE: CSSProperties = {
  padding: "1.5px",
  WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
  maskComposite: "exclude",
  mixBlendMode: "screen",
  opacity: 0.35,
  background: `linear-gradient(
    calc(135deg + (var(--lg-px, 0) * 40deg)),
    rgba(255,255,255,0) 0%,
    rgba(255,255,255,0.10) calc(33% + (var(--lg-py, 0) * 12%)),
    rgba(255,255,255,0.28) calc(66% + (var(--lg-py, 0) * 15%)),
    rgba(255,255,255,0) 100%
  )`,
};

// Chromium is the only engine that honours an SVG filter inside backdrop-filter.
// `?glass=fb` forces the WebGL fallback path for side-by-side testing in Chrome.
const subscribeSupport = () => () => {};
const getSupport = () =>
  !window.location.search.includes("glass=fb") &&
  /Chrome|Chromium|Edg|OPR/.test(navigator.userAgent) &&
  !/OPiOS|FxiOS|CriOS/.test(navigator.userAgent);
const getSupportServer = () => false;

/**
 * The Figma glass fingerprint: rim glow + TWO white corner glints sitting on
 * one diagonal — resting lights the "\" diagonal (top-left + bottom-right); on
 * hover the pair flips to the "/" diagonal (top-right + bottom-left).
 *
 * 2026-07 redesign: TWO variants live on the studio screen —
 *   • soft (default) — the modernized dark glass: glint blur 2, white 30%,
 *     NO ambient drop. Matches `--glass-inset` in globals.css.
 *   • bright — the small blue accent buttons (play 324:683, add 324:1046):
 *     the original glint blur 0.5, white 50%, WITH the ambient drop.
 *
 * Both states of a variant emit the same layers in the same order, differing
 * only in the corner x-offsets, so motion interpolates the box-shadow smoothly —
 * each glint slides ±`o` across its edge instead of hard-swapping.
 */
function glassShadow(hover: boolean, depth: number, bright = false): string {
  const o = +(depth * 0.1).toFixed(2); // depth 20 → 2px: the Figma corner offset & spread
  const alpha = bright ? 0.5 : 0.3;
  const blur = bright ? 0.5 : 2;
  const c = `${blur}px -${o}px rgba(255,255,255,${alpha})`;
  const corners = hover
    ? [`inset -${o}px ${o}px ${c}`, `inset ${o}px -${o}px ${c}`] // top-right + bottom-left
    : [`inset ${o}px ${o}px ${c}`, `inset -${o}px -${o}px ${c}`]; // top-left + bottom-right
  const layers = [
    `inset 0px 0px 2px 0.5px rgba(255,255,255,${alpha})`, // rim glow (Figma)
    ...corners,
  ];
  if (bright) layers.unshift("0px 2px 4px 0.5px rgba(0,0,0,0.1)"); // ambient drop
  return layers.join(", ");
}

/**
 * Render a radial displacement map for a rounded rectangle to a canvas.
 * R/G channels encode X/Y displacement (128 = neutral): zero through the clear
 * centre, then ramping up across the outer rim along the surface normal.
 * The Chromium path feeds it to <feImage> as a data URL; the WebGL fallback
 * uploads the canvas itself as a texture.
 */
function buildDisplacementCanvas(
  w: number,
  h: number,
  radius: number,
  edgeStart: number,
  power: number,
): HTMLCanvasElement | null {
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
  const scale = Math.min(dpr, 1600 / Math.max(w, h)) || 1;
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const image = ctx.createImageData(cw, ch);
  const data = image.data;

  const hw = cw / 2;
  const hh = ch / 2;
  const r = Math.max(0, Math.min(radius * scale, Math.min(hw, hh)));
  const inradius = Math.min(hw, hh);

  const sd = (px: number, py: number) => {
    const qx = Math.abs(px) - (hw - r);
    const qy = Math.abs(py) - (hh - r);
    const ax = qx > 0 ? qx : 0;
    const ay = qy > 0 ? qy : 0;
    return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - r;
  };

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = x - hw + 0.5;
      const py = y - hh + 0.5;
      const d = sd(px, py);
      const t = d >= 0 ? 1 : 1 - Math.min(-d / inradius, 1);

      let rChan = 128;
      let gChan = 128;
      if (t > edgeStart) {
        const f = Math.pow((t - edgeStart) / (1 - edgeStart), power);
        let nx = sd(px + 1, py) - sd(px - 1, py);
        let ny = sd(px, py + 1) - sd(px, py - 1);
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl;
        ny /= nl;
        rChan = clamp8((0.5 + 0.5 * nx * f) * 255);
        gChan = clamp8((0.5 + 0.5 * ny * f) * 255);
      }

      const i = (y * cw + x) * 4;
      data[i] = rChan;
      data[i + 1] = gChan;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

// Displacement maps cached by geometry. Identical surfaces (all 40 list rows,
// all 44px buttons) share ONE map — before this, every hover re-ran the SDF
// pixel loop AND a synchronous PNG encode, and the SVG filter then decoded
// that PNG async, so the refraction popped in only after the hover fade had
// finished. Now the first surface of a given size pays once; the rest are
// instant. `url` is encoded lazily (only the Chromium path needs it).
type MapEntry = { canvas: HTMLCanvasElement; url: string | null };
const mapCache = new Map<string, MapEntry>();

function getDisplacementMap(
  w: number,
  h: number,
  radius: number,
  edgeStart: number,
  power: number,
): MapEntry | null {
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
  const key = `${w}x${h}:${radius}:${edgeStart}:${power}:${dpr}`;
  let entry = mapCache.get(key);
  if (!entry) {
    const canvas = buildDisplacementCanvas(w, h, radius, edgeStart, power);
    if (!canvas) return null;
    if (mapCache.size > 80) mapCache.clear(); // resize churn backstop
    entry = { canvas, url: null };
    mapCache.set(key, entry);
  }
  return entry;
}

export function LiquidGlass({
  children,
  className,
  style,
  radius = 34,
  frost = 4,
  refraction = 80,
  depth = 20,
  dispersion = 2, // rdev default aberration
  saturation = 120,
  splay = 0,
  fill = "rgba(40,40,42,0.2)",
  fillHover = "rgba(255,255,255,0.1)",
  interactive = false,
  bright = false,
  ...rest
}: LiquidGlassProps) {
  const rawId = useId();
  const filterId = `lg-${rawId.replace(/:/g, "")}`;

  const elRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const supported = useSyncExternalStore(subscribeSupport, getSupport, getSupportServer);

  useEffect(() => {
    installSpecularTracker();
  }, []);

  // Track the BORDER box (WAV-57): the displacement map + SVG filter region must
  // cover the whole painted surface including padding, or padded glass (timeline,
  // Filter pill) leaves an un-frosted band where the backdrop shows through sharp.
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      const bb = e?.borderBoxSize?.[0];
      const w = Math.round(bb ? bb.inlineSize : (e?.contentRect.width ?? 0));
      const h = Math.round(bb ? bb.blockSize : (e?.contentRect.height ?? 0));
      if (w > 0 && h > 0) {
        setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el, { box: "border-box" });
    return () => ro.disconnect();
  }, []);

  // depth widens the rim band; splay softens the ramp.
  const edgeStart = clamp(0.9 - depth * 0.01, 0.35, 0.9);
  const power = clamp(2 - splay * 0.02, 1, 3);

  // An OPAQUE fill completely covers the backdrop, so frost + refraction would
  // be invisible work — and after the TikTok import there are 40+ accent
  // buttons per page. Opaque surfaces skip the whole warp pipeline (Chromium
  // filter AND the iOS WebGL fallback); the box-shadow fingerprint stays.
  const opaqueFill = useMemo(() => {
    const f = fill.trim();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(f)) return true;
    const m = f.match(/^rgba?\(([^)]+)\)$/i);
    if (m) {
      const parts = m[1].split(/[,/]/).map((s) => s.trim()).filter(Boolean);
      return parts.length < 4 || parseFloat(parts[3]) >= 1;
    }
    return false;
  }, [fill]);

  const mapEntry = useMemo(
    () =>
      size && !opaqueFill
        ? getDisplacementMap(size.w, size.h, radius, edgeStart, power)
        : null,
    [size, opaqueFill, radius, edgeStart, power],
  );
  const mapCanvas = mapEntry?.canvas ?? null;
  const mapUrl = useMemo(() => {
    if (!supported || !mapEntry) return null;
    if (!mapEntry.url) mapEntry.url = mapEntry.canvas.toDataURL(); // encode once ever
    return mapEntry.url;
  }, [supported, mapEntry]);

  const warpActive = supported && !!mapUrl && !!size;
  // No SVG-in-backdrop-filter (iOS / Firefox) → warp the static backdrop via
  // the shared WebGL renderer into fallbackCanvasRef instead.
  const fallbackActive = !supported && !!mapCanvas && !!size;
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!fallbackActive || !mapCanvas) return;
    const el = elRef.current;
    const canvas = fallbackCanvasRef.current;
    if (!el || !canvas) return;
    return registerGlassSurface({
      el,
      canvas,
      map: mapCanvas,
      refraction,
      frost,
      saturation: saturation / 100,
    });
  }, [fallbackActive, mapCanvas, refraction, frost, saturation]);

  const lit = interactive && (hovered || pressed);

  const baseStyle: CSSProperties = {
    borderRadius: radius,
    backdropFilter: opaqueFill
      ? undefined
      : warpActive
        ? `blur(${frost}px) saturate(${saturation}%) url(#${filterId})`
        : `blur(${frost}px) saturate(${saturation}%)`,
    WebkitBackdropFilter: opaqueFill
      ? undefined
      : `blur(${frost}px) saturate(${saturation}%)`,
    backgroundColor: fill,
    // In fallback mode the whole fingerprint moves to an overlay: the warp
    // canvas (z -1) would otherwise paint OVER the root's own inset glints.
    boxShadow: fallbackActive ? undefined : glassShadow(false, depth, bright),
    ...(style as CSSProperties | undefined),
  };

  const handlers = interactive
    ? {
        onPointerEnter: () => setHovered(true),
        onPointerLeave: () => {
          setHovered(false);
          setPressed(false);
        },
        onPointerDown: () => setPressed(true),
        onPointerUp: () => setPressed(false),
        onPointerCancel: () => setPressed(false),
      }
    : {};

  return (
    <>
      <motion.div
        {...rest}
        ref={elRef}
        className={cn("relative", className)}
        style={baseStyle}
        initial={false}
        animate={{
          backgroundColor: lit ? fillHover : fill,
          ...(fallbackActive ? {} : { boxShadow: glassShadow(lit, depth, bright) }),
        }}
        transition={{ type: "spring", duration: 0.45, bounce: 0 }}
        {...handlers}
      >
        {fallbackActive && (
          <>
            {/* warped-backdrop patch, clipped to the glass shape. The root's
                backdrop-filter forces a stacking context, so z -1 keeps these
                under the content but over the root's (hidden) background. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
              style={{ zIndex: -1 }}
            >
              <canvas ref={fallbackCanvasRef} className="absolute inset-0 h-full w-full" />
            </div>
            {/* the animated fill tint — background:inherit tracks the root's
                motion-driven backgroundColor live, sitting above the canvas */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-[inherit]"
              style={{ zIndex: -1, background: "inherit" }}
            />
            {/* the Figma light fingerprint (drop + rim glow + corner glints),
                re-homed here so the canvas can't paint over the inset layers */}
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-[inherit]"
              style={{ zIndex: -1 }}
              initial={false}
              animate={{ boxShadow: glassShadow(lit, depth, bright) }}
              transition={{ type: "spring", duration: 0.45, bounce: 0 }}
            />
          </>
        )}
        {children}

        {/* pointer-reactive specular ring (rdev border layer, CSS-var driven) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={SPECULAR_STYLE}
        />
      </motion.div>

      {warpActive && size && (
        <svg
          aria-hidden
          width="0"
          height="0"
          style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
        >
          <filter
            id={filterId}
            filterUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={size.w}
            height={size.h}
            colorInterpolationFilters="sRGB"
          >
            <feImage
              href={mapUrl ?? undefined}
              x="0"
              y="0"
              width={size.w}
              height={size.h}
              preserveAspectRatio="none"
              result="map"
            />
            <feGaussianBlur in="map" stdDeviation={0.4 + splay * 0.08} result="smap" />
            {dispersion > 0 ? (
              // Chromatic aberration (rdev/liquid-glass-react): each channel is
              // displaced at a slightly different scale and the three are
              // screen-blended back together. The map is neutral (0-shift) in
              // the centre, so the channels only diverge at the rim.
              <>
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="smap"
                  scale={refraction}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="dispR"
                />
                <feColorMatrix
                  in="dispR"
                  type="matrix"
                  values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="chR"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="smap"
                  scale={refraction * (1 - dispersion * 0.05)}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="dispG"
                />
                <feColorMatrix
                  in="dispG"
                  type="matrix"
                  values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="chG"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="smap"
                  scale={refraction * (1 - dispersion * 0.1)}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="dispB"
                />
                <feColorMatrix
                  in="dispB"
                  type="matrix"
                  values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                  result="chB"
                />
                <feBlend in="chG" in2="chB" mode="screen" result="chGB" />
                <feBlend in="chR" in2="chGB" mode="screen" />
              </>
            ) : (
              <feDisplacementMap
                in="SourceGraphic"
                in2="smap"
                scale={refraction}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            )}
          </filter>
        </svg>
      )}
    </>
  );
}
