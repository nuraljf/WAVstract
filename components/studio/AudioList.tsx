"use client";

// The audio table, 1:1 from Figma 302:102 / 295:1618 etc.
//
//   row 362x64, px-12 py-10, radius 26, gap 10
//   selected  fill #161618 + inset rim rgba(210,212,218,.2)   (295:1618)
//   unselected no fill, no rim                                 (302:72)
//   cover 44x44, radius 14, fill #111113 + the design's 24px note glyph
//   eq glyph 24x24 — the design's vector, animated while the row plays (MiniWave)
//   title 16px/21 text/light
//   nest: duration 14px/18 text/light-inactive, gap 5, then the 40x40 accent
//         "add" instance (radius 34 + inset rim rgba(176,178,182,.4))
//   favorited rows show the 20px #FF4343 heart inside that nest (295:1743)
//
// Row menu: long-press (or right-click) opens <AudioActions> (Figma 304:56).
// The design defines no trigger, so the app keeps its existing one. Rename opens
// a plain inline field in the title slot — Figma has no rename state, so it is
// the row's own 16px text with no added surface.

import { memo, useRef, useState } from "react";
import { MusicalNoteIcon } from "@heroicons/react/24/solid";
import { fmtTime, type Sound } from "@/lib/use-studio";
import { MiniWave } from "./MiniWave";
import { AudioActions } from "./AudioActions";

const ROW_H = 64;
const ROW_STRIDE = 74; // 64px row + 10px gap
const HOLD_MS = 450;
const MOVE_TOL = 8;

const AudioRow = memo(function AudioRow({
  sound,
  selected,
  playing,
  editing,
  onPlay,
  onAdd,
  onLongPress,
  onCommitRename,
  onCancelRename,
}: {
  sound: Sound;
  selected: boolean;
  playing: boolean;
  editing: boolean;
  onPlay: (id: string) => void;
  onAdd: (id: string) => void;
  onLongPress: (id: string, rect: DOMRect) => void;
  onCommitRename: (id: string, name: string) => void;
  onCancelRename: () => void;
}) {
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);

  const clearHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (!editing) onPlay(sound.id);
      }}
      onKeyDown={(e) => {
        if (!editing && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onPlay(sound.id);
        }
      }}
      onPointerDown={(e) => {
        if (editing) return;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        clearHold();
        hold.current = {
          timer: setTimeout(() => onLongPress(sound.id, rect), HOLD_MS),
          x: e.clientX,
          y: e.clientY,
        };
      }}
      onPointerMove={(e) => {
        const h = hold.current;
        if (!h) return;
        if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > MOVE_TOL) clearHold();
      }}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
      onPointerLeave={clearHold}
      onContextMenu={(e) => {
        e.preventDefault();
        onLongPress(sound.id, (e.currentTarget as HTMLElement).getBoundingClientRect());
      }}
      className="relative flex h-full w-full cursor-pointer items-center gap-[10px] rounded-[26px] px-[12px] py-[10px] select-none"
      style={
        selected
          ? { background: "var(--surface-fill)", boxShadow: "var(--surface-rim)" }
          : undefined
      }
    >
      {/* cover — 44x44 r14 on surfaces/primary */}
      <div className="flex size-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-[var(--background)]">
        {sound.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={sound.cover}
            alt=""
            loading="lazy"
            decoding="async"
            width={44}
            height={44}
            className="size-full object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/icons/ic-note.svg" alt="" width={24} height={24} />
        )}
      </div>

      {/* eq glyph — the design's vector, live while this row plays */}
      <MiniWave playing={playing} peaks={sound.peaks} size={24} />

      {/* title / inline rename field (no design exists for this state) */}
      {editing ? (
        <input
          autoFocus
          defaultValue={sound.name}
          aria-label="Rename sound"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") onCommitRename(sound.id, (e.target as HTMLInputElement).value);
            if (e.key === "Escape") onCancelRename();
          }}
          onBlur={(e) => onCommitRename(sound.id, e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[16px] leading-[21px] text-[var(--text-light)] outline-none"
        />
      ) : (
        <p className="min-w-0 flex-1 truncate text-[16px] leading-[21px] text-[var(--text-light)]">
          {sound.name}
        </p>
      )}

      {/* duration + favorite + add (gap 5, right aligned — 295:1662) */}
      <div className="flex shrink-0 items-center gap-[5px]">
        {sound.favorite && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/icons/ic-heart-filled.svg" alt="" width={20} height={20} className="shrink-0" />
        )}
        <span className="text-[14px] leading-[18px] text-[var(--text-inactive)]">
          {fmtTime(sound.duration)}
        </span>
        <button
          type="button"
          aria-label="Add to timeline"
          data-selected="true"
          onClick={(e) => {
            e.stopPropagation();
            onAdd(sound.id);
          }}
          className="btn-surface flex size-[40px] cursor-pointer items-center justify-center rounded-[34px]"
          style={{
            background: "var(--surface-fill-accent)",
            boxShadow: "var(--surface-rim-active)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/ic-plus.svg" alt="" width={20} height={20} />
        </button>
      </div>
    </div>
  );
});

export function AudioList({
  sounds,
  startIndex = 0,
  totalCount,
  activeId,
  isPlaying = false,
  emptyMessage = "Extract audio from a video to start your library.",
  onPlay,
  onAdd,
  onToggleFavorite,
  onRename,
  onDelete,
}: {
  /** The windowed slice of the page's rows (StudioScreen). */
  sounds: Sound[];
  /** Absolute index of sounds[0] within the whole page. */
  startIndex?: number;
  /** Total rows on the page — sets the constant scroll height. */
  totalCount?: number;
  activeId: string | null;
  isPlaying?: boolean;
  emptyMessage?: string;
  onPlay: (id: string) => void;
  onAdd: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
}) {
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const count = totalCount ?? sounds.length;
  if (count === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
        <MusicalNoteIcon width={32} height={32} className="text-[var(--white-10)]" />
        <p className="max-w-[220px] text-[14px] text-[var(--white-50)]">{emptyMessage}</p>
      </div>
    );
  }

  const menuSound = menu ? sounds.find((s) => s.id === menu.id) : undefined;

  return (
    <div className="relative w-full" style={{ height: count * ROW_STRIDE - 10 }}>
      {sounds.map((s, j) => (
        <div
          key={s.id}
          className="absolute inset-x-0"
          style={{ top: (startIndex + j) * ROW_STRIDE, height: ROW_H }}
        >
          <AudioRow
            sound={s}
            selected={s.id === activeId}
            playing={s.id === activeId && isPlaying}
            editing={editingId === s.id}
            onPlay={onPlay}
            onAdd={onAdd}
            onLongPress={(id, rect) => setMenu({ id, rect })}
            onCommitRename={(id, name) => {
              setEditingId(null);
              const next = name.trim();
              if (next) onRename?.(id, next);
            }}
            onCancelRename={() => setEditingId(null)}
          />
        </div>
      ))}

      <AudioActions
        open={!!menu}
        anchor={menu?.rect ?? null}
        favorited={!!menuSound?.favorite}
        onClose={() => setMenu(null)}
        onToggleFavorite={() => menu && onToggleFavorite?.(menu.id)}
        onRename={() => menu && setEditingId(menu.id)}
        onDelete={() => menu && onDelete?.(menu.id)}
      />
    </div>
  );
}
