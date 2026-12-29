"use client";

// Transitions.dev — "Tabs sliding": one pill indicator follows the active tab.
// The pill's transform + width are written inline from the active button's
// offsetLeft / offsetWidth; the CSS transition tweens between measured
// positions. Re-snaps without animation on resize / first paint.

import { useCallback, useEffect, useRef } from "react";

export function useSlidingPill(activeKey: string | null) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const items = useRef(new Map<string, HTMLElement>());

  const place = useCallback(
    (animate: boolean) => {
      const pill = pillRef.current;
      const tab = activeKey ? items.current.get(activeKey) : undefined;
      if (!pill) return;
      if (!tab) {
        pill.style.opacity = "0";
        return;
      }
      const left = tab.offsetLeft;
      const width = tab.offsetWidth;
      if (!animate) {
        const prev = pill.style.transition;
        pill.style.transition = "none";
        pill.style.opacity = "1";
        pill.style.transform = `translateX(${left}px)`;
        pill.style.width = `${width}px`;
        void pill.offsetWidth;
        pill.style.transition = prev;
      } else {
        pill.style.opacity = "1";
        pill.style.transform = `translateX(${left}px)`;
        pill.style.width = `${width}px`;
      }
    },
    [activeKey],
  );

  // First paint + active change: snap on mount, animate afterwards.
  const mounted = useRef(false);
  useEffect(() => {
    place(mounted.current);
    mounted.current = true;
  }, [place]);

  useEffect(() => {
    const onResize = () => place(false);
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => {
      window.removeEventListener("resize", onResize);
      ro.disconnect();
    };
  }, [place]);

  const register = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) items.current.set(key, el);
      else items.current.delete(key);
    },
    [],
  );

  return { containerRef, pillRef, register };
}
