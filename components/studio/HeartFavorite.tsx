"use client";

// Heart "favorite" with the LottieFiles "like" bounce
// (figma my-design-system › 83:3 → lottiefiles.com/animations/like-g3TNWFjGVE).
// Recreated with motion springs instead of a Lottie JSON so it shares the app's
// motion language and themes off --danger:
//   • tap to favorite → the heart springs (squash 0.78 → overshoot 1.28 → settle)
//     and the outline cross-fades into a solid red fill
//   • a ring + a radial particle burst fire outward once, on each favorite
//   • un-favorite → a small settle dip back to the outline
// Presentational: the parent owns the toggle; this plays off the `favorited` prop.

import { useEffect, useRef, useState } from "react";
import { motion, useAnimationControls } from "motion/react";
import { HeartIcon as HeartSolid } from "@heroicons/react/24/solid";
import { HeartIcon as HeartOutline } from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";

const DANGER = "var(--danger)";
const PARTICLES = 6;

// One radial burst — a ring that blooms + a run of particles flung outward.
// Keyed by the parent so a fresh copy mounts (and replays) on every favorite.
function Burst({ size }: { size: number }) {
  const reach = size * 0.95;
  return (
    <span className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
      <motion.span
        className="absolute rounded-full"
        style={{ width: size, height: size, border: `2px solid ${DANGER}` }}
        initial={{ scale: 0.2, opacity: 0.7 }}
        animate={{ scale: 2.1, opacity: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      />
      {Array.from({ length: PARTICLES }, (_, i) => {
        const angle = (i / PARTICLES) * Math.PI * 2 - Math.PI / 2;
        const dx = Math.cos(angle) * reach;
        const dy = Math.sin(angle) * reach;
        return (
          <motion.span
            key={i}
            className="absolute rounded-full"
            style={{ width: 4, height: 4, background: DANGER }}
            initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
            animate={{ x: [0, dx], y: [0, dy], scale: [0, 1, 0.4], opacity: [1, 1, 0] }}
            transition={{ duration: 0.5, ease: "easeOut", times: [0, 0.55, 1] }}
          />
        );
      })}
    </span>
  );
}

export function HeartFavorite({
  favorited,
  size = 22,
  className,
}: {
  favorited: boolean;
  size?: number;
  className?: string;
}) {
  const controls = useAnimationControls();
  const [burst, setBurst] = useState(0);
  const prev = useRef(favorited);

  useEffect(() => {
    if (favorited === prev.current) return;
    prev.current = favorited;
    if (favorited) {
      controls.start({
        scale: [1, 0.78, 1.28, 0.92, 1.06, 1],
        transition: { duration: 0.55, ease: "easeOut", times: [0, 0.15, 0.4, 0.62, 0.82, 1] },
      });
      setBurst((n) => n + 1);
    } else {
      controls.start({ scale: [1, 0.85, 1], transition: { duration: 0.24, ease: "easeOut" } });
    }
  }, [favorited, controls]);

  return (
    <span
      aria-hidden
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      {burst > 0 && favorited && <Burst key={burst} size={size} />}
      <motion.span
        className="relative z-10 inline-flex items-center justify-center"
        animate={controls}
        style={{ width: size, height: size, transformOrigin: "center" }}
      >
        {favorited ? (
          <HeartSolid style={{ width: size, height: size, color: DANGER }} />
        ) : (
          <HeartOutline style={{ width: size, height: size, color: "#fff" }} />
        )}
      </motion.span>
    </span>
  );
}
