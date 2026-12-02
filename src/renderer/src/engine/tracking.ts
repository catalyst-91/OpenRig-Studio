// Tracking previz: performers move along keyed paths on the show timeline, fixtures set to follow them
// aim at them every frame (as a BlackTrax / Zactrack / follow-spot system would), and a coverage check
// finds the places and times where too few fixtures can reach a performer.
import type { BoxObj, FixtureObj, Project, Vec3 } from '../lib/types'
import { aimAngles } from './focusPalettes'

export interface PathKey { t: number; x: number; y: number }
export interface Performer { id: string; name: string; color: string; heightM: number; path: PathKey[]; trackerId?: number }

export function performerAt(pf: Performer, t: number): Vec3 {
  const k = [...pf.path].sort((a, b) => a.t - b.t)
  if (!k.length) return { x: 0, y: 0, z: 0 }
  if (t <= k[0].t) return { x: k[0].x, y: k[0].y, z: 0 }
  for (let i = 0; i < k.length - 1; i++) {
    if (t <= k[i + 1].t) {
      const f = (t - k[i].t) / Math.max(1e-6, k[i + 1].t - k[i].t)
      return { x: k[i].x + (k[i + 1].x - k[i].x) * f, y: k[i].y + (k[i + 1].y - k[i].y) * f, z: 0 }
    }
  }
  const l = k[k.length - 1]
  return { x: l.x, y: l.y, z: 0 }
}

/** Where a follow fixture aims on its performer: chest height by default. */
export const aimHeight = (f: FixtureObj, pf: Performer) => f.followHeight ?? pf.heightM * 0.8

/** Ready-made paths over a duration: a cross, a walk down to the lip, a circle. */
export function presetPath(kind: 'cross' | 'downstage' | 'circle', width: number, depth: number, seconds: number): PathKey[] {
  if (kind === 'cross') return [{ t: 0, x: -width / 2, y: depth / 2 }, { t: seconds, x: width / 2, y: depth / 2 }]
  if (kind === 'downstage') return [{ t: 0, x: 0, y: depth * 0.8 }, { t: seconds * 0.6, x: 0, y: 0.6 }, { t: seconds, x: width * 0.3, y: 0.6 }]
  const n = 12
  return Array.from({ length: n + 1 }, (_, i) => ({ t: (seconds * i) / n, x: Math.cos((2 * Math.PI * i) / n) * width * 0.3, y: depth / 2 + Math.sin((2 * Math.PI * i) / n) * depth * 0.3 }))
}

/** Does the straight line a→b pass through a box (its plan rotation is taken into account)? */
function blocked(a: Vec3, b: Vec3, box: BoxObj) {
  const c = Math.cos(-box.rot.z * Math.PI / 180), s = Math.sin(-box.rot.z * Math.PI / 180)
  const local = (q: Vec3) => { const dx = q.x - box.pos.x, dy = q.y - box.pos.y; return { x: dx * c - dy * s, y: dx * s + dy * c, z: q.z - box.pos.z } }
  const p0 = local(a), p1 = local(b)
  const half = { x: box.size.x / 2, y: box.size.y / 2, z: box.size.z / 2 }
  let t0 = 0.02, t1 = 0.98 // ignore the ends: the fixture's own truss, the performer's own deck
  for (const k of ['x', 'y', 'z'] as const) {
    const d = p1[k] - p0[k]
    if (Math.abs(d) < 1e-9) { if (Math.abs(p0[k]) > half[k]) return false; continue }
    let ta = (-half[k] - p0[k]) / d, tb = (half[k] - p0[k]) / d
    if (ta > tb) [ta, tb] = [tb, ta]
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb)
    if (t0 > t1) return false
  }
  return true
}

export interface CoverageOpts { step?: number; need?: number; tiltMax?: number; maxThrowM?: number; panSpeedMax?: number }
export interface Gap { performer: string; from: number; to: number; at: Vec3; count: number; why: string }
export interface Coverage {
  performers: { id: string; name: string; samples: number; coveredPct: number; minCount: number; followers: number }[]
  gaps: Gap[]
  fixtures: { id: string; name: string; reachPct: number; maxPanSpeed: number; maxTiltSpeed: number; tooFast: boolean }[]
  samples: { performer: string; t: number; at: Vec3; count: number }[]
}

/**
 * Sample every performer's path and count the follow fixtures that can reach them: within the tilt range,
 * within throw, and with nothing solid (decks, set pieces, screens) in the way. Also the pan and tilt speeds
 * each follow fixture needs.
 */
export function trackingCoverage(p: Project, opts: CoverageOpts = {}): Coverage {
  const step = opts.step ?? 0.25, need = opts.need ?? 2, tiltMax = opts.tiltMax ?? 130, maxThrow = opts.maxThrowM ?? 45, panMax = opts.panSpeedMax ?? 220
  const perfs = p.performers ?? []
  const fixtures = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const solid = p.objects.filter((o): o is BoxObj => o.kind === 'box' && (o.opacity ?? 1) > 0.6 && o.material !== 'gauze' && !o.canopy && o.size.x * o.size.y * o.size.z > 0.01)
  const out: Coverage = { performers: [], gaps: [], fixtures: [], samples: [] }
  const reach = new Map<string, { ok: number; n: number; lastPan?: number; lastTilt?: number; maxPan: number; maxTilt: number }>()
  for (const pf of perfs) {
    const followers = fixtures.filter((f) => f.follow === pf.id)
    const ts = pf.path.map((k) => k.t)
    const t0 = Math.min(...ts, 0), t1 = Math.max(...ts, 0)
    let covered = 0, n = 0, minCount = Infinity
    let gap: Gap | undefined
    for (let t = t0; t <= t1 + 1e-9; t += step) {
      const at = performerAt(pf, t)
      let count = 0
      const why: string[] = []
      for (const f of followers) {
        const r = reach.get(f.id) ?? { ok: 0, n: 0, maxPan: 0, maxTilt: 0 }
        r.n++
        const target = { ...at, z: aimHeight(f, pf) }
        const aim = aimAngles(f, target)
        const dist = Math.hypot(target.x - f.pos.x, target.y - f.pos.y, target.z - f.pos.z)
        if (r.lastPan !== undefined) {
          let dp = Math.abs(aim.pan - r.lastPan); if (dp > 180) dp = 360 - dp
          r.maxPan = Math.max(r.maxPan, dp / step); r.maxTilt = Math.max(r.maxTilt, Math.abs(aim.tilt - (r.lastTilt ?? aim.tilt)) / step)
        }
        r.lastPan = aim.pan; r.lastTilt = aim.tilt
        let ok = true
        if (aim.tilt > tiltMax) { ok = false; why.push(`${f.name} out of tilt`) }
        else if (dist > maxThrow) { ok = false; why.push(`${f.name} too far`) }
        else { const hit = solid.find((b) => blocked(f.pos, target, b)); if (hit) { ok = false; why.push(`${f.name} blocked by ${hit.name}`) } }
        if (ok) { count++; r.ok++ }
        reach.set(f.id, r)
      }
      n++
      if (count >= need) covered++
      minCount = Math.min(minCount, count)
      out.samples.push({ performer: pf.id, t, at, count })
      if (count < need) {
        if (gap && t - gap.to <= step * 1.01) { gap.to = t; gap.count = Math.min(gap.count, count) }
        else { gap = { performer: pf.name, from: t, to: t, at, count, why: why.slice(0, 3).join('; ') || 'no follow fixtures' }; out.gaps.push(gap) }
      }
    }
    out.performers.push({ id: pf.id, name: pf.name, samples: n, coveredPct: n ? (covered / n) * 100 : 0, minCount: Number.isFinite(minCount) ? minCount : 0, followers: followers.length })
  }
  for (const f of fixtures) {
    const r = reach.get(f.id)
    if (!r) continue
    out.fixtures.push({ id: f.id, name: f.name, reachPct: (r.ok / Math.max(1, r.n)) * 100, maxPanSpeed: r.maxPan, maxTiltSpeed: r.maxTilt, tooFast: r.maxPan > panMax || r.maxTilt > panMax })
  }
  return out
}
