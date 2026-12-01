"use client";

// Manipulator segmented control, 1:1 from Figma 295:925 (362x57) + 295:1363 +
// 295:1284, composed as the design's "nest" (302:66, 362x128):
//
//   shell   362x57, p-8, radius 26, fill #161618 + inset rim rgba(210,212,218,.2)
//   segment 160x41, radius 26, 20px icon + 16px/21 label (text/light)
//   selected  accent fill #3597e2 + inset rim rgba(176,178,182,.4)
//   gap     10 between shell / readout / slider
//
// The design defines two segments only ("Volume & Bass", "BPM") and no motion,
// so the state switch is instant — the old sliding pill + crossfade were
// old-design inventions and are erased. Speed & Pitch is parked (still wired,
// just not in TABS).

import { useState } from "react";
import { useStudio } from "@/lib/use-studio";
import { ValueSlider } from "./ValueSlider";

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
  const { activeId, speed, volume, bpm, baseBpm, setSpeed, setVolume, setBpm } = useStudio();
  const [tab, setTab] = useState<Manipulator>("bpm"); // the state the frame depicts
  const detecting = activeId !== null && baseBpm === null;
  const bpmBase = baseBpm ?? 120;

  return (
    <div className="flex w-full flex-col items-center gap-[10px]">
      {/* 295:925 segmented control */}
      <div
        className="flex w-full items-center justify-between rounded-[26px] p-[8px]"
        style={{ background: "var(--surface-fill)", boxShadow: "var(--surface-rim)" }}
      >
        {TABS.map(({ key, label, icon, iconOn }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              data-selected={selected ? "true" : undefined}
              onClick={() => setTab(key)}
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

      {/* the active manipulator */}
      <div className="w-full">
        {tab === "volume" && (
          <ValueSlider
            min={100}
            max={1000}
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
