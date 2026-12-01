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
// Button states come from the library's own rules: hover/press = the 114:271
// treatment (interactive/dark fill + inset 0 0 2px 0 rgba(112,114,117,.4)), and
// the dark-2 + light-rim pair the design shows on Rename is the SELECTED state,
// which a menu row only takes while it is being pressed.
//
// Motion is the original menu's, unchanged: a dimmed, blurred scrim fades up,
// the panel blooms out of the row's edge (scale + de-blur on the .bouncy spring,
// origin on the corner nearest the row) and the rows stagger in.

import { AnimatePresence, motion } from "motion/react";
import { createPortal } from "react-dom";
import { SPRING } from "./motion";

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

  // right-aligned to the row, below it unless that would leave the viewport
  const right = anchor
    ? Math.max(8, Math.min(window.innerWidth - PANEL_W - 8, anchor.right - PANEL_W))
    : 0;
  const below = anchor ? anchor.bottom + GAP : 0;
  const flipped = anchor ? below + PANEL_H > window.innerHeight - 8 : false;
  const top = anchor ? (flipped ? anchor.top - GAP - PANEL_H : below) : 0;

  return (
    <AnimatePresence>
      {open && anchor && (
        <motion.div key="audio-actions" className="pointer-events-none">
          {/* scrim — dimmed + blurred, fades up behind the panel */}
          <motion.div
            className="pointer-events-auto fixed inset-0 z-40"
            style={{ background: "rgba(0,0,0,0.35)", backdropFilter: "blur(8px)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            onClick={onClose}
            onContextMenu={onClose}
          />
          {createPortal(
            <motion.div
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
                transformOrigin: flipped ? "top right" : "bottom right",
              }}
              initial={{ opacity: 0, scale: 0.9, filter: "blur(10px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, scale: 0.94, filter: "blur(6px)" }}
              transition={SPRING.bouncy}
            >
              {rows.map(({ key, label, icon, iw, ih, color, onClick }, i) => (
                <motion.button
                  key={key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onClick();
                    onClose();
                  }}
                  className="btn-surface flex h-[45px] w-full cursor-pointer items-center gap-[5px] overflow-clip rounded-[20px] px-[14px] py-[12px]"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SPRING.snappy, delay: 0.05 + i * 0.04 }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={icon} alt="" width={iw} height={ih} className="shrink-0" />
                  <span className="text-[16px] leading-[21px] whitespace-nowrap" style={{ color }}>
                    {label}
                  </span>
                </motion.button>
              ))}
            </motion.div>,
            document.body,
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
