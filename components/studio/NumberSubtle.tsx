"use client";

// Transitions.dev — "Number subtle change": only the digits that changed
// cross-fade in place, shifting up when the number rises and down when it
// falls. Used for the elapsed-time readout (updates every second) — the
// library recommends this over pop-in for numbers that change often.
//
// Works imperatively on the span's children the way the recipe's JS does
// (old digit + new digit stacked in a .t-subtle-slot), in a layout effect so
// the swap lands before paint.

import { useEffect, useLayoutEffect, useRef } from "react";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function NumberSubtle({
  value,
  format,
  className,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const prev = useRef<{ text: string; value: number } | null>(null);

  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const str = format(value);
    const before = prev.current;
    prev.current = { text: str, value };

    // First paint or unchanged text: plain text, no animation.
    if (!before || before.text === str) {
      el.classList.remove("is-animating");
      el.replaceChildren(str);
      el.setAttribute("aria-label", str);
      return;
    }
    const old = before.text;
    const sameLength = old.length === str.length;
    el.style.setProperty("--subtle-dir", value >= before.value ? "1" : "-1");
    el.setAttribute("aria-label", str);
    el.classList.remove("is-animating");

    const frag = document.createDocumentFragment();
    [...str].forEach((ch, i) => {
      if (sameLength && old[i] === ch) {
        frag.append(ch);
        return;
      }
      const slot = document.createElement("span");
      slot.className = "t-subtle-slot";
      if (sameLength) {
        const o = document.createElement("span");
        o.className = "t-subtle-old";
        o.setAttribute("aria-hidden", "true");
        o.textContent = old[i];
        slot.appendChild(o);
      }
      const fresh = document.createElement("span");
      fresh.className = "t-subtle-new";
      fresh.textContent = ch;
      slot.appendChild(fresh);
      frag.appendChild(slot);
    });
    el.replaceChildren(frag);
    void el.offsetHeight; // force reflow so the animation restarts
    el.classList.add("is-animating");
  }, [value, format]);

  return <span ref={ref} className={`t-subtle-number ${className ?? ""}`} aria-label={format(value)} />;
}
