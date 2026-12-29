"use client";

// The page list above the table (Figma 323-4 › filter nest, 2026-07 pass):
// three library pages, right-aligned —
//   • Extracted (folder) — file extracts + paste-link imports
//   • Favorites (heart) — favorited sounds from any page
//   • TikTok (logo) — the bulk favorites import, ONLY on this page
// The selected page wraps its icon in the dark-2 pill; unselected pages are
// bare icons. The old "Filter" text button is gone from the design.
//
// 2026-09 redesign (Figma 295:1609): three 40x40 buttons, 5px apart, right
// aligned. Motion: Transitions.dev — "Tabs sliding" (the dark-2 pill slides
// between pages) + "Icon swap" (selected/unselected glyphs cross-fade with a
// scale + blur).

import { IconSwap } from "./IconSwap";
import { useSlidingPill } from "./useSlidingPill";

export type LibraryPage = "extracted" | "favorites" | "tiktok";

const PAGES: { key: LibraryPage; label: string; icon: string; iconOn: string }[] = [
  {
    key: "extracted",
    label: "Extracted sounds",
    icon: "/icons/ic-filter.svg",
    iconOn: "/icons/ic-filter-active.svg",
  },
  {
    key: "favorites",
    label: "Favorite sounds",
    icon: "/icons/ic-heart.svg",
    iconOn: "/icons/ic-heart-active.svg",
  },
  {
    key: "tiktok",
    label: "TikTok sounds",
    icon: "/icons/ic-tiktok.svg",
    iconOn: "/icons/ic-tiktok-active.svg",
  },
];

export function FilterNest({
  page,
  onSelect,
}: {
  page: LibraryPage;
  onSelect: (page: LibraryPage) => void;
}) {
  const { containerRef, pillRef, register } = useSlidingPill(page);
  return (
    <div
      ref={containerRef}
      className="relative flex w-full items-center justify-end gap-[5px]"
      role="tablist"
      aria-label="Library page"
    >
      <span
        ref={pillRef}
        aria-hidden
        className="t-tabs-pill"
        style={{
          top: 0,
          height: 40,
          borderRadius: 34,
          background: "var(--surface-fill-dark2)",
          boxShadow: "var(--surface-rim-active)",
        }}
      />
      {PAGES.map(({ key, label, icon, iconOn }) => {
        const selected = page === key;
        return (
          <button
            key={key}
            ref={register(key)}
            type="button"
            aria-label={label}
            aria-selected={selected}
            role="tab"
            data-selected={selected ? "true" : undefined}
            onClick={() => onSelect(key)}
            className="btn-surface btn-surface--icon relative z-[1] flex size-[40px] cursor-pointer items-center justify-center rounded-[34px]"
          >
            <IconSwap
              state={selected ? "b" : "a"}
              size={20}
              a={
                // eslint-disable-next-line @next/next/no-img-element
                <img src={icon} alt="" width={20} height={20} draggable={false} />
              }
              b={
                // eslint-disable-next-line @next/next/no-img-element
                <img src={iconOn} alt="" width={20} height={20} draggable={false} />
              }
            />
          </button>
        );
      })}
    </div>
  );
}
