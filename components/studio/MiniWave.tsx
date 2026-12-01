"use client";

// The row EQ glyph, built from the design's own vector (Figma icon 69045 — the
// five bars inside the row's "eq" slot, 24x24 viewBox):
//
//   bar 1  x 2.000   w 1.667  h 5.000
//   bar 2  x 6.444   w 1.667  h 18.333
//   bar 3  x 11.167  w 1.667  h 9.444
//   bar 4  x 15.889  w 1.667  h 13.889
//   bar 5  x 20.333  w 1.667  h 5.000
//
// Each bar is 1.667 wide with fully rounded ends and centred on y = 12. The
// glyph is drawn from that geometry rather than a bitmap, so it can move: at
// rest it is EXACTLY the design vector (scaleY 1); while its row is playing each
// bar scales around its centre with the live analyser (synthetic groove before
// the analyser has bands). Same behaviour as the old MiniWave, now driven by the
// new icon's vector.

import { useEffect, useRef } from "react";
import { player, syntheticLevels } from "@/lib/audio-engine";

type Bar = { x: number; h: number };

const BAR_W = 1.667; // design bar width
const MID = 12; // vertical centre inside the 24px box
const BARS: Bar[] = [
  { x: 2.0, h: 5.0 },
  { x: 6.4444, h: 18.3333 },
  { x: 11.1667, h: 9.4444 },
  { x: 15.8889, h: 13.8889 },
  { x: 20.3333, h: 5.0 },
];
const MIN = 0.18; // shortest scale — the old MiniWave's floor, keeps it readable

export function MiniWave({
  playing,
  peaks,
  size = 24,
  color = "#E7E7E7",
}: {
  playing: boolean;
  peaks: number[];
  size?: number;
  color?: string;
}) {
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // Rest state: the untouched design vector.
  useEffect(() => {
    if (playing) return;
    barRefs.current.forEach((el) => {
      if (el) el.style.transform = "scaleY(1)";
    });
  }, [playing, peaks]);

  // Live loop — only for the row that is actually playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const live = player.hasLiveLevels ? player.levels(BARS.length) : [];
      const levels = live.length ? live : syntheticLevels(BARS.length);
      barRefs.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${Math.max(MIN, levels[i] ?? MIN)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const k = size / 24; // the design is authored in a 24px box

  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }} aria-hidden>
      {BARS.map(({ x, h }, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          style={{
            position: "absolute",
            left: x * k,
            top: (MID - h / 2) * k,
            width: BAR_W * k,
            height: h * k,
            borderRadius: BAR_W * k,
            background: color,
            transformOrigin: "center",
            transform: "scaleY(1)",
            transition: "transform 90ms linear",
            willChange: "transform",
          }}
        />
      ))}
    </span>
  );
}
