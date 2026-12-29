"use client";

// Toast (Transitions.dev — "Toast open/close"): rises from the bottom edge with
// a fade + cross-blur + slight scale; opening runs on the slower open clock,
// dismissing uses the faster close clock. Used for import / upload / library
// errors and confirmations (previously they only went to console.error).
//
// The toast stays mounted through its close transition: `toast` going null
// flips `.is-open` off and unmounts after the close duration.

import { useEffect, useRef, useState } from "react";
import { useStudioToast, type StudioToast } from "@/lib/use-studio";

const CLOSE_MS = 320; // --toast-close (250ms) + a little slack

export function Toaster() {
  const { toast, dismiss } = useStudioToast();
  const [shown, setShown] = useState<StudioToast | null>(null);
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    if (toast) {
      setShown(toast);
      setOpen(false); // closed frame first, then open on the next frame
      const raf = requestAnimationFrame(() => setOpen(true));
      return () => cancelAnimationFrame(raf);
    }
    setOpen(false);
    closeTimer.current = window.setTimeout(() => {
      setShown(null);
      closeTimer.current = null;
    }, CLOSE_MS);
    return undefined;
  }, [toast]);

  useEffect(
    () => () => {
      if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!shown) return null;

  const dot =
    shown.kind === "error" ? "var(--danger)" : shown.kind === "success" ? "#4cd964" : "var(--accent)";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[22px] z-[60] flex justify-center px-[20px]">
      <button
        type="button"
        role="alert"
        aria-live="polite"
        onClick={dismiss}
        className={`t-toast ${open ? "is-open" : ""} pointer-events-auto flex max-w-[362px] cursor-pointer items-center gap-[9px] rounded-[20px] px-[14px] py-[11px] text-left`}
        style={{
          background: "var(--surface-fill)",
          boxShadow: "var(--surface-rim)",
          color: "var(--text-light)",
        }}
      >
        <span className="size-[7px] shrink-0 rounded-full" style={{ background: dot }} />
        <span className="text-[14px] leading-[18px]">{shown.message}</span>
      </button>
    </div>
  );
}
