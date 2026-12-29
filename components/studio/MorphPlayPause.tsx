"use client";

// Play ⇄ pause icon, Transitions.dev — "Icon swap": the two glyphs stay
// stacked in the same grid cell; the active one fades in at scale 1 while the
// other fades out with a blur + scale-down. PLAY is the design's own 20px
// reicon glyph (public/icons/ic-play.svg); PAUSE stays the Heroicons solid
// glyph (the design ships no pause variant).

import { PauseIcon } from "@heroicons/react/24/solid";
import { IconSwap } from "./IconSwap";

export function MorphPlayPause({
  playing,
  size = 20,
}: {
  playing: boolean;
  size?: number;
}) {
  return (
    <IconSwap
      state={playing ? "b" : "a"}
      size={size}
      a={
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/icons/ic-play.svg" alt="" width={size} height={size} draggable={false} />
      }
      b={<PauseIcon width={size} height={size} className="text-white" />}
    />
  );
}
