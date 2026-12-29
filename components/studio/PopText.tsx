"use client";

// Transitions.dev — "Number pop-in" (3D drum). Each changed digit swaps in a
// slot: the old digit leaves upward while the new one rises from below, pulls
// back and springs into place (scale 0.7 → 1.03 → 1, blur resolving to sharp).
// Leading digits the old and new value share stay still; punctuation stays
// still; the last two characters ride 1× / 2× --digit-stagger behind the rest.
// Plays on every change AND on first appearance.
//
// Adaptive speed: the recipe's 600ms / 40ms-stagger / blur move is lovely for
// an occasional change but leaves digits half-invisible when a slider changes
// them every few frames. The timing scales with the gap since the previous
// change:
//
//   gap ≥ 480ms   full recipe (600ms, blur, spring, stagger)
//   130–480ms     interpolated: shorter move, less blur, less stagger
//   gap < 130ms   "tick": 120ms micro-rise, NO blur, NO fade-from-zero (digits
//                 stay legible while scrubbing), old digit is not drawn
//
// Same recipe keyframes/tokens, retuned per change through the --digit-* custom
// properties. The CSS lives in app/transitions.css.
//
// The snapshot ref keeps the DOM structure of the last transition stable across
// re-renders with an UNCHANGED value — otherwise React would swap the slots
// back to static digits on the next parent render and cut the animation off.

import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

const FAST_GAP = 130; // ms — below this the value is being scrubbed
const SLOW_GAP = 480; // ms — at/above this the full recipe plays

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Non-tick tiers: t = 0 just above FAST_GAP, t = 1 the full recipe. */
function scaledVars(t: number): CSSProperties {
  return {
    "--digit-dur": `${Math.round(lerp(210, 600, t))}ms`,
    "--digit-exit-dur": `${Math.round(lerp(90, 155, t))}ms`,
    "--digit-enter-delay": `${Math.round(lerp(0, 50, t))}ms`,
    "--digit-stagger": `${Math.round(lerp(0, 40, t))}ms`,
    "--digit-distance": `${lerp(0.2, 0.52, t).toFixed(3)}em`,
    "--digit-exit-distance": `${lerp(0.22, 0.52, t).toFixed(3)}em`,
    "--digit-blur": `${lerp(0, 0.067, t).toFixed(4)}em`,
    "--digit-lift": `${lerp(0.03, 0.125, t).toFixed(3)}em`,
    "--digit-start-scale": lerp(0.88, 0.7, t).toFixed(3),
    "--digit-peak": lerp(1.005, 1.03, t).toFixed(3),
  } as CSSProperties;
}

const TICK_VARS = {
  "--digit-dur": "120ms",
  "--digit-distance": "0.1em",
  "--digit-start-scale": "0.92",
  "--digit-peak": "1.01",
} as CSSProperties;

type Snap = {
  /** value being animated FROM (null on first paint) */
  prev: string | null;
  /** the value this snapshot describes */
  cur: string | null;
  vars: CSSProperties | undefined;
  tick: boolean;
  /** when `cur` was committed (for the next gap measurement) */
  at: number;
};

export function PopText({
  children,
  className,
}: {
  children: string | number;
  className?: string;
}) {
  const value = String(children);
  const snapRef = useRef<Snap>({ prev: null, cur: null, vars: undefined, tick: false, at: 0 });
  const decisionRef = useRef<Snap | null>(null);

  const snap = snapRef.current;
  const first = snap.cur === null;
  const changing = !first && snap.cur !== value;
  const now = changing || first ? performance.now() : snap.at;

  let vars: CSSProperties | undefined;
  let tick = false;
  if (first) {
    vars = undefined; // recipe defaults — full pop on appearance
  } else if (changing) {
    const gap = now - snap.at;
    tick = gap < FAST_GAP;
    vars = tick ? TICK_VARS : scaledVars(clamp01((gap - FAST_GAP) / (SLOW_GAP - FAST_GAP)));
  } else {
    vars = snap.vars;
    tick = snap.tick;
  }
  const prev = changing ? snap.cur : snap.prev;

  // Persist this render's decision after commit (pure render, strict-safe).
  decisionRef.current = { prev, cur: value, vars, tick, at: now };
  useEffect(() => {
    const d = decisionRef.current;
    if (d && d.cur === value) snapRef.current = d;
  }, [value]);

  // Leading characters shared by the old + new value stay still (recipe).
  let same = 0;
  if (prev !== null) {
    while (same < prev.length && same < value.length && prev[same] === value[same]) same++;
  }

  const chars = value.split("");
  // A bare space inside an inline-block collapses to zero width — emit NBSP so
  // "120 BPM" keeps its gap (and the space char stays static).
  const glyph = (c: string) => (c === " " ? "\u00a0" : c);
  return (
    <span
      className={cn("t-digit-group", tick ? "is-tick" : "is-animating", className)}
      style={vars}
    >
      {chars.map((ch, i) => {
        const isDigit = /\d/.test(ch);
        // Non-digits (space, %, BPM, ":") are always static — on first paint
        // too, so the space keeps its width and letters never drum.
        const shared = !isDigit || (prev !== null && i < same);
        if (shared) {
          return (
            <span key={`${i}:${ch}`} className="t-digit" data-same="">
              {glyph(ch)}
            </span>
          );
        }
        const fromEnd = value.length - 1 - i;
        const stagger = fromEnd === 1 ? "1" : fromEnd === 0 ? "2" : undefined;
        // Old glyph aligned to this position from the END of the old value
        // (recipe: 1,299 → 1,305 keeps "1," and swaps "299" → "305").
        const oldCh = prev && isDigit ? prev[prev.length - (value.length - i)] : undefined;
        const hasOld = !!oldCh && /\d/.test(oldCh);
        return (
          <span key={`${i}:${ch}`} className="t-digit-slot" data-stagger={stagger}>
            {hasOld && !tick && (
              <span className="t-digit-old" aria-hidden="true">
                {glyph(oldCh!)}
              </span>
            )}
            <span className="t-digit">{glyph(ch)}</span>
          </span>
        );
      })}
    </span>
  );
}
