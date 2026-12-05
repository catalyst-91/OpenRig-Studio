// Keeps joined truss joined: when a truss or cube moves, the runs connected to it can be
// stretched or shortened so their ends still meet. Also closes small near-miss gaps.
import type { Project, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import { isCube, trussAxis, trussEnds3 } from './joints'

export interface TrussResize {
  id: string
  name: string
  from: number // old length (m)
  to: number // new length (m)
  shift: Vec3 // added to pos (non-zero when the start end moves)
  reason: 'follow' | 'gap' | 'overlap'
  partner: string
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const mul = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const len = (a: Vec3) => Math.sqrt(dot(a, a))
const r3 = (n: number) => Math.round(n * 1000) / 1000
const MIN = 0.005, MAX = 0.5

const trussOf = (p: Project) => p.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.piece !== 'ring')

/** Points where another truss end can attach to `t`: both run ends, or the faces of a cube. */
function touches(t: TrussObj, q: Vec3, tol: number): boolean {
  if (isCube(t)) {
    const d = findTruss(t.typeId).depth
    const c = add(t.pos, mul(trussAxis(t), t.length / 2))
    const v = sub(q, c)
    return Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) <= d / 2 + tol
  }
  const [a, b] = trussEnds3(t)
  return len(sub(q, a)) <= tol || len(sub(q, b)) <= tol
}

function resizeEnd(t: TrussObj, end: 0 | 1, along: number, reason: TrussResize['reason'], partner: string): TrussResize | null {
  const to = r3(t.length + along)
  if (to < 0.25 || Math.abs(along) < MIN) return null
  const u = trussAxis(t)
  return { id: t.id, name: t.name, from: t.length, to, shift: end === 0 ? mul(u, -along) : { x: 0, y: 0, z: 0 }, reason, partner }
}

/**
 * Compare the project before and after `movedId` moved. Trusses whose end touched the moved
 * piece before the move are stretched/shortened along their own axis to follow it.
 */
export function followResizes(prev: Project, cur: Project, movedId: string): TrussResize[] {
  const before = prev.objects.find((o) => o.id === movedId)
  const after = cur.objects.find((o) => o.id === movedId)
  if (!before || !after || before.kind !== 'truss' || after.kind !== 'truss') return []
  const delta = sub(after.pos, before.pos)
  if (len(delta) < MIN) return []
  if (Math.abs(before.rot.x - after.rot.x) + Math.abs(before.rot.y - after.rot.y) + Math.abs(before.rot.z - after.rot.z) > 0.01) return []
  const out: TrussResize[] = []
  for (const t of trussOf(prev)) {
    if (t.id === movedId || isCube(t)) continue
    const now = cur.objects.find((o) => o.id === t.id) as TrussObj | undefined
    if (!now || len(sub(now.pos, t.pos)) > 1e-4 || now.length !== t.length) continue
    const u = trussAxis(t)
    const along = dot(delta, u)
    const lateral = len(sub(delta, mul(u, along)))
    if (lateral > MIN) continue // a sideways move cannot be fixed by changing length
    const ends = trussEnds3(t)
    for (const k of [0, 1] as const) {
      if (!touches(before, ends[k], 0.02)) continue
      const r = resizeEnd(t, k, k === 1 ? along : -along, 'follow', before.name)
      if (r) out.push(r)
    }
  }
  return out
}

/** Moved truss run ends just short of (or into) an inline partner or a cube face. */
export function gapResizes(p: Project, movedId: string): TrussResize[] {
  const m = p.objects.find((o) => o.id === movedId)
  if (!m || m.kind !== 'truss' || isCube(m) || m.piece === 'ring') return []
  const u = trussAxis(m)
  const ends = trussEnds3(m)
  const out: TrussResize[] = []
  for (const t of trussOf(p)) {
    if (t.id === m.id) continue
    const depth = findTruss(t.typeId).depth
    if (isCube(t)) {
      const c = add(t.pos, mul(trussAxis(t), t.length / 2))
      for (const k of [0, 1] as const) {
        const out1 = k === 1 ? u : mul(u, -1) // direction the end faces
        const v = sub(c, ends[k])
        const ahead = dot(v, out1)
        const lat = len(sub(v, mul(out1, ahead)))
        if (lat > depth / 2) continue
        const gap = ahead - depth / 2 // distance from end to near cube face
        if (Math.abs(gap) >= MIN && Math.abs(gap) <= MAX && ahead > 0) {
          const r = resizeEnd(m, k, gap, gap > 0 ? 'gap' : 'overlap', t.name)
          if (r) out.push(r)
        }
      }
      continue
    }
    const ut = trussAxis(t)
    if (Math.abs(dot(u, ut)) < 0.995) continue
    const tEnds = trussEnds3(t)
    for (const k of [0, 1] as const) {
      const out1 = k === 1 ? u : mul(u, -1)
      for (const q of tEnds) {
        const v = sub(q, ends[k])
        const ahead = dot(v, out1)
        const lat = len(sub(v, mul(out1, ahead)))
        if (lat > depth / 2 || Math.abs(ahead) < MIN || Math.abs(ahead) > MAX) continue
        // overlap only counts when the other truss's body lies ahead of this end
        const other = q === tEnds[0] ? tEnds[1] : tEnds[0]
        const bodyAhead = dot(sub(other, ends[k]), out1) > ahead
        if (ahead > 0 && bodyAhead) { const r = resizeEnd(m, k, ahead, 'gap', t.name); if (r) out.push(r) }
        else if (ahead < 0 && bodyAhead) { const r = resizeEnd(m, k, ahead, 'overlap', t.name); if (r) out.push(r) }
      }
    }
  }
  // one change per end: keep the smallest
  const best = new Map<string, TrussResize>()
  for (const r of out) {
    const key = r.id + (len(r.shift) > 0 ? '0' : '1')
    const prev = best.get(key)
    if (!prev || Math.abs(r.to - r.from) < Math.abs(prev.to - prev.from)) best.set(key, r)
  }
  return [...best.values()]
}

export function applyResizes(p: Project, rs: TrussResize[]) {
  for (const r of rs) {
    const t = p.objects.find((o) => o.id === r.id)
    if (!t || t.kind !== 'truss') continue
    // merge both ends of the same truss when both moved
    const stationShift = dot(r.shift, trussAxis(t))
    t.pos = add(t.pos, r.shift)
    t.length = r3(t.length + (r.to - r.from))
    if (t.length < .25) throw new Error(t.name + ' would be shorter than 250 mm.')
    t.customLength = Math.abs(t.length * 4 - Math.round(t.length * 4)) > .001
    for (const object of p.objects) if (object.trussMount?.trussId === t.id) object.trussMount.station -= stationShift
    for (const load of t.lineLoads ?? []) {
      load.from = Math.max(0, Math.min(t.length, load.from - stationShift))
      load.to = Math.max(load.from, Math.min(t.length, load.to - stationShift))
    }
  }
}
