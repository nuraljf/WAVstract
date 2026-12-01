// One shared motion language for the whole studio.
//
// These mirror Apple's SwiftUI spring presets — `spring(duration:bounce:)` —
// which Framer Motion expresses natively as `{ type: "spring", duration, bounce }`.
// Apple's `bounce` is Framer's `bounce` directly (0 = no overshoot, fully
// damped). Use these everywhere instead of hand-tuned stiffness/damping so every
// transition in the app shares one feel.

export const SPRING = {
  // .smooth — no overshoot, fully damped. Best for content & text changes.
  smooth: { type: "spring", duration: 0.5, bounce: 0 },
  // .snappy — a hair of bounce. Default for controls, toggles, tooltips.
  snappy: { type: "spring", duration: 0.38, bounce: 0.14 },
  // .bouncy — playful overshoot. For entrances / reveals.
  bouncy: { type: "spring", duration: 0.52, bounce: 0.3 },
  // Fast, crisp press feedback — quicker than .snappy, no bounce.
  press: { type: "spring", duration: 0.22, bounce: 0.05 },
} as const;
