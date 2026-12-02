// Audience sightlines: what each seat can see of the screens or the stage, what blocks it, and
// whether the viewing angle and distance suit the image. Obstructions are oriented boxes
// (walls, set, decks, truss, speaker boxes, LED walls); people's heads are not modelled.
import { Euler, Matrix4, Vector3 } from 'three'
import type { BoxObj, Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import { arrayGeometry } from './analysis'
import { isBeam } from './joints'

export type SightState = 'clear' | 'poor' | 'partial' | 'blocked'
export interface SightOptions {
  eyeHeight: number // seated eye above the seat's floor, m
  maxSideAngle: number // degrees off the screen axis before the image distorts
  maxUpAngle: number // degrees up to the top of the screen
  maxDistanceHeights: number // furthest viewer in screen heights (detailed content)
}
export const SIGHT_DEFAULTS: SightOptions = { eyeHeight: 1.15, maxSideAngle: 45, maxUpAngle: 35, maxDistanceHeights: 8 }

export interface SightTarget { id: string; name: string; kind: 'screen' | 'stage'; samples: Vec3[]; centre: Vec3; normal?: Vec3; width: number; height: number; bottomZ: number }
export interface SeatSight {
  id: string; name: string; section: string; eye: Vec3
  state: SightState
  visible: number // fraction of target samples in view (best target)
  target?: string // name of the best target
  blockers: string[]
  notes: string[]
}

const D2R = Math.PI / 180
const rotOf = (o: { rot: Vec3 }) => new Matrix4().makeRotationFromEuler(new Euler(o.rot.x * D2R, o.rot.y * D2R, o.rot.z * D2R, 'XYZ'))

/** Seats: generated seating, imported venue chairs and seating furniture from the library. */
export function seatObjects(p: Project): BoxObj[] {
  return p.objects.filter((o): o is BoxObj => o.kind === 'box' && (!!o.seatingSection || o.venueMarker?.kind === 'chair' ||
    (!!o.furnitureParts?.length && /chair|seat|stool|sofa|bench|bleacher|throne|ottoman/i.test(o.name) && o.size.z < 1.4)))
}

const isScreen = (o: BoxObj): boolean => (o.role === "screen" || !!o.led)
/** Screens and LED walls, and stage decks (sampled at standing performer height). */
export function sightTargets(p: Project): SightTarget[] {
  const out: SightTarget[] = []
  for (const o of p.objects) {
    if (o.kind !== 'box') continue
    const R = rotOf(o)
    const world = (x: number, y: number, z: number) => { const v = new Vector3(x, y, z).applyMatrix4(R); return { x: o.pos.x + v.x, y: o.pos.y + v.y, z: o.pos.z + v.z } }
    if (isScreen(o)) {
      const samples: Vec3[] = []
      for (const fx of [-0.45, -0.22, 0, 0.22, 0.45]) for (const fz of [-0.45, 0, 0.45]) samples.push(world(fx * o.size.x, -o.size.y / 2, fz * o.size.z))
      const n = new Vector3(0, -1, 0).applyMatrix4(R)
      out.push({ id: o.id, name: o.name, kind: 'screen', samples, centre: world(0, -o.size.y / 2, 0), normal: { x: n.x, y: n.y, z: n.z },
        width: o.size.x, height: o.size.z, bottomZ: o.pos.z - o.size.z / 2 })
    } else if (o.role === 'deck' && o.size.x >= 2 && o.size.y >= 1.5 && o.size.z <= 2.5 && o.pos.z - o.size.z / 2 < 0.2) {
      // a performer standing on the downstage half of the deck: knees, chest and head height
      const top = o.size.z / 2, samples: Vec3[] = []
      for (const fx of [-0.35, 0, 0.35]) for (const h of [0.5, 1.2, 1.7]) samples.push(world(fx * o.size.x, -o.size.y * 0.2, top + h))
      out.push({ id: o.id, name: o.name, kind: 'stage', samples, centre: world(0, -o.size.y * 0.2, top + 1.2), width: o.size.x, height: 1.7, bottomZ: o.pos.z + top })
    }
  }
  return out
}

interface Obb { id: string; name: string; inv: Matrix4; half: Vector3 }
function obstacles(p: Project, skip: Set<string>, speakers: SpeakerType[]): Obb[] {
  const out: Obb[] = []
  const add = (o: SceneObj, centreLocal: Vector3, size: Vector3, extra?: Matrix4) => {
    if (size.x < 0.01 || size.y < 0.01 || size.z < 0.01) return
    const m = new Matrix4().makeTranslation(o.pos.x, o.pos.y, o.pos.z).multiply(rotOf(o))
    if (extra) m.multiply(extra)
    m.multiply(new Matrix4().makeTranslation(centreLocal.x, centreLocal.y, centreLocal.z))
    out.push({ id: o.id, name: o.name, inv: m.clone().invert(), half: size.clone().multiplyScalar(0.5) })
  }
  for (const o of p.objects) {
    if (skip.has(o.id)) continue
    if (o.kind === 'box') {
      if (o.shape === 'drape' && (o.opacity ?? 1) < 0.5) continue
      if (o.material === 'gauze' || o.material === 'glass' || (o.opacity ?? 1) < 0.5) continue
      if (o.size.z < 0.05) continue // floor coverings
      add(o, new Vector3(), new Vector3(o.size.x, o.size.y, o.size.z))
    } else if (o.kind === 'truss') {
      const t = findTruss(o.typeId)
      if (o.piece === 'ring') continue
      add(o, new Vector3(isBeam(o) || o.piece !== 'cube' ? o.length / 2 : 0, 0, 0), new Vector3(o.length, t.width ?? t.depth, t.depth))
    } else if (o.kind === 'speaker') {
      try {
        const g = arrayGeometry(o, speakers)
        for (const e of g.els) {
          const d = e.type.dims
          const tilt = new Matrix4().makeRotationX(-e.angle * D2R)
          const m = new Matrix4().makeTranslation(e.cog.x, e.cog.y, e.cog.z).multiply(tilt)
          add(o, new Vector3(), new Vector3(d.w, d.d, d.h), m)
        }
      } catch { /* unknown speaker type */ }
    }
  }
  return out
}

const hitObb = (b: Obb, from: Vector3, to: Vector3) => {
  const a = from.clone().applyMatrix4(b.inv), c = to.clone().applyMatrix4(b.inv)
  // eyes inside an object (a seat under a balcony edge, say) never count it as blocking
  if (Math.abs(a.x) <= b.half.x && Math.abs(a.y) <= b.half.y && Math.abs(a.z) <= b.half.z) return false
  if (Math.abs(c.x) <= b.half.x && Math.abs(c.y) <= b.half.y && Math.abs(c.z) <= b.half.z) return false
  let lo = 0, hi = 1
  for (const k of ['x', 'y', 'z'] as const) {
    const d = c[k] - a[k], h = b.half[k]
    if (Math.abs(d) < 1e-9) { if (a[k] < -h || a[k] > h) return false; continue }
    let t0 = (-h - a[k]) / d, t1 = (h - a[k]) / d
    if (t0 > t1) [t0, t1] = [t1, t0]
    lo = Math.max(lo, t0); hi = Math.min(hi, t1)
    if (lo > hi) return false
  }
  return hi > 0.001 && lo < 0.999
}

/** Sightlines from every seat to the chosen targets (all screens when none are given). */
export function seatSightlines(p: Project, targetIds: string[] = [], opts: SightOptions = SIGHT_DEFAULTS, speakers: SpeakerType[] = []): { seats: SeatSight[]; targets: SightTarget[] } {
  const all = sightTargets(p)
  const targets = targetIds.length ? all.filter((t) => targetIds.includes(t.id)) : all.filter((t) => t.kind === 'screen')
  const seats = seatObjects(p)
  const skip = new Set<string>([...seats.map((s) => s.id), ...targets.map((t) => t.id)])
  for (const o of p.objects) if (o.kind === 'focus' || o.kind === 'fixture' || o.kind === 'hoist') skip.add(o.id)
  const obbs = obstacles(p, skip, speakers)
  const out: SeatSight[] = seats.map((s) => {
    const floor = s.pos.z - s.size.z / 2
    const eye = { x: s.pos.x, y: s.pos.y, z: floor + opts.eyeHeight }
    const E = new Vector3(eye.x, eye.y, eye.z)
    let best: { t: SightTarget; vis: number; blockers: string[]; notes: string[]; poor: boolean } | undefined
    for (const t of targets) {
      const blockers = new Set<string>()
      let seen = 0
      for (const q of t.samples) {
        const Q = new Vector3(q.x, q.y, q.z)
        // nearby boxes first: most rays are clear, so stop at the first hit
        const hit = obbs.find((b) => hitObb(b, E, Q))
        if (hit) blockers.add(hit.name); else seen++
      }
      const notes: string[] = []
      let poor = false
      const to = new Vector3(t.centre.x - eye.x, t.centre.y - eye.y, t.centre.z - eye.z)
      const dist = Math.hypot(to.x, to.y)
      if (t.kind === 'screen' && t.normal) {
        const n = new Vector3(t.normal.x, t.normal.y, 0).normalize()
        const side = Math.acos(Math.max(-1, Math.min(1, -to.clone().setZ(0).normalize().dot(n)))) / D2R
        if (side > 90) { notes.push('behind the screen'); poor = true; seen = 0 }
        else if (side > opts.maxSideAngle) { notes.push(`${Math.round(side)}° off axis`); poor = true }
        const up = Math.atan2(t.bottomZ + t.height - eye.z, Math.max(dist, 0.01)) / D2R
        if (up > opts.maxUpAngle) { notes.push(`${Math.round(up)}° up to the top`); poor = true }
        if (dist > t.height * opts.maxDistanceHeights) { notes.push(`${dist.toFixed(0)} m away (over ${opts.maxDistanceHeights}× screen height)`); poor = true }
      }
      const vis = seen / t.samples.length
      if (!best || vis > best.vis || (vis === best.vis && !poor && best.poor)) best = { t, vis, blockers: [...blockers], notes, poor }
    }
    if (!best) return { id: s.id, name: s.name, section: s.seatingSection ?? s.layer, eye, state: 'clear' as SightState, visible: 1, blockers: [], notes: ['no target'] }
    const state: SightState = best.vis < 0.5 ? 'blocked' : best.vis < 1 ? 'partial' : best.poor ? 'poor' : 'clear'
    return { id: s.id, name: s.name, section: s.seatingSection ?? s.layer, eye, state, visible: best.vis, target: best.t.name, blockers: best.blockers, notes: best.notes }
  })
  return { seats: out, targets }
}

/** Targets low enough for heads in front to hide on a flat floor (bottom edge under 1.8 m). */
export const lowScreens = (targets: SightTarget[]) => targets.filter((t) => t.kind === 'screen' && t.bottomZ < 1.8)

export const SIGHT_COLOURS: Record<SightState, string> = { clear: '#2fb86b', poor: '#e0b12c', partial: '#ef7d2d', blocked: '#d8403a' }
