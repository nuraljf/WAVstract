"use client";

// The timeline card (Figma 323-4 › timeline). A scrubbable waveform with an
// accent progress reveal + playhead, a 7-label time strip, and a centered
// play button beside the elapsed / total readout. Everything that moves per
// frame is driven by the `positionMV` MotionValue — no React renders while the
// audio plays.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
  type MotionValue,
} from "motion/react";
import { Waveform } from "./Waveform";
import { MorphPlayPause } from "./MorphPlayPause";
import { NumberSubtle } from "./NumberSubtle";
import { fmtTime } from "@/lib/use-studio";
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Calm low waveform shown before any sound is loaded (white-10, non-interactive).
const PLACEHOLDER = Array.from({ length: 80 }, (_, i) =>
  0.12 + 0.18 * Math.abs(Math.sin(i * 0.7)) * Math.sin((i / 80) * Math.PI),
);

// The design's time strip ships EIGHT evenly-spaced timestamps (7 gaps).
const STRIP_LABELS = 8;

export type TimelineProps = {
  soundId?: string | null;
  peaks?: number[];
  positionMV: MotionValue<number>;
  duration?: number;
  isPlaying?: boolean;
  onPlay?: () => void;
  onSeek?: (seconds: number) => void;
};

export function Timeline({
  soundId,
  peaks,
  positionMV,
  duration = 0,
  isPlaying = false,
  onPlay,
  onSeek,
}: TimelineProps) {
  const hasSound = !!peaks && peaks.length > 0 && duration > 0;

  // The played fraction (0..1). The finger owns it while scrubbing; otherwise
  // it tracks the live MotionValue. Kept as its own MotionValue so the playhead
  // + accent clip update without re-rendering.
  const frac = useMotionValue(0);
  const scrubbing = useRef(false);
  const visRef = useRef<HTMLDivElement | null>(null);
  // Elapsed text re-renders ONLY when the displayed second changes (and only
  // this card re-renders — the provider no longer publishes 1 Hz position state).
  const [elapsed, setElapsed] = useState(0);
  const lastSecRef = useRef(-1);

  useMotionValueEvent(positionMV, "change", (p) => {
    if (!scrubbing.current && duration > 0) frac.set(clamp01(p / duration));
    const sec = Math.floor(p);
    if (sec !== lastSecRef.current) {
      lastSecRef.current = sec;
      setElapsed(sec);
    }
  });

  // On a sound switch, seat the fraction + readout immediately.
  useEffect(() => {
    if (!scrubbing.current) frac.set(0);
    lastSecRef.current = 0;
    setElapsed(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundId]);

  const fracFromPointer = useCallback((clientX: number) => {
    const el = visRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return clamp01((clientX - r.left) / r.width);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!hasSound || !onSeek) return;
    scrubbing.current = true;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    frac.set(fracFromPointer(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!scrubbing.current) return;
    frac.set(fracFromPointer(e.clientX));
  };
  const endScrub = () => {
    if (!scrubbing.current) return;
    scrubbing.current = false;
    if (onSeek && duration > 0) {
      const t = frac.get() * duration;
      positionMV.set(t); // park the head before the seek lands (no flash-back)
      onSeek(t);
    }
  };

  const clip = useTransform(frac, (f) => `inset(0 ${(1 - f) * 100}% 0 0)`);
  const headLeft = useTransform(frac, (f) => `${f * 100}%`);

  const ticks = Array.from({ length: STRIP_LABELS }, (_, i) =>
    hasSound ? fmtTime((duration * i) / (STRIP_LABELS - 1)) : "0:00",
  );

  return (
    <div
      className="w-full overflow-hidden rounded-[34px] px-[10px] py-[8px]"
      style={{ background: "var(--surface-fill)", boxShadow: "var(--surface-rim)" }}
    >
      <div className="flex flex-col items-center gap-[10px]">
        {/* visualizer + time strip (one 91px block in the design) */}
        <div className="flex w-full flex-col items-start gap-[5px]">
          <div className="relative h-[70px] w-full">
            <div
              ref={visRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endScrub}
              onPointerCancel={endScrub}
              className="relative mx-[9.5px] h-[70px] touch-none select-none"
              style={{ cursor: hasSound && onSeek ? "pointer" : "default" }}
            >
              {hasSound ? (
                <>
                  <div key={soundId ?? "wave"} className="absolute inset-0">
                    <Waveform peaks={peaks!} color="rgba(255,255,255,0.85)" build />
                    <motion.div className="absolute inset-0" style={{ clipPath: clip }}>
                      <Waveform peaks={peaks!} color="var(--accent)" />
                    </motion.div>
                  </div>
                  <motion.span
                    className="pointer-events-none absolute top-1/2 h-[50px] w-[2px] -translate-y-1/2 rounded-full bg-[var(--accent)]"
                    style={{ left: headLeft, marginLeft: -1 }}
                  />
                </>
              ) : (
                <Waveform peaks={PLACEHOLDER} color="rgba(255,255,255,0.12)" />
              )}
            </div>
          </div>

          {/* time strip — 8 labels, flush to both card edges */}
          <div className="flex w-full items-center justify-between text-[12px] leading-[16px] whitespace-nowrap text-[var(--text-light)]">
            {ticks.map((t, i) => (
              <span key={i} className="text-center">
                {t}
              </span>
            ))}
          </div>
        </div>

        {/* play + readout — 295:706 (play = the design's 40x40 accent instance) */}
        <div className="flex items-center justify-center gap-[10px]">
          <button
            type="button"
            onClick={onPlay}
            aria-label={isPlaying ? "Pause" : "Play"}
            data-selected="true"
            className="btn-surface btn-surface--icon flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-[34px]"
            style={{
              background: "var(--surface-fill-accent)",
              boxShadow: "var(--surface-rim-active)",
            }}
          >
            <MorphPlayPause playing={isPlaying} size={20} />
          </button>

          <p className="flex items-baseline text-[16px] leading-[21px] whitespace-nowrap text-[var(--text-light)]">
            <NumberSubtle value={elapsed} format={fmtTime} />
            <span className="text-[var(--text-inactive)]">&nbsp;/ {fmtTime(duration)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
