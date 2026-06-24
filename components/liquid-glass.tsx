"use client";

/**
 * LiquidGlass — the ONE foundational surface.
 *
 * Every glass thing in the app (icon buttons, the timeline card, list rows,
 * tab bar, the speed tooltip) is THIS primitive. Only `radius` and size change
 * between uses — never re-style the surface per component.
 *
 * The Figma export only carries the fill + the 4 box-shadows (the "fingerprint").
 * It does NOT carry the two things that make glass read as glass:
 *
 *   • Frost      — backdrop-filter: blur(2px)
 *   • Refraction — a rim warp built from a canvas displacement map fed through an
 *                  SVG <feDisplacementMap>, layered into the same backdrop-filter.
 *
 * So we compose them here. The refraction is Chromium-only (it relies on an SVG
 * filter inside backdrop-filter); Safari/Firefox gracefully fall back to frost +
 * shadows, which still reads as glass, just without the rim warp.
 */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

export type LiquidGlassProps = Omit<ComponentPropsWithoutRef<"div">, "children"> & {
  children?: ReactNode;
  /** Render as a different element (e.g. `"button"`). Default `"div"`. */
  as?: ElementType;
  /** Corner radius in px. Canonical Figma values: 50 / 34 / 20. Default 34. */
  radius?: number;
  /** Frost — backdrop blur in px. Default 2 (the fingerprint value). */
  blur?: number;
  /** Refraction scale. Max rim warp ≈ strength / 2 px. Default 70 (~35px). */
  strength?: number;
  /** Where the rim warp begins: 0 = centre, 1 = edge. Default 0.62. */
  edgeStart?: number;
  /** Ramp curvature for the rim warp. Default 2. */
  power?: number;
  /** Refraction direction: +1 bends the backdrop outward (lens-edge look), -1 inward. */
  sign?: 1 | -1;
};

const clamp8 = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n | 0);

// Chromium is the only engine that honours an SVG filter inside backdrop-filter.
// Read via useSyncExternalStore so SSR + hydration render frost-only (no mismatch),
// then the warp upgrades in where it's supported.
const subscribeSupport = () => () => {};
const getSupport = () =>
  /Chrome|Chromium|Edg|OPR/.test(navigator.userAgent) && !/OPiOS|FxiOS|CriOS/.test(navigator.userAgent);
const getSupportServer = () => false;

/**
 * Render a radial displacement map for a rounded rectangle to a data URL.
 *
 * R/G channels encode the X/Y displacement (128 = neutral). The displacement is
 * zero through the clear centre, then ramps up across the outer rim along the
 * rounded-rect's surface normal — which is exactly the band that should refract.
 */
function buildDisplacementMap(
  w: number,
  h: number,
  radius: number,
  edgeStart: number,
  power: number,
  sign: number,
): string {
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
  // Cap the map resolution so large panels don't stall the main thread; the
  // channel encodings are resolution-independent, so this only softens the rim.
  const scale = Math.min(dpr, 1600 / Math.max(w, h)) || 1;
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const image = ctx.createImageData(cw, ch);
  const data = image.data;

  const hw = cw / 2;
  const hh = ch / 2;
  const r = Math.max(0, Math.min(radius * scale, Math.min(hw, hh)));
  const inradius = Math.min(hw, hh);

  // Signed distance to a rounded rectangle: negative inside, 0 on the rim.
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

      // Rim proximity: 0 in the clear centre → 1 at the rim.
      const t = d >= 0 ? 1 : 1 - Math.min(-d / inradius, 1);

      let rChan = 128;
      let gChan = 128;
      if (t > edgeStart) {
        const f = Math.pow((t - edgeStart) / (1 - edgeStart), power);
        // Outward unit normal via central differences of the SDF.
        let nx = sd(px + 1, py) - sd(px - 1, py);
        let ny = sd(px, py + 1) - sd(px, py - 1);
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl;
        ny /= nl;
        rChan = clamp8((0.5 + 0.5 * sign * nx * f) * 255);
        gChan = clamp8((0.5 + 0.5 * sign * ny * f) * 255);
      }

      const i = (y * cw + x) * 4;
      data[i] = rChan;
      data[i + 1] = gChan;
      data[i + 2] = 128; // unused — no dispersion
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function LiquidGlass({
  children,
  className,
  style,
  as,
  radius = 34,
  blur = 2,
  strength = 70,
  edgeStart = 0.62,
  power = 2,
  sign = 1,
  ...rest
}: LiquidGlassProps) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- polymorphic surface
  const Comp = (as ?? "div") as any;

  const rawId = useId();
  const filterId = `lg-${rawId.replace(/:/g, "")}`;

  const elRef = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const supported = useSyncExternalStore(subscribeSupport, getSupport, getSupportServer);

  // Track the rendered box so the map + filter region match it exactly.
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      if (w > 0 && h > 0) {
        setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Derive the displacement map from the measured box + refraction params.
  const mapUrl = useMemo(
    () =>
      supported && size
        ? buildDisplacementMap(size.w, size.h, radius, edgeStart, power, sign) || null
        : null,
    [supported, size, radius, edgeStart, power, sign],
  );

  const warpActive = supported && !!mapUrl && !!size;

  const glassStyle: CSSProperties = {
    borderRadius: radius,
    background: "var(--glass-fill)",
    boxShadow: "var(--glass-shadow)",
    // Frost always; the rim warp (url) only where it's supported.
    backdropFilter: warpActive ? `blur(${blur}px) url(#${filterId})` : `blur(${blur}px)`,
    WebkitBackdropFilter: `blur(${blur}px)`,
    ...style,
  };

  return (
    <>
      <Comp ref={elRef} className={cn("relative", className)} style={glassStyle} {...rest}>
        {children}
      </Comp>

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
            <feGaussianBlur in="map" stdDeviation="0.4" result="smap" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="smap"
              scale={strength}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </svg>
      )}
    </>
  );
}
