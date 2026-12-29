"use client";

// Transitions.dev — "Icon swap": two icons stacked in one grid cell. The active
// one fades in at scale 1; the other fades out with a blur + scale-down. Pure
// CSS (app/transitions.css `.t-icon-swap`), toggled by `data-state`.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function IconSwap({
  state,
  size = 20,
  a,
  b,
  className,
}: {
  state: "a" | "b";
  size?: number;
  a: ReactNode;
  b: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn("t-icon-swap shrink-0", className)}
      data-state={state}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span
        className="t-icon inline-flex items-center justify-center"
        data-icon="a"
        style={{ width: size, height: size }}
      >
        {a}
      </span>
      <span
        className="t-icon inline-flex items-center justify-center"
        data-icon="b"
        style={{ width: size, height: size }}
      >
        {b}
      </span>
    </span>
  );
}
