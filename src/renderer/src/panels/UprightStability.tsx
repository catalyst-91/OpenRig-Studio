// Will this upright tip? Shows the worst direction, the factor against overturning and practical fixes:
// ballast on the plate, an outrigger with ballast at its end (only where the floor behind is clear), a tie-back
// to a wall close behind, or a wider base. Each fix can be placed in the scene as a starting point.
import { useMemo } from 'react'
import { useStore, makeBox, makeTruss } from '../lib/store'
import type { Analysis } from '../engine/analysis'
import { STABILITY, compass, uprightStability, type StabilityOption } from '../engine/uprightStability'
import { trussEnds3 } from '../engine/joints'
import type { TrussObj } from '../lib/types'

export function UprightStabilityCard({ id, analysis }: { id: string; analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit), setStatus = useStore((s) => s.setStatus)
  const r = useMemo(() => uprightStability(project, analysis).find((x) => x.id === id), [project, analysis, id])
  if (!r) return null
  const tip = { x: Math.cos(r.tipDeg * Math.PI / 180), y: Math.sin(r.tipDeg * Math.PI / 180) }
  const place = (o: StabilityOption) => commit((p) => {
    const tower = p.objects.find((x): x is TrussObj => x.id === id && x.kind === 'truss')
    if (!tower || !o.at) return
    const layer = 'Ballast'
    if (!p.layers.some((l) => l.name === layer)) p.layers.push({ name: layer, visible: true, color: '#c9a227' })
    const blockH = Math.max(0.15, Math.min(1, (o.ballastKg ?? 0) / 2300 / 0.36)) // concrete, 0.6 m square
    if (o.kind === 'plate' || o.kind === 'outrigger') {
      const b = makeBox(`Ballast ${Math.ceil((o.ballastKg ?? 0) / 25) * 25} kg (${tower.name})`, { x: o.at.x, y: o.at.y, z: blockH / 2 + (o.kind === 'plate' ? 0.02 : 0) }, { x: 0.6, y: 0.6, z: blockH }, 'load', '#9aa0a6', layer)
      b.weightKg = Math.ceil((o.ballastKg ?? 0) / 25) * 25
      b.ballastFor = id
      p.objects.push(b)
    }
    if (o.kind === 'outrigger' && o.lengthM) {
      const base = trussEnds3(tower)[0]
      const back = { x: -tip.x, y: -tip.y }
      const t = makeTruss(tower.typeId, { x: base.x + back.x * STABILITY.plateM / 2, y: base.y + back.y * STABILITY.plateM / 2, z: 0.15 }, o.lengthM, `Outrigger (${tower.name})`)
      t.rot = { x: 0, y: 0, z: Math.atan2(back.y, back.x) * 180 / Math.PI }
      t.layer = layer
      t.ballastFor = id
      p.objects.push(t)
    }
  })
  const colour = r.ok ? '#3fae6a' : r.factor >= 1 ? '#e0b12c' : '#ef6b62'
  return <div className="scale-check" style={{ borderColor: colour }}>
    <p><b>Stability</b> <span style={{ color: colour }}>{r.ok ? 'stable' : r.factor >= 1 ? 'below the safety factor' : 'will tip'}</span></p>
    <div className="kv">
      <span>Worst direction</span><span>tipping {compass(tip)}</span>
      <span>Factor (needs {STABILITY.fos})</span><span style={{ color: colour }}>{r.factor >= 99 ? 'no overturning load' : r.factor.toFixed(2)}</span>
      <span>Stabilising / overturning</span><span>{r.stabilisingKgm} / {r.overturningKgm} kg·m</span>
      <span>Clear floor behind</span><span>{r.clearBehindM >= 12 ? 'over 12 m' : `${r.clearBehindM} m${r.behind ? ` to ${r.behind}` : ''}`}</span>
    </div>
    {r.eccentric.length > 0 && <p className="hint">Cantilevered off the head: {r.eccentric.map((e) => `${e.name} ${e.kg} kg at ${e.offsetM} m`).join(', ')}.</p>}
    <p className="hint">Sideways loads: {r.lateral.map((l) => `${l.source} ${l.kg} kg at ${l.atM.toFixed(1)} m`).join('; ')}.</p>
    {!r.ok && <>
      <p className="hint">Needs {r.shortfallKgm} kg·m more stabilising moment. Ways to get it:</p>
      <ul className="timeline-checks">{r.options.map((o, i) => <li key={i} className={o.feasible ? 'info' : 'warn'}>
        <b>{o.title}</b>. {o.detail}
        {o.feasible && (o.kind === 'plate' || o.kind === 'outrigger') && <> <button className="btn small" onClick={() => { place(o); setStatus(`${o.title}: placed on the Ballast layer. Check it against the real ballast available.`) }}>Place it</button></>}
      </li>)}</ul>
    </>}
    <p className="hint">Assumes a {STABILITY.plateM * 1000} mm base plate ({STABILITY.plateKg} kg), {STABILITY.notional * 100} % notional sideways load{project.weather?.on ? ' plus wind from the weather settings' : ''} and a factor of {STABILITY.fos} against overturning. Planning guidance only: have the final structure and ballast checked by a competent person to the supplier's data and local rules.</p>
  </div>
}
