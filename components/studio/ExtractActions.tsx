"use client";

// The second segmented control, 1:1 from Figma 295:1485 (362x57) — same shell
// and segment geometry as 295:925:
//
//   shell   362x57, p-8, radius 26, fill #161618 + inset rim rgba(210,212,218,.2)
//   segment 160x41, radius 26, 20px icon + 16px/21 label
//   pressed accent fill #3597e2 + inset rim rgba(176,178,182,.4)
//
// Behaviour: the pressed segment takes the accent highlight and stays lit.
// "Extract audio" opens the file picker. "Paste link" reads the clipboard and
// imports straight away.
//
// Motion: Transitions.dev — "Tabs sliding" (pill follows the pressed segment),
// "Icon swap" for the link glyph, "Spinner" beside Paste link while an import
// is in flight, and "Toast" (via the provider) for failures.

import { useState } from "react";
import { flushSync } from "react-dom";
import { IconSwap } from "./IconSwap";
import { Spinner } from "./Spinner";
import { useSlidingPill } from "./useSlidingPill";

type Segment = "extract" | "paste";

export function ExtractActions({
  onExtract,
  onImport,
  onError,
}: {
  onExtract: () => void;
  onImport: (link: string) => Promise<void>;
  /** Clipboard-stage failures (empty clipboard, unsupported context). Errors
   *  from the import itself are already toasted by the provider. */
  onError?: (message: string) => void;
}) {
  const [pressed, setPressed] = useState<Segment | null>(null);
  const [busy, setBusy] = useState(false);
  const { containerRef, pillRef, register } = useSlidingPill(pressed);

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
    let importing = false;
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
        throw new Error("Clipboard read is unavailable in this context.");
      }
      const link = (await navigator.clipboard.readText()).trim();
      if (!link) throw new Error("Clipboard is empty.");
      importing = true;
      setBusy(true);
      await onImport(link);
    } catch (err) {
      // dismissed the paste prompt / empty clipboard / unsupported link:
      // release the selection so the control never stays lit on a no-op
      setPressed(null);
      console.error("Paste link failed:", err);
      if (!importing) {
        onError?.(err instanceof Error ? err.message : "Couldn't read the clipboard.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex w-full items-center justify-between rounded-[26px] p-[8px]"
      style={{ background: "var(--surface-fill)", boxShadow: "var(--surface-rim)" }}
    >
      <span
        ref={pillRef}
        aria-hidden
        className="t-tabs-pill"
        style={{
          top: 8,
          height: 41,
          borderRadius: 26,
          background: "var(--surface-fill-accent)",
          boxShadow: "var(--surface-rim-active)",
        }}
      />
      {segments.map(({ key, label, icon, iconOn }) => {
        const selected = pressed === key;
        return (
          <button
            key={key}
            ref={register(key)}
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
            className="btn-surface relative z-[1] flex h-[41px] w-[160px] cursor-pointer items-center justify-center gap-[5px] rounded-[26px]"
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
            <span className="relative text-[16px] leading-[21px] whitespace-nowrap text-[var(--text-light)]">
              {label}
            </span>
            {key === "paste" && (
              <Spinner
                size={16}
                visible={busy}
                label="Extracting"
                className="relative"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
