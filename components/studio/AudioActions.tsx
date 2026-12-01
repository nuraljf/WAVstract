"use client";

// AudioActions — the row menu, 1:1 from Figma 304:56 ("audio actions").
//
//   panel    126.955x165, fill #161618, radius 26, p-10, gap 5,
//            inset rim 0 0 2px .5px rgba(210,212,218,.2)
//   button   106.955x45, px-14 py-12, radius 20, gap 5, icon + 16px label
//     Rename   ic-rename.svg        12.955²      label text/light          #e7e7e7
//     Favorite ic-heart-outline.svg 13.34x12.33  label text/light-inactive #acacad
//     Delete   ic-trash.svg         12.67x13.5   label text/dark-error     #9f2122
//
// The design's first button carries the active fill (interactive/dark-2 +
// inset rim rgba(176,178,182,.4)); that state is applied to whichever row is
// hovered or pressed. The design defines no scrim, no motion and no alternate
// labels, so none is drawn.
//
// Positioning + trigger are app behaviour inherited from the previous build (the
// design frame is detached from any row): the panel is portalled to <body>,
// right-aligned to the pressed row and flipped above it when there is no room
// below, and it closes on any outside press.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const PANEL_W = 126.955;
const PANEL_H = 165; // 10 + 45 + 5 + 45 + 5 + 45 + 10
const GAP = 8; // row ↔ panel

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
  const [hover, setHover] = useState<AudioAction | null>(null);

  useEffect(() => {
    if (!open) setHover(null);
  }, [open]);

  if (!open || !anchor) return null;

  // right-aligned to the row, below it unless that would leave the viewport
  const right = Math.max(8, Math.min(window.innerWidth - PANEL_W - 8, anchor.right - PANEL_W));
  const below = anchor.bottom + GAP;
  const top = below + PANEL_H > window.innerHeight - 8 ? anchor.top - GAP - PANEL_H : below;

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
      label: "Favorite",
      icon: "/icons/ic-heart-outline.svg",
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

  return createPortal(
    <>
      {/* outside-press catcher — invisible, the design ships no scrim */}
      <div className="fixed inset-0 z-40" onClick={onClose} onContextMenu={onClose} />
      <div
        role="menu"
        aria-label="Audio actions"
        data-favorited={favorited ? "true" : undefined}
        className="fixed z-50 flex flex-col items-start justify-center gap-[5px] overflow-clip rounded-[26px] p-[10px]"
        style={{
          left: right,
          top,
          width: PANEL_W,
          background: "var(--surface-fill)",
          boxShadow: "var(--surface-rim)",
        }}
      >
        {rows.map(({ key, label, icon, iw, ih, color, onClick }) => {
          const active = hover === key;
          return (
            <button
              key={key}
              type="button"
              role="menuitem"
              onMouseEnter={() => setHover(key)}
              onMouseLeave={() => setHover(null)}
              onPointerDown={() => setHover(key)}
              onClick={() => {
                onClick();
                onClose();
              }}
              className="flex h-[45px] w-full cursor-pointer items-center gap-[5px] overflow-clip rounded-[20px] px-[14px] py-[12px]"
              style={
                active
                  ? {
                      background: "var(--surface-fill-dark2)",
                      boxShadow: "var(--surface-rim-active)",
                    }
                  : undefined
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={icon} alt="" width={iw} height={ih} className="shrink-0" />
              <span className="text-[16px] leading-[21px] whitespace-nowrap" style={{ color }}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </>,
    document.body,
  );
}
