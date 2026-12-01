// Inspector section for beam shaping: gobos, iris, focus, shutters, colour mixing and movement effects.
import { useEffect, useRef } from 'react'
import { useStore } from '../lib/store'
import type { FixtureObj } from '../lib/types'
import { GELS, GOBOS, colorToMix, drawMask, mixToColor } from '../library/gobos'
import { Field } from './ui'

function GoboThumb({ id }: { id?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (ref.current) drawMask(ref.current, { gobo: id }, 64) }, [id])
  return <canvas ref={ref} width={64} height={64} className="gobo-thumb" />
}

function Slider({ value, onChange, min = 0, max = 1, step = 0.01, fmt }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; fmt?: (v: number) => string }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1 }} />
      <span className="hint" style={{ margin: 0, minWidth: 36, textAlign: 'right' }}>{fmt ? fmt(value) : Math.round(value * 100) + '%'}</span>
    </span>
  )
}

export function BeamFields({ o, ids }: { o: FixtureObj; ids: string[] }) {
  const updateMany = useStore((s) => s.updateMany)
  const set = (fn: (f: FixtureObj) => void) => updateMany(ids, (x) => { if (x.kind === 'fixture') fn(x) })
  const sh = o.shutters ?? { top: 0, bottom: 0, left: 0, right: 0, angle: 0 }
  const mix = o.mix ?? colorToMix(o.beamColor, 'cmy')
  const fx = o.fx ?? { kind: 'none' as const, size: 20, speed: 0.25, offset: 0 }
  const setMix = (m: NonNullable<FixtureObj['mix']>) => set((f) => { f.mix = m; f.beamColor = mixToColor(m) })
  const labels = mix.mode === 'rgb' ? ['Red', 'Green', 'Blue'] : ['Cyan', 'Magenta', 'Yellow']
  return (
    <>
      <div className="section">
        <h4>Colour mixing</h4>
        <div className="seg" style={{ marginBottom: 6 }}>
          {(['cmy', 'rgb'] as const).map((m) => <button key={m} className={mix.mode === m ? 'on' : ''} onClick={() => setMix(colorToMix(o.beamColor, m))}>{m.toUpperCase()}</button>)}
          <span className="mix-swatch" style={{ background: o.beamColor }} title={o.beamColor} />
        </div>
        {(['a', 'b', 'c'] as const).map((k, i) => (
          <Field key={k} label={labels[i]}><Slider value={mix[k]} onChange={(v) => setMix({ ...mix, [k]: v })} /></Field>
        ))}
        <div className="gel-row">
          {GELS.map((g) => <button key={g.id} className="gel" title={g.name} style={{ background: g.color }} onClick={() => set((f) => { f.beamColor = g.color; f.mix = colorToMix(g.color, mix.mode); if (g.id !== 'open') f.color = g.id })} />)}
        </div>
      </div>
      <div className="section">
        <h4>Beam shaping</h4>
        <div className="gobo-grid">
          <button className={!o.gobo ? 'on' : ''} title="Open (no gobo)" onClick={() => set((f) => { delete f.gobo })}><GoboThumb /><span>Open</span></button>
          {GOBOS.map((g) => <button key={g.id} className={o.gobo === g.id ? 'on' : ''} title={g.name} onClick={() => set((f) => { f.gobo = g.id })}><GoboThumb id={g.id} /><span>{g.name}</span></button>)}
        </div>
        {o.gobo && <Field label="Gobo spin"><Slider value={o.goboSpin ?? 0} min={-180} max={180} step={5} fmt={(v) => `${v}°/s`} onChange={(v) => set((f) => { f.goboSpin = v })} /></Field>}
        <Field label="Iris"><Slider value={o.iris ?? 1} min={0.05} onChange={(v) => set((f) => { f.iris = v })} /></Field>
        <Field label="Focus"><Slider value={o.sharpness ?? 1} fmt={(v) => (v > 0.85 ? 'Sharp' : v < 0.3 ? 'Soft' : Math.round(v * 100) + '%')} onChange={(v) => set((f) => { f.sharpness = v })} /></Field>
        <div className="shutter-box">
          <ShutterDiagram s={sh} />
          <div style={{ flex: 1 }}>
            {(['top', 'bottom', 'left', 'right'] as const).map((k) => (
              <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><Slider value={sh[k]} max={0.45} onChange={(v) => set((f) => { f.shutters = { ...sh, [k]: v } })} fmt={(v) => Math.round(v * 200) + '%'} /></Field>
            ))}
            <Field label="Rotate"><Slider value={sh.angle ?? 0} min={-45} max={45} step={1} fmt={(v) => `${v}°`} onChange={(v) => set((f) => { f.shutters = { ...sh, angle: v } })} /></Field>
          </div>
        </div>
        {(o.shutters || o.gobo || (o.iris ?? 1) < 1 || (o.sharpness ?? 1) < 1) && <button className="btn small" onClick={() => set((f) => { delete f.shutters; delete f.gobo; delete f.iris; delete f.sharpness; delete f.goboSpin })}>Open beam</button>}
      </div>
      <div className="section">
        <h4>Movement</h4>
        <Field label="Effect">
          <select value={fx.kind} onChange={(e) => set((f) => { f.fx = { ...fx, kind: e.target.value as NonNullable<FixtureObj['fx']>['kind'] } })}>
            <option value="none">None (static)</option><option value="circle">Circle</option><option value="sweep">Pan sweep</option>
            <option value="tilt">Tilt sweep</option><option value="fan">Fan</option><option value="ballyhoo">Ballyhoo</option>
          </select>
        </Field>
        {fx.kind !== 'none' && <>
          <Field label="Size"><Slider value={fx.size} min={2} max={90} step={1} fmt={(v) => `${v}°`} onChange={(v) => set((f) => { f.fx = { ...fx, size: v } })} /></Field>
          <Field label="Speed"><Slider value={fx.speed} min={0.02} max={2} step={0.02} fmt={(v) => `${v.toFixed(2)} Hz`} onChange={(v) => set((f) => { f.fx = { ...fx, speed: v } })} /></Field>
          <Field label="Phase spread"><Slider value={fx.offset ?? 0} min={0} max={180} step={5} fmt={(v) => `${v}°`} onChange={(v) => set((f) => { f.fx = { ...fx, offset: v } })} /></Field>
          <p className="hint">Plays in the 3D view. Phase spread offsets each unit number for chases.</p>
        </>}
      </div>
    </>
  )
}

function ShutterDiagram({ s }: { s: NonNullable<FixtureObj['shutters']> }) {
  const r = 34
  return (
    <svg width={76} height={76} viewBox="-38 -38 76 76" className="shutter-svg" aria-label="Shutter preview">
      <defs><clipPath id="sh-clip"><circle r={r} /></clipPath></defs>
      <circle r={r} fill="#f4f1d0" />
      <g clipPath="url(#sh-clip)" transform={`rotate(${s.angle ?? 0})`} fill="#11141a">
        <rect x={-r} y={-r} width={2 * r} height={s.top * 2 * r} />
        <rect x={-r} y={r - s.bottom * 2 * r} width={2 * r} height={s.bottom * 2 * r} />
        <rect x={-r} y={-r} width={s.left * 2 * r} height={2 * r} />
        <rect x={r - s.right * 2 * r} y={-r} width={s.right * 2 * r} height={2 * r} />
      </g>
      <circle r={r} fill="none" stroke="#5b6573" />
    </svg>
  )
}
