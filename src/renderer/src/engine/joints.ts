// Truss joints: finds truss ends that meet at an angle (tower + horizontal, or a corner)
// and joins them with a corner cube (box corner / universal junction block).
import { Euler, Vector3 } from 'three'
import { sectionChords } from './trussChords'
import type { Project, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'

const D2R = Math.PI / 180
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const mul = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const len = (a: Vec3) => Math.sqrt(dot(a, a))
const r3 = (v: Vec3): Vec3 => ({ x: Math.round(v.x * 1000) / 1000, y: Math.round(v.y * 1000) / 1000, z: Math.round(v.z * 1000) / 1000 })

export const isCube = (t: TrussObj) => t.piece === 'cube'
/** Truss standing upright (a tower leg / goalpost upright). */
export const isVertical = (t: TrussObj) => t.piece !== 'ring' && !isCube(t) && Math.abs(trussAxis(t).z) > 0.9
/** Truss that spans horizontally and is analysed as a beam. */
export const isBeam = (t: TrussObj) => t.piece !== 'ring' && !isCube(t) && Math.abs(trussAxis(t).z) < 0.2

/** Unit vector of the truss's local +X under its XYZ Euler rotation (same convention as three.js). */
export function trussAxis(t: { rot: Vec3 }): Vec3 {
  const [sx, cx] = [Math.sin(t.rot.x * D2R), Math.cos(t.rot.x * D2R)]
  const [sy, cy] = [Math.sin(t.rot.y * D2R), Math.cos(t.rot.y * D2R)]
  const [sz, cz] = [Math.sin(t.rot.z * D2R), Math.cos(t.rot.z * D2R)]
  return { x: cy * cz, y: cx * sz + sx * sy * cz, z: sx * sz - cx * sy * cz }
}
export function trussEnds3(t: TrussObj): [Vec3, Vec3] {
  return [t.pos, add(t.pos, mul(trussAxis(t), t.length))]
}

/** The three chord paths and the two triangular flanges, in corner-local coordinates. */
export function triangularCornerLines(t: TrussObj) {
  if (!t.triCorner || t.triCorner.a.length !== 3 || t.triCorner.b.length !== 3) return []
  const { a, b } = t.triCorner
  const centre = { x: t.length / 2, y: 0, z: 0 }
  const axis = (face: Vec3[]) => {
    const mid = mul(face.reduce(add), 1 / 3)
    const towards = sub(centre, mid)
    return mul(towards, 1 / (len(towards) || 1))
  }
  const u = axis(a), v = axis(b)
  const along = dot(u, v)
  const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  const mates = permutations.map((order) => {
    let score = 0
    const paths = a.map((from, i) => {
      const to = b[order[i]]
      const delta = sub(to, from)
      const divisor = Math.max(.01, 1 - along * along)
      const p = add(from, mul(u, (dot(delta, u) - along * dot(delta, v)) / divisor))
      const q = add(to, mul(v, (along * dot(delta, u) - dot(delta, v)) / divisor))
      score += len(sub(p, q)) * 2 + len(sub(p, from)) + len(sub(q, to))
      return [from, mul(add(p, q), .5), to]
    })
    return { score, paths }
  }).sort((x, y) => x.score - y.score)[0]
  return [...mates.paths, [...a, a[0]], [...b, b[0]]]
}

/** New upright length if joining would stand it on the floor (null if B keeps its length). */
export function uprightLengthAfter(p: Project, j: JointCandidate): number | null {
  const A = p.objects.find((o) => o.id === j.a) as TrussObj | undefined
  const B = p.objects.find((o) => o.id === j.b) as TrussObj | undefined
  if (!A || !B || !isVertical(B) || j.kb !== 1) return null
  const d = Math.max(findTruss(A.typeId).depth, findTruss(B.typeId).depth)
  const ua = mul(trussAxis(A), j.ka === 1 ? 1 : -1)
  return Math.round((trussEnds3(A)[j.ka].z + ua.z * (d / 2)) * 1000) / 1000
}

export interface JointCandidate {
  a: string // stays put
  ka: 0 | 1
  b: string // moves to meet the cube
  kb: 0 | 1
  gap: number // m between the two ends now
  kind: 'tower' | 'corner'
  triangular?: boolean
  label: string
}

export const cornerKey = (j: JointCandidate) => [j.a + ':' + j.ka, j.b + ':' + j.kb].sort().join('|')

/** Weight of a corner cube, kg (approximate: four faces of the section). */
export const cubeKg = (typeId: string) => {
  const t = findTruss(typeId)
  return Math.round(t.weightPerM * t.depth * 4 * 10) / 10 + 1
}

function hasCubeAt(cubes: TrussObj[], pt: Vec3, d: number) {
  return cubes.some((c) => len(sub(add(c.pos, mul(trussAxis(c), c.length / 2)), pt)) < d * 1.2)
}

const TRI_CORNER_TOLERANCE = Math.sin(3 * D2R)

/** Truss ends that meet at roughly 90° and are within reach of each other. `movedId` (if set) is always the one that moves. */
export function findJoints(p: Project, movedId?: string, reach = .35, rightAngleOnly = false): JointCandidate[] {
  const ts = p.objects.filter((o): o is TrussObj => o.kind === 'truss')
  const cubes = ts.filter(isCube)
  const runs = ts.filter((t) => !t.piece && findTruss(t.typeId).shape !== 'pole')
  const out: JointCandidate[] = []
  const used = new Set<string>()
  for (let i = 0; i < runs.length; i++)
    for (let j = 0; j < runs.length; j++) {
      if (i === j) continue
      const A = runs[i], B = runs[j]
      if (movedId ? B.id !== movedId : j < i) continue
      const ua = trussAxis(A), ub = trussAxis(B)
      if (Math.abs(dot(ua, ub)) > (rightAngleOnly ? TRI_CORNER_TOLERANCE : .5)) continue // parallel-ish: an inline joint, not a corner
      const ea = trussEnds3(A), eb = trussEnds3(B)
      const typeA = findTruss(A.typeId), typeB = findTruss(B.typeId)
      const d = Math.max(typeA.depth, typeB.depth)
      const triangular = typeA.shape === 'tri' && typeB.shape === 'tri' && Math.abs(dot(ua, ub)) <= TRI_CORNER_TOLERANCE
      // Triangle corners need room for the two flanges after the runs are drawn.
      const cornerReach = triangular && reach === .35 ? .75 : reach
      for (const ka of [0, 1] as const)
        for (const kb of [0, 1] as const) {
          const gap = len(sub(ea[ka], eb[kb]))
          if (gap > cornerReach + d) continue
          if (hasCubeAt(cubes, ea[ka], d) || hasCubeAt(cubes, eb[kb], d)) continue
          const key = [A.id + ka, B.id + kb].sort().join('|')
          if (used.has(key)) continue
          used.add(key)
          // keep a vertical tower fixed; the horizontal moves up/down onto it
          let a = A, b = B, kaa = ka, kbb = kb
          if (!movedId && isVertical(B) && !isVertical(A)) [a, b, kaa, kbb] = [B, A, kb, ka]
          const tower = isVertical(a) || isVertical(b)
          out.push({ triangular, a: a.id, ka: kaa, b: b.id, kb: kbb, gap, kind: tower ? 'tower' : 'corner', label: `${b.name} meets ${a.name}` })
        }
    }
  return out.sort((x, y) => x.gap - y.gap)
}

/**
 * Adds a corner cube at A's end and moves B (with everything hung on it) so its end butts the cube face.
 * Mutates the project draft. Optional fitting adjusts the moving span length and its make-up.
 */
export function applyJoint(p: Project, j: JointCandidate, alsoMove: string[] = [], newId: () => string, triangular = false, fitLength = false): TrussObj | null {
  const A = p.objects.find((o) => o.id === j.a) as TrussObj | undefined
  const B = p.objects.find((o) => o.id === j.b) as TrussObj | undefined
  if (!A || !B) return null
  const typeId = findTruss(A.typeId).depth >= findTruss(B.typeId).depth ? A.typeId : B.typeId
  const d = findTruss(typeId).depth
  const ua = mul(trussAxis(A), j.ka === 1 ? 1 : -1) // pointing out of A at the joint end
  const ub = mul(trussAxis(B), j.kb === 1 ? 1 : -1)
  const typeA = findTruss(A.typeId), typeB = findTruss(B.typeId)
  if (triangular && (typeA.shape !== 'tri' || typeB.shape !== 'tri' || Math.abs(dot(ua, ub)) > TRI_CORNER_TOLERANCE)) return null
  const endA = trussEnds3(A)[j.ka]
  const centre = add(endA, mul(ua, d / 2))
  const endB = trussEnds3(B)[j.kb]
  let delta = sub(sub(centre, mul(ub, d / 2)), endB)
  if (fitLength && !isVertical(B)) {
    const along = dot(delta, ub)
    const length = Math.round((B.length + along) * 1000) / 1000
    if (length >= .25 && length !== B.length) {
      if (j.kb === 1) delta = sub(delta, mul(ub, along))
      if ((p.trussCouplers ?? []).some((coupler) => coupler.a.trussId === B.id || coupler.b?.trussId === B.id)) return null
      for (const object of p.objects) if (object.trussMount?.trussId === B.id && j.kb === 0)
        object.trussMount.station = Math.max(0, Math.min(length, object.trussMount.station + along))
      B.length = length
      B.customLength = Math.abs(length * 4 - Math.round(length * 4)) > .001
    }
  }
  const move = (v: Vec3) => r3(add(v, delta))
  B.pos = move(B.pos)
  // an upright joined at its top stands on the floor: stretch/shorten it to reach z = 0
  if (isVertical(B) && j.kb === 1) {
    const bottomOfCube = centre.z - d / 2
    B.length = Math.round(bottomOfCube * 1000) / 1000
    B.pos = { ...B.pos, z: 0 }
  }
  for (const id of alsoMove) {
    const o = p.objects.find((x) => x.id === id)
    if (!o || o.id === A.id) continue
    o.pos = move(o.pos)
    if (o.kind === 'hoist' && o.hookHeight != null && o.suspension !== 'ground') o.hookHeight = Math.round((o.hookHeight + delta.z) * 1000) / 1000
  }
  // cube aligned with whichever member is horizontal
  const horiz = isVertical(A) ? B : A
  const rot = { x: 0, y: 0, z: triangular ? 0 : horiz.rot.z }
  const cube: TrussObj = {
    id: newId(),
    name: `${triangular ? 'Triangle corner' : 'Cube'} ${p.objects.filter((o) => o.kind === 'truss' && o.piece === 'cube').length + 1}`,
    kind: 'truss',
    piece: 'cube',
    layer: A.layer,
    typeId,
    length: d,
    pos: r3(sub(centre, mul(trussAxis({ rot }), d / 2))),
    rot,
    extraKg: 0
  } as TrussObj
  if (triangular) {
    const flange = (run: TrussObj, end: 0 | 1) => {
      const rotation = new Euler(run.rot.x * D2R, run.rot.y * D2R, run.rot.z * D2R)
      const local = sub(trussEnds3(run)[end], cube.pos)
      return sectionChords(findTruss(run.typeId)).map(({ y, z }) =>
        add(local, new Vector3(0, y, z).applyEuler(rotation)))
    }
    cube.triCorner = { a: flange(A, j.ka), b: flange(B, j.kb) }
  }
  p.objects.push(cube)
  return cube
}
