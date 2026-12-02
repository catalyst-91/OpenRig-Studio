// Seating sections: a boundary drawn on the plan that fills itself with round tables, cabaret,
// long tables, classroom or theatre rows at any angle, keeps clear of walls, the stage, the dance floor
// and anything else on the floor, and leaves the aisles drawn through it. A section re-flows whenever
// it, its aisles or anything around it changes, inside the same undo step as the change.
import type { BoxObj, Project, SceneObj, Vec3 } from '../lib/types'
import { FURNITURE } from '../library/furniture'

export type SectionStyle = 'round' | 'cabaret' | 'long' | 'classroom' | 'theatre'
export interface XY { x: number; y: number }
export interface Aisle { id: string; a: XY; b: XY; width: number }
export interface SeatingSection {
  id: string; name: string
  boundary: XY[]
  style: SectionStyle
  /** round table diameter, or long / classroom table length, m */
  tableSize: number
  seatsPerTable: number
  /** centre to centre across and along the rows, m */
  spacingX: number; spacingY: number
  /** turn of the whole grid, degrees anticlockwise; the audience faces the grid's +Y (towards the stage) */
  angle: number
  /** offset every other row by half a spacing */
  stagger: boolean
  /** clear space kept from walls, the stage, the dance floor and other things on the floor, m */
  clearance: number
  aisles: Aisle[]
  /** floor level; worked out from what the section stands on when not set */
  z?: number
  /** last layout's inputs, so it only re-flows when something changed */
  sig?: string
  /** last result, for the data tag */
  count?: { tables: number; chairs: number; skipped: number }
}

export const STYLE_DEFAULTS: Record<SectionStyle, Pick<SeatingSection, 'tableSize' | 'seatsPerTable' | 'spacingX' | 'spacingY' | 'stagger'>> = {
  round: { tableSize: 1.83, seatsPerTable: 10, spacingX: 3.2, spacingY: 3.2, stagger: true },
  cabaret: { tableSize: 1.52, seatsPerTable: 6, spacingX: 3.0, spacingY: 2.8, stagger: true },
  long: { tableSize: 1.83, seatsPerTable: 6, spacingX: 2.1, spacingY: 2.6, stagger: false },
  classroom: { tableSize: 1.83, seatsPerTable: 3, spacingX: 1.95, spacingY: 1.3, stagger: false },
  theatre: { tableSize: 0, seatsPerTable: 1, spacingX: 0.53, spacingY: 0.92, stagger: false }
}
export const STYLE_LABEL: Record<SectionStyle, string> = { round: 'Round tables (banquet)', cabaret: 'Cabaret (open to the stage)', long: 'Long tables', classroom: 'Classroom', theatre: 'Theatre rows' }

export function newSection(boundary: XY[], name: string, id: string, style: SectionStyle = 'round'): SeatingSection {
  return { id, name, boundary, style, ...STYLE_DEFAULTS[style], angle: 0, clearance: 0.9, aisles: [] }
}

// ---------- plan geometry ----------
export function inPoly(q: XY, poly: XY[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
export function segDist(q: XY, a: XY, b: XY) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy
  const t = L ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L)) : 0
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy)
}
const edgeDist = (q: XY, poly: XY[]) => { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(q, poly[i], poly[(i + 1) % poly.length])); return d }
export const polyArea = (poly: XY[]) => Math.abs(poly.reduce((s, a, i) => { const b = poly[(i + 1) % poly.length]; return s + a.x * b.y - b.x * a.y }, 0)) / 2
const centroid = (poly: XY[]) => ({ x: poly.reduce((s, q) => s + q.x, 0) / poly.length, y: poly.reduce((s, q) => s + q.y, 0) / poly.length })

interface Obb { id: string; name: string; c: XY; hx: number; hy: number; cos: number; sin: number; top: number; bottom: number }
const obbOf = (b: BoxObj): Obb => ({ id: b.id, name: b.name, c: { x: b.pos.x, y: b.pos.y }, hx: b.size.x / 2, hy: b.size.y / 2, cos: Math.cos((b.rot.z * Math.PI) / 180), sin: Math.sin((b.rot.z * Math.PI) / 180), top: b.pos.z + b.size.z / 2, bottom: b.pos.z - b.size.z / 2 })
function obbDist(o: Obb, q: XY) {
  const dx = q.x - o.c.x, dy = q.y - o.c.y
  const u = dx * o.cos + dy * o.sin, v = -dx * o.sin + dy * o.cos
  return Math.hypot(Math.max(Math.abs(u) - o.hx, 0), Math.max(Math.abs(v) - o.hy, 0))
}
const obbContains = (o: Obb, q: XY) => obbDist(o, q) === 0

/** Things on the floor a section keeps clear of, and what it stands on. */
function surroundings(p: Project, s: SeatingSection) {
  const xs = s.boundary.map((q) => q.x), ys = s.boundary.map((q) => q.y)
  const corners = [{ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.min(...ys) }, { x: Math.min(...xs), y: Math.max(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }]
  const mid = centroid(s.boundary)
  let floor = 0
  const obstacles: Obb[] = []
  for (const o of p.objects) {
    if (o.kind !== 'box' || o.seatingGroup || o.seatingSection || o.seatsAt) continue
    if (o.layer === 'Seating') continue
    const b = obbOf(o)
    if (b.bottom > 2.2) continue // overhead: not in the way of chairs
    // a shell around the whole section (room box, a big floor) is not an obstacle
    if (corners.every((q) => obbContains(b, q))) { if (b.top < 1.5) floor = Math.max(floor, b.top); continue }
    // a low deck under the middle of the section is its floor (a raised seating platform)
    if (obbContains(b, mid) && b.top < 1.5 && b.hx * b.hy * 4 > polyArea(s.boundary) * 0.6) { floor = Math.max(floor, b.top); continue }
    obstacles.push(b)
  }
  // speakers and truss standing on the floor
  for (const o of p.objects) {
    if ((o.kind === 'speaker' && o.stack) || (o.kind === 'truss' && o.pos.z < 0.5 && Math.abs(o.rot.y) > 45)) {
      obstacles.push({ id: o.id, name: o.name, c: { x: o.pos.x, y: o.pos.y }, hx: 0.5, hy: 0.5, cos: 1, sin: 0, top: 3, bottom: 0 })
    }
  }
  return { obstacles, floor }
}

export interface Place { x: number; y: number; yaw: number; type: 'table' | 'chair'; table?: number; shape?: 'round' | 'rect'; size?: Vec3 }
/** Footprint radius of one unit (a table with its chairs, or one theatre chair). */
function unitRadius(s: SeatingSection) {
  if (s.style === 'theatre') return 0.3
  if (s.style === 'round' || s.style === 'cabaret') return s.tableSize / 2 + 0.55
  if (s.style === 'long') return Math.hypot(s.tableSize / 2, 0.38 + 0.6)
  return Math.hypot(s.tableSize / 2, 0.23 + 0.6) * 0.85
}

/** One unit's furniture around its centre. */
function unit(s: SeatingSection, c: XY, tableIdx: number): Place[] {
  const th = s.angle, R = (d: number) => (d * Math.PI) / 180
  const rot = (u: number, v: number) => ({ x: c.x + u * Math.cos(R(th)) - v * Math.sin(R(th)), y: c.y + u * Math.sin(R(th)) + v * Math.cos(R(th)) })
  const out: Place[] = []
  if (s.style === 'theatre') return [{ ...c, yaw: th + 180, type: 'chair' }]
  if (s.style === 'round' || s.style === 'cabaret') {
    out.push({ ...c, yaw: 0, type: 'table', shape: 'round', size: { x: s.tableSize, y: s.tableSize, z: 0.76 } })
    const n = Math.max(2, Math.round(s.seatsPerTable)), r = s.tableSize / 2 + 0.31
    for (let i = 0; i < n; i++) {
      // bearing in the grid's frame (clockwise from +Y); cabaret leaves the stage side open
      const a = s.style === 'cabaret' ? 90 + (n === 1 ? 90 : (i / (n - 1)) * 180) : (i * 360) / n
      const w = a - th
      out.push({ x: c.x + Math.sin(R(w)) * r, y: c.y + Math.cos(R(w)) * r, yaw: -w, type: 'chair', table: tableIdx })
    }
    return out
  }
  const depth = s.style === 'long' ? 0.76 : 0.46
  out.push({ ...c, yaw: th, type: 'table', shape: 'rect', size: { x: s.tableSize, y: depth, z: 0.74 } })
  const per = Math.max(1, Math.round(s.style === 'long' ? s.seatsPerTable / 2 : s.seatsPerTable))
  const sides = s.style === 'long' ? [1, -1] : [-1]
  for (const side of sides) for (let i = 0; i < per; i++) {
    const u = (i - (per - 1) / 2) * (s.tableSize / per)
    const q = rot(u, side * (depth / 2 + 0.3))
    // chairs face the table: the +Y side looks back down −Y, the −Y side looks up +Y
    out.push({ ...q, yaw: side > 0 ? th : th + 180, type: 'chair', table: tableIdx })
  }
  return out
}

export interface Layout { places: Place[]; tables: number; chairs: number; skipped: number; floor: number; blockers: string[] }

/** Fill the boundary: try a few grid offsets and keep the one that fits the most. */
export function layoutSection(p: Project, s: SeatingSection): Layout {
  if (s.boundary.length < 3) return { places: [], tables: 0, chairs: 0, skipped: 0, floor: 0, blockers: [] }
  const { obstacles, floor } = surroundings(p, s)
  const R = unitRadius(s), th = (s.angle * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th)
  const toGrid = (q: XY) => ({ u: q.x * c + q.y * sn, v: -q.x * sn + q.y * c })
  const fromGrid = (u: number, v: number) => ({ x: u * c - v * sn, y: u * sn + v * c })
  const g = s.boundary.map(toGrid)
  const u0 = Math.min(...g.map((q) => q.u)), u1 = Math.max(...g.map((q) => q.u)), v0 = Math.min(...g.map((q) => q.v)), v1 = Math.max(...g.map((q) => q.v))
  const sx = Math.max(0.3, s.spacingX), sy = Math.max(0.3, s.spacingY)
  const near = obstacles.filter((o) => s.boundary.some((q) => obbDist(o, q) < 50))
  const blockedBy = new Set<string>()
  const ok = (q: XY, note: boolean) => {
    if (!inPoly(q, s.boundary) || edgeDist(q, s.boundary) < R) return false
    for (const a of s.aisles) if (segDist(q, a.a, a.b) < R + a.width / 2) return false
    for (const o of near) if (obbDist(o, q) < R + s.clearance) { if (note) blockedBy.add(o.name); return false }
    return true
  }
  let best: XY[] = [], bestSkipped = 0
  const phases = [0, 0.25, 0.5, 0.75]
  for (const pu of phases) for (const pv of phases) {
    const pts: XY[] = []
    let skipped = 0
    for (let j = 0, v = v0 + pv * sy; v <= v1; v += sy, j++) {
      const off = s.stagger && j % 2 ? sx / 2 : 0
      for (let u = u0 + pu * sx + off; u <= u1; u += sx) {
        const q = fromGrid(u, v)
        if (!inPoly(q, s.boundary)) continue
        if (ok(q, false)) pts.push(q); else skipped++
      }
    }
    if (pts.length > best.length) { best = pts; bestSkipped = skipped }
    if (pts.length > 4000) break
  }
  // which obstacles cost places, for the tag
  for (let j = 0, v = v0; v <= v1 && blockedBy.size < 6; v += sy, j++) for (let u = u0; u <= u1; u += sx) { const q = fromGrid(u, v); if (inPoly(q, s.boundary)) ok(q, true) }
  // front row first (nearest the stage, grid +Y), then house left to right
  best.sort((a, b) => toGrid(b).v - toGrid(a).v || toGrid(a).u - toGrid(b).u)
  const places = best.flatMap((q, i) => unit(s, q, i))
  return { places, tables: s.style === 'theatre' ? 0 : best.length, chairs: places.filter((x) => x.type === 'chair').length, skipped: bestSkipped, floor: s.z ?? floor, blockers: [...blockedBy] }
}

const r2 = (v: number) => Math.round(v * 100) / 100
/** What a section's layout depends on: its own settings and the footprint of everything near it. */
export function sectionSig(p: Project, s: SeatingSection): string {
  const { obstacles, floor } = surroundings(p, s)
  const { sig: _sig, count: _count, ...own } = s
  void _sig; void _count
  return JSON.stringify([own, floor, obstacles.map((o) => [o.id, r2(o.c.x), r2(o.c.y), r2(o.hx), r2(o.hy), r2(o.cos), r2(o.sin)])])
}

const CHAIR = FURNITURE.find((f) => f.name === 'Chair')!
let seq = 0
const sid = (s: SeatingSection) => `${s.id}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Rebuild a section's furniture in place. */
export function buildSection(p: Project, s: SeatingSection): Layout {
  const lay = layoutSection(p, s)
  const keep = p.objects.filter((o) => !(o.kind === 'box' && o.seatingGroup === s.id))
  const made: SceneObj[] = []
  const tableIds: string[] = []
  for (const q of lay.places) {
    if (q.type === 'table') {
      const size = q.size!
      const o: BoxObj = { id: sid(s), kind: 'box', name: `${s.name} table ${tableIds.length + 1}`, pos: { x: q.x, y: q.y, z: lay.floor + size.z / 2 }, rot: { x: 0, y: 0, z: q.yaw }, size, role: 'set', color: '#926640', layer: 'Seating', seatingGroup: s.id, seating: { grouped: true }, weightKg: q.shape === 'round' ? 25 : 18 } as BoxObj
      if (q.shape === 'round') o.shape = 'cylinder'
      tableIds.push(o.id)
      made.push(o)
    } else {
      const o: BoxObj = { id: sid(s), kind: 'box', name: `${s.name} chair ${made.filter((m) => (m as BoxObj).furnitureParts).length + 1}`, pos: { x: q.x, y: q.y, z: lay.floor + CHAIR.size.z / 2 }, rot: { x: 0, y: 0, z: q.yaw }, size: { ...CHAIR.size }, role: 'set', color: '#394b62', layer: 'Seating', seatingGroup: s.id, seatingSection: s.name, furnitureParts: CHAIR.parts, weightKg: 4 } as BoxObj
      if (q.table !== undefined) o.seatsAt = tableIds[tableIds.length - 1]
      made.push(o)
    }
  }
  p.objects = [...keep, ...made]
  if (!p.layers.some((l) => l.name === 'Seating')) p.layers.push({ name: 'Seating', visible: true, color: '#608bb0' })
  s.count = { tables: lay.tables, chairs: lay.chairs, skipped: lay.skipped }
  s.sig = sectionSig(p, s)
  return lay
}

/** Re-flow every section whose inputs changed (called after each edit). */
export function reflowSeating(p: Project) {
  const list = p.seatingSections
  if (!list) return
  for (const s of list) if (s.boundary.length >= 3 && s.sig !== sectionSig(p, s)) buildSection(p, s)
  // the furniture of a deleted section goes with it
  const ids = new Set(list.map((s) => s.id))
  if (p.objects.some((o) => o.kind === 'box' && o.seatingGroup && o.id.startsWith(o.seatingGroup + '-') && !ids.has(o.seatingGroup)))
    p.objects = p.objects.filter((o) => !(o.kind === 'box' && o.seatingGroup && o.id.startsWith(o.seatingGroup + '-') && !ids.has(o.seatingGroup)))
}
