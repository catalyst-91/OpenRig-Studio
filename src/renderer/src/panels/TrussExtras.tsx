// Inspector extras for the frame check: line loads along a span and guy wires on an upright.
import { clearance } from '../engine/uprightStability'
import { trussEnds3 } from '../engine/joints'
import type { Guy, LineLoad, TrussObj } from '../lib/types'
import { useStore } from '../lib/store'
import { Num } from './ui'

export function LineLoadsEditor({ o }: { o: TrussObj }) {
  const update = useStore((s) => s.updateObj)
  const list = o.lineLoads ?? []
  const put = (next: LineLoad[]) => update(o.id, { lineLoads: next.length ? next : undefined })
  const total = list.reduce((s, l) => s + l.kgPerM * Math.abs(Math.min(o.length, l.to) - Math.max(0, l.from)), 0)
  return (
    <div className="section">
      <h4>Line loads</h4>
      <p className="hint">Weight spread along part of the span: cable looms, drape, a run of LED tape or a pipe of lamps. Measured from the truss start.</p>
      {list.map((l, i) => (
        <div key={i} className="row" style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr auto', gap: 4, alignItems: 'center', marginBottom: 4 }}>
          <input value={l.label} placeholder="Label" onChange={(e) => put(list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <Num value={l.from} unit="m" step={0.25} min={0} max={o.length} onChange={(from) => put(list.map((x, j) => (j === i ? { ...x, from } : x)))} />
          <Num value={l.to} unit="m" step={0.25} min={0} max={o.length} onChange={(to) => put(list.map((x, j) => (j === i ? { ...x, to } : x)))} />
          <Num value={l.kgPerM} unit="kg/m" step={1} min={0} onChange={(kgPerM) => put(list.map((x, j) => (j === i ? { ...x, kgPerM } : x)))} />
          <button className="btn small" title="Remove" onClick={() => put(list.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div className="btns">
        <button className="btn small" onClick={() => put([...list, { from: 0, to: o.length, kgPerM: 5, label: 'Cable loom' }])}>Add line load</button>
        {list.length > 0 && <span className="hint">{total.toFixed(0)} kg in all</span>}
      </div>
    </div>
  )
}

/** Four guys from the head, at about 45° where the floor allows, shortened to clear walls and set pieces. */
export function defaultGuys(p: import('../lib/types').Project, o: TrussObj): Guy[] {
  const [a, b] = trussEnds3(o)
  const base = a.z <= b.z ? a : b, top = a.z <= b.z ? b : a
  const h = top.z - base.z
  return [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }].map((d, i) => {
    const room = clearance(p, base, d, new Set([o.id]), h * 1.2).m
    const r = Math.max(0.6 * h, Math.min(h, room - 0.3))
    return { anchor: { x: base.x + d.x * r, y: base.y + d.y * r, z: 0 }, wllKg: 500, label: `${o.name} guy ${['SL', 'SR', 'US', 'DS'][i]}` }
  })
}

export function GuysEditor({ o }: { o: TrussObj }) {
  const update = useStore((s) => s.updateObj)
  const project = useStore((s) => s.project)
  const list = o.guys ?? []
  const put = (next: Guy[]) => update(o.id, { guys: next.length ? next : undefined })
  const [a, b] = trussEnds3(o)
  const base = a.z <= b.z ? a : b
  return (
    <div className="section">
      <h4>Guy wires</h4>
      <p className="hint">Tension-only wires from the head down to a ground anchor or ballast block. The 3D frame check gives each wire's tension in every case and what its anchor has to hold. Guyed at the head, the upright buckles as a pinned column instead of a cantilever.</p>
      {list.length > 0 && <div className="hint" style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 1fr auto', gap: 4 }}><span /><span>Anchor x</span><span>Anchor y</span><span>WLL</span><span style={{ width: 28 }} /></div>}
      {list.map((gy, i) => {
        const dx = gy.anchor.x - base.x, dy = gy.anchor.y - base.y, r = Math.hypot(dx, dy)
        const ang = Math.atan2(o.length - gy.anchor.z, r) * 180 / Math.PI
        return (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 1fr auto', gap: 4, alignItems: 'center', marginBottom: 4 }}>
            <span className="hint" title={`${ang.toFixed(0)}° from the floor`}>{gy.label ?? `Guy ${i + 1}`}</span>
            <Num value={dx} unit="m" step={0.25} onChange={(v) => put(list.map((x, j) => (j === i ? { ...x, anchor: { ...x.anchor, x: base.x + v } } : x)))} />
            <Num value={dy} unit="m" step={0.25} onChange={(v) => put(list.map((x, j) => (j === i ? { ...x, anchor: { ...x.anchor, y: base.y + v } } : x)))} />
            <Num value={gy.wllKg} unit="kg" step={50} min={0} onChange={(wllKg) => put(list.map((x, j) => (j === i ? { ...x, wllKg } : x)))} />
            <button className="btn small" title="Remove" onClick={() => put(list.filter((_, j) => j !== i))}>✕</button>
          </div>
        )
      })}
      <div className="btns">
        {!list.length && <button className="btn small" onClick={() => put(defaultGuys(project, o))}>Add four guys</button>}
        <button className="btn small" onClick={() => put([...list, { anchor: { x: base.x + o.length * 0.8, y: base.y, z: 0 }, wllKg: 500, label: `${o.name} guy ${list.length + 1}` }])}>Add one guy</button>
      </div>
    </div>
  )
}
