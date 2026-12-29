"use client";

// AudioActions — the row menu. Visuals 1:1 from Figma 304:56 ("audio actions"):
//
//   panel    126.955x165, fill #161618, radius 26, p-10, gap 5,
//            inset rim 0 0 2px .5px rgba(210,212,218,.2)
//   button   106.955x45, px-14 py-12, radius 20, gap 5, icon + 16px label
//     Rename   ic-rename.svg        12.955²      label text/light          #e7e7e7
//     Favorite ic-heart-outline.svg 13.34x12.33  label text/light-inactive #acacad
//     Delete   ic-trash.svg         12.67x13.5   label text/dark-error     #9f2122
//
// Motion: Transitions.dev — "Menu dropdown" (origin-aware open/close).
// The panel grows out of the corner nearest its row (scale 0.97 → 1 + opacity,
// 250ms open / 150ms close, cubic-bezier(0.22,1,0.36,1)); the dim scrim fades
// on the same clock. NOT AnimatePresence: the old version left an INVISIBLE
// scrim + panel in the DOM after the first close (nested exit animations never
// resolved, so the subtree never unmounted). That invisible full-screen layer
// swallowed every later tap — long-presses stopped opening the menu and
// rows/buttons stopped responding until reload. This version keeps its own
// mount lifecycle and unmounts after the close duration, guaranteed.
//
// A long-press opens the menu while the finger is STILL DOWN; the click that
// ends that press must not close it, so scrim clicks are ignored briefly.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const PANEL_W = 126.955;
const PANEL_H = 165; // 10 + 45 + 5 + 45 + 5 + 45 + 10
const GAP = 8; // row ↔ panel
const CLOSE_MS = 170; // --dropdown-close-dur (150ms) + slack

export type AudioAction = "rename" | "favorite" | "delete";

export type AudioActionsProps = {
  open: boolean;
  anchor: DOMRect | null;
  favorited: boolean;
  onClose: () => void;
  onToggleFavorite: () => void;
  onRename?: () => void;
  onDelete?: () => void;
};

export function AudioActions({
  open,
  anchor,
  favorited,
  onClose,
  onToggleFavorite,
  onRename,
  onDelete,
}: AudioActionsProps) {
  // inDom keeps the panel mounted through its close transition; shown drives
  // the .is-open class (and only becomes true after the closed frame painted).
  const [inDom, setInDom] = useState(false);
  const [shown, setShown] = useState(false);
  const openedAt = useRef(0);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    const clearHide = () => {
      if (hideTimer.current != null) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
    };
    if (open && anchor) {
      clearHide();
      openedAt.current = performance.now();
      setInDom(true);
      setShown(false);
      // Let the closed frame paint, then open the transition. Double-rAF is the
      // recipe; the timeout is a safety net for throttled/background tabs where
      // rAF can be parked for a second.
      let raf2 = 0;
      let opened = false;
      const openNow = () => {
        if (opened) return;
        opened = true;
        setShown(true);
      };
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(openNow);
      });
      const fallback = window.setTimeout(openNow, 64);
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        window.clearTimeout(fallback);
      };
    }
    setShown(false);
    clearHide();
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null;
      setInDom(false);
    }, CLOSE_MS);
    return clearHide;
  }, [open, anchor]);

  // The list scrolls under the panel → close it so it never floats away from
  // its row (capture catches the scroller's own scroll event).
  useEffect(() => {
    if (!open) return;
    const close = () => onClose();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, onClose]);

  if (!inDom || !anchor || typeof document === "undefined") return null;

  const rows: {
    key: AudioAction;
    label: string;
    icon: string;
    iw: number;
    ih: number;
    color: string;
    onClick: () => void;
  }[] = [
    {
      key: "rename",
      label: "Rename",
      icon: "/icons/ic-rename.svg",
      iw: 12.9547,
      ih: 12.9546,
      color: "var(--text-light)",
      onClick: () => onRename?.(),
    },
    {
      key: "favorite",
      label: favorited ? "Unfavorite" : "Favorite",
      icon: favorited ? "/icons/ic-heart-filled.svg" : "/icons/ic-heart-outline.svg",
      iw: 13.3405,
      ih: 12.3334,
      color: "var(--text-inactive)",
      onClick: onToggleFavorite,
    },
    {
      key: "delete",
      label: "Delete",
      icon: "/icons/ic-trash.svg",
      iw: 12.6667,
      ih: 13.5,
      color: "#9f2122",
      onClick: () => onDelete?.(),
    },
  ];

  // right-aligned to the row, below it unless that would leave the viewport
  const right = Math.max(8, Math.min(window.innerWidth - PANEL_W - 8, anchor.right - PANEL_W));
  const below = anchor.bottom + GAP;
  const flipped = below + PANEL_H > window.innerHeight - 8;
  const top = flipped ? anchor.top - GAP - PANEL_H : below;

  const closeFromScrim = () => {
    if (performance.now() - openedAt.current < 260) return;
    onClose();
  };

  return createPortal(
    <>
      {/* scrim — dim only, no blur; fades on the dropdown clock */}
      <div
        className={`t-menu-scrim ${shown ? "is-open" : ""} fixed inset-0 z-40`}
        style={{ background: "rgba(0,0,0,0.35)" }}
        onClick={closeFromScrim}
        onContextMenu={closeFromScrim}
      />
      <div
        role="menu"
        aria-label="Audio actions"
        data-favorited={favorited ? "true" : undefined}
        data-origin={flipped ? "bottom-right" : "top-right"}
        className={`t-dropdown ${shown ? "is-open" : "is-closing"} fixed z-50 flex flex-col items-start justify-center gap-[5px] overflow-clip rounded-[26px] p-[10px]`}
        style={{
          left: right,
          top,
          width: PANEL_W,
          background: "var(--surface-fill)",
          boxShadow: "var(--surface-rim)",
        }}
      >
        {rows.map(({ key, label, icon, iw, ih, color, onClick }) => (
          <button
            key={key}
            type="button"
            role="menuitem"
            onClick={() => {
              onClick();
              onClose();
            }}
            className="btn-surface t-press flex h-[45px] w-full cursor-pointer items-center gap-[5px] overflow-clip rounded-[20px] px-[14px] py-[12px]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon} alt="" width={iw} height={ih} className="shrink-0" draggable={false} />
            <span className="text-[16px] leading-[21px] whitespace-nowrap" style={{ color }}>
              {label}
            </span>
          </button>
        ))}
      </div>
    </>,
    document.body,
  );
}
