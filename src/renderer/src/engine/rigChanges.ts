// "What changed in my rig": compare an original venue sheet with a revised one (house points, room
// and stage outlines, doors and marked areas) and list the motors and objects each change touches.
import type { Project, SceneObj, Underlay } from '../lib/types'
import { trussEnds } from './analysis'
import { drawingPointChanges } from './venueDiscrepancies'
import type { DrawingPoint, VenueDrawingMark } from './venueDrawing'
import { pointInPolygon } from './roomOutline'

type P2 = { x: number; y: number }
export const toWorld = (u: Underlay) => { const a = u.rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return (q: DrawingPoint): P2 => ({ x: u.offset.x + q.x * c - q.y * s, y: u.offset.y + q.x * s + q.y * c }) }

const segDist = (q: P2, a: P2, b: P2) => {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy
  const t = L2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0
  return Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y)
}
export const distToOutline = (q: P2, poly: P2[]) => poly.length < 2 ? Infinity : Math.min(...poly.map((a, i) => segDist(q, a, poly[(i + 1) % poly.length])))

const samplesOf = (poly: P2[], step = 0.25) => {
  const out: P2[] = []
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / step)); for (let k = 0; k < n; k++) out.push({ x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n }) })
  return out
}
/** Largest and mean distance between two closed outlines (both ways), sampled every 0.25 m. */
export function outlineDeviation(a: P2[], b: P2[]) {
  const d = [...samplesOf(a).map((q) => distToOutline(q, b)), ...samplesOf(b).map((q) => distToOutline(q, a))]
  return { max: d.length ? Math.max(...d) : 0, mean: d.length ? d.reduce((x, y) => x + y, 0) / d.length : 0 }
}

const MARK_KINDS = new Set(['door', 'control', 'bar', 'buffet', 'dance-floor', 'photo-booth', 'screen', 'pillar', 'column', 'stage', 'riser'])
export interface MarkChange { kind: string; label: string; status: 'moved' | 'missing' | 'added' | 'resized'; distance?: number; was?: P2; now?: P2 }

/** Doors and marked areas matched by kind and label (or the nearest of the same kind within 2 m). */
export function markChanges(original: Underlay, revised: Underlay): { changes: MarkChange[]; seats: { before: number; after: number } } {
  const A = toWorld(original), B = toWorld(revised)
  const before = (original.venueDrawing?.marks ?? []).filter((m) => MARK_KINDS.has(m.kind))
  const after = (revised.venueDrawing?.marks ?? []).filter((m) => MARK_KINDS.has(m.kind))
  const used = new Set<VenueDrawingMark>(), changes: MarkChange[] = []
  for (const m of before) {
    const was = A(m)
    const pool = after.filter((o) => o.kind === m.kind && !used.has(o))
    const byLabel = pool.filter((o) => o.label === m.label && !/^(door|double door) \d+$/i.test(m.label))
    const near = (byLabel.length === 1 ? byLabel : pool).map((o) => ({ o, d: Math.hypot(B(o).x - was.x, B(o).y - was.y) })).sort((x, y) => x.d - y.d)[0]
    if (!near || near.d > (byLabel.length === 1 ? 15 : 2)) { changes.push({ kind: m.kind, label: m.label, status: 'missing', was }); continue }
    used.add(near.o)
    const resized = m.width && near.o.width && Math.abs(m.width - near.o.width) > 0.1
    if (near.d > 0.1) changes.push({ kind: m.kind, label: m.label, status: 'moved', distance: near.d, was, now: B(near.o) })
    else if (resized) changes.push({ kind: m.kind, label: m.label, status: 'resized', distance: Math.abs(m.width! - near.o.width!), was, now: B(near.o) })
  }
  for (const o of after) if (!used.has(o)) changes.push({ kind: o.kind, label: o.label, status: 'added', now: B(o) })
  const seats = (u: Underlay) => (u.venueDrawing?.marks ?? []).filter((m) => m.kind === 'chair').length
  return { changes, seats: { before: seats(original), after: seats(revised) } }
}

export interface Affected { id: string; name: string; reason: string; level: 'error' | 'warn' }

const footprint = (o: SceneObj): P2[] => {
  if (o.kind === 'truss' && o.piece !== 'cube' && o.piece !== 'ring') { const [a, b] = trussEnds(o); return [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b] }
  return [o.pos]
}
const isVenue = (o: SceneObj) => o.kind === 'box' && (!!o.venueMarker || o.layer.startsWith('Venue walls'))

/** Everything the revision touches: changed points, walls that moved onto the rig, rig now outside the room, new doors blocked. */
export function drawingChanges(p: Project, original: Underlay, revised: Underlay) {
  const pts = drawingPointChanges(original, revised, 0.05)
  const A = toWorld(original), B = toWorld(revised)
  const outline = (u: Underlay, k: 'room' | 'stage', W: (q: DrawingPoint) => P2) => u.venueDrawing?.[k]?.outline.map(W) ?? []
  const roomA = outline(original, 'room', A), roomB = outline(revised, 'room', B)
  const stageA = outline(original, 'stage', A), stageB = outline(revised, 'stage', B)
  const outlines = (['room', 'stage'] as const).map((k) => {
    const a = k === 'room' ? roomA : stageA, b = k === 'room' ? roomB : stageB
    if (!a.length || !b.length) return { key: k, missing: !a.length && !b.length ? 'neither' : !a.length ? 'original' : 'revised', max: 0, mean: 0 }
    return { key: k, missing: undefined, ...outlineDeviation(a, b) }
  })
  const marks = markChanges(original, revised)
  const affected: Affected[] = []
  const add = (o: SceneObj, reason: string, level: Affected['level'] = 'warn') => { if (!affected.some((x) => x.id === o.id && x.reason === reason)) affected.push({ id: o.id, name: o.name, reason, level }) }
  const changedPoint = new Map(pts.rows.filter((r) => r.status !== 'Unchanged').map((r) => [r.point.id, r]))
  for (const o of p.objects) {
    if (isVenue(o)) continue
    if (o.kind === 'hoist' && o.housePointId && changedPoint.has(o.housePointId)) {
      const r = changedPoint.get(o.housePointId)!
      add(o, r.status === 'Missing from revised drawing' ? `house point ${r.point.label} is not on the revised drawing` :
        r.movement && r.movement > 0.05 ? `house point ${r.point.label} moved ${(r.movement * 1000).toFixed(0)} mm` :
        r.match && r.point.maxKg !== r.match.maxKg ? `house point ${r.point.label} rating changed ${r.point.maxKg ?? '?'} → ${r.match.maxKg ?? '?'} kg` : `house point ${r.point.label} changed`, 'error')
    }
    const fp = footprint(o)
    if (roomA.length > 2 && roomB.length > 2) {
      if (fp.some((q) => pointInPolygon(q, roomA)) && fp.some((q) => !pointInPolygon(q, roomB))) add(o, 'now outside the revised room outline', 'error')
      else if (fp.some((q) => distToOutline(q, roomB) < 0.4 && distToOutline(q, roomA) >= 0.4)) add(o, 'a revised wall now runs within 400 mm')
    }
    if (stageA.length > 2 && stageB.length > 2 && o.kind === 'box' && o.role === 'deck') {
      const corners: P2[] = [{ x: o.pos.x - o.size.x / 2, y: o.pos.y - o.size.y / 2 }, { x: o.pos.x + o.size.x / 2, y: o.pos.y + o.size.y / 2 }]
      if (corners.some((q) => pointInPolygon(q, stageA)) && corners.some((q) => !pointInPolygon(q, stageB) && distToOutline(q, stageB) > 0.2)) add(o, 'deck runs past the revised stage outline')
    }
    for (const d of marks.changes) {
      if (d.kind !== 'door' || !d.now || d.status === 'missing') continue
      if (fp.some((q) => Math.hypot(q.x - d.now!.x, q.y - d.now!.y) < 1.2) && (o.kind === 'box' || o.kind === 'speaker' || (o.kind === 'truss' && o.pos.z < 2.5))) add(o, `blocks ${d.label} (${d.status} on the revision)`)
    }
  }
  const counts = { points: pts.rows.filter((r) => r.status !== 'Unchanged').length + pts.added.length, marks: marks.changes.length, outlines: outlines.filter((o) => o.max > 0.1).length }
  return { points: pts, outlines, marks, affected, counts, roomA, roomB, stageA, stageB }
}

export const worldBounds = (us: Underlay[]) => {
  const pts: P2[] = []
  for (const u of us) { const W = toWorld(u), w = (u.widthM ?? 10) / 2, h = (u.heightM ?? 10) / 2; pts.push(W({ x: -w, y: -h }), W({ x: w, y: -h }), W({ x: w, y: h }), W({ x: -w, y: h })) }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}
