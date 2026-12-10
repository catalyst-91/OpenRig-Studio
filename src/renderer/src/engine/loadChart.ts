// Checks one straight span against the maker's simply supported load table. The table only speaks for a level
// span on two supports with vertical load, held sideways as published. Anything else is reported as outside it.
//
// Each published load, with the truss's own weight, gives a bending and shear diagram the maker accepts at that
// span. This span is inside the table when its own diagrams sit under one of those, or under a weighted mix of them
// whose weights add up to one (the usual sum of load over allowable load). Between two published spans both rows
// must cover it.
import { Euler, Vector3 } from 'three'
import type { Project, TrussObj } from '../lib/types'
import { findTruss } from '../library/builtin'
import { snapshotId } from '../library/specRegistry'
import { spanChart, spanCharts, trussRecord } from '../library/structuralDb'
import type { Analysis } from './analysis'
import { isBeam, isCube, isVertical, trussAxis, trussEnds3 } from './joints'
import { structuralCoupler } from './rigHardwareSelection'
import type { SimpleSpanCase, SpanCase, SpanRow } from './structuralCatalogue'

/** Saved on a truss when someone confirms that the published conditions are met. The table is pinned with it. */
export interface ChartUse {
  restraintM?: number
  reference: string
  confirmed?: { at: string; signature: string; chart: SimpleSpanCase; selfKgM: number }
}
export interface ChartCondition { id: string; text: string; state: 'met' | 'failed' | 'confirm' }
export interface ChartCheck {
  chart: SimpleSpanCase
  /** the catalogue's present table, saved when the conditions are confirmed */
  current: SimpleSpanCase
  currentSelfKgM: number
  spanM: number
  /** demand over the published table; undefined when the span cannot be compared */
  util?: number
  atM?: number
  conditions: ChartCondition[]
  signature: string
  /** every condition met and confirmed for the present geometry: the result may stand in for a member rating */
  usable: boolean
  /** the profile has a table that depends on how often the main tube is held sideways */
  asksRestraint: boolean
  stale: boolean
  revised: boolean
}

type Point = { m: number; v: number } // kg·m, kg
const POINTS: Record<Exclude<SpanCase, 'udl'>, { key: 'centreKg' | 'thirdKg' | 'quarterKg' | 'fifthKg'; n: number }> = {
  centre: { key: 'centreKg', n: 1 }, third: { key: 'thirdKg', n: 2 }, quarter: { key: 'quarterKg', n: 3 }, fifth: { key: 'fifthKg', n: 4 }
}

/** Bending and shear along a simply supported span, both sides of every load. Exact statics. */
export function spanDemand(span: number, selfKgM: number, loads: { s: number; kg: number }[]): (Point & { s: number })[] {
  const left = selfKgM * span / 2 + loads.reduce((sum, l) => sum + l.kg * (span - l.s) / span, 0)
  const stations = new Set([0, span, ...loads.map((l) => l.s)])
  for (let i = 1; i < 20; i++) stations.add(span * i / 20)
  return [...stations].sort((a, b) => a - b).flatMap((s) => {
    const before = loads.filter((l) => l.s < s - 1e-9), here = loads.filter((l) => Math.abs(l.s - s) <= 1e-9)
    const v = left - selfKgM * s - before.reduce((sum, l) => sum + l.kg, 0)
    const m = left * s - selfKgM * s * s / 2 - before.reduce((sum, l) => sum + l.kg * (s - l.s), 0)
    const after = v - here.reduce((sum, l) => sum + l.kg, 0)
    return here.length ? [{ s, m, v: Math.abs(v) }, { s, m, v: Math.abs(after) }] : [{ s, m, v: Math.abs(v) }]
  })
}

/** Bending and shear of one published case at a fraction of its span. */
function caseAt(span: number, selfKgM: number, kg: number, n: number, x: number): Point {
  const s = x * span, at = Array.from({ length: n }, (_, i) => span * (i + 1) / (n + 1))
  const left = selfKgM * span / 2 + kg * n / 2
  const m = left * s - selfKgM * s * s / 2 - at.reduce((sum, a) => sum + (a < s ? kg * (s - a) : 0), 0)
  const shear = (edge: number) => Math.abs(left - selfKgM * s - kg * at.filter((a) => a < s + edge).length)
  return { m, v: Math.max(shear(-1e-6), shear(1e-6)) }
}

// weights in tenths for mixing the published cases, whole cases included
const mixes = (n: number, left = 10): number[][] => n === 1 ? [[left / 10]] : Array.from({ length: left + 1 }, (_, i) => i).flatMap((i) => mixes(n - 1, left - i).map((rest) => [i / 10, ...rest]))
const MIXES = new Map([1, 2, 3, 4, 5].map((n) => [n, mixes(n)]))

function rowUtil(row: SpanRow, selfKgM: number, factor: number, demand: { x: number; m: number; v: number }[]) {
  const cases: Point[][] = []
  if (row.udlKgM) cases.push(demand.map((d) => caseAt(row.spanM, selfKgM + row.udlKgM! * factor, 0, 0, d.x)))
  for (const { key, n } of Object.values(POINTS)) if (row[key]) cases.push(demand.map((d) => caseAt(row.spanM, selfKgM, row[key]! * factor, n, d.x)))
  let best = { util: Infinity, x: 0 }
  for (const weights of MIXES.get(cases.length)!) {
    let util = 0, x = 0
    for (let i = 0; i < demand.length && util < best.util; i++) {
      let m = 0, v = 0
      for (let c = 0; c < cases.length; c++) { m += weights[c] * cases[c][i].m; v += weights[c] * cases[c][i].v }
      const u = Math.max(demand[i].m > 1e-6 ? demand[i].m / Math.max(m, 1e-9) : 0, demand[i].v > 1e-6 ? demand[i].v / Math.max(v, 1e-9) : 0)
      if (u > util) { util = u; x = demand[i].x }
    }
    if (util < best.util) best = { util, x }
  }
  return best
}

/** Demand over the table for any set of vertical loads on one simple span, or undefined outside its span range. */
export function chartUtil(chart: SimpleSpanCase, chartSelfKgM: number, span: number, selfKgM: number, loads: { s: number; kg: number }[], factor = 1) {
  const rows = chart.rows
  if (span < rows[0].spanM - .001 || span > rows[rows.length - 1].spanM + .001) return undefined
  const below = [...rows].reverse().find((row) => row.spanM <= span + .001)!, above = rows.find((row) => row.spanM >= span - .001)!
  const demand = spanDemand(span, selfKgM, loads).map((d) => ({ x: d.s / span, m: d.m, v: d.v }))
  const worst = [...new Set([below, above])].map((row) => rowUtil(row, chartSelfKgM, factor, demand)).sort((a, b) => b.util - a.util)[0]
  return { util: worst.util, atM: worst.x * span }
}

const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

export function checkChart(p: Project, a: Pick<Analysis, 'trusses'>, t: TrussObj): ChartCheck | undefined {
  const record = trussRecord(t.typeId), charts = spanCharts(t.typeId)
  if (!charts.length || !record || t.piece || isVertical(t)) return undefined
  const type = findTruss(t.typeId)
  const masses = record.facts.filter((f) => f.field === 'massKgPerM').map((f) => Number(f.value))
  const conditions: ChartCondition[] = []
  const need = (id: string, ok: boolean, met: string, failed: string) => conditions.push({ id, text: ok ? met : failed, state: ok ? 'met' : 'failed' })
  const up = new Vector3(0, 0, 1).applyEuler(new Euler(...[t.rot.x, t.rot.y, t.rot.z].map((d) => d * Math.PI / 180) as [number, number, number]))
  need('level', isBeam(t) && Math.abs(trussAxis(t).z) < .01, 'Level span', 'The table covers level spans only.')
  need('roll', Math.abs(up.z) > .999, type.shape === 'ladder' ? 'Ladder stands on edge' : 'Section is upright',
    type.shape === 'ladder' ? 'The ladder is rolled. The table is for a ladder standing on edge.' : 'The section is rolled. The table has no rating for this angle.')
  if (type.shape === 'tri') conditions.push({ id: 'apex', text: 'The table does not say apex up or apex down. Confirm it applies to this way up.', state: 'confirm' })

  conditions.push({ id: 'loading', text: 'Confirm that loads sit centrally, do not twist the truss and enter at or near the brace joints.', state: 'confirm' })

  const result = a.trusses[t.id]
  const objects = new Map(p.objects.map((o) => [o.id, o]))
  const joined = (p.trussCouplers ?? []).filter((c) => c.b && (c.a.trussId === t.id || c.b.trussId === t.id))
  const couplers = joined.map((c) => {
    const mine = c.a.trussId === t.id ? c.a : c.b!, other = objects.get((c.a.trussId === t.id ? c.b! : c.a).trussId)
    return { s: mine.station, upright: other?.kind === 'truss' && isVertical(other), modelled: !!structuralCoupler(p, c) }
  })
  const stations = [...(result?.supports ?? []).map((s) => s.s), ...couplers.filter((c) => c.upright && c.modelled).map((c) => c.s)]
    .sort((x, y) => x - y).filter((s, i, all) => !i || s - all[i - 1] > .15)
  const [from = 0, to = 0] = [stations[0], stations[stations.length - 1]]
  const span = to - from
  const current = spanChart(t.typeId, stations.length === 2 ? span : undefined, t.chart?.restraintM)!
  // a confirmation holds one table: if the span or its sideways support now calls for another, it no longer counts
  const confirmedUse = t.chart?.confirmed, saved = confirmedUse?.chart.id === current.id ? confirmedUse : undefined
  const chart = saved?.chart ?? current
  const currentSelfKgM = Math.min(...masses), chartSelf = saved?.selfKgM ?? currentSelfKgM // the lower published mass gives the lower limit
  chart.conditions.confirm?.forEach((text, i) => conditions.push({ id: 'published-' + i, text, state: 'confirm' }))
  need('supports', stations.length === 2, 'Two supports, ' + span.toFixed(2) + ' m apart', 'The table needs exactly two supports. This span has ' + stations.length + '.')
  if (couplers.some((c) => !c.upright)) need('coupled', false, '', 'A coupler joins this span to another span, so its load is not known from the table.')
  if (couplers.some((c) => c.upright && !c.modelled)) need('coupler-data', false, '', 'A supporting coupler has no verified load transfer.')
  const loads = result?.loads ?? []
  const overhang = Math.max(from, t.length - to)
  need('overhang', stations.length < 2 || overhang <= .15 && loads.every((l) => l.s >= from - .02 && l.s <= to + .02), 'No loaded overhang',
    'The span overhangs its supports by ' + Math.round(overhang * 1000) + ' mm or carries load there. The table has no cantilever.')
  const ends = trussEnds3(t)
  const neighbour = p.objects.find((o): o is TrussObj => {
    if (o.kind !== 'truss' || o.id === t.id || o.directMount || o.ballastFor || o.piece === 'ring') return false
    const e = trussEnds3(o)
    if (isCube(o)) {
      const c = { x: (e[0].x + e[1].x) / 2, y: (e[0].y + e[1].y) / 2, z: (e[0].z + e[1].z) / 2 }
      const faces = o.triCorner && [o.triCorner.a, o.triCorner.b].filter((f) => f.length).map((f) => f.reduce<Vector3>((sum, q) => sum.add(q), new Vector3())
        .multiplyScalar(1 / f.length).applyEuler(new Euler(...[o.rot.x, o.rot.y, o.rot.z].map((d) => d * Math.PI / 180) as [number, number, number])).add(o.pos))
      return ends.some((end) => faces?.length ? faces.some((f) => gap(f, end) < .03) : gap(c, end) < findTruss(o.typeId).depth * .78)
    }
    return ends.some((end) => e.some((other) => gap(end, other) < .03))
  })
  need('simple', !neighbour, 'Ends are free of fixed joints', (neighbour?.name ?? '') + ' is joined to an end, so this is not a simple span.')
  need('mounting', !t.directMount, 'Hung or stood on supports', 'Directly mounted truss is outside the table.')
  need('vertical', !p.weather?.on, 'Vertical load only', 'Wind is switched on. The table has no sideways load.')
  const first = chart.rows[0].spanM, last = chart.rows[chart.rows.length - 1].spanM
  if (stations.length === 2) need('range', span >= first - .001 && span <= last + .001, 'Inside the published ' + first + ' to ' + last + ' m range', 'Outside the published ' + first + ' to ' + last + ' m range.')
  const limit = chart.conditions.maxUnrestrainedM
  if (limit) {
    const given = t.chart?.restraintM
    need('restraint', !!given && given > 0 && given <= limit + 1e-9, 'Main tube held sideways every ' + Math.round((given ?? 0) * 1000) + ' mm',
      'Enter how often the main tube is held sideways. Full values need ' + Math.round(limit * 1000) + ' mm or less.')
  }
  const factor = p.settings.designCode === 'ansi-e121' ? chart.conditions.ansiFactor ?? 1 : 1
  const extra = Math.max(1, p.settings.safetyFactorTruss || 1)
  const comparable = stations.length === 2 && span > 0
  const u = comparable ? chartUtil(chart, chartSelf, span, (Math.max(type.weightPerM, chartSelf) + (t.extraKg ?? 0)) * extra,
    loads.map((l) => ({ s: Math.max(0, Math.min(span, l.s - from)), kg: l.kg * extra })), factor) : undefined
  const signature = snapshotId('chart:' + t.id, [t.typeId, t.length, t.rot, stations.map((s) => Math.round(s * 100)), t.chart?.restraintM ?? null, t.chart?.reference.trim() ?? '', chart.id])
  const confirmed = !!saved && saved.signature === signature && !!t.chart?.reference.trim()
  const agreed: Record<string, string> = { apex: 'Way up confirmed for this table', loading: 'Loads confirmed central, at or near brace joints' }
  if (confirmed) for (const c of conditions) if (c.state === 'confirm') { c.state = 'met'; c.text = agreed[c.id] ?? c.text.replace(/^Confirm that (.)(.*?)\.?$/, (_, first: string, rest: string) => 'Confirmed: ' + first + rest) }
  const plain = (c: SimpleSpanCase) => JSON.stringify([c.rows, c.conditions])
  return {
    chart, current, currentSelfKgM, spanM: span, util: u?.util, atM: u && from + u.atM, conditions, signature,
    usable: confirmed && !!u && conditions.every((c) => c.state === 'met'),
    asksRestraint: charts.some((c) => !!c.conditions.maxUnrestrainedM),
    stale: !!confirmedUse && !confirmed, revised: !!saved && plain(saved.chart) !== plain(current)
  }
}
