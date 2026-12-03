"use client";

// The second segmented control, 1:1 from Figma 295:1485 (362x57) — same shell
// and segment geometry as 295:925:
//
//   shell   362x57, p-8, radius 26, fill #161618 + inset rim rgba(210,212,218,.2)
//   segment 160x41, radius 26, 20px icon + 16px/21 label
//   pressed accent fill #3597e2 + inset rim rgba(176,178,182,.4)  ← same selected
//           treatment as the manipulator control (per Jonathan)
//
// Behaviour (Jonathan): it behaves like the top control — the pressed segment
// takes the accent highlight and stays lit. "Extract audio" opens the file
// picker. "Paste link" reads the clipboard and imports straight away; it does
// NOT reveal a link field (the old paste bar is erased from the design).
//
// The design defines no busy / error / empty-clipboard state, so none is drawn;
// failures are reported to the console and passed back to the caller.

import { useState } from "react";
import { flushSync } from "react-dom";

type Segment = "extract" | "paste";

export function ExtractActions({
  onExtract,
  onImport,
}: {
  onExtract: () => void;
  onImport: (link: string) => Promise<void>;
}) {
  const [pressed, setPressed] = useState<Segment | null>(null);

  const segments: { key: Segment; label: string; icon: string; iconOn: string }[] = [
    {
      key: "extract",
      label: "Extract audio",
      icon: "/icons/ic-extract.svg",
      iconOn: "/icons/ic-extract.svg", // shipped at text/light in both states
    },
    {
      key: "paste",
      label: "Paste link",
      icon: "/icons/ic-link.svg", // shipped at text/light-inactive
      iconOn: "/icons/ic-link-active.svg",
    },
  ];

  const handlePaste = async () => {
    // iOS shows its own "Paste" confirmation before readText() resolves. Commit
    // the selected state to the DOM SYNCHRONOUSLY first (flushSync), otherwise
    // the accent only lands after the user taps Apple's paste button and the
    // button looks dead underneath the system prompt.
    flushSync(() => setPressed("paste"));
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
        throw new Error("Clipboard read is unavailable in this context.");
      }
      const link = (await navigator.clipboard.readText()).trim();
      if (!link) throw new Error("Clipboard is empty.");
      await onImport(link);
    } catch (err) {
      // dismissed the paste prompt / empty clipboard / unsupported link:
      // release the selection so the control never stays lit on a no-op
      setPressed(null);
      console.error("Paste link failed:", err);
    }
  };

  return (
    <div
      className="flex w-full items-center justify-between rounded-[26px] p-[8px]"
      style={{ background: "var(--surface-fill)", boxShadow: "var(--surface-rim)" }}
    >
      {segments.map(({ key, label, icon, iconOn }) => {
        const selected = pressed === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={selected}
            data-selected={selected ? "true" : undefined}
            onClick={() => {
              if (key === "extract") {
                setPressed("extract");
                onExtract();
              } else {
                void handlePaste();
              }
            }}
            className="btn-surface relative flex h-[41px] w-[160px] cursor-pointer items-center justify-center gap-[5px] rounded-[26px]"
          >
            {selected && (
              <span
                className="absolute inset-0 rounded-[26px]"
                style={{
                  background: "var(--surface-fill-accent)",
                  boxShadow: "var(--surface-rim-active)",
                }}
              />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selected ? iconOn : icon}
              alt=""
              width={20}
              height={20}
              className="relative shrink-0"
            />
            <span className="relative text-[16px] leading-[21px] whitespace-nowrap text-[var(--text-light)]">
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
