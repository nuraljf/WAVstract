"use client";

// Number pop-in — ported from transitions.dev, RETUNED (WAV-61 round 2: the
// original 500ms/70ms-stagger felt like the number lagged the slider). When
// the value changes, the digits that changed pop in: they rise 6px from below
// while a 1px blur resolves to sharp and opacity fades 0→1, over 160ms with a
// 24ms stagger. Each digit cell remounts on change (new key) so the CSS
// keyframe replays; unchanged digits stay put.
//
// `animate={false}` renders every digit statically — no keyframe at all. The
// sliders pass `!dragging`: while the thumb is HELD the number just IS the
// number. (Round-2 first tried inferring drags from time-between-changes;
// real drags hitch past any threshold constantly, so the mode flapped between
// static and fade-from-invisible — the "flickering numbers" bug. An explicit
// signal can't flap.)

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const STYLE_ID = "transitions-number-pop-in";
const STAGGER = 24; // ms, matches --digit-stagger

const CSS = `
.t-digit-group {
  --digit-dur: 160ms;
  --digit-distance: 6px;
  --digit-blur: 1px;
  --digit-ease: cubic-bezier(0.34, 1.45, 0.64, 1);
  --digit-dir-x: 0;
  --digit-dir-y: 1;
  display: inline-flex;
  align-items: baseline;
}
@keyframes t-digit-pop-in {
  0% {
    transform: translate(
      calc(var(--digit-distance) * var(--digit-dir-x)),
      calc(var(--digit-distance) * var(--digit-dir-y))
    );
    opacity: 0;
    filter: blur(var(--digit-blur));
  }
  100% { transform: translate(0, 0); opacity: 1; filter: blur(0); }
}
.t-digit {
  display: inline-block;
  will-change: transform, opacity, filter;
  animation: t-digit-pop-in var(--digit-dur) var(--digit-ease) both;
}
@media (prefers-reduced-motion: reduce) {
  .t-digit { animation: none !important; }
}
`;

if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.appendChild(el);
}

export function PopText({
  children,
  className,
  animate = true,
}: {
  children: string | number;
  className?: string;
  /** false → digits render statically (sliders pass !dragging while held). */
  animate?: boolean;
}) {
  const value = String(children);
  // Previous value from the last COMMITTED render (updated in an effect, so it's
  // strict-mode safe — never mutated during render).
  const prevRef = useRef<string | null>(null);
  const prev = prevRef.current;
  useEffect(() => {
    prevRef.current = value;
  }, [value]);

  const chars = value.split("");
  let rank = 0; // stagger order among the digits that actually changed
  return (
    <span className={cn("t-digit-group", className)}>
      {chars.map((c, i) => {
        const changed = prev === null ? true : prev[i] !== c;
        const delay = changed ? rank++ * STAGGER : 0;
        return (
          <span
            // key by char so a changed digit remounts and replays the pop-in;
            // unchanged digits keep their element and stay put.
            key={`${i}:${c}`}
            className="t-digit"
            style={animate ? { animationDelay: `${delay}ms` } : { animation: "none" }}
          >
            {c === " " ? " " : c}
          </span>
        );
      })}
    </span>
  );
}
