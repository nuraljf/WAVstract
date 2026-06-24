import React, { useEffect, useMemo, useRef, useState } from 'react'

// ---------------------------------------------------------------------------
// Seven demo-card layouts for the WAVstract landing page. Each card is a
// stand-alone "live controller": play/pause, animated playhead, speed/pitch
// slider, gain slider, Save WAV. No real audio is wired up — the playhead
// is simulated so each design can be evaluated as a controller without the
// noise of full Web Audio plumbing.
// ---------------------------------------------------------------------------

const DURATION = 48
const PEAKS = Array.from({ length: 128 }, (_, i) => {
  const a = Math.sin(i * 0.21) * 0.45
  const b = Math.sin(i * 0.07 + 1.3) * 0.35
  const c = Math.sin(i * 0.53 + 2.7) * 0.2
  const env = Math.sin((i / 128) * Math.PI) * 0.85 + 0.15
  return Math.max(0.08, Math.min(1, Math.abs(a + b + c) * env + 0.12))
})

function fmt(t) {
  const m = Math.floor(t / 60)
  const r = Math.floor(t % 60)
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function useFakePlayhead(duration = DURATION) {
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [gain, setGain] = useState(1)
  const lastRef = useRef(0)
  useEffect(() => {
    if (!playing) return
    let raf
    lastRef.current = performance.now()
    const tick = (now) => {
      const dt = (now - lastRef.current) / 1000
      lastRef.current = now
      setTime((t) => {
        const next = t + dt * speed
        if (next >= duration) {
          setPlaying(false)
          return 0
        }
        return next
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, duration])
  const progress = Math.min(1, time / duration)
  return { playing, setPlaying, time, setTime, speed, setSpeed, gain, setGain, progress, duration }
}

// =============================================================================
// 01 · CASSETTE — A-SIDE
// Skeuomorphic tape deck. Cream/ivory plastic, two spinning reels, hardware
// transport buttons. Inspired by Type II audio cassettes and the
// "DEMO • A-SIDE" tag from the original mock.
// =============================================================================
function CassetteCard() {
  const ph = useFakePlayhead()
  return (
    <article style={{
      width: 680,
      borderRadius: 18,
      background: 'linear-gradient(180deg,#f3ead4 0%,#e6dcc1 100%)',
      boxShadow: '0 30px 80px -30px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.7)',
      padding: 28,
      color: '#1a1a17',
      fontFamily: '"Space Mono", ui-monospace, monospace',
      position: 'relative',
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ background: '#1a1a17', color: '#f3ead4', padding: '4px 10px', borderRadius: 4, fontSize: 11, letterSpacing: 2 }}>TYPE II · CrO₂</span>
          <span style={{ fontSize: 11, letterSpacing: 2, opacity: 0.6 }}>WAVSTRACT</span>
        </div>
        <div style={{ fontSize: 11, letterSpacing: 2, opacity: 0.6 }}>A · SIDE 01</div>
      </div>

      {/* Reels + tape window */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}>
        <Reel spinning={ph.playing} speed={ph.speed} />
        <div style={{
          flex: 1, height: 96, borderRadius: 8, background: '#1a1a17',
          padding: 12, position: 'relative', overflow: 'hidden',
          boxShadow: 'inset 0 4px 10px rgba(0,0,0,0.6)',
        }}>
          <TapeStrip peaks={PEAKS} progress={ph.progress} color="#f3ead4" />
        </div>
        <Reel spinning={ph.playing} speed={ph.speed} reverse />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16 }}>
        <div>
          <div style={{ fontFamily: '"DM Serif Display", Georgia, serif', fontSize: 28, lineHeight: 1, letterSpacing: -0.5 }}>evening-hum-loop</div>
          <div style={{ fontSize: 11, letterSpacing: 2, opacity: 0.55, marginTop: 6 }}>SAMPLE · 48 SEC · 16 BIT</div>
        </div>
        <div style={{ fontSize: 22, letterSpacing: 1, fontVariantNumeric: 'tabular-nums' }}>
          {fmt(ph.time)} <span style={{ opacity: 0.45 }}>/ {fmt(DURATION)}</span>
        </div>
      </div>

      {/* Transport */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <HardKey onClick={() => ph.setTime(Math.max(0, ph.time - 5))}>◀◀</HardKey>
        <HardKey
          wide
          highlight={ph.playing}
          onClick={() => ph.setPlaying(!ph.playing)}
        >
          {ph.playing ? '❚❚  PAUSE' : '▶  PLAY'}
        </HardKey>
        <HardKey onClick={() => { ph.setPlaying(false); ph.setTime(0) }}>■</HardKey>
        <HardKey onClick={() => ph.setTime(Math.min(DURATION, ph.time + 5))}>▶▶</HardKey>
        <div style={{ flex: 1 }} />
        <HardKey wide>↧ SAVE.WAV</HardKey>
      </div>

      {/* Pitch + gain rotary readouts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <Dial label="PITCH" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} format={(v) => `${v.toFixed(2)}×`} />
        <Dial label="GAIN" value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} format={(v) => `${Math.round(v * 100)}%`} />
      </div>
    </article>
  )
}

function Reel({ spinning, speed = 1, reverse = false }) {
  return (
    <div style={{
      width: 96, height: 96, borderRadius: '50%',
      background: 'radial-gradient(circle at 30% 30%, #4a463e 0%, #1a1a17 70%)',
      position: 'relative',
      boxShadow: '0 4px 10px rgba(0,0,0,0.4), inset 0 0 0 6px #0a0a08',
    }}>
      <div style={{
        position: 'absolute', inset: 18, borderRadius: '50%',
        background: 'radial-gradient(circle at 30% 30%, #2a2620 0%, #0a0a08 80%)',
        animation: spinning ? `spin ${2 / Math.max(0.1, speed)}s linear infinite ${reverse ? 'reverse' : ''}` : 'none',
      }}>
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <div key={deg} style={{
            position: 'absolute', left: '50%', top: '50%',
            width: 3, height: 24, background: '#1a1a17',
            transform: `translate(-50%, -50%) rotate(${deg}deg) translateY(-14px)`,
            borderRadius: 2,
          }} />
        ))}
        <div style={{
          position: 'absolute', left: '50%', top: '50%',
          width: 8, height: 8, borderRadius: '50%', background: '#f3ead4',
          transform: 'translate(-50%, -50%)',
        }} />
      </div>
    </div>
  )
}
function TapeStrip({ peaks, progress, color }) {
  return (
    <svg viewBox="0 0 600 72" width="100%" height="72" preserveAspectRatio="none">
      {peaks.map((v, i) => {
        const x = (i / peaks.length) * 600
        const h = v * 64
        return <rect key={i} x={x} y={36 - h / 2} width={600 / peaks.length - 0.5} height={h} fill={color} opacity={i / peaks.length < progress ? 1 : 0.35} />
      })}
      <line x1={progress * 600} x2={progress * 600} y1={0} y2={72} stroke="#ff5a3c" strokeWidth={1.5} />
    </svg>
  )
}
function HardKey({ children, onClick, wide, highlight }) {
  return (
    <button onClick={onClick} style={{
      flex: wide ? 1.4 : 'none',
      minWidth: 44, height: 36, borderRadius: 4,
      background: highlight ? '#ff5a3c' : 'linear-gradient(180deg,#2a2620 0%,#1a1a17 100%)',
      color: highlight ? '#fff' : '#f3ead4',
      fontFamily: '"Space Mono", monospace', fontSize: 11, letterSpacing: 2,
      border: '1px solid rgba(0,0,0,0.4)',
      boxShadow: '0 2px 0 rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.1)',
      cursor: 'pointer', padding: '0 12px',
    }}>{children}</button>
  )
}
function Dial({ label, value, min, max, step, onChange, format }) {
  const pct = (value - min) / (max - min)
  const angle = -135 + pct * 270
  return (
    <div style={{ background: 'rgba(0,0,0,0.06)', borderRadius: 10, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 14 }}>
      <div style={{
        width: 54, height: 54, borderRadius: '50%',
        background: 'conic-gradient(from -135deg, #1a1a17 0deg, #1a1a17 270deg, transparent 270deg)',
        position: 'relative',
        boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.5)',
      }}>
        <div style={{
          position: 'absolute', inset: 6, borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 30%, #f3ead4 0%, #d8ceaf 60%, #b8a988 100%)',
          boxShadow: '0 2px 4px rgba(0,0,0,0.3)',
          transform: `rotate(${angle}deg)`,
          transition: 'transform 0.15s',
        }}>
          <div style={{ position: 'absolute', top: 4, left: '50%', width: 2, height: 14, background: '#1a1a17', transform: 'translateX(-50%)' }} />
        </div>
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11, letterSpacing: 2 }}>{label}</span>
          <span style={{ fontSize: 11, letterSpacing: 1, fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
        </div>
        <input type="range" min={min} max={max} step={step} value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          style={{ width: '100%', marginTop: 6, accentColor: '#1a1a17' }} />
      </div>
    </div>
  )
}

// =============================================================================
// 02 · TERMINAL — wavstract@local
// Brutalist mono. Lime-on-black, ASCII waveform, command-line transport.
// =============================================================================
function TerminalCard() {
  const ph = useFakePlayhead()
  const cursor = useBlink()
  const asciiBars = useMemo(() => '▁▂▃▄▅▆▇█'.split(''), [])
  return (
    <article style={{
      width: 680, borderRadius: 6, background: '#0a0e0a', color: '#a8ff7a',
      fontFamily: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace',
      padding: '20px 24px', fontSize: 13, lineHeight: 1.55,
      border: '1px solid #1f2b1f',
      boxShadow: '0 40px 100px -40px rgba(168,255,122,0.15), inset 0 0 60px rgba(168,255,122,0.02)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5a7a5a', marginBottom: 10 }}>
        <span>wavstract@local ~ %</span>
        <span>{ph.playing ? '● REC.OUT' : '○ IDLE'}</span>
      </div>
      <div style={{ color: '#5a7a5a' }}>$ load <span style={{ color: '#a8ff7a' }}>./samples/evening-hum-loop.wav</span></div>
      <div style={{ color: '#5a7a5a', marginBottom: 14 }}>
        → decoded · 48.00s · 44.1kHz · stereo · <span style={{ color: '#fff' }}>OK</span>
      </div>

      {/* ASCII waveform */}
      <div style={{ background: '#000', padding: '14px 16px', borderRadius: 4, border: '1px solid #1f2b1f', marginBottom: 12, overflow: 'hidden' }}>
        <pre style={{ margin: 0, fontSize: 11, lineHeight: 1, color: '#a8ff7a', whiteSpace: 'pre', letterSpacing: 0 }}>
{PEAKS.slice(0, 64).map((v, i) => {
  const ch = asciiBars[Math.min(7, Math.floor(v * 8))]
  const past = i / 64 < ph.progress
  return <span key={i} style={{ opacity: past ? 1 : 0.35, color: i / 64 < ph.progress + 0.015 && i / 64 >= ph.progress ? '#fff' : undefined }}>{ch}</span>
})}
        </pre>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5a7a5a', fontSize: 10, marginTop: 6 }}>
          <span>00:00</span><span>00:12</span><span>00:24</span><span>00:36</span><span>00:48</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <TermBtn onClick={() => ph.setPlaying(!ph.playing)} primary>{ph.playing ? '[PAUSE]' : '[PLAY ]'}</TermBtn>
        <TermBtn onClick={() => { ph.setPlaying(false); ph.setTime(0) }}>[STOP ]</TermBtn>
        <TermBtn>[ SAVE.WAV ]</TermBtn>
        <div style={{ flex: 1 }} />
        <span style={{ alignSelf: 'center', color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
          [{fmt(ph.time)} / {fmt(DURATION)}]<span style={{ opacity: cursor ? 1 : 0 }}>▌</span>
        </span>
      </div>

      <TermSlider label="--pitch" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} fmtFn={(v) => `${v.toFixed(2)}x`} />
      <TermSlider label="--gain " value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} fmtFn={(v) => `${Math.round(v * 100)}%`} />

      <div style={{ color: '#5a7a5a', marginTop: 10 }}>$ <span style={{ color: '#a8ff7a' }}>_</span><span style={{ opacity: cursor ? 1 : 0 }}>▌</span></div>
    </article>
  )
}
function useBlink() {
  const [v, setV] = useState(true)
  useEffect(() => {
    const id = setInterval(() => setV((p) => !p), 530)
    return () => clearInterval(id)
  }, [])
  return v
}
function TermBtn({ children, onClick, primary }) {
  return (
    <button onClick={onClick} style={{
      background: primary ? '#a8ff7a' : 'transparent',
      color: primary ? '#0a0e0a' : '#a8ff7a',
      border: '1px solid #a8ff7a',
      fontFamily: 'inherit', fontSize: 12, padding: '6px 12px',
      cursor: 'pointer', letterSpacing: 1,
    }}>{children}</button>
  )
}
function TermSlider({ label, value, min, max, step, onChange, fmtFn }) {
  const pct = (value - min) / (max - min)
  const slots = 32
  const pos = Math.round(pct * (slots - 1))
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4 }}>
      <span style={{ color: '#5a7a5a' }}>{label}</span>
      <span style={{ position: 'relative', flex: 1, fontFamily: 'inherit', color: '#a8ff7a' }}>
        {'['}
        {Array.from({ length: slots }).map((_, i) => i === pos ? '◆' : '─').join('')}
        {']'}
        <input type="range" min={min} max={max} step={step} value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, cursor: 'pointer' }} />
      </span>
      <span style={{ color: '#fff', fontVariantNumeric: 'tabular-nums', minWidth: 56, textAlign: 'right' }}>{fmtFn(value)}</span>
    </div>
  )
}

// =============================================================================
// 03 · EDITORIAL — sample no. 001
// Magazine spread. Big italic display serif, asymmetric grid, drop-cap pun.
// =============================================================================
function EditorialCard() {
  const ph = useFakePlayhead()
  return (
    <article style={{
      width: 680, background: '#f5f0e8', color: '#1a1714',
      fontFamily: '"Fraunces", "Playfair Display", Georgia, serif',
      padding: '36px 40px', borderRadius: 2, position: 'relative',
      boxShadow: '0 30px 80px -30px rgba(0,0,0,0.4)',
      border: '1px solid rgba(0,0,0,0.06)',
    }}>
      {/* Masthead */}
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #1a1714', paddingBottom: 8, marginBottom: 24, fontFamily: '"Space Mono", monospace', fontSize: 10, letterSpacing: 3, textTransform: 'uppercase' }}>
        <span>The Wavstract Quarterly</span>
        <span>No. 001 · May 2026</span>
        <span>Sample · §A</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '3fr 2fr', gap: 32, alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontFamily: '"Space Mono", monospace', fontSize: 10, letterSpacing: 3, opacity: 0.55, marginBottom: 6 }}>FEATURE · DEMO · LIVE</div>
          <h2 style={{
            margin: 0, fontWeight: 400, fontStyle: 'italic',
            fontSize: 64, lineHeight: 0.95, letterSpacing: -1.5,
          }}>evening, <br/>hum &amp; loop.</h2>
          <p style={{ marginTop: 18, marginBottom: 0, fontSize: 14, lineHeight: 1.65, fontFamily: 'Georgia, serif', maxWidth: 320 }}>
            <span style={{ float: 'left', fontFamily: '"Fraunces", serif', fontSize: 58, lineHeight: 0.82, marginRight: 8, marginTop: 6, fontWeight: 500 }}>A</span>
            forty‑eight second study in soft static — extracted from video,
            re-exported as a single pristine WAV. Adjust pitch and gain
            below, then take it with you.
          </p>
        </div>

        <div>
          {/* Penned waveform */}
          <svg viewBox="0 0 240 120" width="100%" height={120}>
            <line x1={0} y1={60} x2={240} y2={60} stroke="#1a1714" strokeWidth={0.5} opacity={0.3} />
            <polyline
              points={PEAKS.map((v, i) => `${(i / PEAKS.length) * 240},${60 - v * 50}`).join(' ')}
              fill="none" stroke="#1a1714" strokeWidth={0.8}
            />
            <polyline
              points={PEAKS.map((v, i) => `${(i / PEAKS.length) * 240},${60 + v * 50}`).join(' ')}
              fill="none" stroke="#1a1714" strokeWidth={0.8}
            />
            <line x1={ph.progress * 240} x2={ph.progress * 240} y1={4} y2={116} stroke="#c83a1f" strokeWidth={1} />
          </svg>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 12, fontFamily: '"Space Mono", monospace', fontSize: 12, letterSpacing: 2 }}>
            <span style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(ph.time)}</span>
            <span style={{ opacity: 0.5 }}>/ {fmt(DURATION)}</span>
            <span style={{ flex: 1 }} />
            <button onClick={() => ph.setPlaying(!ph.playing)} style={{
              border: '1px solid #1a1714', background: ph.playing ? '#1a1714' : 'transparent', color: ph.playing ? '#f5f0e8' : '#1a1714',
              fontFamily: 'inherit', fontSize: 10, letterSpacing: 3, padding: '6px 12px', cursor: 'pointer',
            }}>{ph.playing ? '⏸ PAUSE' : '▶ LISTEN'}</button>
          </div>

          <div style={{ marginTop: 18, display: 'grid', gap: 12 }}>
            <EditorialSlider label="Pitch" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} fmtVal={(v) => `${v.toFixed(2)}×`} />
            <EditorialSlider label="Gain" value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} fmtVal={(v) => `${Math.round(v * 100)}%`} />
          </div>

          <button style={{
            marginTop: 20, width: '100%', padding: '10px 14px',
            background: '#1a1714', color: '#f5f0e8', border: 'none',
            fontFamily: '"Space Mono", monospace', fontSize: 11, letterSpacing: 4,
            cursor: 'pointer',
          }}>↓ TAKE THE WAV</button>
        </div>
      </div>

      <div style={{ marginTop: 28, paddingTop: 12, borderTop: '1px solid #1a1714', display: 'flex', justifyContent: 'space-between', fontFamily: '"Space Mono", monospace', fontSize: 10, letterSpacing: 3 }}>
        <span>p. 12</span>
        <span style={{ fontStyle: 'italic', fontFamily: '"Fraunces", serif', letterSpacing: 0 }}>— continued —</span>
        <span>WVSTRCT</span>
      </div>
    </article>
  )
}
function EditorialSlider({ label, value, min, max, step, onChange, fmtVal }) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: '"Space Mono", monospace', fontSize: 10, letterSpacing: 3, textTransform: 'uppercase', marginBottom: 4 }}>
        <span>{label}</span>
        <span>{fmtVal(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: '#1a1714' }} />
    </div>
  )
}

// =============================================================================
// 04 · RACK — brushed metal hi-fi unit
// Studio rack mount. Brushed steel finish, real knobs, LED meters,
// corner screws. Reads as a piece of physical hardware.
// =============================================================================
function RackCard() {
  const ph = useFakePlayhead()
  return (
    <article style={{
      width: 680, padding: '22px 26px', borderRadius: 10,
      background: 'linear-gradient(180deg,#3a3a3e 0%,#252528 100%)',
      color: '#e6e3d8',
      fontFamily: '"Inter", -apple-system, sans-serif',
      position: 'relative',
      boxShadow: '0 30px 80px -20px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.15)',
    }}>
      {/* Brushed-steel texture */}
      <div aria-hidden style={{
        position: 'absolute', inset: 0, borderRadius: 10, pointerEvents: 'none',
        background: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 3px)',
        mixBlendMode: 'overlay',
      }} />
      {[[10,10],[10,'auto'],[ 'auto',10],['auto','auto']].map(([l,t], i) => {
        const pos = {
          top: i < 2 ? 10 : undefined,
          bottom: i >= 2 ? 10 : undefined,
          left: i % 2 === 0 ? 10 : undefined,
          right: i % 2 === 1 ? 10 : undefined,
        }
        return <div key={i} style={{
          position: 'absolute', ...pos, width: 14, height: 14, borderRadius: '50%',
          background: 'radial-gradient(circle at 30% 30%, #888 0%, #222 80%)',
          boxShadow: 'inset 0 0 2px rgba(0,0,0,0.6)',
        }}>
          <div style={{ position: 'absolute', inset: '50% 2px auto 2px', height: 1.5, background: '#111', transform: 'translateY(-50%) rotate(35deg)' }} />
        </div>
      })}

      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, padding: '0 22px' }}>
        <div>
          <div style={{ fontSize: 11, letterSpacing: 4, opacity: 0.55, fontFamily: '"JetBrains Mono", monospace' }}>WAVSTRACT</div>
          <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, marginTop: -2 }}>WX-48 / Mono Loop Studio</div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <LED on={ph.playing} color="#ff3838" label="OUT" />
          <LED on color="#48d27a" label="PWR" />
        </div>
      </div>

      <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: '1fr 220px', gap: 18, padding: '0 22px' }}>
        {/* Oscilloscope panel */}
        <div style={{
          background: '#050a05', borderRadius: 6, padding: 14,
          border: '1px solid #000',
          boxShadow: 'inset 0 0 30px rgba(0,255,120,0.06), inset 0 2px 6px rgba(0,0,0,0.8)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#48d27a', fontFamily: '"JetBrains Mono", monospace', fontSize: 10, letterSpacing: 2, marginBottom: 8, opacity: 0.7 }}>
            <span>CH.A · evening-hum-loop</span>
            <span>{ph.playing ? 'PLAYING' : 'STANDBY'}</span>
          </div>
          <svg viewBox="0 0 420 80" width="100%" height={80}>
            <defs>
              <linearGradient id="rg" x1="0" x2="1">
                <stop offset="0" stopColor="#48d27a" />
                <stop offset="1" stopColor="#a8ff7a" />
              </linearGradient>
            </defs>
            <line x1={0} y1={40} x2={420} y2={40} stroke="#48d27a" strokeWidth={0.4} opacity={0.3} />
            {PEAKS.map((v, i) => {
              const x = (i / PEAKS.length) * 420
              return <rect key={i} x={x} y={40 - v * 36} width={420 / PEAKS.length - 0.4} height={v * 72} fill="url(#rg)" opacity={i / PEAKS.length < ph.progress ? 1 : 0.3} />
            })}
            <line x1={ph.progress * 420} x2={ph.progress * 420} y1={0} y2={80} stroke="#fff" strokeWidth={1} />
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#48d27a', fontFamily: '"JetBrains Mono", monospace', fontSize: 10, marginTop: 4, opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>
            <span>{fmt(ph.time)}</span>
            <span>—</span>
            <span>{fmt(DURATION)}</span>
          </div>
        </div>

        {/* Knob bank */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <RackKnob label="PITCH" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} format={(v) => `${v.toFixed(2)}x`} />
          <RackKnob label="GAIN" value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} format={(v) => `${Math.round(v * 100)}%`} />
          <button onClick={() => ph.setPlaying(!ph.playing)} style={{
            gridColumn: '1 / -1',
            background: ph.playing ? 'linear-gradient(180deg,#ff5050,#b02020)' : 'linear-gradient(180deg,#444,#222)',
            color: '#fff', border: '1px solid #000', borderRadius: 6,
            padding: '10px 14px', fontFamily: '"JetBrains Mono", monospace', fontSize: 11, letterSpacing: 3,
            cursor: 'pointer', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2), 0 2px 4px rgba(0,0,0,0.4)',
          }}>{ph.playing ? '■ STOP' : '▶ TRANSPORT'}</button>
          <button style={{
            gridColumn: '1 / -1',
            background: 'linear-gradient(180deg,#1a62ff,#0a3aaa)',
            color: '#fff', border: '1px solid #000', borderRadius: 6,
            padding: '10px 14px', fontFamily: '"JetBrains Mono", monospace', fontSize: 11, letterSpacing: 3,
            cursor: 'pointer', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.25), 0 2px 4px rgba(0,0,0,0.4)',
          }}>⤓ BOUNCE WAV</button>
        </div>
      </div>
    </article>
  )
}
function LED({ on, color, label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{
        width: 8, height: 8, borderRadius: '50%',
        background: on ? color : '#1a1a1a',
        boxShadow: on ? `0 0 6px ${color}, 0 0 12px ${color}88` : 'inset 0 0 2px rgba(0,0,0,0.8)',
      }} />
      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: 9, letterSpacing: 2, opacity: 0.7 }}>{label}</span>
    </div>
  )
}
function RackKnob({ label, value, min, max, step, onChange, format }) {
  const pct = (value - min) / (max - min)
  const angle = -135 + pct * 270
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 0' }}>
      <div style={{
        width: 64, height: 64, borderRadius: '50%',
        background: 'radial-gradient(circle at 30% 30%, #6a6a6e 0%, #1a1a1c 90%)',
        boxShadow: 'inset 0 2px 4px rgba(255,255,255,0.15), 0 4px 10px rgba(0,0,0,0.5)',
        position: 'relative', transform: `rotate(${angle}deg)`, transition: 'transform 0.1s',
      }}>
        <div style={{ position: 'absolute', top: 6, left: '50%', width: 3, height: 12, background: '#fff', transform: 'translateX(-50%)', borderRadius: 2, boxShadow: '0 0 4px rgba(255,255,255,0.5)' }} />
      </div>
      <div style={{ fontSize: 9, letterSpacing: 3, marginTop: 8, opacity: 0.8, fontFamily: '"JetBrains Mono", monospace' }}>{label}</div>
      <div style={{ fontSize: 11, fontFamily: '"JetBrains Mono", monospace', fontVariantNumeric: 'tabular-nums', color: '#a8ff7a', marginTop: 2 }}>{format(value)}</div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, cursor: 'ew-resize' }} />
    </div>
  )
}

// =============================================================================
// 05 · VAPORWAVE — wavstract.exe
// Late-90s synthwave. Pink + cyan + chrome, grid floor, scanlines.
// =============================================================================
function VaporCard() {
  const ph = useFakePlayhead()
  return (
    <article style={{
      width: 680, padding: 28, borderRadius: 18,
      background: 'linear-gradient(180deg,#1a0033 0%,#3a0066 50%,#0a0022 100%)',
      color: '#fff',
      fontFamily: '"VT323", "Courier New", monospace',
      position: 'relative', overflow: 'hidden',
      boxShadow: '0 40px 100px -20px #ff4dd255, 0 0 60px #00ffff22',
    }}>
      {/* Grid floor */}
      <div aria-hidden style={{
        position: 'absolute', inset: 0,
        background: `
          linear-gradient(180deg, transparent 60%, #ff4dd233 100%),
          linear-gradient(180deg, transparent 70%, #00ffff22 100%),
          repeating-linear-gradient(0deg, transparent 0 30px, #ff4dd244 30px 31px),
          repeating-linear-gradient(90deg, transparent 0 30px, #00ffff33 30px 31px)
        `,
        opacity: 0.5, pointerEvents: 'none',
      }} />
      {/* Scanlines */}
      <div aria-hidden style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'repeating-linear-gradient(0deg, transparent 0 2px, rgba(0,0,0,0.18) 2px 3px)',
      }} />

      <div style={{ position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 14, letterSpacing: 4, color: '#00ffff', textShadow: '0 0 8px #00ffff' }}>◇ WAVSTRACT.EXE ◇</span>
          <span style={{ fontSize: 12, color: '#ff4dd2', letterSpacing: 2 }}>v.86 ░░ now playing</span>
        </div>
        <h2 style={{
          margin: 0, fontFamily: '"Major Mono Display", "VT323", monospace',
          fontSize: 52, lineHeight: 1, letterSpacing: -1,
          color: '#fff',
          textShadow: '4px 0 #ff4dd2, -4px 0 #00ffff, 0 0 20px #ff4dd288',
        }}>EVENING HUM</h2>
        <div style={{ marginTop: 4, marginBottom: 18, fontSize: 18, color: '#ffd6ef', letterSpacing: 4 }}>▸ ＡＮ ＡＥＳＴＨＥＴＩＣ ＳＡＭＰＬＥ</div>

        {/* Wave panel */}
        <div style={{
          background: 'rgba(0,0,0,0.5)', border: '2px solid #ff4dd2',
          borderRadius: 4, padding: 14, boxShadow: '0 0 24px #ff4dd266, inset 0 0 24px #00ffff22',
          marginBottom: 16,
        }}>
          <svg viewBox="0 0 420 80" width="100%" height={80}>
            {PEAKS.map((v, i) => {
              const x = (i / PEAKS.length) * 420
              const past = i / PEAKS.length < ph.progress
              return <rect key={i} x={x} y={40 - v * 36} width={420 / PEAKS.length - 0.5} height={v * 72} fill={past ? '#00ffff' : '#ff4dd2'} opacity={past ? 1 : 0.7} />
            })}
            <line x1={ph.progress * 420} x2={ph.progress * 420} y1={0} y2={80} stroke="#fff" strokeWidth={2} style={{ filter: 'drop-shadow(0 0 4px #fff)' }} />
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ff4dd2', fontSize: 14, marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>
            <span>{fmt(ph.time)}</span><span>{fmt(DURATION)}</span>
          </div>
        </div>

        {/* Buttons */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
          <button onClick={() => ph.setPlaying(!ph.playing)} style={{
            background: '#ff4dd2', color: '#1a0033', border: 'none',
            padding: '12px 26px', fontFamily: 'inherit', fontSize: 20, letterSpacing: 4,
            cursor: 'pointer', borderRadius: 4,
            boxShadow: '0 0 16px #ff4dd2, inset 0 -3px 0 #b32a8d',
          }}>{ph.playing ? '▮▮ STOP' : '▶ PLAY'}</button>
          <button style={{
            flex: 1, background: 'transparent', color: '#00ffff', border: '2px solid #00ffff',
            padding: '12px 16px', fontFamily: 'inherit', fontSize: 18, letterSpacing: 3,
            cursor: 'pointer', borderRadius: 4,
            boxShadow: '0 0 16px #00ffff66',
          }}>↧ ＳＡＶＥ ・ＷＡＶ</button>
        </div>

        <VaporSlider label="PITCH" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} fmtVal={(v) => `${v.toFixed(2)}×`} color="#ff4dd2" />
        <VaporSlider label="GAIN" value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} fmtVal={(v) => `${Math.round(v * 100)}%`} color="#00ffff" />
      </div>
    </article>
  )
}
function VaporSlider({ label, value, min, max, step, onChange, fmtVal, color }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, letterSpacing: 4, color, marginBottom: 2 }}>
        <span>{label}</span>
        <span>{fmtVal(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: color }} />
    </div>
  )
}

// =============================================================================
// 06 · SWISS — bento grid
// Refined minimal. Light card, thin rule lines, tabular numerals,
// small caps labels. Whitespace doing the work.
// =============================================================================
function SwissCard() {
  const ph = useFakePlayhead()
  return (
    <article style={{
      width: 680, background: '#fafaf7', color: '#0a0a0a',
      fontFamily: '"Inter", "Helvetica Neue", sans-serif',
      borderRadius: 4, border: '1px solid #0a0a0a',
      position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr 220px', gridTemplateRows: 'auto auto auto', borderBottom: '1px solid #0a0a0a' }}>
        <Cell label="01 / TRACK">
          <div style={{ fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55 }}>Sample</div>
          <div style={{ fontSize: 22, lineHeight: 1.05, letterSpacing: -0.4, marginTop: 6, fontWeight: 600 }}>evening<br/>hum<br/>loop</div>
        </Cell>
        <Cell label="02 / WAVEFORM" pad={false}>
          <div style={{ height: 144, padding: '14px 20px' }}>
            <svg viewBox="0 0 600 116" width="100%" height="100%" preserveAspectRatio="none">
              {PEAKS.map((v, i) => {
                const x = (i / PEAKS.length) * 600
                const past = i / PEAKS.length < ph.progress
                return <rect key={i} x={x} y={58 - v * 52} width={1.5} height={v * 104} fill="#0a0a0a" opacity={past ? 1 : 0.22} />
              })}
              <line x1={ph.progress * 600} x2={ph.progress * 600} y1={0} y2={116} stroke="#ff3838" strokeWidth={1} />
            </svg>
          </div>
        </Cell>
        <Cell label="03 / TIME" borderR={false}>
          <div style={{ fontSize: 34, fontWeight: 700, fontVariantNumeric: 'tabular-nums', letterSpacing: -1 }}>{fmt(ph.time)}</div>
          <div style={{ fontSize: 13, opacity: 0.55, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>of {fmt(DURATION)}</div>
        </Cell>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr 1fr 220px', borderBottom: '1px solid #0a0a0a' }}>
        <Cell label="04 / PLAY">
          <button onClick={() => ph.setPlaying(!ph.playing)} style={{
            width: 56, height: 56, borderRadius: '50%',
            background: '#0a0a0a', color: '#fff', border: 'none', cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
          }}>{ph.playing ? '❚❚' : '▶'}</button>
        </Cell>
        <Cell label="05 / PITCH">
          <SwissSlider value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} fmtVal={(v) => `${v.toFixed(2)}×`} />
        </Cell>
        <Cell label="06 / GAIN">
          <SwissSlider value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} fmtVal={(v) => `${Math.round(v * 100)}%`} />
        </Cell>
        <Cell label="07 / EXPORT" borderR={false}>
          <button style={{
            background: 'transparent', border: '1px solid #0a0a0a', color: '#0a0a0a',
            padding: '8px 14px', fontFamily: 'inherit', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase',
            cursor: 'pointer',
          }}>Save .wav ↓</button>
        </Cell>
      </div>

      <div style={{ padding: '10px 20px', display: 'flex', justifyContent: 'space-between', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', opacity: 0.5 }}>
        <span>WAVstract / Demo Cell</span>
        <span>16-bit · 44.1 kHz · mono</span>
        <span>© 2026</span>
      </div>
    </article>
  )
}
function Cell({ label, children, pad = true, borderR = true }) {
  return (
    <div style={{
      borderRight: borderR ? '1px solid #0a0a0a' : 'none',
      padding: pad ? '14px 20px 16px' : 0,
      position: 'relative',
    }}>
      <div style={{ fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', opacity: 0.55, marginBottom: pad ? 10 : 0, padding: pad ? 0 : '10px 20px 0' }}>{label}</div>
      <div style={{ padding: pad ? 0 : 0 }}>{children}</div>
    </div>
  )
}
function SwissSlider({ value, min, max, step, onChange, fmtVal }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums', letterSpacing: -0.4 }}>{fmtVal(value)}</div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: '#0a0a0a', marginTop: 4 }} />
    </div>
  )
}

// =============================================================================
// 07 · AURORA — glassmorphic iOS
// Frosted glass over an aurora-gradient backdrop. Soft, tactile, modern.
// Closest to the "iOS hero" mock but more refined.
// =============================================================================
function AuroraCard() {
  const ph = useFakePlayhead()
  return (
    <div style={{
      width: 680, height: 460, borderRadius: 32, position: 'relative', overflow: 'hidden',
      background: 'linear-gradient(135deg,#0a1430 0%,#1a0a44 60%,#2a0a3a 100%)',
      boxShadow: '0 40px 100px -20px #1a62ff44',
    }}>
      {/* Aurora blobs */}
      <div aria-hidden style={{ position: 'absolute', width: 380, height: 380, top: -80, left: -80, borderRadius: '50%', background: 'radial-gradient(circle, #ff4d96 0%, transparent 70%)', filter: 'blur(40px)' }} />
      <div aria-hidden style={{ position: 'absolute', width: 380, height: 380, bottom: -120, right: -80, borderRadius: '50%', background: 'radial-gradient(circle, #4da8ff 0%, transparent 70%)', filter: 'blur(40px)' }} />
      <div aria-hidden style={{ position: 'absolute', width: 280, height: 280, top: '40%', right: '40%', borderRadius: '50%', background: 'radial-gradient(circle, #a855f7 0%, transparent 70%)', filter: 'blur(60px)' }} />

      {/* Glass card */}
      <article style={{
        position: 'absolute', inset: 24, borderRadius: 24,
        background: 'rgba(20,20,30,0.4)',
        backdropFilter: 'blur(40px) saturate(180%)',
        WebkitBackdropFilter: 'blur(40px) saturate(180%)',
        border: '1px solid rgba(255,255,255,0.12)',
        padding: 28, color: '#fff',
        fontFamily: '-apple-system, "SF Pro Display", BlinkMacSystemFont, sans-serif',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{
            background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: 999, padding: '4px 12px', fontSize: 11, letterSpacing: 1.5, fontWeight: 500,
          }}>● LIVE DEMO</span>
          <span style={{ fontSize: 12, opacity: 0.55 }}>WAVstract</span>
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ fontSize: 13, opacity: 0.55, letterSpacing: 1, fontWeight: 500 }}>NOW LOADED</div>
          <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.6, marginTop: 4 }}>evening-hum-loop</div>
          <div style={{ fontSize: 13, opacity: 0.55, marginTop: 2 }}>sample · drag a file to replace</div>
        </div>

        {/* Waveform tile */}
        <div style={{
          marginTop: 18, borderRadius: 16,
          background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.08)',
          padding: '16px 20px', height: 120,
        }}>
          <svg viewBox="0 0 600 80" width="100%" height={80} preserveAspectRatio="none">
            <defs>
              <linearGradient id="ag" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#ff4d96" />
                <stop offset="1" stopColor="#4da8ff" />
              </linearGradient>
            </defs>
            {PEAKS.map((v, i) => {
              const x = (i / PEAKS.length) * 600
              const past = i / PEAKS.length < ph.progress
              return <rect key={i} x={x} y={40 - v * 36} width={600 / PEAKS.length - 0.5} height={v * 72} rx={1.2}
                fill={past ? 'url(#ag)' : 'rgba(255,255,255,0.3)'} />
            })}
            <line x1={ph.progress * 600} x2={ph.progress * 600} y1={-4} y2={84} stroke="#fff" strokeWidth={1.5} />
          </svg>
        </div>

        {/* Transport row */}
        <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 16 }}>
          <button onClick={() => ph.setPlaying(!ph.playing)} style={{
            width: 56, height: 56, borderRadius: '50%',
            background: 'linear-gradient(180deg,#1a62ff,#0a3aaa)',
            border: 'none', color: '#fff',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
            cursor: 'pointer', boxShadow: '0 8px 24px -6px #1a62ffaa, inset 0 1px 0 rgba(255,255,255,0.3)',
          }}>{ph.playing ? '❚❚' : '▶'}</button>
          <div style={{ fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ fontSize: 22, fontWeight: 600 }}>{fmt(ph.time)}</span>
            <span style={{ opacity: 0.5 }}> / {fmt(DURATION)}</span>
          </div>
          <div style={{ flex: 1 }} />
          <button style={{
            background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)',
            color: '#fff', borderRadius: 999, padding: '12px 20px',
            fontSize: 13, fontWeight: 600, letterSpacing: 0.2, cursor: 'pointer',
            display: 'inline-flex', gap: 8, alignItems: 'center',
          }}>↓ Save WAV</button>
        </div>

        {/* Slider grid */}
        <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <AuroraSlider label="Speed & pitch" value={ph.speed} min={0.25} max={2} step={0.05} onChange={ph.setSpeed} fmtVal={(v) => `${v.toFixed(2)}×`} />
          <AuroraSlider label="Gain" value={ph.gain} min={0} max={10} step={0.1} onChange={ph.setGain} fmtVal={(v) => `${Math.round(v * 100)}%`} />
        </div>
      </article>
    </div>
  )
}
function AuroraSlider({ label, value, min, max, step, onChange, fmtVal }) {
  return (
    <div style={{
      background: 'rgba(0,0,0,0.18)', borderRadius: 12,
      border: '1px solid rgba(255,255,255,0.08)', padding: '10px 14px',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontSize: 11, opacity: 0.6, letterSpacing: 0.5, fontWeight: 500 }}>{label}</span>
        <span style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtVal(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: '#1a62ff', marginTop: 4 }} />
    </div>
  )
}

// =============================================================================
// PAGE WRAPPER
// =============================================================================
const ITEMS = [
  { id: '01', name: 'CASSETTE', notes: 'Skeuomorphic Type-II deck. Hardware transport, spinning reels, plastic finish.', Component: CassetteCard },
  { id: '02', name: 'TERMINAL', notes: 'CLI brutalist. ASCII waveform, monospace, lime-on-black.', Component: TerminalCard },
  { id: '03', name: 'EDITORIAL', notes: 'Magazine spread. Italic display serif, drop cap, masthead rule.', Component: EditorialCard },
  { id: '04', name: 'RACK · WX-48', notes: 'Studio hardware. Brushed steel, LEDs, real knobs, oscilloscope panel.', Component: RackCard },
  { id: '05', name: 'VAPOR', notes: 'Late-90s synthwave. Pink/cyan glow, grid floor, CRT scanlines.', Component: VaporCard },
  { id: '06', name: 'SWISS BENTO', notes: 'Refined minimal grid. 1px rules, small caps, tabular numerals.', Component: SwissCard },
  { id: '07', name: 'AURORA', notes: 'Glassmorphic iOS. Frosted blur over aurora gradient, soft tactile controls.', Component: AuroraCard },
]

export default function DemoCards() {
  useEffect(() => {
    if (document.getElementById('demo-fonts')) return
    const link = document.createElement('link')
    link.id = 'demo-fonts'
    link.rel = 'stylesheet'
    link.href = 'https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Fraunces:ital,wght@0,400;0,600;1,400&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Major+Mono+Display&family=Space+Mono:wght@400;700&family=VT323&display=swap'
    document.head.appendChild(link)
    const style = document.createElement('style')
    style.textContent = `@keyframes spin { to { transform: rotate(360deg) } }`
    document.head.appendChild(style)
  }, [])

  return (
    <div style={{
      minHeight: '100vh', background: '#0d0e12',
      padding: '64px 24px 120px',
      color: '#fff',
      fontFamily: '"Inter", -apple-system, sans-serif',
    }}>
      <header style={{ maxWidth: 720, margin: '0 auto 56px' }}>
        <div style={{ fontSize: 11, letterSpacing: 4, opacity: 0.5 }}>WAVSTRACT · LANDING · DEMO-CARD EXPLORATIONS</div>
        <h1 style={{ fontSize: 44, lineHeight: 1.05, fontWeight: 600, letterSpacing: -1, marginTop: 10 }}>
          Seven directions for the live demo card.
        </h1>
        <p style={{ fontSize: 16, opacity: 0.7, marginTop: 12, lineHeight: 1.5 }}>
          Each card below is a self-contained controller — play/pause, animated playhead, pitch and gain sliders, Save WAV — drawn in a different visual language. Pick one (or a hybrid) and we'll wire it to the real engine.
        </p>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 80 }}>
        {ITEMS.map(({ id, name, notes, Component }) => (
          <section key={id} style={{ width: 680, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, borderBottom: '1px solid rgba(255,255,255,0.12)', paddingBottom: 10 }}>
              <span style={{ fontSize: 12, letterSpacing: 3, opacity: 0.5 }}>{id}</span>
              <span style={{ fontSize: 18, fontWeight: 600, letterSpacing: -0.2 }}>{name}</span>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: 12, opacity: 0.6, fontStyle: 'italic' }}>{notes}</span>
            </div>
            <Component />
          </section>
        ))}
      </div>
    </div>
  )
}
