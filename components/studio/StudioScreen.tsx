"use client";

// The studio screen (Figma 323-4). Fixed stack — timeline, speed slider,
// extract button, filter row — over a scrollable audio table. The whole thing
// is a phone-width column centered on wider viewports.
//
// The backdrop photo is a placeholder so the liquid glass has something real to
// refract while we tune the surfaces; the reactive audio gradient replaces it
// in a later phase.
//
// Motion respects prefers-reduced-motion app-wide via <MotionConfig reducedMotion="user">.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { useStudio } from "@/lib/use-studio";
import { Timeline } from "./Timeline";
import { AudioControls } from "./AudioControls";
import { ExtractActions } from "./ExtractActions";
import { FilterNest, type LibraryPage } from "./FilterNest";
import { AudioList } from "./AudioList";

export function StudioScreen() {
  const {
    sounds,
    activeId,
    isPlaying,
    position,
    positionMV,
    timelineSound,
    extract,
    importFromLink,
    togglePlay,
    addToTimeline,
    toggleFavorite,
    renameSound,
    removeSound,
    seek,
  } = useStudio();

  // The library is PAGED (Figma 2026-07 pass): Extracted (file extracts +
  // paste-link imports), Favorites (favorited sounds from anywhere), TikTok
  // (strictly the bulk favorites import — its rows show ONLY on that page).
  const [page, setPage] = useState<LibraryPage>("extracted");
  const pageSounds = useMemo(() => {
    if (page === "favorites") return sounds.filter((s) => s.favorite);
    if (page === "tiktok") return sounds.filter((s) => s.origin === "tiktok");
    return sounds.filter((s) => s.origin !== "tiktok");
  }, [sounds, page]);

  // WINDOWED table (WAV-61): only the rows near the viewport are MOUNTED.
  // Round 2: rows are ABSOLUTELY positioned inside one constant-height
  // container (react-window style) instead of flex-gap + resizing spacer divs.
  // With spacers, every window shift changed three children's heights
  // mid-momentum — a layout pattern iOS Safari is known to fumble (the
  // "scrolled far enough and it jumped back to the top" report). Absolute rows
  // mean NOTHING about the scroller's geometry ever changes: the content is
  // one fixed-height block and windowing just adds/removes out-of-flow
  // children, so WebKit has no reason (and no way) to move scrollTop.
  const ROW_STRIDE = 74; // 64px row + 10px gap, baked into absolute tops
  const OVERSCAN = 720; // px mounted beyond each edge — fling headroom
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [range, setRange] = useState({ start: 0, end: 40 });
  const countRef = useRef(0);
  countRef.current = pageSounds.length;
  const rangeRafRef = useRef<number | null>(null);

  const updateRange = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const start = Math.max(0, Math.floor((el.scrollTop - OVERSCAN) / ROW_STRIDE));
    const end = Math.min(
      countRef.current,
      Math.ceil((el.scrollTop + el.clientHeight + OVERSCAN) / ROW_STRIDE),
    );
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  // Scroll position + page survive a reload (sessionStorage): if the tab ever
  // IS torn down (iOS reclaiming memory), the user comes back to their spot
  // instead of "the start" — and a plain manual refresh keeps the spot too.
  const SCROLL_KEY = "wavstract-scroll";
  const restoreRef = useRef<{ page: LibraryPage; top: number } | null>(null);
  const [restored] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.sessionStorage.getItem(SCROLL_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw) as { page?: LibraryPage; top?: number };
      if (v.page === "extracted" || v.page === "favorites" || v.page === "tiktok") {
        restoreRef.current = { page: v.page, top: Math.max(0, v.top ?? 0) };
        return restoreRef.current;
      }
    } catch {
      /* corrupt/absent — start at the top */
    }
    return null;
  });
  const saveScroll = useCallback((p: LibraryPage, top: number) => {
    try {
      window.sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ page: p, top }));
    } catch {
      /* storage full/blocked — cosmetic feature only */
    }
  }, []);
  const pageRef = useRef(page);
  pageRef.current = page;
  useEffect(() => {
    if (restored?.page) setPage(restored.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the saved offset only exists once the library rows are in — restore then
  useEffect(() => {
    const pending = restoreRef.current;
    const el = scrollRef.current;
    if (!pending || !el || pageSounds.length === 0) return;
    if (page !== pending.page) return;
    restoreRef.current = null;
    el.scrollTop = Math.min(pending.top, Math.max(0, pageSounds.length * ROW_STRIDE - 10));
    updateRange();
  }, [pageSounds.length, page, updateRange]);

  const selectPage = (p: LibraryPage) => {
    restoreRef.current = null; // an explicit page tap beats any pending restore
    setPage(p);
    scrollRef.current?.scrollTo({ top: 0 });
    setRange({ start: 0, end: 40 }); // window resets per page
    saveScroll(p, 0);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (rangeRafRef.current != null) return;
      rangeRafRef.current = requestAnimationFrame(() => {
        rangeRafRef.current = null;
        updateRange();
        saveScroll(pageRef.current, el.scrollTop);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rangeRafRef.current != null) cancelAnimationFrame(rangeRafRef.current);
    };
  }, [updateRange, saveScroll]);

  // re-window when the list itself changes (page switch, hydration, deletes)
  useEffect(() => {
    updateRange();
  }, [pageSounds.length, page, updateRange]);

  const visibleSounds = useMemo(
    () => pageSounds.slice(range.start, range.end),
    [pageSounds, range],
  );

  const EMPTY_MESSAGES: Record<LibraryPage, string> = {
    extracted: "Extract audio from a video to start your library.",
    favorites: "No favorites yet — hold a sound and tap the heart.",
    tiktok: "No TikTok sounds here yet.",
  };

  // Backdrop is a SOLID #161618 (2026-08 pass — the placeholder photo is
  // gone): the body carries var(--background), so the screen needs no
  // backdrop layer at all. With nothing registered on the WebGL glass
  // fallback, iOS surfaces keep their native -webkit-backdrop-filter frost
  // over the solid — visually identical to the Chromium path (warping a
  // uniform color is the color).

  // Keyboard-overlay behavior lives in globals.css: the body is
  // position:fixed, so iOS has no page to scroll when an input focuses —
  // no counter-scrolling JS needed (a scrollTo() pin here visibly fought
  // the keyboard animation).

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-[402px] flex-col overflow-hidden">

      {/* fixed controls — the 2026-09 redesign spaces the four sections 31px
          apart (design: 20 / timeline 157 / 31 / manipulators 128 / 31 /
          extract row 57 / 31 / filter nest 40, then 10 to the table) */}
      <div className="flex shrink-0 flex-col gap-[31px] p-[20px] pb-[10px]">
        <Timeline
          soundId={timelineSound?.id}
          peaks={timelineSound?.peaks}
          position={position}
          positionMV={positionMV}
          duration={timelineSound?.duration}
          isPlaying={isPlaying && activeId === timelineSound?.id}
          onPlay={() => timelineSound && togglePlay(timelineSound.id, true)}
          onSeek={seek}
        />

        <AudioControls />

        <ExtractActions onExtract={extract} onImport={importFromLink} />

        <FilterNest page={page} onSelect={selectPage} />
      </div>

      {/* scrollable table — one library page at a time, windowed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overscroll-y-contain px-[20px] pb-[20px]"
      >
        <AudioList
          sounds={visibleSounds}
          startIndex={range.start}
          totalCount={pageSounds.length}
          activeId={activeId}
          isPlaying={isPlaying}
          emptyMessage={EMPTY_MESSAGES[page]}
          onPlay={togglePlay}
          onAdd={addToTimeline}
          onToggleFavorite={toggleFavorite}
          onRename={renameSound}
          onDelete={removeSound}
        />
      </div>
    </div>
    </MotionConfig>
  );
}
