// Builds the room's furniture from a reviewed venue sheet: realistic chairs, round, oval, trestle and
// cocktail tables where the drawing shows them, and a lectern with a presenter on the stage.
import type { BoxObj, Project, Underlay, VenueModel } from '../lib/types'
import { makeBox } from '../lib/store'
import { pointInPolygon } from '../engine/roomOutline'
import type { DrawingPoint, VenueDrawingMark } from '../engine/venueDrawing'
import { MODEL_SIZE } from '../views/venueModels'

/** Stage height used when no drawing or note says otherwise. */
export const DEFAULT_STAGE_HEIGHT = 0.6
export const FURNITURE_LAYER = 'Venue furniture'
const SEATING_KINDS = new Set(['chair', 'table', 'long-table'])
export const isSeatingMark = (m: VenueDrawingMark) => SEATING_KINDS.has(m.kind)

const toWorld = (u: Underlay, q: DrawingPoint) => {
  const a = u.rotation * Math.PI / 180
  return { x: u.offset.x + q.x * Math.cos(a) - q.y * Math.sin(a), y: u.offset.y + q.x * Math.sin(a) + q.y * Math.cos(a) }
}
const centroid = (pts: DrawingPoint[]) => pts.reduce((c, q) => ({ x: c.x + q.x / pts.length, y: c.y + q.y / pts.length }), { x: 0, y: 0 })
const ensureLayer = (p: Project, name: string, color = '#b65729') => { if (!p.layers.some((l) => l.name === name)) p.layers.push({ name, visible: true, color }) }

function modelBox(p: Project, u: Underlay, name: string, model: VenueModel, at: DrawingPoint, floorZ: number, size: { x: number; y: number; z: number }, localDeg: number, mark?: VenueDrawingMark): BoxObj {
  const w = toWorld(u, at)
  const box = makeBox(name, { x: w.x, y: w.y, z: floorZ + size.z / 2 }, size, 'set', model.kind === 'presenter' ? '#2b3240' : '#6b4a3a', FURNITURE_LAYER)
  box.venueModel = model
  box.rot.z = ((u.rotation + localDeg) % 360 + 360) % 360
  if (mark) box.venueMarker = { underlayId: u.id, markId: mark.id, kind: mark.kind }
  p.objects.push(box)
  return box
}

/** Where people look: the stage, else a lectern or screen, else the top of the sheet. */
function audienceFocus(u: Underlay): DrawingPoint | undefined {
  const v = u.venueDrawing
  if (v?.stage) return centroid(v.stage.outline)
  const m = v?.marks.find((k) => k.kind === 'lectern') ?? v?.marks.find((k) => k.kind === 'screen')
  return m ? { x: m.x, y: m.y } : undefined
}

/** Distance from a point to the edge of a table mark (negative inside). */
function tableGap(t: VenueDrawingMark, q: DrawingPoint) {
  const L = t.width ?? 1.8, W = t.height ?? t.width ?? 1.8
  const a = -(t.angle ?? 0) * Math.PI / 180, dx = q.x - t.x, dy = q.y - t.y
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a)
  if (t.kind === 'table') return Math.hypot(lx / (L / 2), ly / (W / 2)) * Math.min(L, W) / 2 - Math.min(L, W) / 2
  return Math.max(Math.abs(lx) - L / 2, Math.abs(ly) - W / 2)
}

/** Top of the stage deck at a point, if one has been built there. */
export function stageTopAt(p: Project, at: { x: number; y: number }): number | undefined {
  let top: number | undefined
  for (const o of p.objects) {
    if (o.kind !== 'box' || o.layer !== 'Stage' || o.role !== 'deck') continue
    const a = -o.rot.z * Math.PI / 180, dx = at.x - o.pos.x, dy = at.y - o.pos.y
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a)
    if (Math.abs(lx) <= o.size.x / 2 && Math.abs(ly) <= o.size.y / 2) top = Math.max(top ?? 0, o.pos.z + o.size.z / 2)
  }
  return top
}

export interface SeatingResult { chairs: number; tables: number; added: number; skipped: number }

/**
 * Chairs, tables and trestles from the sheet's marks. Chairs turn to face the table they sit at, or the
 * stage. With `fillTables`, round tables drawn without chairs get a full setting around them.
 */
export function buildSeating(p: Project, u: Underlay, marks: VenueDrawingMark[], opts: { fillTables?: boolean; frame?: VenueModel['frame'] } = {}): SeatingResult {
  const res: SeatingResult = { chairs: 0, tables: 0, added: 0, skipped: 0 }
  const v = u.venueDrawing
  if (!v) return res
  ensureLayer(p, FURNITURE_LAYER)
  const all = v.marks
  const tables = all.filter((m) => m.kind === 'table' || m.kind === 'long-table')
  const focus = audienceFocus(u)
  const frame = opts.frame ?? 'chrome'
  const exists = (m: VenueDrawingMark) => p.objects.some((o) => o.kind === 'box' && o.venueMarker?.markId === m.id && o.venueMarker.underlayId === u.id)
  const floorAt = (q: DrawingPoint) => stageTopAt(p, toWorld(u, q)) ?? 0
  const atTable = (q: DrawingPoint) => {
    let best: VenueDrawingMark | undefined, gap = 0.9
    for (const t of tables) { const g = tableGap(t, q); if (g < gap) { gap = g; best = t } }
    return best
  }
  const facing = (q: DrawingPoint) => {
    const best = atTable(q)
    const target = best ? { x: best.x, y: best.y } : focus
    if (!target) return 90
    if (best?.kind === 'long-table') {
      // face across a trestle, not towards its middle
      const a = (best.angle ?? 0) * Math.PI / 180, nx = -Math.sin(a), ny = Math.cos(a)
      const side = (best.x - q.x) * nx + (best.y - q.y) * ny
      return Math.atan2(ny * Math.sign(side || 1), nx * Math.sign(side || 1)) * 180 / Math.PI
    }
    return Math.atan2(target.y - q.y, target.x - q.x) * 180 / Math.PI
  }
  const chairSize = MODEL_SIZE['banquet-chair']
  const cushion = frame === 'gold' ? '#8e1f2a' : '#24262b'
  const seated: [BoxObj, string][] = []
  for (const m of marks) {
    if (!isSeatingMark(m) || m.imported) continue
    if (exists(m)) { res.skipped++; m.imported = true; continue }
    if (m.kind === 'chair') {
      const chair = modelBox(p, u, m.label || 'Chair', { kind: 'banquet-chair', frame }, m, floorAt(m), chairSize, facing(m) + 90, m)
      chair.color = cushion
      const t = atTable(m)
      if (t) seated.push([chair, t.id])
      res.chairs++
    } else if (m.kind === 'table') {
      const d = m.width ?? 1.8, e = m.height ?? d
      if (d < 0.9) {
        modelBox(p, u, m.label || 'Cocktail table', { kind: 'cocktail-table' }, m, floorAt(m), { x: d, y: d, z: MODEL_SIZE['cocktail-table'].z }, 0, m)
      } else {
        modelBox(p, u, m.label || 'Round table', { kind: 'round-table', setting: true }, m, floorAt(m), { x: d, y: e, z: MODEL_SIZE['round-table'].z }, m.angle ?? 0, m)
      }
      res.tables++
    } else {
      const L = m.width ?? 1.8, W = m.height ?? 0.75
      modelBox(p, u, m.label || 'Trestle table', { kind: 'trestle-table' }, m, floorAt(m), { x: L, y: W, z: MODEL_SIZE['trestle-table'].z }, m.angle ?? 0, m)
      res.tables++
    }
    m.imported = true
    res.added++
  }
  // each chair belongs to the table it sits at; the table and its chairs move together
  const tableBox = (markId: string) => p.objects.find((o): o is BoxObj => o.kind === 'box' && o.venueMarker?.underlayId === u.id && o.venueMarker.markId === markId && (o.venueModel?.kind === 'round-table' || o.venueModel?.kind === 'trestle-table'))
  for (const [chair, markId] of seated) {
    const t = tableBox(markId)
    if (t) { chair.seatsAt = t.id; t.seating ??= { grouped: true } }
  }
  if (opts.fillTables) {
    const chairs = all.filter((m) => m.kind === 'chair')
    for (const t of marks) {
      if (t.kind !== 'table' || (t.width ?? 1.8) < 1.2) continue
      const R = Math.max(t.width ?? 1.8, t.height ?? t.width ?? 1.8) / 2
      if (chairs.some((c) => tableGap(t, c) < 0.9)) continue
      // a banquet setting: about 0.6 m of table edge per guest
      const n = Math.max(6, Math.min(12, Math.floor(2 * Math.PI * (R + 0.15) / 0.6)))
      const box = tableBox(t.id)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI, q = { x: t.x + Math.cos(a) * (R + 0.3), y: t.y + Math.sin(a) * (R + 0.3) }
        const chair = modelBox(p, u, `${t.label || 'Table'} seat ${i + 1}`, { kind: 'banquet-chair', frame }, q, floorAt(q), chairSize, a * 180 / Math.PI + 180 + 90)
        chair.color = cushion
        if (box) { chair.seatsAt = box.id; box.seating ??= { grouped: true } }
        res.chairs++; res.added++
      }
    }
  }
  return res
}

/**
 * A lectern with a presenter behind it, facing the audience. Uses a lectern marked on the sheet, else
 * stands it downstage, off centre to stage left, as most presentations are set.
 */
export function buildLectern(p: Project, u: Underlay, stageHeight = DEFAULT_STAGE_HEIGHT, withPresenter = true): { placed: boolean; onStage: boolean } {
  const v = u.venueDrawing
  if (!v) return { placed: false, onStage: false }
  const room = v.room ? centroid(v.room.outline) : undefined
  const seats = v.marks.filter((m) => m.kind === 'chair' || m.kind === 'table')
  const audience = seats.length ? centroid(seats) : room
  const mark = v.marks.find((m) => m.kind === 'lectern' && !m.imported)
  let at: DrawingPoint | undefined, dir = -90
  if (v.stage) {
    const xs = v.stage.outline.map((q) => q.x), ys = v.stage.outline.map((q) => q.y)
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
    const to = audience ?? { x: c.x, y: c.y - 1 }
    const dx = to.x - c.x, dy = to.y - c.y
    // the stage's front edge is the side facing the audience
    if (Math.abs(dx) > Math.abs(dy)) { dir = dx > 0 ? 0 : 180 } else { dir = dy > 0 ? 90 : -90 }
    if (!mark) {
      const r = dir * Math.PI / 180, fx = Math.cos(r), fy = Math.sin(r)
      const half = Math.abs(fx) > 0.5 ? (x1 - x0) / 2 : (y1 - y0) / 2, span = Math.abs(fx) > 0.5 ? (y1 - y0) : (x1 - x0)
      const down = Math.max(0, half - 1.5), side = span * 0.28
      // stage left is the performer's left facing the audience
      // step back from the front until there is a metre of deck in front of the lectern (curved fronts)
      const spot = (sd: number) => {
        for (let dd = down; dd > -half; dd -= 0.1) {
          const q = { x: c.x + fx * dd - fy * sd, y: c.y + fy * dd + fx * sd }
          if (pointInPolygon(q, v.stage!.outline) && pointInPolygon({ x: q.x + fx * 1.2, y: q.y + fy * 1.2 }, v.stage!.outline)) return q
        }
        return undefined
      }
      at = spot(side) ?? spot(0) ?? { x: c.x, y: c.y }
    }
  } else if (audience && mark) {
    dir = Math.atan2(audience.y - mark.y, audience.x - mark.x) * 180 / Math.PI
  }
  if (mark) at = { x: mark.x, y: mark.y }
  if (!at) return { placed: false, onStage: false }
  const onStage = !!v.stage && pointInPolygon(at, v.stage.outline)
  const z = stageTopAt(p, toWorld(u, at)) ?? (onStage ? stageHeight : 0)
  ensureLayer(p, FURNITURE_LAYER)
  // the model's front is −Y, so a facing direction θ is a turn of θ + 90°
  const rot = dir + 90
  modelBox(p, u, mark?.label || 'Lectern', { kind: 'lectern' }, at, z, MODEL_SIZE.lectern, rot, mark)
  if (withPresenter) {
    const r = dir * Math.PI / 180, back = 0.5
    modelBox(p, u, 'Presenter', { kind: 'presenter' }, { x: at.x - Math.cos(r) * back, y: at.y - Math.sin(r) * back }, z, MODEL_SIZE.presenter, rot)
  }
  if (mark) mark.imported = true
  return { placed: true, onStage }
}
