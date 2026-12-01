"use client";

// Dark Default Button (Figma 1-139 › "Dark Default Button"). The project's
// neutral text button: the LiquidGlass surface in its dark fill, radius 20,
// padded 14×12, Geist 16 white with the label drop-shadow. Two fills ship —
//   • "glass" (default) — black-20% translucent, refracts the backdrop  (1:126)
//   • "solid"           — opaque black                                  (1:171)
// Both carry the shared white-glint fingerprint and brighten/flip on hover.

import type { ReactNode } from "react";
import { LiquidGlass } from "@/components/liquid-glass";
import { PressableScale } from "./PressableScale";

const labelShadow = "[text-shadow:0px_2px_4px_rgba(0,0,0,0.25)]";

export type DarkButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  /** "glass" = black-20% translucent (default) · "solid" = opaque black. */
  variant?: "glass" | "solid";
  className?: string;
};

export function DarkButton({
  children,
  onClick,
  variant = "glass",
  className,
}: DarkButtonProps) {
  // Solid stays opaque on hover (a faint lift); glass uses the canonical
  // LiquidGlass defaults (black-20% → white-10%).
  const solid = variant === "solid";

  return (
    <PressableScale onClick={onClick} className={className}>
      <LiquidGlass
        radius={20}
        interactive
        fill={solid ? "#000000" : undefined}
        fillHover={solid ? "#1c1c1c" : undefined}
        className="flex items-center justify-center px-[14px] py-[12px]"
      >
        <span className={`whitespace-nowrap text-[16px] text-white ${labelShadow}`}>
          {children}
        </span>
      </LiquidGlass>
    </PressableScale>
  );
}
