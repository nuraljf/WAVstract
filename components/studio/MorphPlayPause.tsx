"use client";

// Morphing play ⇄ pause icon. PLAY is the design's own 20px reicon glyph
// (public/icons/ic-play.svg, #E7E7E7 as shipped in Figma 295:535); PAUSE has no
// variant in the design, so it stays the Heroicons solid glyph. The two crossfade
// with a scale so the shape appears to morph rather than hard-swap.

import { motion } from "motion/react";
import { PauseIcon } from "@heroicons/react/24/solid";
import { SPRING } from "./motion";

export function MorphPlayPause({
  playing,
  size = 20,
}: {
  playing: boolean;
  size?: number;
}) {
  return (
    <span className="relative block text-white" style={{ width: size, height: size }}>
      <motion.span
        className="absolute inset-0 flex items-center justify-center"
        animate={{ opacity: playing ? 0 : 1, scale: playing ? 0.7 : 1 }}
        transition={SPRING.snappy}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/ic-play.svg" alt="" width={size} height={size} />
      </motion.span>
      <motion.span
        className="absolute inset-0"
        animate={{ opacity: playing ? 1 : 0, scale: playing ? 1 : 0.7 }}
        transition={SPRING.snappy}
      >
        <PauseIcon width={size} height={size} />
      </motion.span>
    </span>
  );
}
