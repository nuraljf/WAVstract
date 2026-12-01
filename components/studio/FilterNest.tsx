"use client";

// The page list above the table (Figma 323-4 › filter nest, 2026-07 pass):
// three library pages, right-aligned —
//   • Extracted (folder, 324:898) — file extracts + paste-link imports
//   • Favorites (heart, 324:890) — favorited sounds from any page
//   • TikTok (logo, 367:7) — the bulk favorites import, ONLY on this page
// The selected page wraps its icon in the dark glass pill; unselected pages
// are bare icons at 65% opacity (no glass, no fill). The old "Filter" text
// button is gone from the design.

import { LiquidGlass } from "@/components/liquid-glass";
import { PressableScale } from "./PressableScale";

export type LibraryPage = "extracted" | "favorites" | "tiktok";

// 2026-09 redesign (Figma 295:1609): three 40x40 buttons, 5px apart, right
// aligned. The selected page is the design's dark-2 pill; unselected pages are
// bare 20px glyphs already tinted text/light-inactive by the design.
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
  return (
    <div className="flex w-full items-center justify-end gap-[5px]" role="tablist">
      {PAGES.map(({ key, label, icon, iconOn }) => {
        const selected = page === key;
        return (
          <button
            key={key}
            type="button"
            aria-label={label}
            aria-selected={selected}
            data-selected={selected ? "true" : undefined}
            onClick={() => onSelect(key)}
            className="btn-surface flex size-[40px] cursor-pointer items-center justify-center rounded-[34px]"
            style={
              selected
                ? {
                    background: "var(--surface-fill-dark2)",
                    boxShadow: "var(--surface-rim-active)",
                  }
                : undefined
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={selected ? iconOn : icon} alt="" width={20} height={20} />
          </button>
        );
      })}
    </div>
  );
}
