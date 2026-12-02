// Hoist overview and load overview reports: one line per motor (where it is, what it holds, its load in
// the piece check and in the 3D frame, against its rating) and every load on every truss.
import type { Analysis } from '../engine/analysis'
import { solveFrame } from '../engine/frame3d'
import { findHoist } from '../library/builtin'
import type { HoistObj, Project, TrussObj } from '../lib/types'
import { escField, table } from './fieldReports'
import { plotSvg } from './plot'

const kg = (v: number) => `${Math.round(v).toLocaleString('en-GB')} kg`
const m3 = (v: number) => v.toFixed(2)

export function hoistOverviewPages(p: Project, a: Analysis) {
  const frame = solveFrame(p, a)
  const frameKg = new Map(frame.reactions.filter((r) => r.kind === 'hoist').map((r) => [r.id, r.worstKg]))
  const hoists = p.objects.filter((o): o is HoistObj => o.kind === 'hoist').sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }))
  const rows = hoists.map((h) => {
    const r = a.hoists[h.id]
    const dyn = h.dynamicFactor || p.settings.defaultDynamicFactor
    const fk = frameKg.get(h.id)
    const worst = Math.max(r?.loadKg ?? 0, fk ?? 0)
    const cap = h.typeId === 'tower-gs' ? undefined : findHoist(h.typeId).capacityKg
    const use = cap ? (worst * dyn) / cap : undefined
    return [h.pointName || h.name, h.typeId === 'tower-gs' ? 'Ground support' : findHoist(h.typeId).name, `${m3(h.pos.x)} / ${m3(h.pos.y)} / ${m3(h.pos.z)}`, escField((r?.sources ?? []).map((s) => s.from).join(', ') || '—'),
      kg(r?.loadKg ?? 0), fk !== undefined ? kg(fk) : '—', dyn.toFixed(2), cap ? kg(cap) : '—', use !== undefined ? `${Math.round(use * 100)} %` : '—', kg(r?.buildingKg ?? 0), r?.chainLength ? r.chainLength.toFixed(1) + ' m' : '—']
  })
  const total = hoists.reduce((s, h) => s + (a.hoists[h.id]?.buildingKg ?? 0), 0)
  return [
    { title: 'Hoist overview · plan', body: plotSvg(p, a, { kind: 'rigging', width: 1100, height: 640 }) },
    { title: 'Hoist overview', body: `<p>${hoists.length} motors · ${kg(total)} to the building in all. Positions in metres from the stage origin (x stage left, y upstage, z up). The frame load is the worst service case of the 3D frame check${frame.error ? ' (not solved: ' + escField(frame.error) + ')' : ''}.</p>` +
      table(['Point', 'Motor', 'x / y / z m', 'Holds', 'Hook load', 'Frame load', 'Dyn.', 'WLL', 'Use', 'To building', 'Chain'], rows) }
  ]
}

export function loadOverviewPages(p: Project, a: Analysis) {
  const trusses = p.objects.filter((o): o is TrussObj => o.kind === 'truss' && !!a.trusses[o.id]).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }))
  const summary = trusses.map((t) => {
    const r = a.trusses[t.id]
    const loads = r.loads.reduce((s, l) => s + l.kg, 0)
    return [t.name, t.typeId, t.length.toFixed(2) + ' m', kg(r.selfKg), kg(loads), kg(r.selfKg + loads), String(r.supports.length), `${Math.round(r.util * 100)} %`]
  })
  const detail = trusses.flatMap((t) => {
    const r = a.trusses[t.id]
    // a line load arrives as many small point loads: show it once
    const lines = (t.lineLoads ?? []).map((l) => [t.name, `${m3(l.from)} → ${m3(l.to)} m`, escField(l.label || 'Line load'), `${l.kgPerM} kg/m`, kg(l.kgPerM * Math.abs(l.to - l.from))])
    const points = r.loads.filter((l) => !l.id.endsWith(':ll')).sort((x, y) => x.s - y.s).map((l) => [t.name, m3(l.s) + ' m', escField(l.label), 'point', kg(l.kg)])
    return [...points, ...lines]
  })
  return [
    { title: 'Load overview', body: `<p>Flown ${kg(a.totals.flownKg)} · ground-supported ${kg(a.totals.groundKg)} · ${a.totals.fixtures} fixtures. Cable allowance ${p.settings.cableKgPerFixture} kg per fixture is included in each fixture load.</p>` +
      table(['Truss', 'Type', 'Length', 'Self weight', 'Loads', 'Total', 'Supports', 'Use'], summary) },
    { title: 'Load overview · loads on each truss', body: '<p>Position measured from the truss start.</p>' + table(['Truss', 'Position', 'Load', 'Kind', 'Weight'], detail) }
  ]
}
