// Mirror reflections: any box marked as a mirror reflects from its largest faces. Laser beams
// bounce up to 8 times; spot beams get one bounce. Stage frame (Z up, metres).
import * as THREE from 'three'
import type { BoxObj, Project, Vec3 } from '../lib/types'

const D2R = Math.PI / 180
export interface Mirror { id: string; inv: THREE.Matrix4; m: THREE.Matrix4; half: THREE.Vector3; normalAxis: 0 | 1 | 2 }

/** Mirrors in the project, at their show pose when scenery is moving. */
export function mirrorsOf(p: Project, poses?: Map<string, { pos: Vec3; rot: Vec3 }> | null): Mirror[] {
  const out: Mirror[] = []
  for (const o of p.objects) {
    if (o.kind !== 'box' || !o.mirror) continue
    const pose = poses?.get(o.id) ?? o
    const m = new THREE.Matrix4().compose(new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rot.x * D2R, pose.rot.y * D2R, pose.rot.z * D2R, 'XYZ')), new THREE.Vector3(1, 1, 1))
    const s = (o as BoxObj).size
    const dims = [s.x, s.y, s.z]
    const normalAxis = dims.indexOf(Math.min(...dims)) as 0 | 1 | 2
    out.push({ id: o.id, m, inv: m.clone().invert(), half: new THREE.Vector3(s.x / 2, s.y / 2, s.z / 2), normalAxis })
  }
  return out
}

/** Nearest hit of a ray on a mirror's reflective faces (the two faces across its thinnest side). */
function hitMirror(o: THREE.Vector3, d: THREE.Vector3, mir: Mirror, maxT: number) {
  const lo = o.clone().applyMatrix4(mir.inv)
  const ld = d.clone().transformDirection(mir.inv)
  const ax = mir.normalAxis, comp = ['x', 'y', 'z'] as const
  const k = comp[ax], dk = ld[k]
  if (Math.abs(dk) < 1e-9) return
  // approach from either side: hit the face nearest the ray origin
  const face = lo[k] > 0 ? mir.half[k] : -mir.half[k]
  const t = (face - lo[k]) / dk
  if (t <= 1e-4 || t > maxT) return
  const p = lo.clone().addScaledVector(ld, t)
  for (let a = 0; a < 3; a++) if (a !== ax && Math.abs(p[comp[a]]) > mir.half[comp[a]] + 1e-6) return
  const n = new THREE.Vector3(); n[k] = Math.sign(face) || 1
  return { t, point: p.applyMatrix4(mir.m), normal: n.transformDirection(mir.m) }
}

/** A beam's path: origin, every bounce point and the end point. */
export function traceBeam(origin: THREE.Vector3, dir: THREE.Vector3, mirrors: Mirror[], reach: number, bounces = 8): THREE.Vector3[] {
  const pts = [origin.clone()]
  let o = origin.clone(), d = dir.clone().normalize(), left = reach
  for (let b = 0; b <= bounces && left > 0; b++) {
    let best: ReturnType<typeof hitMirror>
    if (b < bounces) for (const m of mirrors) { const h = hitMirror(o, d, m, left); if (h && (!best || h.t < best.t)) best = h }
    if (!best) { pts.push(o.clone().addScaledVector(d, left)); break }
    pts.push(best.point.clone())
    left -= best.t
    d = d.clone().reflect(best.normal).normalize()
    o = best.point.clone().addScaledVector(d, 1e-4)
  }
  return pts
}
