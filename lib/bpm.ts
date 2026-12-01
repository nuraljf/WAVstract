// Tempo detection for the BPM slider (studio 4b). The classic web-audio
// approach: render a low-passed copy of the track offline (kick/bass energy
// only), pick amplitude peaks with a descending threshold, then histogram the
// intervals between nearby peaks — the dominant interval, folded into the
// 70–180 BPM octave, is the tempo.
//
// Works well on beat-driven music (the TikTok library's bread and butter);
// returns null for materials with no periodic energy (ambient pads, speech)
// so the caller can fall back to a neutral base.

const MIN_BPM = 70;
const MAX_BPM = 180;
const ANALYZE_SECONDS = 30; // middle slice — intros/outros mislead
const MIN_PEAKS = 15;

function pickPeaks(data: Float32Array, sampleRate: number): number[] {
  // descending threshold until we have enough peaks to histogram
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > max) max = v;
  }
  if (max === 0) return [];
  const minGap = Math.floor(sampleRate * 0.25); // ≥250ms apart (≤240 BPM)
  for (let th = 0.9; th >= 0.3; th -= 0.05) {
    const cut = th * max;
    const peaks: number[] = [];
    for (let i = 0; i < data.length; i++) {
      if (Math.abs(data[i]) >= cut) {
        peaks.push(i);
        i += minGap;
      }
    }
    if (peaks.length >= 40) return peaks;
    if (th <= 0.3 && peaks.length >= MIN_PEAKS) return peaks;
  }
  return [];
}

/** Detected tempo of a decoded track, or null when there's no confident beat. */
export async function detectBpm(buffer: AudioBuffer): Promise<number | null> {
  try {
    const sr = buffer.sampleRate;
    const total = buffer.length;
    const sliceLen = Math.min(total, Math.floor(ANALYZE_SECONDS * sr));
    const start = Math.max(0, Math.floor((total - sliceLen) / 2));

    // Offline render: source → 150Hz lowpass → mono destination. Faster than
    // realtime and keeps the beat energy while dropping melody/vocals.
    const offline = new OfflineAudioContext(1, sliceLen, sr);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    const lowpass = offline.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 150;
    lowpass.Q.value = 1;
    src.connect(lowpass);
    lowpass.connect(offline.destination);
    src.start(0, start / sr, sliceLen / sr);
    const rendered = await offline.startRendering();
    return bpmFromPcm(rendered.getChannelData(0), sr);
  } catch {
    return null; // detection is best-effort, never fatal
  }
}

/** The pure math half (peaks → interval histogram) — separated from the
 *  Web-Audio plumbing so it's testable headlessly. */
export function bpmFromPcm(data: Float32Array, sr: number): number | null {
  {
    const peaks = pickPeaks(data, sr);
    if (peaks.length < MIN_PEAKS) return null;

    // Histogram the intervals between each peak and its next few neighbours,
    // folded into the 70–180 octave (a half-time feel counts as its double).
    const counts = new Map<number, number>();
    const samples = new Map<number, number[]>();
    let totalIntervals = 0;
    for (let i = 0; i < peaks.length; i++) {
      for (let j = i + 1; j < Math.min(i + 10, peaks.length); j++) {
        let bpm = (60 * sr) / (peaks[j] - peaks[i]);
        // raw intervals faster than 200 BPM are artifacts of the peak
        // picker's minimum gap, not music — folding them in fakes a tempo
        if (bpm > 200) continue;
        while (bpm < MIN_BPM) bpm *= 2;
        while (bpm > MAX_BPM) bpm /= 2;
        if (bpm < MIN_BPM || bpm > MAX_BPM) continue;
        const key = Math.round(bpm);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const arr = samples.get(key);
        if (arr) arr.push(bpm);
        else samples.set(key, [bpm]);
        totalIntervals++;
      }
    }
    if (totalIntervals === 0) return null;

    // best bin including immediate neighbours (tempo drift spreads the bin)
    const windowScore = (key: number) =>
      (counts.get(key - 1) ?? 0) + (counts.get(key) ?? 0) + (counts.get(key + 1) ?? 0);
    let bestKey = 0;
    let bestScore = 0;
    for (const [key] of counts) {
      const score = windowScore(key);
      if (score > bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }
    // Real music (fills, syncopation, swing) spreads the histogram far more
    // than clean synthetic kicks — 0.055 accepts real songs (measured: a
    // typical edit lands ~0.077) while random non-periodic peaks stay below.
    if (bestScore / totalIntervals < 0.055) return null; // no dominant tempo

    // Octave disambiguation: a fast tempo's interval MULTIPLES all vote for
    // its half (170 → 85), while a genuinely slow tempo gives its double
    // almost no votes. If the double bin has real support, it's the truth.
    const doubled = bestKey * 2;
    if (doubled <= MAX_BPM && windowScore(doubled) >= 0.3 * bestScore) {
      bestKey = doubled;
      bestScore = windowScore(doubled);
    }

    const cluster = [
      ...(samples.get(bestKey - 1) ?? []),
      ...(samples.get(bestKey) ?? []),
      ...(samples.get(bestKey + 1) ?? []),
    ];
    const refined = cluster.reduce((a, b) => a + b, 0) / cluster.length;
    return Math.round(refined * 10) / 10;
  }
}
