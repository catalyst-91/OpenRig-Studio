// Geometric conflict detection: impossible mounting positions, clearance problems,
// broken references and objects that occupy the same space.
import type { BoxObj, FixtureObj, HoistObj, Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import { isBeam, isCube, isVertical, trussAxis, trussEnds3 } from './joints'

export type Conflict = { id?: string; level: 'error' | 'warn' | 'info'; text: string; kind: ConflictKind }
export type ConflictKind = 'mount' | 'clearance' | 'intersect' | 'duplicate' | 'connection' | 'join'

export interface ConflictOptions {
  /** Minimum clear height under flown truss and hung fixtures above a walkable surface (m). */
  headroom?: number
  /** Inline truss ends closer than this but not touching are reported as unjoined (m). */
  joinGap?: number
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const mul = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const len = (a: Vec3) => Math.sqrt(dot(a, a))
const mm = (m: number) => `${Math.round(m * 1000)} mm`

const decksOf = (p: Project) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'deck')

/** Point inside a box (rotation about Z only), with optional inflation. */
export function inBox(b: BoxObj, q: Vec3, inflate = 0): boolean {
  const a = (-(b.rot?.z ?? 0) * Math.PI) / 180
  const dx = q.x - b.pos.x, dy = q.y - b.pos.y
  const lx = dx * Math.cos(a) - dy * Math.sin(a)
  const ly = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(lx) <= b.size.x / 2 + inflate && Math.abs(ly) <= b.size.y / 2 + inflate && Math.abs(q.z - b.pos.z) <= b.size.z / 2 + inflate
}

/** Height of the walkable surface (deck top or floor) under a plan point. */
export function surfaceBelow(p: Project, q: Vec3, decks = decksOf(p)): number {
  let top = 0
  for (const d of decks) {
    const t = d.pos.z + d.size.z / 2
    if (t <= q.z + 0.01 && inBox(d, { x: q.x, y: q.y, z: d.pos.z })) top = Math.max(top, t)
  }
  return top
}

/** Closest-approach parameters of two segments (s,t in 0..1) and the distance between them. */
export function segmentDistance(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2)
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r)
  let s = 0, t = 0
  if (a < 1e-9 && e < 1e-9) return { s, t, dist: len(r) }
  if (a < 1e-9) t = Math.min(1, Math.max(0, f / e))
  else {
    const c = dot(d1, r)
    if (e < 1e-9) s = Math.min(1, Math.max(0, -c / a))
    else {
      const b = dot(d1, d2), den = a * e - b * b
      s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0
      t = (b * s + f) / e
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)) }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)) }
    }
  }
  return { s, t, dist: len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t)))) }
}

function samples(t: TrussObj, step = 0.1): Vec3[] {
  const [a, b] = trussEnds3(t)
  const n = Math.max(2, Math.ceil(t.length / step))
  return Array.from({ length: n + 1 }, (_, i) => add(a, mul(sub(b, a), i / n)))
}

export function detectConflicts(p: Project, opts: ConflictOptions = {}): Conflict[] {
  const headroom = opts.headroom ?? 2.2
  const joinGap = opts.joinGap ?? 0.3
  const out: Conflict[] = []
  const push = (kind: ConflictKind, level: Conflict['level'], o: SceneObj | undefined, text: string) =>
    out.push({ kind, level, id: o?.id, text: o ? `${o.name}: ${text}` : text })
  const byId = new Map(p.objects.map((o) => [o.id, o]))
  const decks = decksOf(p)
  const truss = p.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.piece !== 'ring')
  const beams = truss.filter(isBeam)

  // ---- missing connections (references to objects that no longer exist, or mounts off the end of a truss)
  for (const o of p.objects) {
    if (o.trussMount) {
      const t = byId.get(o.trussMount.trussId)
      if (!t || t.kind !== 'truss') push('connection', 'error', o, 'chord mount points at a truss that no longer exists. Re-hang it.')
      else if (t.piece !== 'ring' && (o.trussMount.station < -0.02 || o.trussMount.station > t.length + 0.02))
        push('mount', 'error', o, `mounting position ${o.trussMount.station.toFixed(2)} m is beyond the end of ${t.name} (${t.length.toFixed(2)} m).`)
    }
    if (o.kind === 'fixture' && o.focusId && !byId.has(o.focusId)) push('connection', 'warn', o, 'focus target has been deleted.')
    if (o.kind === 'hoist') {
      const h = o as HoistObj
      if (h.supportTrussId && !byId.has(h.supportTrussId)) push('connection', 'error', h, 'the truss it was supporting no longer exists.')
      if (h.directLoadId && !byId.has(h.directLoadId)) push('connection', 'error', h, 'the load it was lifting no longer exists.')
      if (h.housePointId === '') push('connection', 'warn', h, 'house rigging point is blank.')
      if (h.suspension !== 'ground' && h.hookHeight !== undefined && h.hookHeight < h.pos.z - 0.01)
        push('mount', 'error', h, `top hook (${h.hookHeight.toFixed(2)} m) is below the load hook (${h.pos.z.toFixed(2)} m). The motor cannot hang upside down.`)
      if (h.suspension === 'bridle2' && h.legs.length < 2) push('connection', 'error', h, 'bridle needs two legs.')
      for (const [i, leg] of h.legs.entries())
        if (h.suspension === 'bridle2' && leg.anchor.z < (h.apexZ ?? h.pos.z))
          push('mount', 'error', h, `bridle leg ${i + 1} anchor is below the apex.`)
    }
    if (o.kind === 'speaker' && o.delayRefId && !byId.has(o.delayRefId)) push('connection', 'info', o, 'delay reference array has been deleted.')
  }

  // ---- impossible mounting positions: objects buried in a deck or the floor
  for (const o of p.objects) {
    if (o.kind === 'focus' || o.kind === 'box') continue
    if (o.kind === 'truss' && isVertical(o)) continue
    if (o.kind === 'hoist' && o.suspension === 'ground') continue
    if (o.kind === 'speaker' && o.stack) continue
    if (o.pos.z < -0.05) { push('mount', 'error', o, `is ${mm(-o.pos.z)} below the floor.`); continue }
    for (const d of decks) {
      const top = d.pos.z + d.size.z / 2
      if (o.pos.z < top - 0.16 && inBox(d, o.pos, -0.01)) {
        push('mount', 'error', o, `is inside ${d.name} (${mm(top - o.pos.z)} below the deck top).`)
        break
      }
    }
  }

  // ---- truss passing through decks, scenery, screens
  const solids = p.objects.filter((o): o is BoxObj => o.kind === 'box' && !o.venueMarker && o.shape !== 'drape' && o.shape !== 'flat' && o.role !== 'load' && !o.model && !o.seatingGroup)
  for (const t of truss) {
    if (isCube(t)) continue
    const pts = samples(t)
    for (const b of solids) {
      if (t.ledWallId && t.ledWallId === b.id) continue
      // allow the end of a ground-supported upright to stand on a deck
      const inside = pts.filter((q, i) => !(isVertical(t) && i === 0) && inBox(b, q, -0.03))
      if (inside.length >= 2) {
        push('intersect', 'error', t, `passes through ${b.name}.`)
        break
      }
    }
  }

  // ---- truss crossing other truss mid-span
  for (let i = 0; i < truss.length; i++)
    for (let j = i + 1; j < truss.length; j++) {
      const A = truss[i], B = truss[j]
      if (isCube(A) || isCube(B)) continue
      const [a0, a1] = trussEnds3(A), [b0, b1] = trussEnds3(B)
      const r = segmentDistance(a0, a1, b0, b1)
      const clear = (findTruss(A.typeId).depth + findTruss(B.typeId).depth) / 2
      const parallel = Math.abs(dot(trussAxis(A), trussAxis(B))) > 0.98
      if (parallel) continue // inline / side-by-side handled below
      const interiorA = r.s > 0.04 && r.s < 0.96, interiorB = r.t > 0.04 && r.t < 0.96
      if (r.dist < clear * 0.9 && (interiorA && interiorB))
        push('intersect', 'error', A, `crosses through ${B.name}. Lift one truss by at least ${mm(clear - r.dist)} or join them with a cube.`)
    }

  // ---- inline truss: overlap or a small gap that was never joined
  for (let i = 0; i < truss.length; i++)
    for (let j = i + 1; j < truss.length; j++) {
      const A = truss[i], B = truss[j]
      if (isCube(A) || isCube(B)) continue
      const ua = trussAxis(A), ub = trussAxis(B)
      if (Math.abs(dot(ua, ub)) < 0.995) continue
      const [a0, a1] = trussEnds3(A)
      // B's ends in A's frame
      const off = (q: Vec3) => { const d = sub(q, a0); const s = dot(d, ua); return { s, lat: len(sub(d, mul(ua, s))) } }
      const [b0, b1] = trussEnds3(B).map(off)
      const tol = Math.max(findTruss(A.typeId).depth, findTruss(B.typeId).depth) / 2
      if (b0.lat > tol || b1.lat > tol) {
        // parallel but offset: check side-by-side clash
        const lat = Math.min(b0.lat, b1.lat)
        const lo = Math.max(0, Math.min(b0.s, b1.s)), hi = Math.min(A.length, Math.max(b0.s, b1.s))
        const clear = (findTruss(A.typeId).depth + findTruss(B.typeId).depth) / 2
        if (Math.abs(b0.lat - b1.lat) < 0.01 && lat < clear * 0.9 && hi - lo > 0.05)
          push('intersect', 'error', A, `runs into ${B.name} side by side (${mm(lat)} centre-to-centre, needs ${mm(clear)}).`)
        continue
      }
      const bLo = Math.min(b0.s, b1.s), bHi = Math.max(b0.s, b1.s)
      const overlap = Math.min(A.length, bHi) - Math.max(0, bLo)
      if (overlap > 0.005) { push('intersect', 'error', A, `overlaps ${B.name} by ${mm(overlap)}.`); continue }
      const gap = -overlap
      if (gap > 0.005 && gap < joinGap) push('join', 'warn', A, `is ${mm(gap)} short of ${B.name}. Resize it or add a spacer so the two sections join.`)
      void a1
    }

  // ---- headroom under flown beams and hung fixtures
  for (const t of beams) {
    if (t.directMount) continue
    const depth = findTruss(t.typeId).depth
    const [a, b] = trussEnds3(t)
    const mid = mul(add(a, b), 0.5)
    const bottom = Math.min(a.z, b.z) - depth / 2
    const surface = Math.max(surfaceBelow(p, { ...a, z: bottom }, decks), surfaceBelow(p, { ...mid, z: bottom }, decks), surfaceBelow(p, { ...b, z: bottom }, decks))
    const clear = bottom - surface
    if (clear > 0.4 && clear < headroom) push('clearance', 'warn', t, `only ${clear.toFixed(2)} m clear above the ${surface > 0 ? 'deck' : 'floor'}; ${headroom.toFixed(1)} m is needed for people to walk under it.`)
  }
  for (const o of p.objects) {
    if (o.kind !== 'fixture' || !o.trussMount) continue
    const f = o as FixtureObj
    const bottom = f.pos.z - 0.45
    const surface = surfaceBelow(p, { ...f.pos, z: bottom }, decks)
    const clear = bottom - surface
    if (clear > 0.2 && clear < headroom - 0.2) push('clearance', 'warn', f, `hangs ${clear.toFixed(2)} m above the ${surface > 0 ? 'deck' : 'floor'}, inside head height.`)
  }

  // ---- duplicates stacked on top of each other
  const seen = new Map<string, SceneObj>()
  for (const o of p.objects) {
    if (o.kind === 'focus') continue
    const type = 'typeId' in o ? o.typeId : o.kind === 'box' ? `${o.role}:${o.size.x.toFixed(2)}x${o.size.y.toFixed(2)}x${o.size.z.toFixed(2)}` : ''
    const len = o.kind === 'truss' ? o.length.toFixed(2) : ''
    const key = [o.kind, type, len, Math.round(o.pos.x * 100), Math.round(o.pos.y * 100), Math.round(o.pos.z * 100), Math.round(o.rot.z)].join('|')
    const prior = seen.get(key)
    if (prior) push('duplicate', 'warn', o, `is a duplicate placed exactly on top of ${prior.name}.`)
    else seen.set(key, o)
  }

  return out
}
