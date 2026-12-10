// Object snapping: grid, truss end points, centres, truss chords and fixture mounting positions.
import { stockLengths } from '../library/structuralDb'
import type { Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { isCube, trussAxis, trussEnds3 } from './joints'
import { chordLength, chordPosition, trussChords } from './trussChords'
import { jointStations } from './trussSections'

export type SnapKind = 'grid' | 'end' | 'centre' | 'chord' | 'mount'
export interface SnapToggles { grid: boolean; end: boolean; centre: boolean; chord: boolean; mount: boolean }
export interface SnapPoint { pos: Vec3; kind: SnapKind; label: string; targetId: string }
export interface SnapResult { pos: Vec3; kind: SnapKind; label: string; targetId?: string; at: Vec3 }

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const mul = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const r3 = (v: Vec3): Vec3 => ({ x: Math.round(v.x * 1000) / 1000, y: Math.round(v.y * 1000) / 1000, z: Math.round(v.z * 1000) / 1000 })
const PRIORITY: Record<SnapKind, number> = { end: 0, mount: 1, centre: 2, chord: 3, grid: 4 }
export const SNAP_LABEL: Record<SnapKind, string> = { grid: 'Grid', end: 'End point', centre: 'Centre', chord: 'Truss chord', mount: 'Mounting position' }

/** Clamp spacing used for fixture mounting positions along a chord (m). */
export const MOUNT_PITCH = 0.25

/** Every discrete snap point the project offers, skipping `exclude`. */
export function snapPoints(p: Project, toggles: SnapToggles, exclude: Set<string> = new Set()): SnapPoint[] {
  const out: SnapPoint[] = []
  for (const o of p.objects) {
    if (exclude.has(o.id)) continue
    if (o.kind === 'truss') {
      if (isCube(o)) {
        if (toggles.centre) out.push({ pos: add(o.pos, mul(trussAxis(o), o.length / 2)), kind: 'centre', label: `${o.name} centre`, targetId: o.id })
        continue
      }
      if (o.piece === 'ring') { if (toggles.centre) out.push({ pos: o.pos, kind: 'centre', label: `${o.name} centre`, targetId: o.id }); continue }
      const [a, b] = trussEnds3(o)
      if (toggles.end) out.push({ pos: a, kind: 'end', label: `${o.name} start`, targetId: o.id }, { pos: b, kind: 'end', label: `${o.name} end`, targetId: o.id })
      if (toggles.centre) out.push({ pos: mul(add(a, b), 0.5), kind: 'centre', label: `${o.name} centre`, targetId: o.id })
      if (toggles.mount) {
        const joints = (o.customLength ? [] : jointStations(o.length, stockLengths(o.typeId)))
        const chords = trussChords(o).filter((c) => c.z <= 0) // lower chords carry fixtures
        for (const chord of chords)
          for (let s = MOUNT_PITCH; s < chordLength(o) - 0.05; s += MOUNT_PITCH) {
            if (joints.some((j) => Math.abs(j - s) < 0.12)) continue // keep clamps off couplers
            const q = chordPosition(o, { trussId: o.id, chord: chord.id, station: s })
            if (q) out.push({ pos: q, kind: 'mount', label: `${o.name} ${chord.label} @ ${s.toFixed(2)} m`, targetId: o.id })
          }
      }
    } else if (o.kind === 'box') {
      if (toggles.centre) out.push({ pos: { ...o.pos, z: o.pos.z + o.size.z / 2 }, kind: 'centre', label: `${o.name} top centre`, targetId: o.id })
      if (toggles.end) {
        const a = (o.rot.z * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const lx = (sx * o.size.x) / 2, ly = (sy * o.size.y) / 2
          out.push({ pos: { x: o.pos.x + lx * c - ly * s, y: o.pos.y + lx * s + ly * c, z: o.pos.z + o.size.z / 2 }, kind: 'end', label: `${o.name} corner`, targetId: o.id })
        }
      }
    } else if (toggles.centre && o.kind !== 'focus') out.push({ pos: o.pos, kind: 'centre', label: o.name, targetId: o.id })
  }
  return out
}

/** Nearest point on any truss chord line (continuous, not stepped). */
function chordSnap(p: Project, q: Vec3, exclude: Set<string>, radius: number): SnapResult | null {
  let best: SnapResult | null = null
  let bestD = radius
  for (const t of p.objects) {
    if (t.kind !== 'truss' || exclude.has(t.id) || isCube(t) || t.piece === 'ring') continue
    for (const chord of trussChords(t)) {
      const a = chordPosition(t, { trussId: t.id, chord: chord.id, station: 0 })
      const b = chordPosition(t, { trussId: t.id, chord: chord.id, station: t.length })
      if (!a || !b) continue
      const ab = sub(b, a), L2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z
      const k = Math.max(0, Math.min(1, ((q.x - a.x) * ab.x + (q.y - a.y) * ab.y + (q.z - a.z) * ab.z) / (L2 || 1)))
      const c = add(a, mul(ab, k))
      const d = dist(c, q)
      if (d < bestD) { bestD = d; best = { pos: r3(c), at: r3(c), kind: 'chord', label: `${t.name} ${chord.label}`, targetId: t.id } }
    }
  }
  return best
}

const gridSnap = (q: Vec3, g: number): Vec3 => (g > 0 ? r3({ x: Math.round(q.x / g) * g, y: Math.round(q.y / g) * g, z: Math.round(q.z / g) * g }) : q)

/** Snap a single point. */
export function snapPoint(p: Project, q: Vec3, toggles: SnapToggles, grid: number, opts: { exclude?: Set<string>; radius?: number; points?: SnapPoint[] } = {}): SnapResult {
  const exclude = opts.exclude ?? new Set<string>()
  const radius = opts.radius ?? 0.3
  const pts = opts.points ?? snapPoints(p, toggles, exclude)
  let best: SnapResult | null = null
  let score = Infinity
  for (const s of pts) {
    const d = dist(s.pos, q)
    if (d > radius) continue
    const sc = d + PRIORITY[s.kind] * 0.04
    if (sc < score) { score = sc; best = { pos: s.pos, at: s.pos, kind: s.kind, label: s.label, targetId: s.targetId } }
  }
  if (!best && toggles.chord) best = chordSnap(p, q, exclude, radius * 0.6)
  if (best) return best
  const g = toggles.grid ? gridSnap(q, grid) : q
  return { pos: g, at: g, kind: 'grid', label: 'Grid' }
}

/**
 * Snap a moved object. Truss tries both ends against end/centre points, so a run butts onto another
 * run or a cube. Other objects snap their origin. Returns the corrected object position.
 */
export function snapObject(p: Project, o: SceneObj, pos: Vec3, toggles: SnapToggles, grid: number, radius = 0.3): SnapResult {
  const exclude = new Set([o.id])
  if (o.kind === 'truss' && !isCube(o) && o.piece !== 'ring') {
    const t = { ...o, pos } as TrussObj
    const [a, b] = trussEnds3(t)
    const pts = snapPoints(p, { ...toggles, mount: false }, exclude)
    const sa = snapPoint(p, a, { ...toggles, chord: false }, 0, { exclude, radius, points: pts })
    const sb = snapPoint(p, b, { ...toggles, chord: false }, 0, { exclude, radius, points: pts })
    const da = sa.kind === 'grid' ? Infinity : dist(sa.pos, a)
    const db = sb.kind === 'grid' ? Infinity : dist(sb.pos, b)
    if (da === Infinity && db === Infinity) {
      const g = toggles.grid ? gridSnap(pos, grid) : pos
      return { pos: g, at: g, kind: 'grid', label: 'Grid' }
    }
    if (da <= db) return { ...sa, pos: r3(add(pos, sub(sa.pos, a))) }
    return { ...sb, pos: r3(add(pos, sub(sb.pos, b))) }
  }
  const t2 = o.kind === 'fixture' ? { ...toggles } : { ...toggles, mount: false, chord: false }
  return snapPoint(p, pos, t2, grid, { exclude, radius })
}
