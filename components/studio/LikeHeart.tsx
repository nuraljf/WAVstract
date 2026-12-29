"use client";

// Transitions.dev — "Like button": the heart fills, springs a pop, and flings
// an 8-dot particle burst whose vectors/velocity/delay/size are re-randomised
// each time so the spray never repeats. The CSS lives in app/transitions.css
// (`.t-like`); the burst class is toggled here with a reflow replay.
//
// Presentational: the row mounts this only when the sound IS a favorite, so
// mounting plays the favorite animation (fill + pop + burst). Un-favoriting
// removes it.

import { useEffect, useRef, useState } from "react";

const DIST = 20; // px — matches --like-particle-dist
const PARTICLES = 8;

function seedParticles(root: HTMLElement) {
  const dots = root.querySelectorAll<HTMLElement>(".t-like-particles i");
  dots.forEach((dot, i) => {
    const angle = (360 / dots.length) * i + (Math.random() * 2 - 1) * 16;
    const mag = DIST * (0.68 + Math.random() * 0.5);
    const rad = (angle * Math.PI) / 180;
    const s = dot.style;
    s.setProperty("--px", `${(Math.cos(rad) * mag).toFixed(2)}px`);
    s.setProperty("--py", `${(Math.sin(rad) * mag).toFixed(2)}px`);
    s.setProperty("--pdur", `calc(var(--like-particle-dur) * ${(0.78 + Math.random() * 0.44).toFixed(3)})`);
    s.setProperty("--pdelay", `${Math.round(Math.random() * 70)}ms`);
    s.setProperty("--p-end-scale", (0.35 + Math.random() * 0.4).toFixed(2));
    s.setProperty("--psize", (0.6 + Math.random() * 0.8).toFixed(2));
  });
}

export function LikeHeart({
  size = 20,
  burst = false,
  className,
}: {
  size?: number;
  /** true → play the fill + pop + particle burst on mount (the row was just
   *  favorited). false → render filled & still (a favorite row scrolling in). */
  burst?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [liked, setLiked] = useState(!burst);

  useEffect(() => {
    const el = ref.current;
    if (!el || !burst) return;
    let raf = 0;
    // next frame: fill the heart (color/fill transition) and fire the burst
    raf = requestAnimationFrame(() => {
      setLiked(true);
      seedParticles(el);
      el.classList.remove("is-bursting");
      void el.offsetWidth; // reflow so the burst replays
      el.classList.add("is-bursting");
    });
    return () => cancelAnimationFrame(raf);
  }, [burst]);

  return (
    <span
      ref={ref}
      className={`t-like relative inline-flex shrink-0 items-center justify-center ${className ?? ""}`}
      data-liked={liked ? "true" : "false"}
      aria-hidden
      style={{ width: size, height: size }}
    >
      <span className="t-like-icon relative z-10 inline-flex items-center justify-center">
        <svg className="t-like-heart" width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
          <path
            d="M7.99511 3.42388C6.66221 1.8656 4.4395 1.44643 2.76947 2.87334C1.09944 4.30026 0.86432 6.68598 2.17581 8.3736C3.26622 9.77674 6.56619 12.7361 7.64774 13.6939C7.76874 13.801 7.82925 13.8546 7.89982 13.8757C7.96141 13.8941 8.02881 13.8941 8.0904 13.8757C8.16097 13.8546 8.22147 13.801 8.34248 13.6939C9.42403 12.7361 12.724 9.77674 13.8144 8.3736C15.1259 6.68598 14.9195 4.28525 13.2207 2.87334C11.522 1.46144 9.32801 1.8656 7.99511 3.42388Z"
            className="t-like-heart-path"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="t-like-particles" aria-hidden="true">
        {Array.from({ length: PARTICLES }, (_, i) => (
          <i key={i} />
        ))}
      </span>
    </span>
  );
}
