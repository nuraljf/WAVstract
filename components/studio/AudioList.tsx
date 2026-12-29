"use client";

// The audio table, 1:1 from Figma 302:102 / 295:1618 etc.
//
//   row 362x64, px-12 py-10, radius 26, gap 10
//   selected  fill #161618 + inset rim rgba(210,212,218,.2)   (295:1618)
//   unselected no fill, no rim                                 (302:72)
//   cover 44x44, radius 14, fill #111113 + the design's 24px note glyph
//   eq glyph 24x24 — the design's vector, animated while the row plays (MiniWave)
//   title 16px/21 text/light
//   nest: duration 14px/18 text/light-inactive, gap 5
//   favorited rows show a 20px heart in that nest (Transitions.dev like-button)
//
// Row menu: long-press (or right-click) opens <AudioActions> (Figma 304:56).
// The hold is TOUCH-ROBUST: the row captures the pointer on pointerdown (so a
// little finger drift, or the scrim mounting under the finger, can't cancel the
// timer), the movement tolerance is generous, and the click that ends a
// completed long-press is swallowed (it must neither start playback nor close
// the menu it just opened).
//
// A pending row (extract/import still in flight) renders the Transitions.dev
// "Skeleton loader and reveal": pulsing cover+title skeleton with a Spinner,
// cross-fading to the real content when the extract lands. It is not playable.

import { memo, useCallback, useRef, useState } from "react";
import { MusicalNoteIcon } from "@heroicons/react/24/solid";
import { fmtTime, type Sound } from "@/lib/use-studio";
import { MiniWave } from "./MiniWave";
import { AudioActions } from "./AudioActions";
import { LikeHeart } from "./LikeHeart";
import { Spinner } from "./Spinner";

const ROW_H = 64;
const ROW_STRIDE = 74; // 64px row + 10px gap
const HOLD_MS = 420;
const MOVE_TOL = 12;

const AudioRow = memo(function AudioRow({
  sound,
  selected,
  playing,
  editing,
  burstHeart,
  onPlay,
  onLongPress,
  onCommitRename,
  onCancelRename,
}: {
  sound: Sound;
  selected: boolean;
  playing: boolean;
  editing: boolean;
  burstHeart: boolean;
  onPlay: (id: string) => void;
  onLongPress: (id: string, rect: DOMRect) => void;
  onCommitRename: (id: string, name: string) => void;
  onCancelRename: () => void;
}) {
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  // A completed hold must swallow the click that ends the same press.
  const suppressClick = useRef(false);
  const pending = !!sound.pending;

  const clearHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={pending || undefined}
      onClick={() => {
        if (editing || pending) return;
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        onPlay(sound.id);
      }}
      onKeyDown={(e) => {
        if (!editing && !pending && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onPlay(sound.id);
        }
      }}
      onPointerDown={(e) => {
        if (editing || pending) return;
        if (e.pointerType === "mouse" && e.button !== 0) return; // right-click → contextmenu
        const el = e.currentTarget as HTMLElement;
        const rect = el.getBoundingClientRect();
        clearHold();
        suppressClick.current = false;
        // Capture: pointermove/up keep targeting THIS row even if the finger
        // drifts off it or the menu scrim mounts under it → no spurious
        // pointerleave/pointercancel, and the hold fires reliably.
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* inactive pointer (synthetic events) — capture is best-effort */
        }
        hold.current = {
          timer: setTimeout(() => {
            hold.current = null;
            suppressClick.current = true;
            onLongPress(sound.id, rect);
          }, HOLD_MS),
          x: e.clientX,
          y: e.clientY,
        };
      }}
      onPointerMove={(e) => {
        const h = hold.current;
        if (!h) return;
        if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > MOVE_TOL) clearHold();
      }}
      onPointerUp={(e) => {
        clearHold();
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        } catch {
          /* ignore */
        }
      }}
      onPointerCancel={clearHold}
      onPointerLeave={(e) => {
        // With capture, touch pointers don't leave; a mouse pointer leaving the
        // row is a genuine cancel. Never cancel a touch hold on leave.
        if (e.pointerType === "mouse") clearHold();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (editing || pending) return;
        clearHold();
        suppressClick.current = true;
        onLongPress(sound.id, (e.currentTarget as HTMLElement).getBoundingClientRect());
      }}
      className="relative h-full w-full cursor-pointer select-none"
    >
      <div className={`t-skel h-full w-full ${pending ? "" : "is-revealed"}`}>
        {/* Skeleton layer — Transitions.dev skeleton loader */}
        <div
          className={`t-skel-skeleton ${pending ? "is-pulsing" : ""} flex h-full w-full items-center gap-[10px] rounded-[26px] px-[12px] py-[10px]`}
          aria-hidden
        >
          <span className="block size-[44px] shrink-0 rounded-[14px] bg-[var(--white-10)]" />
          <span className="block h-[14px] w-[46%] rounded-full bg-[var(--white-10)]" />
          <span className="ml-auto inline-flex items-center">
            <Spinner size={18} label="Extracting" />
          </span>
        </div>

        {/* Content layer */}
        <div
          className="t-skel-content flex h-full w-full items-center gap-[10px] rounded-[26px] px-[12px] py-[10px]"
          style={
            selected && !pending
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
                draggable={false}
                width={44}
                height={44}
                className="size-full object-cover"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/icons/ic-note.svg" alt="" width={24} height={24} draggable={false} />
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

          {/* duration + favorite (gap 5, right aligned — 295:1662) */}
          <div className="flex shrink-0 items-center gap-[5px]">
            {sound.favorite && <LikeHeart size={20} burst={burstHeart} />}
            <span className="text-[14px] leading-[18px] text-[var(--text-inactive)]">
              {fmtTime(sound.duration)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});

export const AudioList = memo(function AudioList({
  sounds,
  startIndex = 0,
  totalCount,
  activeId,
  isPlaying = false,
  emptyMessage = "Extract audio from a video to start your library.",
  favoritedId = null,
  onPlay,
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
  /** Row that was just favorited — its heart plays the burst animation. */
  favoritedId?: string | null;
  onPlay: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
}) {
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Stable identities — every row is memoized, so inline arrows here would
  // re-render the whole window on any parent render (e.g. a new hydration).
  const handleLongPress = useCallback((id: string, rect: DOMRect) => {
    setMenu({ id, rect });
  }, []);
  const handleCommitRename = useCallback(
    (id: string, name: string) => {
      setEditingId(null);
      const next = name.trim();
      if (next) onRename?.(id, next);
    },
    [onRename],
  );
  const handleCancelRename = useCallback(() => setEditingId(null), []);
  const closeMenu = useCallback(() => setMenu(null), []);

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
            burstHeart={s.id === favoritedId}
            onPlay={onPlay}
            onLongPress={handleLongPress}
            onCommitRename={handleCommitRename}
            onCancelRename={handleCancelRename}
          />
        </div>
      ))}

      <AudioActions
        open={!!menu}
        anchor={menu?.rect ?? null}
        favorited={!!menuSound?.favorite}
        onClose={closeMenu}
        onToggleFavorite={() => menu && onToggleFavorite?.(menu.id)}
        onRename={() => menu && setEditingId(menu.id)}
        onDelete={() => menu && onDelete?.(menu.id)}
      />
    </div>
  );
});
