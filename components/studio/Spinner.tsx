"use client";

// Transitions.dev — "Spinner": a plain ring with a partial arc spinning at a
// steady linear speed. Fades/scales in quickly and leaves on a shorter clock.
// Used in pending import rows and while a paste-link import is in flight.

export function Spinner({
  size = 18,
  visible = true,
  label = "Loading",
  className,
}: {
  size?: number;
  visible?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`t-spinner text-[var(--text-light)] ${className ?? ""}`}
      role="status"
      aria-label={label}
      data-state={visible ? "visible" : "hidden"}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle className="t-spinner-track" cx="12" cy="12" r="9" strokeWidth="2.5" />
        <circle
          className="t-spinner-arc"
          cx="12"
          cy="12"
          r="9"
          pathLength="100"
          strokeWidth="2.5"
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
      </svg>
    </span>
  );
}
