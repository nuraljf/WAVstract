"use client";

// The studio screen (Figma 323-4). Fixed stack — timeline, manipulators,
// extract button, filter row — over a scrollable audio table. The whole thing
// is a phone-width column centered on wider viewports.
//
// The table is windowed (only rows near the viewport are mounted) and reads
// its covers/peaks lazily: StudioScreen tells the provider which cloud ids are
// on screen (requestDetails / warmVisible) whenever the window changes.
//
// Motion respects prefers-reduced-motion app-wide via <MotionConfig reducedMotion="user">.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MotionConfig } from "motion/react";
import { useStudio, useStudioToast } from "@/lib/use-studio";
import { Timeline } from "./Timeline";
import { AudioControls } from "./AudioControls";
import { ExtractActions } from "./ExtractActions";
import { FilterNest, type LibraryPage } from "./FilterNest";
import { AudioList } from "./AudioList";
import { Toaster } from "./Toaster";

export function StudioScreen() {
  const {
    sounds,
    activeId,
    isPlaying,
    positionMV,
    timelineSound,
    importSeq,
    extract,
    importFromLink,
    togglePlay,
    toggleFavorite,
    renameSound,
    removeSound,
    seek,
    requestDetails,
    warmVisible,
    lastFavoritedId,
  } = useStudio();
  const { notify } = useStudioToast();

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
  // Rows are ABSOLUTELY positioned inside one constant-height container
  // (react-window style) — nothing about the scroller's geometry ever changes
  // as the window moves, so WebKit never gets a reason to jump scrollTop.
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

  // Table-switch motion (Transitions.dev "Page side-by-side" enter half): each
  // page change remounts the table wrapper keyed by pageAnim.key so it slides
  // in from the direction of travel with a fade + 3px cross-blur.
  const [pageAnim, setPageAnim] = useState<{ key: number; dir: number }>({ key: 0, dir: 0 });

  const selectPage = useCallback(
    (p: LibraryPage) => {
      restoreRef.current = null; // an explicit page tap beats any pending restore
      const order: LibraryPage[] = ["extracted", "favorites", "tiktok"];
      const dir = order.indexOf(p) >= order.indexOf(pageRef.current) ? 1 : -1;
      setPage(p);
      setPageAnim((a) => ({ key: a.key + 1, dir }));
      scrollRef.current?.scrollTo({ top: 0 });
      setRange({ start: 0, end: 40 }); // window resets per page
      saveScroll(p, 0);
    },
    [saveScroll],
  );

  // A new pending row was prepended (extract or paste-link import): switch to
  // the Extracted page and jump to the top, so the row is actually VISIBLE.
  // Before, an import could land above a scrolled-away viewport (or on a page
  // the row never shows on) and look like it failed.
  const lastImportRef = useRef(importSeq);
  useEffect(() => {
    if (importSeq === lastImportRef.current) return;
    lastImportRef.current = importSeq;
    restoreRef.current = null;
    setPage("extracted");
    setPageAnim((a) => ({ key: a.key + 1, dir: 0 }));
    scrollRef.current?.scrollTo({ top: 0 });
    setRange({ start: 0, end: 40 });
    saveScroll("extracted", 0);
  }, [importSeq, saveScroll]);

  // iOS Safari only applies :active while a touch listener exists — register a
  // no-op once so the press states (Transitions.dev button press) work.
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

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

  // Lazy details + warm audio for what's on screen (+ the timeline's sound).
  // Debounced so a fling through 1000 rows only asks for where it lands.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ids = visibleSounds.map((s) => s.id);
      const extra: string[] = [];
      if (timelineSound?.id) extra.push(timelineSound.id);
      if (activeId) extra.push(activeId);
      requestDetails([...ids, ...extra]);
      warmVisible(ids);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [visibleSounds, timelineSound?.id, activeId, requestDetails, warmVisible]);

  const EMPTY_MESSAGES: Record<LibraryPage, string> = {
    extracted: "Extract audio from a video to start your library.",
    favorites: "No favorites yet — hold a sound and tap the heart.",
    tiktok: "No TikTok sounds here yet.",
  };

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
          positionMV={positionMV}
          duration={timelineSound?.duration}
          isPlaying={isPlaying && activeId === timelineSound?.id}
          onPlay={() => timelineSound && togglePlay(timelineSound.id, true)}
          onSeek={seek}
        />

        <AudioControls />

        <ExtractActions
          onExtract={extract}
          onImport={importFromLink}
          onError={(msg) => notify(msg, "error")}
        />

        <FilterNest page={page} onSelect={selectPage} />
      </div>

      {/* scrollable table — one library page at a time, windowed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-[20px] pb-[20px]"
      >
        <div
          key={pageAnim.key}
          className={pageAnim.key > 0 ? "t-page-enter" : undefined}
          style={{ "--page-enter-x": String(pageAnim.dir) } as CSSProperties}
        >
          <AudioList
            sounds={visibleSounds}
            startIndex={range.start}
            totalCount={pageSounds.length}
            activeId={activeId}
            isPlaying={isPlaying}
            emptyMessage={EMPTY_MESSAGES[page]}
            favoritedId={lastFavoritedId}
            onPlay={togglePlay}
            onToggleFavorite={toggleFavorite}
            onRename={renameSound}
            onDelete={removeSound}
          />
        </div>
      </div>

      <Toaster />
    </div>
    </MotionConfig>
  );
}
