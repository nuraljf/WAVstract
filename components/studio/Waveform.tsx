"use client";

// Bar waveform from decoded PCM peaks. Rendered as an SVG so the bars are
// perfectly even and crisp: one viewBox unit per bar stretched to full width
// (preserveAspectRatio="none"), with non-scaling round-cap strokes so every bar
// is the same 1.5px wide with rounded ends regardless of the surface size
// (WAV-57). The white track and the accent progress copy use identical geometry
// so they overlay pixel-for-pixel — the Timeline reveals the accent copy
// left→right with a clip-path tied to the playback fraction.

import { motion } from "motion/react";

const HEIGHT = 70;
const BAR_W = 1.5;

export function Waveform({
  peaks,
  color,
  className,
  build = false,
}: {
  peaks: number[];
  color: string;
  className?: string;
  build?: boolean; // grow up from the centerline on mount
}) {
  const n = peaks.length;
  return (
    <motion.svg
      className={className}
      width="100%"
      height="100%"
      viewBox={`0 0 ${n} ${HEIGHT}`}
      preserveAspectRatio="none"
      fill="none"
      aria-hidden
      style={{ display: "block" }}
      initial={build ? { scaleY: 0.15, opacity: 0 } : false}
      animate={build ? { scaleY: 1, opacity: 1 } : undefined}
      transition={{ type: "spring", duration: 0.55, bounce: 0.28 }}
    >
      {peaks.map((p, i) => {
        const h = Math.max(BAR_W, p * HEIGHT);
        const x = i + 0.5;
        return (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={(HEIGHT - h) / 2}
            y2={(HEIGHT + h) / 2}
            stroke={color}
            strokeWidth={BAR_W}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </motion.svg>
  );
}
