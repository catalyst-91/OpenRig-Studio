// Linked reference drawings: read a changed file against the one already in the show, keep its origin,
// and replace only the reference. Nothing here ever moves or edits an authored object.
import type { HouseRigPoint, Project, SceneObj, SpeakerType, Underlay, Vec3 } from '../lib/types'
import { findSpeaker, findTruss } from '../library/builtin'
import type { DxfInfo } from '../library/underlay'
import { segmentDistance } from './conflicts'
import { housePointWorld } from './houseRigging'
import { isCube, trussEnds3 } from './joints'

type XY = { x: number; y: number }
export interface ReferenceLink {
  path: string; name: string; hash: string; readAt: string
  /** native Vectorworks file converted locally with Rodeo */
  rodeo?: boolean
  /** PDF page */
  page?: number
  dxf?: {
    /** file coordinates that sit at the reference's own 0,0 */
    origin: XY
    /** metres per file unit, with any alignment correction */
    scale: number
    /** the unit the file declared when last read */
    unit: number
    elevation?: boolean
    /** file layer → reference layer; an empty name leaves the layer out */
    layers: Record<string, string>
    /** rigging points as last read, in file coordinates */
    points: { id: string; label: string; x: number; y: number }[]
  }
}
/** Lines changed by the last update, local to the reference; or a compared picture for a PDF page */
export interface ReferenceRevision { date: string; show: boolean; added: number[]; removed: number[]; image?: string }
export interface ReferenceClash { layers: string[]; clearance: number; from?: number; to?: number }

export async function fingerprint(data: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function dxfLink(info: DxfInfo, points: HouseRigPoint[], layers: string[], origin: XY, scale: number, elevation: boolean): NonNullable<ReferenceLink['dxf']> {
  const on = new Set(layers)
  return { origin, scale, unit: info.unitScale, elevation: elevation || undefined, layers: Object.fromEntries(info.layers.map((l) => [l.name, on.has(l.name) ? l.name : ''])),
    points: points.map((p) => ({ id: p.id, label: p.label, x: p.x / scale + origin.x, y: p.y / scale + origin.y })) }
}

// ---------- comparing linework ----------
const CELL = .005, TOL = .0006
const count = (s: number[] = []) => Math.floor(s.length / 4)
/** Match lines between two flat [x1,y1,x2,y2,…] lists, whichever way round each was drawn. */
export function diffLines(before: number[], after: number[]) {
  const cells = new Map<string, number[]>(), used = new Uint8Array(count(before)), added: number[] = []
  const mid = (s: number[], i: number) => [Math.floor((s[i] + s[i + 2]) / 2 / CELL), Math.floor((s[i + 1] + s[i + 3]) / 2 / CELL)]
  for (let i = 0; i < before.length - 3; i += 4) { const k = mid(before, i).join(), list = cells.get(k); if (list) list.push(i); else cells.set(k, [i]) }
  const near = (a: number, b: number) => Math.abs(a - b) < TOL
  let same = 0
  for (let j = 0; j < after.length - 3; j += 4) {
    const [cx, cy] = mid(after, j)
    const match = (i: number) => !used[i / 4] && ((near(before[i], after[j]) && near(before[i + 1], after[j + 1]) && near(before[i + 2], after[j + 2]) && near(before[i + 3], after[j + 3])) ||
      (near(before[i], after[j + 2]) && near(before[i + 1], after[j + 3]) && near(before[i + 2], after[j]) && near(before[i + 3], after[j + 1])))
    let hit = cells.get(cx + ',' + cy)?.find(match)
    for (let d = 0; hit === undefined && d < 9; d++) if (d !== 4) hit = cells.get((cx + d % 3 - 1) + ',' + (cy + Math.floor(d / 3) - 1))?.find(match)
    if (hit === undefined) added.push(after[j], after[j + 1], after[j + 2], after[j + 3])
    else { used[hit / 4] = 1; same++ }
  }
  const removed: number[] = []
  for (let i = 0; i < before.length - 3; i += 4) if (!used[i / 4]) removed.push(before[i], before[i + 1], before[i + 2], before[i + 3])
  return { added, removed, same }
}

const moved = (s: number[], by: XY) => s.map((v, i) => v + (i % 2 ? by.y : by.x))
/** Find a shift that the whole drawing has made, if most of the old lines turn up again after it. */
export function wholeShift(before: number[], after: number[]): XY | undefined {
  const total = count(before)
  if (total < 3 || !after.length) return undefined
  const index = (s: number[]) => {
    const seen = new Map<string, XY | null>()
    for (let i = 0; i < s.length - 3; i += 4) {
      const flip = s[i + 2] < s[i] - 1e-6 || (Math.abs(s[i + 2] - s[i]) < 1e-6 && s[i + 3] < s[i + 1]), a = flip ? i + 2 : i, b = flip ? i : i + 2
      const key = Math.round((s[b] - s[a]) * 500) + ',' + Math.round((s[b + 1] - s[a + 1]) * 500)
      seen.set(key, seen.has(key) ? null : { x: s[a], y: s[a + 1] })
    }
    return seen
  }
  const old = index(before), votes = new Map<string, { n: number; by: XY }>()
  for (const [key, to] of index(after)) {
    const from = to && old.get(key)
    if (!from) continue
    const by = { x: to!.x - from.x, y: to!.y - from.y }, k = Math.round(by.x * 200) + ',' + Math.round(by.y * 200), v = votes.get(k)
    if (v) v.n++
    else votes.set(k, { n: 1, by })
  }
  const low = (s: number[]) => { const b = { x: Infinity, y: Infinity }; for (let i = 0; i < s.length; i += 2) { b.x = Math.min(b.x, s[i]); b.y = Math.min(b.y, s[i + 1]) } return b }
  const a = low(before), b = low(after)
  const options = [...[...votes.values()].sort((x, y) => y.n - x.n).slice(0, 3).map((v) => v.by), { x: b.x - a.x, y: b.y - a.y }]
  let best = { same: diffLines(before, after).same, by: undefined as XY | undefined }
  for (const by of options) {
    if (Math.hypot(by.x, by.y) < .001) continue
    const same = diffLines(moved(before, by), after).same
    if (same > best.same && same >= total * .6) best = { same, by }
  }
  return best.by
}

// ---------- planning an update ----------
export interface UpdateOptions { layers?: Record<string, string>; keepInPlace?: boolean; useNewUnits?: boolean }
export interface PointChange { id: string; label: string; status: 'moved' | 'renamed' | 'missing' | 'new'; by?: number; motors: string[] }
const generic = (label: string) => /^point \d+$/i.test(label.trim())
const flat = (segments: Record<string, number[]> = {}) => Object.values(segments).flat()

/** Work out what reading the changed file would do. `read` turns the file into reference linework at a given origin and scale. */
export function planUpdate(p: Project, u: Underlay, info: DxfInfo, read: (info: DxfInfo, layers: string[], scale: number, origin: XY) => Underlay, o: UpdateOptions = {}) {
  const link = u.link?.dxf
  if (!link) throw new Error('This drawing is not linked to a DXF file.')
  const unitsChanged = Math.abs(info.unitScale / link.unit - 1) > 1e-6, k = unitsChanged && o.useNewUnits !== false ? info.unitScale / link.unit : 1
  const scale = link.scale * k
  let origin = { x: link.origin.x / k, y: link.origin.y / k }
  const names = info.layers.map((l) => l.name), all = read(info, names, scale, origin), before = u.segments ?? {}
  // layers left out at import stay out; a renamed layer is recognised by its linework
  const known = { ...link.layers }, targets = new Set(Object.values(known).filter(Boolean))
  const skipped = new Set(Object.entries(known).filter(([, to]) => !to).map(([from]) => from))
  const shift = wholeShift(flat(before), flat(Object.fromEntries(names.filter((n) => !skipped.has(n)).map((n) => [n, all.segments?.[n] ?? []]))))
  if (shift && o.keepInPlace !== false) origin = { x: origin.x + shift.x / scale, y: origin.y + shift.y / scale }
  const placed = shift && o.keepInPlace !== false ? read(info, names, scale, origin) : all
  const fresh = names.filter((n) => !(n in known)), lost = [...targets].filter((t) => !names.some((n) => known[n] === t) && before[t]?.length)
  const suggested: Record<string, string> = {}
  for (const n of fresh) {
    const lines = placed.segments?.[n] ?? []
    const twin = lost.find((t) => !Object.values(suggested).includes(t) && diffLines(before[t], lines).same >= Math.max(1, count(before[t]) * .6))
    suggested[n] = twin ?? n
  }
  const map: Record<string, string> = Object.fromEntries(names.map((n) => [n, o.layers?.[n] ?? known[n] ?? suggested[n]]))

  const segments: Record<string, number[]> = {}, segments3D: Record<string, number[]> = {}
  for (const n of names) if (map[n]) {
    segments[map[n]] = [...segments[map[n]] ?? [], ...placed.segments?.[n] ?? []]
    if (placed.segments3D) segments3D[map[n]] = [...segments3D[map[n]] ?? [], ...placed.segments3D[n] ?? []]
  }
  const added: number[] = [], removed: number[] = []
  const layers = [...new Set([...Object.keys(before), ...Object.keys(segments)])].sort().map((name) => {
    const d = diffLines(before[name] ?? [], segments[name] ?? [])
    for (const v of d.added) added.push(v)
    for (const v of d.removed) removed.push(v)
    return { name, added: count(d.added), removed: count(d.removed), same: d.same }
  })

  // rigging points keep their IDs, so motors stay assigned; anything that changed needs reviewing again
  const picked = read(info, names.filter((n) => map[n]), scale, origin).rigPoints ?? [], taken = new Set<string>(), pairs = new Map<string, HouseRigPoint>()
  const was = link.points.map((q) => ({ ...q, x: (q.x - link.origin.x) * link.scale, y: (q.y - link.origin.y) * link.scale }))
  const pair = (test: (a: typeof was[number], b: HouseRigPoint) => boolean, unique = false) => {
    for (const a of was) {
      if (pairs.has(a.id)) continue
      const hits = picked.filter((b) => !taken.has(b.id) && test(a, b))
      if (!hits.length || (unique && (hits.length > 1 || was.filter((x) => !pairs.has(x.id) && test(x, hits[0])).length > 1))) continue
      pairs.set(a.id, hits[0]); taken.add(hits[0].id)
    }
  }
  const here = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) < .01
  pair((a, b) => a.label === b.label && here(a, b)); pair((a, b) => a.label === b.label && !generic(a.label), true); pair(here)
  const changes: PointChange[] = [], snapshot: typeof link.points = []
  const inFile = (q: XY) => ({ x: q.x / scale + origin.x, y: q.y / scale + origin.y })
  const motors = (id: string) => p.objects.filter((x) => x.kind === 'hoist' && x.housePointId === id).map((x) => x.name)
  const inUse = (id: string) => motors(id).length > 0 || !!p.venueSurvey?.pins.some((pin) => pin.rigPointId === id)
  const rigPoints = (u.rigPoints ?? []).flatMap((point): HouseRigPoint[] => {
    const old = was.find((x) => x.id === point.id), now = pairs.get(point.id)
    if (!old) return [point] // added by hand or read from a legend
    if (!now) {
      changes.push({ id: point.id, label: point.label, status: 'missing', motors: motors(point.id) })
      if (!point.selected && !inUse(point.id)) return []
      snapshot.push({ id: old.id, label: old.label, ...inFile(old) })
      return [{ ...point, selected: false }]
    }
    snapshot.push({ id: point.id, label: now.label, ...inFile(now) })
    const by = Math.hypot(now.x - old.x, now.y - old.y), renamed = now.label !== old.label && !(generic(now.label) && generic(old.label))
    if (by < .001 && !renamed) return [point]
    changes.push({ id: point.id, label: renamed ? point.label + ' → ' + now.label : point.label, status: by >= .001 ? 'moved' : 'renamed', by, motors: motors(point.id) })
    return [{ ...point, x: point.x + now.x - old.x, y: point.y + now.y - old.y, label: renamed ? now.label : point.label, selected: false }]
  })
  for (const b of picked) if (!taken.has(b.id)) { rigPoints.push(b); snapshot.push({ id: b.id, label: b.label, ...inFile(b) }); changes.push({ id: b.id, label: b.label, status: 'new', motors: [] }) }

  const shown = new Set(u.layersOn ?? Object.keys(before))
  const next: Underlay = { ...u, segments, segments3D: placed.segments3D ? segments3D : undefined, layersOn: Object.keys(segments).filter((n) => shown.has(n) || !(n in before)), rigPoints,
    link: { ...u.link!, dxf: { ...link, origin, scale, unit: unitsChanged && o.useNewUnits === false ? link.unit : info.unitScale, layers: { ...known, ...map }, points: snapshot } } }
  return { next, map, layers, added, removed, changes, shift, fresh, lost, unitsChanged }
}
export type UpdatePlan = ReturnType<typeof planUpdate>

/** Put a reviewed update in place. Only the reference itself is replaced. */
export function applyReference(p: Project, next: Underlay) {
  const i = p.underlays.findIndex((u) => u.id === next.id)
  if (i < 0) throw new Error('This drawing is no longer in the show.')
  const old = p.underlays[i]
  // where it sits and how it looks always come from the show
  p.underlays[i] = { ...next, offset: old.offset, rotation: old.rotation, z: old.z, opacity: old.opacity, visible: old.visible, color: old.color }
}

/** Link a drawing that was imported before links existed, by finding where its lines are in the file. */
export function linkExisting(u: Underlay, info: DxfInfo, read: (info: DxfInfo, layers: string[], scale: number, origin: XY) => Underlay): NonNullable<ReferenceLink['dxf']> {
  const layers = Object.keys(u.segments ?? {}), before = flat(u.segments), zero = { x: 0, y: 0 }
  const fit = read(info, info.layers.map((l) => l.name).filter((n) => layers.includes(n)), info.unitScale, zero), after = flat(fit.segments)
  const enough = (by: XY) => diffLines(moved(before, by), after).same >= Math.max(1, count(before) * .6)
  const by = enough(zero) ? zero : wholeShift(before, after)
  if (!by) throw new Error('This file does not match the drawing in the show. Import it as a new drawing and align it.')
  const origin = { x: by.x / info.unitScale, y: by.y / info.unitScale }, points = read(info, layers, info.unitScale, origin).rigPoints ?? []
  const own = points.flatMap((b) => { const a = u.rigPoints?.find((x) => here2(x, b)); return a ? [{ ...b, id: a.id }] : [] })
  return dxfLink(info, own, layers, origin, info.unitScale, !!u.segments3D)
}
const here2 = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) < .01

// ---------- clashes between the rig and reference linework ----------
export interface Clash { objectId: string; name: string; kind: SceneObj['kind']; underlayId: string; layer: string; gap: number; changed: boolean; heightKnown: boolean; at: Vec3 }
interface Footprint { path: XY[]; closed: boolean; solid: boolean; radius: number; z0: number; z1: number }

function footprint(o: SceneObj, p: Project, speakers: SpeakerType[]): Footprint | undefined {
  const at = { x: o.pos.x, y: o.pos.y }
  if (o.kind === 'truss') {
    const t = findTruss(o.typeId), half = Math.max(t.width ?? t.depth, t.depth) / 2
    if (o.piece === 'ring') return { path: Array.from({ length: 48 }, (_, i) => ({ x: at.x + (o.ringDiameter ?? o.length) / 2 * Math.cos(i * Math.PI / 24), y: at.y + (o.ringDiameter ?? o.length) / 2 * Math.sin(i * Math.PI / 24) })), closed: true, solid: false, radius: half, z0: o.pos.z - half, z1: o.pos.z + half }
    if (isCube(o)) return { path: [at], closed: false, solid: false, radius: half, z0: o.pos.z - half, z1: o.pos.z + half }
    const ends = trussEnds3(o)
    return { path: ends, closed: false, solid: false, radius: half, z0: Math.min(ends[0].z, ends[1].z) - half, z1: Math.max(ends[0].z, ends[1].z) + half }
  }
  if (o.kind === 'hoist') return { path: [at], closed: false, solid: false, radius: .15, z0: o.pos.z, z1: Math.max(o.pos.z, o.hookHeight ?? o.pos.z) }
  if (o.kind === 'fixture') { const d = p.fixtureTypes[o.typeId]?.dims; return d && { path: [at], closed: false, solid: false, radius: Math.max(d.w, d.d) / 2, z0: o.pos.z - d.h, z1: o.pos.z + d.h } }
  if (o.kind === 'speaker') { const d = findSpeaker(o.typeId, speakers)?.dims; return d && { path: [at], closed: false, solid: false, radius: Math.max(d.w, d.d) / 2, z0: -Infinity, z1: o.pos.z } }
  if (o.kind !== 'box' || o.venueMarker || o.layer.startsWith('Venue walls')) return undefined
  const a = o.rot.z * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return { path: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const lx = x * o.size.x / 2, ly = y * o.size.y / 2; return { x: at.x + lx * c - ly * s, y: at.y + lx * s + ly * c } }), closed: true, solid: true, radius: 0, z0: o.pos.z - o.size.z / 2, z1: o.pos.z + o.size.z / 2 }
}
const inside = (q: XY, path: XY[]) => path.reduce((hit, a, i) => { const b = path[(i + 1) % path.length]; return (a.y > q.y) !== (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x ? !hit : hit }, false)

/** Objects closer than the clearance to linework on the chosen layers. Plan only, unless the layer's height range is entered. */
export function referenceClashes(p: Project, speakers: SpeakerType[] = []): Clash[] {
  const shapes = p.objects.flatMap((o) => { const f = footprint(o, p, speakers); return f ? [{ o, f }] : [] }), out: Clash[] = []
  for (const u of p.underlays) if (u.clash?.layers.length && u.segments) {
    const { clearance, from, to } = u.clash, known = from !== undefined && to !== undefined
    const world = (x: number, y: number): Vec3 => ({ ...housePointWorld(u, { x, y } as HouseRigPoint), z: 0 })
    for (const layer of u.clash.layers) {
      const s = u.segments[layer] ?? []
      const isNew = new Uint8Array(count(s))
      if (u.revision?.added.length) { const keys = new Set<string>(); const key = (v: number[], i: number) => v.slice(i, i + 4).map((n) => n.toFixed(4)).join(); for (let i = 0; i < u.revision.added.length; i += 4) keys.add(key(u.revision.added, i)); for (let i = 0; i < s.length; i += 4) if (keys.has(key(s, i))) isNew[i / 4] = 1 }
      const lines = Array.from({ length: count(s) }, (_, i) => [world(s[i * 4], s[i * 4 + 1]), world(s[i * 4 + 2], s[i * 4 + 3])] as const)
      for (const { o, f } of shapes) {
        if (known && (f.z1 < from! || f.z0 > to!)) continue
        const reach = f.radius + clearance, x0 = Math.min(...f.path.map((q) => q.x)) - reach, x1 = Math.max(...f.path.map((q) => q.x)) + reach, y0 = Math.min(...f.path.map((q) => q.y)) - reach, y1 = Math.max(...f.path.map((q) => q.y)) + reach
        let gap = Infinity, changed = false, at: Vec3 = o.pos
        lines.forEach(([a, b], i) => {
          if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) return
          let d = f.solid && (inside(a, f.path) || inside(b, f.path)) ? 0 : Infinity
          for (let k = 0; d > 0 && k < Math.max(1, f.closed ? f.path.length : f.path.length - 1); k++) {
            const q = f.path[k], r = f.path[(k + 1) % f.path.length]
            d = Math.min(d, segmentDistance({ ...q, z: 0 }, { ...r, z: 0 }, a, b).dist)
          }
          d -= f.radius
          if (d >= clearance) return
          if (isNew[i]) changed = true
          if (d < gap) { gap = d; at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: 0 } }
        })
        if (gap < clearance) out.push({ objectId: o.id, name: o.name, kind: o.kind, underlayId: u.id, layer, gap: Math.max(0, gap), changed, heightKnown: known, at })
      }
    }
  }
  return out.sort((a, b) => a.gap - b.gap || a.name.localeCompare(b.name))
}
