"use client";

// Manipulator segmented control, 1:1 from Figma 295:925 (362x57) + 295:1363 +
// 295:1284, composed as the design's "nest" (302:66, 362x128):
//
//   shell   362x57, p-8, radius 26, fill #161618 + inset rim rgba(210,212,218,.2)
//   segment 160x41, radius 26, 20px icon + 16px/21 label (text/light)
//   selected  accent fill #3597e2 + inset rim rgba(176,178,182,.4)
//   gap     10 between shell / readout / slider
//
// Motion: Transitions.dev — "Tabs sliding" (one accent pill follows the active
// segment; it was a hard swap before) and "Icon swap" (selected/unselected
// icons cross-fade with a scale + blur). Speed & Pitch is parked (still wired,
// just not in TABS).

import { useState } from "react";
import { useStudioControls } from "@/lib/use-studio";
import { ValueSlider } from "./ValueSlider";
import { IconSwap } from "./IconSwap";
import { useSlidingPill } from "./useSlidingPill";

type Manipulator = "volume" | "speed" | "bpm";

const SPEED_DETENTS = Array.from({ length: 13 }, (_, i) => +(0.4 + i * 0.1).toFixed(1));
const BPM_SPAN = 1.25; // slider covers base ÷1.25 … base ×1.25

const TABS: { key: Manipulator; label: string; icon: string; iconOn: string }[] = [
  {
    key: "volume",
    label: "Volume & Bass",
    icon: "/icons/ic-volume.svg",
    iconOn: "/icons/ic-volume-active.svg",
  },
  // the design's label reads "BMP"; the readout it ships reads "120 BPM"
  { key: "bpm", label: "BPM", icon: "/icons/ic-bpm.svg", iconOn: "/icons/ic-bpm-active.svg" },
];

export function AudioControls() {
  const { speed, volume, bpm, baseBpm, detecting, setSpeed, setVolume, setBpm } =
    useStudioControls();
  const [tab, setTab] = useState<Manipulator>("bpm"); // the state the frame depicts
  const bpmBase = baseBpm ?? 120;
  const { containerRef, pillRef, register } = useSlidingPill(tab);

  return (
    <div className="flex w-full flex-col items-center gap-[10px]">
      {/* 295:925 segmented control — sliding pill + icon swap */}
      <div
        ref={containerRef}
        role="tablist"
        aria-label="Manipulator"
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
        {TABS.map(({ key, label, icon, iconOn }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              ref={register(key)}
              type="button"
              role="tab"
              aria-selected={selected}
              data-selected={selected ? "true" : undefined}
              onClick={() => setTab(key)}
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
            </button>
          );
        })}
      </div>

      {/* the active manipulator */}
      <div className="w-full">
        {tab === "volume" && (
          <ValueSlider
            min={100}
            max={500}
            anchor={100}
            value={volume}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => setVolume(Math.round(v))}
          />
        )}
        {tab === "speed" && (
          <ValueSlider
            min={0.4}
            max={1.6}
            anchor={1}
            detents={SPEED_DETENTS}
            value={speed}
            format={(v) => `${v.toFixed(1)}x`}
            onChange={setSpeed}
          />
        )}
        {tab === "bpm" && (
          <ValueSlider
            min={bpmBase / BPM_SPAN}
            max={bpmBase * BPM_SPAN}
            scale="log"
            anchor={bpmBase}
            magnets={[bpmBase]}
            value={bpm}
            format={(v) => (detecting ? "· · ·" : `${Math.round(v)} BPM`)}
            onChange={setBpm}
          />
        )}
      </div>
    </div>
  );
}
