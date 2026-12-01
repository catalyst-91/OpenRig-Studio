// Connection checker and auto-hang: snap airborne objects onto the nearest truss.
import type { Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import { isBeam } from './joints'
import { rotZ, stationOnTruss, type Analysis } from './analysis'

export interface HangSuggestion {
  id: string
  name: string
  kind: SceneObj['kind']
  trussId?: string
  trussName?: string
  distance: number // m from current to snapped
  pos?: Vec3 // snapped position
  station?: number
}

const HANGABLE = new Set<SceneObj['kind']>(['fixture', 'speaker', 'box'])

/** Where an object would sit if hooked onto truss t (under the bottom chord, at its projected station). */
export function snapToTruss(o: SceneObj, t: TrussObj, grid = 0.05): { pos: Vec3; station: number; dist: number } {
  const tt = findTruss(t.typeId)
  const st = stationOnTruss(t, o.pos)
  let s = Math.max(0.1, Math.min(t.length - 0.1, st.s))
  s = Math.round(s / grid) * grid
  const d = rotZ({ x: s, y: 0, z: 0 }, t.rot.z)
  let z = t.pos.z - tt.depth / 2 // bottom chord
  if (o.kind === 'box') z -= o.size.z / 2
  const pos = { x: round(t.pos.x + d.x), y: round(t.pos.y + d.y), z: round(z) }
  return { pos, station: s, dist: Math.hypot(pos.x - o.pos.x, pos.y - o.pos.y, pos.z - o.pos.z) }
}

export function nearestTruss(p: Project, o: SceneObj, maxDist = 1.5) {
  let best: { t: TrussObj; pos: Vec3; station: number; dist: number } | null = null
  for (const t of p.objects) {
    if (t.kind !== 'truss' || !isBeam(t)) continue
    const st = stationOnTruss(t, o.pos)
    if (st.s < -0.3 || st.s > t.length + 0.3) continue
    const r = snapToTruss(o, t)
    if (r.dist <= maxDist && (!best || r.dist < best.dist)) best = { t, ...r }
  }
  return best
}

/** Everything airborne that isn't connected, with the nearest truss it could be hooked to. */
export function unhungObjects(p: Project, a: Analysis, maxDist = 1.5): HangSuggestion[] {
  const out: HangSuggestion[] = []
  for (const o of p.objects) {
    if (o.directMount || !HANGABLE.has(o.kind)) continue
    if (o.kind === 'box' && o.role !== 'load') continue
    if (o.kind === 'speaker' && o.stack) continue
    if (o.pos.z < 0.3) continue
    if (a.attached[o.id] && a.attached[o.id] !== 'floor') continue
    const n = o.kind === 'speaker' ? null : nearestTruss(p, o, maxDist)
    out.push({ id: o.id, name: o.name, kind: o.kind, trussId: n?.t.id, trussName: n?.t.name, distance: n?.dist ?? Infinity, pos: n?.pos, station: n?.station })
  }
  return out
}

const round = (v: number) => Math.round(v * 1000) / 1000
