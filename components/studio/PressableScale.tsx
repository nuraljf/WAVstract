"use client";

// Button wrapper. The press/hover FEEDBACK now lives in the LiquidGlass surface
// (light angle + inner-shadow flip + fill brighten) — there is NO size change
// anymore (WAV-57), so this is just a reset, accessible <button>.

import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type PressableScaleProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function PressableScale({ children, className, ...rest }: PressableScaleProps) {
  return (
    <button
      type="button"
      className={cn(
        "relative m-0 cursor-pointer appearance-none border-0 bg-transparent p-0 text-left",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
