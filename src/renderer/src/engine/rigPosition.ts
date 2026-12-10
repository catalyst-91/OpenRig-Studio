// Flattens a truss position into one straight line for a shop drawing. Nothing is stored: every
// station comes from the model's own mounts and the same load stations the rigging checks use.
import type { FixtureObj, Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import type { Analysis } from './analysis'
import { isLocked } from './classes'
import { validateDraft } from './drafting'
import type { SheetItem } from './drawingSheets'
import { isCube, isVertical, trussAxis, trussEnds3 } from './joints'
import { chordLength, trussChords } from './trussChords'

export interface PositionRun { truss: TrussObj; from: number; length: number; /** drawn from its far end */ reversed: boolean }
export interface PositionCorner { at: number; width: number; angle: number; cube?: TrussObj }
export interface PositionItem {
  id: string; object?: SceneObj; truss: TrussObj; label: string
  /** metres from the truss's own start, as stored in the model */
  station: number
  /** metres along the flattened drawing */
  at: number
  kg?: number; tube?: string; support: boolean; mounted: boolean
}
export interface Position {
  runs: PositionRun[]; corners: PositionCorner[]; length: number; closed: boolean
  items: PositionItem[]; lines: { from: number; to: number; text: string }[]
  centre?: number; branches: string[]; warnings: Analysis['warnings']
}

const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const turnBetween = (a: PositionRun, b: PositionRun) => {
  const u = trussAxis(a.truss), v = trussAxis(b.truss), k = (a.reversed ? -1 : 1) * (b.reversed ? -1 : 1)
  return Math.round(Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) * k))) * 180 / Math.PI)
}
interface Link { truss: TrussObj; end: 0 | 1; cube?: TrussObj; width: number }

/** Trusses joined end to end with the one chosen, in order. Uprights and rings are drawn on their own. */
export function positionRuns(p: Project, trussId: string, connected = true) {
  const first = p.objects.find((o): o is TrussObj => o.kind === 'truss' && o.id === trussId)
  if (!first || isCube(first)) return undefined
  const all = p.objects.filter((o): o is TrussObj => o.kind === 'truss')
  const spans = all.filter((t) => !t.piece && !isVertical(t) && !t.ballastFor), cubes = all.filter(isCube)
  const branches = new Set<string>()
  const links = (t: TrussObj, end: 0 | 1): Link[] => {
    const at = trussEnds3(t)[end]
    for (const cube of cubes) {
      const axis = trussAxis(cube), half = cube.length / 2, reach = Math.max(half, findTruss(cube.typeId).depth / 2) + .1
      const centre = { x: cube.pos.x + axis.x * half, y: cube.pos.y + axis.y * half, z: cube.pos.z + axis.z * half }
      if (gap(at, centre) <= reach) return spans.flatMap((o) => o === t ? [] : ([0, 1] as const).filter((e) => gap(trussEnds3(o)[e], centre) <= reach).map((e) => ({ truss: o, end: e, cube, width: cube.length })))
    }
    return spans.flatMap((o) => o === t ? [] : ([0, 1] as const).filter((e) => gap(trussEnds3(o)[e], at) <= .1).map((e) => ({ truss: o, end: e, width: 0 })))
  }
  const heading = (t: TrussObj, out: 0 | 1) => { const a = trussAxis(t), k = out ? 1 : -1; return [a.x * k, a.y * k, a.z * k] }
  type Step = { truss: TrussObj; enter: 0 | 1; link?: Link }
  let closed = false
  const walk = (out: 0 | 1, seen: Set<string>) => {
    const steps: Step[] = []
    for (let t = first!, exit = out; ;) {
      const u = heading(t, exit)
      // at a junction of three or more, carry on along the straightest
      const found = links(t, exit).sort((a, b) => { const turn = (l: Link) => { const v = heading(l.truss, l.end ? 0 : 1); return -(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) }; return turn(a) - turn(b) })
      found.slice(1).forEach((l) => branches.add(l.truss.id))
      const next = found[0]
      if (!next) break
      if (seen.has(next.truss.id)) { if (next.truss === first) closed = true; break }
      seen.add(next.truss.id); steps.push({ truss: next.truss, enter: next.end, link: next })
      t = next.truss; exit = next.end ? 0 : 1
    }
    return steps
  }
  const seen = new Set([first.id]), joinable = connected && spans.includes(first)
  const ahead = joinable ? walk(1, seen) : [], behind = joinable && !closed ? walk(0, seen) : []
  let order: Step[] = [...[...behind].reverse().map((s, i, list): Step => ({ truss: s.truss, enter: s.enter ? 0 : 1, link: list[i - 1]?.link })), { truss: first, enter: 0, link: behind[0]?.link }, ...ahead]
  // read like the plan, from the audience: stage right to stage left, or downstage to upstage
  const reversedOrder = () => order.map((_, i) => { const s = order[order.length - 1 - i]; return { truss: s.truss, enter: s.enter ? 0 : 1, link: order[order.length - i]?.link } as Step })
  const start = trussEnds3(order[0].truss)[order[0].enter], last = order.at(-1)!, end = trussEnds3(last.truss)[last.enter ? 0 : 1]
  if (first.piece !== 'ring' && !isVertical(first) && !closed && (Math.abs(end.x - start.x) > .01 ? end.x < start.x : end.y < start.y - .01)) order = reversedOrder()
  const runs: PositionRun[] = [], corners: PositionCorner[] = []
  let at = 0
  for (const s of order) {
    const run = { truss: s.truss, from: 0, length: chordLength(s.truss), reversed: s.enter === 1 }
    if (runs.length) { corners.push({ at, width: s.link?.width ?? 0, angle: turnBetween(runs.at(-1)!, run), cube: s.link?.cube }); at += s.link?.width ?? 0 }
    run.from = at; at += run.length; runs.push(run)
  }
  runs.forEach((r) => branches.delete(r.truss.id))
  return { runs, corners, length: at, closed, branches: [...branches].map((id) => all.find((t) => t.id === id)!.name) }
}

export function flattenPosition(p: Project, a: Analysis, trussId: string, connected = true): Position | undefined {
  const base = positionRuns(p, trussId, connected)
  if (!base) return undefined
  const byId = new Map(p.objects.map((o) => [o.id, o])), items: PositionItem[] = [], lines: Position['lines'] = []
  let centre: number | undefined
  for (const r of base.runs) {
    const t = r.truss, flat = (s: number) => r.from + (r.reversed ? r.length - s : s), result = a.trusses[t.id] ?? a.ringLoads?.[t.id]
    const loads = result?.loads ?? a.uprightLoads?.[t.id] ?? [], tubes = trussChords(t)
    for (const o of p.objects) if (o.trussMount?.trussId === t.id) {
      const own = loads.filter((l) => l.id === o.id)
      items.push({ id: o.id, object: o, truss: t, label: o.name, station: o.trussMount.station, at: flat(o.trussMount.station), kg: own.length ? own.reduce((n, l) => n + l.kg, 0) : undefined,
        tube: tubes.find((c) => c.id === o.trussMount!.chord)?.label, support: false, mounted: true })
    }
    for (const l of loads) {
      const o = byId.get(l.id)
      // omitted from the paperwork, drawn from its mount, a corner or part of a line load
      if ((!o && !/:k\d+$/.test(l.id)) || o?.trussMount?.trussId === t.id || (o?.kind === 'truss' && isCube(o))) continue
      items.push({ id: l.id, object: o, truss: t, label: l.label, station: l.s, at: flat(l.s), kg: l.kg, support: false, mounted: false })
    }
    for (const s of result?.supports ?? []) {
      const o = byId.get(s.id), at = flat(s.s)
      if (o?.kind !== 'hoist' && a.hoists[s.id]) continue // a motor left out of the paperwork
      // one motor on a joint holds both ends
      if (!items.some((i) => i.support && i.id === s.id && Math.abs(i.at - at) < .6)) items.push({ id: s.id, object: o, truss: t, label: o?.name ?? s.id, station: s.s, at, kg: a.hoists[s.id]?.loadKg, support: true, mounted: false })
    }
    for (const l of t.lineLoads ?? []) { const [x, y] = [flat(l.from), flat(l.to)]; lines.push({ from: Math.min(x, y), to: Math.max(x, y), text: (l.label || 'Line load') + ' ' + l.kgPerM + ' kg/m' }) }
    const [e0, e1] = trussEnds3(t)
    if (t.piece !== 'ring' && e0.x * e1.x <= 0 && Math.abs(e1.x - e0.x) > .1 && centre === undefined) centre = flat(r.length * -e0.x / (e1.x - e0.x))
  }
  items.sort((x, y) => x.at - y.at || Number(y.support) - Number(x.support) || (x.tube ?? '').localeCompare(y.tube ?? '') || x.label.localeCompare(y.label, undefined, { numeric: true }))
  const ids = new Set([...base.runs.map((r) => r.truss.id), ...base.corners.flatMap((c) => c.cube?.id ?? []), ...items.map((i) => i.id)])
  return { ...base, items, lines, centre, warnings: a.warnings.filter((w) => w.id && ids.has(w.id) && w.level !== 'info') }
}

/** Number the lighting units along a position, left to right as drawn or the other way. */
export function numberPosition(p: Project, position: Position, options: { from: 'left' | 'right'; start: number; name?: string }) {
  if (!Number.isSafeInteger(options.start) || options.start < 1) throw new Error('Start from a whole number of 1 or more.')
  const ids = [...new Set(position.items.filter((i) => i.object?.kind === 'fixture' && !i.object.effectFixtureFor).map((i) => i.id))]
  if (!ids.length) throw new Error('There are no lighting units on this position.')
  if (options.from === 'right') ids.reverse()
  const draft = structuredClone(p)
  ids.forEach((id, i) => {
    const f = draft.objects.find((o): o is FixtureObj => o.kind === 'fixture' && o.id === id)
    if (!f) throw new Error('A unit on this position was removed.')
    if (isLocked(p, f)) throw new Error(f.name + ' is locked. Unlock it to renumber this position.')
    f.unit = options.start + i
    if (options.name?.trim()) f.position = options.name.trim()
  })
  return { draft, count: ids.length }
}

/** Move one mounted item along its truss. The station is the model's own, so 3D, plan and loads follow. */
export function moveStation(p: Project, objectId: string, station: number) {
  const draft = structuredClone(p), o = draft.objects.find((x) => x.id === objectId), t = draft.objects.find((x): x is TrussObj => x.kind === 'truss' && x.id === o?.trussMount?.trussId)
  if (!o?.trussMount || !t) throw new Error('Only items clamped to a tube can be moved from the drawing.')
  if (isLocked(p, o)) throw new Error(o.name + ' is locked.')
  if (!Number.isFinite(station) || station < 0 || station > chordLength(t)) throw new Error(t.name + ' is ' + Math.round(chordLength(t) * 1000).toLocaleString('en-GB') + ' mm long. Enter a station on it.')
  o.trussMount.station = station
  return validateDraft(p, draft)
}

// ---------- layout on the sheet ----------
export const MARGIN = 16
/** How the strip is scaled and folded into rows inside an item. */
export function positionLayout(item: Pick<SheetItem, 'w' | 'scale'>, length: number, unitMm: number) {
  const room = item.w - MARGIN * 2
  const perM = item.scale ? 1000 / item.scale / unitMm : room / Math.max(.1, length)
  const overlap = Math.min(.5, room / perM / 4), step = room / perM - overlap
  const rows = length * perM <= room + .5 ? 1 : Math.ceil((length - overlap) / step - 1e-6)
  return { perM, rows, room, step }
}
