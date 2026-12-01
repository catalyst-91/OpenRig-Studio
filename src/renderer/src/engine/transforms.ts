// Transform tools for selections: move, rotate, mirror, align, distribute, array, duplicate.
import type { Project, SceneObj, Vec3 } from '../lib/types'
import { trussAxis } from './joints'

export type Axis = 'x' | 'y' | 'z'
const r3 = (n: number) => Math.round(n * 1000) / 1000
const pick = (p: Project, ids: string[]) => p.objects.filter((o) => ids.includes(o.id) && !o.locked)

/** Object extent along an axis (stage frame), for align/distribute. */
export function extent(o: SceneObj, axis: Axis): [number, number] {
  const c = o.pos[axis]
  if (o.kind === 'box') {
    if (axis === 'z') return [c - o.size.z / 2, c + o.size.z / 2]
    const a = (o.rot.z * Math.PI) / 180
    const hx = Math.abs(Math.cos(a)) * o.size.x / 2 + Math.abs(Math.sin(a)) * o.size.y / 2
    const hy = Math.abs(Math.sin(a)) * o.size.x / 2 + Math.abs(Math.cos(a)) * o.size.y / 2
    return axis === 'x' ? [c - hx, c + hx] : [c - hy, c + hy]
  }
  if (o.kind === 'truss' && o.piece !== 'ring') {
    const end = c + trussAxis(o)[axis] * o.length
    return [Math.min(c, end), Math.max(c, end)]
  }
  return [c, c]
}

export function selectionCentre(objs: SceneObj[]): Vec3 {
  const ax = (k: Axis) => { const e = objs.map((o) => extent(o, k)); return (Math.min(...e.map((x) => x[0])) + Math.max(...e.map((x) => x[1]))) / 2 }
  return objs.length ? { x: ax('x'), y: ax('y'), z: ax('z') } : { x: 0, y: 0, z: 0 }
}

export function moveBy(p: Project, ids: string[], d: Vec3) {
  for (const o of pick(p, ids)) { o.pos = { x: r3(o.pos.x + d.x), y: r3(o.pos.y + d.y), z: r3(o.pos.z + d.z) }; delete o.trussMount }
}

/** Rotate about Z around a pivot (selection centre by default). */
export function rotateZ(p: Project, ids: string[], deg: number, pivot?: Vec3) {
  const objs = pick(p, ids)
  const c = pivot ?? selectionCentre(objs)
  const a = (deg * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a)
  for (const o of objs) {
    const dx = o.pos.x - c.x, dy = o.pos.y - c.y
    o.pos = { x: r3(c.x + dx * cs - dy * sn), y: r3(c.y + dx * sn + dy * cs), z: o.pos.z }
    o.rot = { ...o.rot, z: r3((((o.rot.z + deg) % 360) + 540) % 360 - 180) }
    if (o.kind === 'fixture') o.pan = r3(o.pan)
    delete o.trussMount
  }
}

/** Mirror across a plane through the selection centre (or `about`) normal to `axis`. */
export function mirror(p: Project, ids: string[], axis: 'x' | 'y', about?: number) {
  const objs = pick(p, ids)
  const c = about ?? selectionCentre(objs)[axis]
  for (const o of objs) {
    if (o.kind === 'truss' && o.piece !== 'ring' && o.piece !== 'cube') {
      // mirror both ends, keep the run pointing the same way along its length
      const u = trussAxis(o)
      const end = { x: o.pos.x + u.x * o.length, y: o.pos.y + u.y * o.length, z: o.pos.z + u.z * o.length }
      const m = (q: Vec3) => ({ ...q, [axis]: r3(2 * c - q[axis]) })
      const a = m(o.pos), b = m(end)
      o.pos = a
      const dir = { x: b.x - a.x, y: b.y - a.y }
      if (Math.abs(u.z) < 0.9) o.rot = { ...o.rot, z: r3((Math.atan2(dir.y, dir.x) * 180) / Math.PI) }
    } else {
      o.pos = { ...o.pos, [axis]: r3(2 * c - o.pos[axis]) }
      o.rot = { ...o.rot, z: r3(axis === 'x' ? 180 - o.rot.z : -o.rot.z) }
      if (o.rot.z > 180) o.rot.z -= 360
      if (o.rot.z <= -180) o.rot.z += 360
      if (o.kind === 'fixture') o.pan = r3(-o.pan)
    }
    delete o.trussMount
  }
}

export type AlignMode = 'min' | 'centre' | 'max'
/** Align to the selection's min / centre / max on an axis (or to the first selected as key object). */
export function align(p: Project, ids: string[], axis: Axis, mode: AlignMode, toFirst = false) {
  const objs = pick(p, ids)
  if (objs.length < 2) return
  const ref = toFirst ? [objs.find((o) => o.id === ids[0]) ?? objs[0]] : objs
  const ex = ref.map((o) => extent(o, axis))
  const target = mode === 'min' ? Math.min(...ex.map((e) => e[0])) : mode === 'max' ? Math.max(...ex.map((e) => e[1])) : (Math.min(...ex.map((e) => e[0])) + Math.max(...ex.map((e) => e[1]))) / 2
  for (const o of objs) {
    const [lo, hi] = extent(o, axis)
    const cur = mode === 'min' ? lo : mode === 'max' ? hi : (lo + hi) / 2
    o.pos = { ...o.pos, [axis]: r3(o.pos[axis] + target - cur) }
    delete o.trussMount
  }
}

/** Space objects evenly between the outermost two (by centre), or with an equal gap between extents. */
export function distribute(p: Project, ids: string[], axis: Axis, by: 'centre' | 'gap' = 'centre') {
  const objs = pick(p, ids)
  if (objs.length < 3) return
  const mid = (o: SceneObj) => { const e = extent(o, axis); return (e[0] + e[1]) / 2 }
  objs.sort((a, b) => mid(a) - mid(b))
  if (by === 'centre') {
    const a = mid(objs[0]), b = mid(objs[objs.length - 1])
    objs.forEach((o, i) => { const want = a + ((b - a) * i) / (objs.length - 1); o.pos = { ...o.pos, [axis]: r3(o.pos[axis] + want - mid(o)) }; delete o.trussMount })
  } else {
    const ex = objs.map((o) => extent(o, axis))
    const total = ex.reduce((s, e) => s + (e[1] - e[0]), 0)
    const gap = (ex[ex.length - 1][1] - ex[0][0] - total) / (objs.length - 1)
    let cursor = ex[0][1] + gap
    for (let i = 1; i < objs.length - 1; i++) {
      const o = objs[i], [lo, hi] = extent(o, axis)
      o.pos = { ...o.pos, [axis]: r3(o.pos[axis] + cursor - lo) }
      delete o.trussMount
      cursor += hi - lo + gap
    }
  }
}

export interface ArrayOpts {
  mode: 'linear' | 'polar' | 'grid'
  count: number // copies including the original (linear / polar); columns for grid
  rows?: number // grid rows
  step: Vec3 // linear spacing / grid column step (x) & row step (y)
  angle?: number // polar: total sweep in degrees (360 = full circle)
  centre?: Vec3 // polar centre
  rotateCopies?: boolean
}

/** Build array copies (not including the originals). `clone` must give each copy a new id and name. */
export function arrayCopies(p: Project, ids: string[], o: ArrayOpts, clone: (src: SceneObj, i: number) => SceneObj): SceneObj[] {
  const objs = pick(p, ids)
  const out: SceneObj[] = []
  if (o.mode === 'linear') {
    for (let i = 1; i < o.count; i++) for (const src of objs) {
      const c = clone(src, i)
      c.pos = { x: r3(src.pos.x + o.step.x * i), y: r3(src.pos.y + o.step.y * i), z: r3(src.pos.z + o.step.z * i) }
      out.push(c)
    }
  } else if (o.mode === 'grid') {
    const rows = Math.max(1, o.rows ?? 1)
    for (let r = 0; r < rows; r++) for (let col = 0; col < o.count; col++) {
      if (!r && !col) continue
      for (const src of objs) {
        const c = clone(src, r * o.count + col)
        c.pos = { x: r3(src.pos.x + o.step.x * col), y: r3(src.pos.y + o.step.y * r), z: src.pos.z }
        out.push(c)
      }
    }
  } else {
    const centre = o.centre ?? selectionCentre(objs)
    const sweep = o.angle ?? 360
    const n = Math.max(2, o.count)
    const stepDeg = Math.abs(sweep) >= 360 ? sweep / n : sweep / (n - 1)
    for (let i = 1; i < n; i++) for (const src of objs) {
      const c = clone(src, i)
      const a = (stepDeg * i * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a)
      const dx = src.pos.x - centre.x, dy = src.pos.y - centre.y
      c.pos = { x: r3(centre.x + dx * cs - dy * sn), y: r3(centre.y + dx * sn + dy * cs), z: src.pos.z }
      if (o.rotateCopies !== false) c.rot = { ...src.rot, z: r3(src.rot.z + stepDeg * i) }
      out.push(c)
    }
  }
  for (const c of out) delete c.trussMount
  return out
}
