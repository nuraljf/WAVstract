"use client";

// The value slider, 1:1 from Figma 295:1284 ("slider", 362x25) — the 2026-09
// design's slider is NOT the old one:
//   • lane   : 362x25, radius 34, fill surfaces/primary-2 (#161618) + the one
//              inset rim 0 0 2px .5px rgba(210,212,218,.2)
//   • track  : 25x25 circle (295:1295) — the accent ring — with the 20x20 white
//              thumb ellipsed inside at 2.5,2.5 (295:1300)
//   • NO progress fill, NO tick dots, NO value tooltip (none of those nodes
//     exist in the new design; they were old-design additions and are erased)
//
// Centring: the 25px ring is concentric with the lane's end caps, so the centre
// travels from CAP (12.5) to W-CAP. At min/max the ring is exactly flush with
// the lane's rounded end — that is the "thumb not centred" bug: the old build
// inset it by an extra 1px and clipped the ring with overflow-hidden.
//
// Motion: Transitions.dev "Number pop-in" for the readout (retuned tokens in
// PopText) — triggered on discrete value changes, switched OFF while the thumb
// is held (the digits stay put under the finger; a pop per pointermove would
// flicker). The ring itself follows the pointer exactly.

import { useCallback, useEffect, useRef, useState } from "react";
import { PopText } from "./PopText";

const LANE_H = 25; // 295:1284 height
const RING = 25; // 295:1295 track circle
const THUMB = 20; // 295:1300 ellipse
const THUMB_INSET = (RING - THUMB) / 2; // 2.5
const CAP = RING / 2; // 12.5 — centre at the extremes sits on the lane's cap

// how close (as a fraction of the lane) a drag must get before a magnet grabs
const MAGNET_RANGE = 0.02;

export type ValueSliderProps = {
  min: number;
  max: number;
  /** Kept for API compatibility with the studio provider; the new design has no
   *  anchor capsule, so it no longer affects rendering. */
  anchor?: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  /** Invisible snap values (speed & pitch's 13 detents). No visual ticks. */
  detents?: number[];
  /** Invisible MAGNETS for continuous sliders (the BPM base). */
  magnets?: number[];
  /** "log": equal ratios take equal space (the BPM range is base ±25%). */
  scale?: "linear" | "log";
};

export function ValueSlider({
  min,
  max,
  anchor,
  value,
  format,
  onChange,
  detents,
  magnets,
  scale = "linear",
}: ValueSliderProps) {
  const laneRef = useRef<HTMLDivElement | null>(null);
  const [laneW, setLaneW] = useState(0);
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = laneRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setLaneW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const frac = useCallback(
    (v: number) =>
      scale === "log" ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min),
    [min, max, scale],
  );
  const valueFromFrac = useCallback(
    (f: number) => (scale === "log" ? min * Math.pow(max / min, f) : min + f * (max - min)),
    [min, max, scale],
  );

  // ring-centre x, flush with the lane caps at both extremes
  const centerFor = useCallback(
    (v: number) => {
      const usable = Math.max(laneW - 2 * CAP, 1);
      return frac(v) * usable + CAP;
    },
    [laneW, frac],
  );

  const setFromX = useCallback(
    (clientX: number) => {
      const el = laneRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const usable = Math.max(r.width - 2 * CAP, 1);
      let x = clientX - r.left - CAP;
      if (x < 0) x = 0;
      if (x > usable) x = usable;
      const f = x / usable;
      let next: number;
      if (detents && detents.length > 0) {
        next = detents[0];
        for (const d of detents) {
          if (Math.abs(frac(d) - f) < Math.abs(frac(next) - f)) next = d;
        }
      } else {
        next = valueFromFrac(f);
        if (magnets) {
          for (const m of magnets) {
            if (Math.abs(frac(m) - f) < MAGNET_RANGE) {
              next = m;
              break;
            }
          }
        }
      }
      if (Math.abs(next - value) > 1e-9) onChange(next);
    },
    [detents, magnets, frac, valueFromFrac, value, onChange],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true;
    setDragging(true);
    try {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* inactive pointer id (synthetic events) — capture is best-effort */
    }
    setFromX(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (draggingRef.current) setFromX(e.clientX);
  };
  const endDrag = () => {
    draggingRef.current = false;
    setDragging(false);
  };

  // Keyboard: arrow keys step through the detents (or 2% of the lane).
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    let next = value;
    if (e.key === "Home") next = min;
    else if (e.key === "End") next = max;
    else if (detents && detents.length > 0) {
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const idx = detents.findIndex((d) => d >= value - 1e-6);
      const cur = idx === -1 ? detents.length - 1 : idx;
      const near = Math.abs(detents[cur] - value) < Math.abs((detents[Math.max(0, cur - 1)] ?? detents[cur]) - value) ? cur : Math.max(0, cur - 1);
      next = detents[Math.min(detents.length - 1, Math.max(0, near + dir))];
    } else {
      const step = (max - min) * 0.02;
      next = Math.min(max, Math.max(min, value + (e.key === "ArrowRight" ? step : -step)));
    }
    if (Math.abs(next - value) > 1e-9) onChange(next);
  };

  const center = laneW > 0 ? centerFor(value) : 0;
  // The track follows the thumb from the anchor (the BPM base / the volume
  // floor) to wherever the thumb is — the anchored capsule the old slider had.
  // At the anchor it collapses to the 25px ring, which is the state 295:1284
  // depicts.
  const anchorCenter = laneW > 0 ? centerFor(anchor ?? value) : 0;
  const fillLeft = Math.min(anchorCenter, center) - RING / 2;
  const fillWidth = Math.abs(center - anchorCenter) + RING;

  return (
    <div className="flex w-full flex-col items-center gap-[10px]">
      {/* readout — 295:1363 "120 BPM": 20px/26 SemiBold, text/primary.
          Digits pop in (Transitions.dev number pop-in) when the value changes
          discretely; while the thumb is HELD the digits render statically. */}
      <div className="text-[20px] leading-[26px] font-semibold whitespace-nowrap text-white">
        <PopText animate={!dragging} className="text-[20px] leading-[26px] font-semibold text-white">
          {format(value)}
        </PopText>
      </div>

      {/* lane + anchored track + ring thumb */}
      <div
        ref={laneRef}
        role="slider"
        tabIndex={0}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        aria-label="Value"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative w-full touch-none select-none rounded-[34px]"
        style={{
          height: LANE_H,
          background: "var(--surface-fill)",
          boxShadow: "var(--surface-rim)",
          cursor: "pointer",
        }}
      >
        {laneW > 0 && (
          <>
            <span
              className="pointer-events-none absolute rounded-full"
              style={{
                left: fillLeft,
                top: 0,
                width: fillWidth,
                height: LANE_H,
                background: "var(--surface-fill-accent)",
              }}
            />
            <span
              className="pointer-events-none absolute rounded-full"
              style={{
                left: center - RING / 2,
                top: (LANE_H - RING) / 2,
                width: RING,
                height: RING,
                background: "var(--surface-fill-accent)",
              }}
            >
              <span
                className="absolute rounded-full bg-white"
                style={{
                  left: THUMB_INSET,
                  top: THUMB_INSET,
                  width: THUMB,
                  height: THUMB,
                }}
              />
            </span>
          </>
        )}
      </div>
    </div>
  );
}
