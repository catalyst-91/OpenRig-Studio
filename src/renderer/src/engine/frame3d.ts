// The whole rig solved as one 3D frame: every horizontal truss, upright and joint is a beam element with
// six degrees of freedom at each node, motors are springs (chain stretch vertically, a pendulum sideways),
// upright bases sit on their plates. Unlike the piece-by-piece check, load shares through rigid joints,
// grids, crossings and roofs, and sideways loads (wind) reach the bases.
//
// Load cases (working loads, compared with the manufacturer's allowable tables):
//   G + Q            self weight + everything hung on the rig
//   G + Q + W(dir)   plus wind from four directions when the show is outdoors
//   G + W(dir)       lightly loaded, for uplift and slack chains
// Checks: moment and shear in every piece, axial load and buckling in uprights (with bending interaction),
// deflection, motor reactions, base reactions and uplift. One-motor-failure redistribution is separate.
import type { BoxObj, HoistObj, Project, TrussObj, Vec3 } from '../lib/types'
import { findHoist, findTruss } from '../library/builtin'
import { Euler, Vector3 } from 'three'
import { inspectCoupler, structuralCoupler } from './rigHardwareSelection'
import { chordLength, ringCentreline, sectionChords } from './trussChords'
import type { Analysis, RatingBasis } from './analysis'
import { isCube, isVertical, trussAxis, trussEnds3 } from './joints'

const g = 9.81
const E = 70e9, Gs = 26e9
const K_CHAIN = 2.5e6 // N/m, a chain hoist's vertical stiffness at typical trims
const K_PENDULUM = 3e3 // N/m sideways
const K_BASE_ROT = 5e7 // N·m/rad, a ballasted base plate
const RIGID = 1e12

export interface FrameCase { id: string; name: string; wind?: number; g: number; q: number; w: number; /** factored (ultimate) case: compared with 1.5 × the working tables */ ult?: boolean; /** a service case, used for hoist ratings and deflection */ service?: boolean }
export interface FrameMember {
  id: string
  name: string
  role: 'span' | 'upright'
  /** worst utilisation and the case it comes from */
  util: number
  caseId: string
  momentKNm: number
  shearKN: number
  axialKN: number // + tension, − compression
  allowMomentKNm: number
  allowShearKN: number
  allowAxialKN?: number
  /** deflection under G+Q relative to its supports, and the limit span/L */
  deflectionMm: number
  deflectionLimitMm: number
  notes: string[]
  basis: RatingBasis
}
/** A joint, support or restraint the solution relies on, how it is modelled and what is still missing. */
export interface FrameLink { id: string; /** key in project.jointReferences */ key?: string; name: string; kind: 'corner' | 'inline' | 'coupler' | 'base' | 'hoist'; model: string; resolved: boolean; need?: string; at?: Vec3 }
/** Sum of applied load and support reactions in one case, in kg. */
export interface FrameBalance { caseId: string; appliedKg: Vec3; supportKg: Vec3; residualKg: number; ok: boolean }
export interface FrameGuy { id: string; upright: string; name: string; byCase: Record<string, number>; worstKg: number; wllKg: number; slack: string[]; anchor: Vec3; anchorKg: number }
export interface FrameReaction { id: string; name: string; kind: 'hoist' | 'base'; byCase: Record<string, { fz: number; fx: number; fy: number; m?: number }>; capacityKg?: number; worstKg: number; uplift: boolean }
export interface FrameResult {
  ok: boolean
  error?: string
  cases: FrameCase[]
  members: FrameMember[]
  reactions: FrameReaction[]
  transfers?: { id: string; name: string; peakKg: number; limitKg: number; byCase: Record<string, number> }[]
  guys: FrameGuy[]
  links: FrameLink[]
  balance: FrameBalance[]
  /** everything that stops the result standing as an approval, members included */
  unresolved: { id?: string; text: string }[]
  code: 'working' | 'ansi-e121' | 'en13814'
  /** node positions and their G+Q displacement, for the deflected-shape view */
  shape: { members: { id: string; points: { p: Vec3; d: Vec3 }[] }[] }
  nodes: number
  warnings: { id?: string; level: 'error' | 'warn' | 'info'; text: string }[]
}

interface Node { p: Vec3 }
interface Elem { a: number; b: number; obj: string; EA: number; EIy: number; EIz: number; GJ: number; L: number; R: number[]; rigid?: boolean; transfer?: { k: number; limit: number; direction: number[]; name: string } }
interface Spring { n: number; k: [number, number, number, number, number, number]; id: string }
/** a tension-only cable from a node to a fixed anchor */
interface Cable { n: number; id: string; upright: string; name: string; anchor: Vec3; dir: Vec3; k: number; wllKg: number }

/** Section properties of a truss type for frame analysis. */
export function trussSection(typeId: string, structural?: TrussObj['structural']) {
  const tt = findTruss(typeId)
  const chords = sectionChords(tt)
  const n = chords.length
  const r0 = tt.chordD / 2, ri = Math.max(0, r0 - tt.chordT)
  const Ac = Math.PI * (r0 * r0 - ri * ri)
  const Ic = (Math.PI / 4) * (r0 ** 4 - ri ** 4)
  const z = chords.reduce((sum, c) => sum + c.z / n, 0), y = chords.reduce((sum, c) => sum + c.y / n, 0)
  const EIstrong = structural?.strongEIkNm2 ? structural.strongEIkNm2 * 1000 :
    (tt.E ?? E) * (n * Ic + Ac * chords.reduce((sum, c) => sum + (c.z - z) ** 2, 0))
  const EIweak = structural?.weakEIkNm2 ? structural.weakEIkNm2 * 1000 :
    (tt.E ?? E) * (n * Ic + Ac * chords.reduce((sum, c) => sum + (c.y - y) ** 2, 0))
  const EA = E * n * Ac
  const GJ = Gs * (EIstrong + EIweak) / E * 0.08
  // chords buckle between brace nodes (about one section spacing); the whole truss buckles as a column
  const rc = Math.sqrt(r0 * r0 + ri * ri) / 2
  const lam = tt.chordSpacing / rc
  const fy = 250e6, lamBar = (lam / Math.PI) * Math.sqrt(fy / E)
  const phi = 0.5 * (1 + 0.32 * (lamBar - 0.1) + lamBar * lamBar) // aluminium buckling class A
  const chi = Math.min(1, 1 / (phi + Math.sqrt(Math.max(0, phi * phi - lamBar * lamBar))))
  const chordAllowN = 90e6 * chi * Ac // working stress in the welded (softened) zone
  return { tt, n, Ac, EA, EIstrong, EIweak, GJ, chordAllowN, axialAllowN: n * chordAllowN }
}

function frameAxes(a: Vec3, b: Vec3, localUp?: Vector3) {
  const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1e-6
  const ex = [(b.x - a.x) / L, (b.y - a.y) / L, (b.z - a.z) / L]
  const ref = localUp ? localUp.toArray() : Math.abs(ex[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1]
  // ez ⟂ ex, close to the reference; ey completes the right-handed set
  let ey = [ref[1] * ex[2] - ref[2] * ex[1], ref[2] * ex[0] - ref[0] * ex[2], ref[0] * ex[1] - ref[1] * ex[0]]
  const ny = Math.hypot(ey[0], ey[1], ey[2]); ey = ey.map((v) => v / ny)
  const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]]
  return { L, R: [...ex, ...ey, ...ez] }
}

/** 12×12 local stiffness of a 3D Euler–Bernoulli beam. */
function localK(e: Elem): Float64Array {
  const { EA, EIy, EIz, GJ, L } = e
  const k = new Float64Array(144)
  const s = (i: number, j: number, v: number) => { k[i * 12 + j] += v; if (i !== j) k[j * 12 + i] += v }
  const a = EA / L, t = GJ / L
  s(0, 0, a); s(6, 6, a); s(0, 6, -a)
  s(3, 3, t); s(9, 9, t); s(3, 9, -t)
  // bending in the local x–y plane (about z): v, θz
  const z1 = 12 * EIz / L ** 3, z2 = 6 * EIz / L ** 2, z3 = 4 * EIz / L, z4 = 2 * EIz / L
  s(1, 1, z1); s(7, 7, z1); s(1, 7, -z1); s(1, 5, z2); s(1, 11, z2); s(7, 5, -z2); s(7, 11, -z2); s(5, 5, z3); s(11, 11, z3); s(5, 11, z4)
  // bending in the local x–z plane (about y): w, θy
  const y1 = 12 * EIy / L ** 3, y2 = 6 * EIy / L ** 2, y3 = 4 * EIy / L, y4 = 2 * EIy / L
  s(2, 2, y1); s(8, 8, y1); s(2, 8, -y1); s(2, 4, -y2); s(2, 10, -y2); s(8, 4, y2); s(8, 10, y2); s(4, 4, y3); s(10, 10, y3); s(4, 10, y4)
  return k
}

/** Transform a local 12×12 to global: Kg = Tᵀ K T with T = diag(R,R,R,R). */
function globalK(e: Elem, kl: Float64Array): Float64Array {
  const R = e.R, out = new Float64Array(144), tmp = new Float64Array(144)
  // tmp = K T
  for (let i = 0; i < 12; i++) for (let J = 0; J < 4; J++) for (let c = 0; c < 3; c++) {
    let v = 0
    for (let r = 0; r < 3; r++) v += kl[i * 12 + J * 3 + r] * R[r * 3 + c]
    tmp[i * 12 + J * 3 + c] = v
  }
  // out = Tᵀ tmp
  for (let I = 0; I < 4; I++) for (let c = 0; c < 3; c++) for (let j = 0; j < 12; j++) {
    let v = 0
    for (let r = 0; r < 3; r++) v += R[r * 3 + c] * tmp[(I * 3 + r) * 12 + j]
    out[(I * 3 + c) * 12 + j] = v
  }
  return out
}

/** Skyline (profile) Cholesky solve for a symmetric positive-definite system. */
class Skyline {
  n: number; first: Int32Array; diag: Int32Array; a: Float64Array
  constructor(n: number, first: Int32Array) {
    this.n = n; this.first = first
    this.diag = new Int32Array(n + 1)
    let p = 0
    for (let j = 0; j < n; j++) { p += j - first[j] + 1; this.diag[j + 1] = p }
    this.a = new Float64Array(p)
  }
  idx(i: number, j: number) { // i ≤ j, i ≥ first[j]
    return this.diag[j + 1] - 1 - (j - i)
  }
  add(i: number, j: number, v: number) {
    if (i > j) [i, j] = [j, i]
    if (i < this.first[j]) return
    this.a[this.idx(i, j)] += v
  }
  get(i: number, j: number) { if (i > j) [i, j] = [j, i]; return i < this.first[j] ? 0 : this.a[this.idx(i, j)] }
  factor() {
    const { n, first, a } = this
    for (let j = 0; j < n; j++) {
      for (let i = first[j]; i <= j; i++) {
        let s = a[this.idx(i, j)]
        const k0 = Math.max(first[i], first[j])
        for (let k = k0; k < i; k++) s -= a[this.idx(k, i)] * a[this.idx(k, j)]
        if (i === j) { if (!(s > 0)) return false; a[this.idx(j, j)] = Math.sqrt(s) }
        else a[this.idx(i, j)] = s / a[this.idx(i, i)]
      }
    }
    return true
  }
  solve(b: Float64Array) {
    const { n, first, a } = this
    const y = Float64Array.from(b)
    for (let j = 0; j < n; j++) { let s = y[j]; for (let k = first[j]; k < j; k++) s -= a[this.idx(k, j)] * y[k]; y[j] = s / a[this.idx(j, j)] }
    for (let j = n - 1; j >= 0; j--) { y[j] /= a[this.idx(j, j)]; const v = y[j]; for (let k = first[j]; k < j; k++) y[k] -= a[this.idx(k, j)] * v }
    return y
  }
}

interface Model {
  nodes: Node[]
  elems: Elem[]
  springs: Spring[]
  /** per load source: node index and force (N) for G and Q, plus wind sources */
  G: Float64Array
  Q: Float64Array
  windAreas: { n: number; axis?: Vec3; area: number; cf: number; normal?: Vec3 }[]
  /** canopy plan area lumped on nodes: uplift and drag in wind */
  canopyAreas: { n: number; area: number }[]
  cables: Cable[]
  memberNodes: Map<string, number[]>
  hoistNode: Map<string, number>
  baseNode: Map<string, number>
}

const D = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t })

function buildModel(p: Project, a: Analysis): Model {
  const nodes: Node[] = []
  const nodeAt = (pt: Vec3, tol = 0.02) => {
    for (let i = 0; i < nodes.length; i++) if (D(nodes[i].p, pt) < tol) return i
    nodes.push({ p: { ...pt } }); return nodes.length - 1
  }
  const elems: Elem[] = []
  const springs: Spring[] = []
  const loadsG: { n: number; f: number }[] = [], loadsQ: { n: number; f: number }[] = []
  const windAreas: Model['windAreas'] = []
  const canopyAreas: Model['canopyAreas'] = []
  const cables: Cable[] = []
  const memberNodes = new Map<string, number[]>()
  const hoistNode = new Map<string, number>(), baseNode = new Map<string, number>()
  const trusses = p.objects.filter((o): o is TrussObj => o.kind === 'truss' && !o.directMount && !o.ballastFor && (o.piece !== 'ring' || !!a.ringLoads?.[o.id]))
  const beams = trusses.filter((t) => !t.piece && !isVertical(t)), towers = trusses.filter(isVertical), cubes = trusses.filter(isCube)
  const cornerIds = new Set(cubes.map((corner) => corner.id))
  const stations = new Map<string, Map<number, number>>()
  const roundStation = (s: number) => Math.round(s * 1000) / 1000
  const connections = (p.trussCouplers ?? []).flatMap((joint) => {
    const rating = structuralCoupler(p, joint)
    return rating && joint.b ? [{ joint, b: joint.b, rating }] : []
  })
  const connectedStations = (id: string) => connections.flatMap(({ joint, b }) =>
    [joint.a, b].filter((end) => end.trussId === id).map((end) => roundStation(end.station)))
  const declaredPairs = new Set((p.trussCouplers ?? []).flatMap((joint) => joint.b ? [[joint.a.trussId, joint.b.trussId].sort().join(':')] : []))
  const hoists = new Map(p.objects.filter((o): o is HoistObj => o.kind === 'hoist').map((h) => [h.id, h]))
  const towerIds = new Set(towers.map((t) => t.id))
  const addElem = (na: number, nb: number, obj: string, typeId: string | undefined, rigid = false) => {
    const member = trusses.find((t) => t.id === obj)
    const up = member ? new Vector3(0, 0, 1).applyEuler(new Euler(member.rot.x * Math.PI / 180, member.rot.y * Math.PI / 180, member.rot.z * Math.PI / 180)) : undefined
    const ax = frameAxes(nodes[na].p, nodes[nb].p, up)
    if (ax.L < 1e-4) return
    if (rigid || !typeId) { elems.push({ a: na, b: nb, obj, EA: RIGID, EIy: RIGID, EIz: RIGID, GJ: RIGID, L: ax.L, R: ax.R, rigid: true }); return }
    const s = trussSection(typeId, member?.structural)
    // the strong axis of a ladder lies in its plane: lay flat beams have it vertical (about local y)
    elems.push({ a: na, b: nb, obj, EA: s.EA, EIy: s.EIstrong, EIz: s.EIweak === s.EIstrong ? s.EIstrong : s.EIweak, GJ: s.GJ, L: ax.L, R: ax.R })
  }
  // uprights: base → top, split at mid height and at every guy point so the head can sway
  for (const t of towers) {
    const [b0, b1] = trussEnds3(t)
    const base = b0.z <= b1.z ? b0 : b1, top = b0.z <= b1.z ? b1 : b0
    const axisReversed = b0.z > b1.z
    const fraction = (station: number) => Math.max(0, Math.min(1, axisReversed ? 1 - station / t.length : station / t.length))
    const fr = new Set<number>([0, 0.5, 1])
    const uprightLoads = a.uprightLoads?.[t.id] ?? []
    const conn = connectedStations(t.id)
    for (const station of [...conn, ...uprightLoads.map((load) => load.s)]) fr.add(fraction(station))
    for (const gy of t.guys ?? []) fr.add(gy.atM !== undefined ? Math.max(0.05, Math.min(1, gy.atM / t.length)) : 1)
    const fs = [...fr].sort((x, y) => x - y)
    const ids = fs.map((f) => nodeAt(lerp(base, top, f)))
    for (let i = 0; i < ids.length - 1; i++) addElem(ids[i], ids[i + 1], t.id, t.typeId)
    stations.set(t.id, new Map(conn.map((s) => [s, ids[fs.indexOf(fraction(s))]])))
    for (const load of uprightLoads) loadsQ.push({ n: ids[fs.indexOf(fraction(load.s))], f: load.kg * g })
    const nb = ids[0], nt = ids[ids.length - 1]
    if (t.basePlate?.weightKg) loadsG.push({ n: nb, f: t.basePlate.weightKg * g })
    // memberNodes keeps [base, …, top]; the top is always the last
    memberNodes.set(t.id, ids)
    const s = trussSection(t.typeId)
    const selfN = (s.tt.weightPerM + (t.extraKg ?? 0)) * t.length * g
    for (let i = 0; i < ids.length - 1; i++) { const h = (fs[i + 1] - fs[i]) * selfN / 2; loadsG.push({ n: ids[i], f: h }, { n: ids[i + 1], f: h }) }
    for (let i = 0; i < ids.length - 1; i++) windAreas.push({ n: i === 0 ? ids[1] : ids[i], axis: trussAxis(t), area: (fs[i + 1] - fs[i]) * t.length * s.tt.depth * 0.3, cf: 1.6 })
    for (const [gi, gy] of (t.guys ?? []).entries()) {
      const f = gy.atM !== undefined ? Math.max(0.05, Math.min(1, gy.atM / t.length)) : 1
      const at = ids[fs.indexOf(f)]
      const P = nodes[at].p, Lg = D(P, gy.anchor) || 1
      const EA = 200e9 * Math.PI * 0.004 * 0.004 * 0.5 // 8 mm wire rope, about half its circle is steel
      cables.push({ n: at, id: `${t.id}:guy${gi}`, upright: t.id, name: gy.label || `${t.name} guy ${gi + 1}`, anchor: gy.anchor, dir: { x: (gy.anchor.x - P.x) / Lg, y: (gy.anchor.y - P.y) / Lg, z: (gy.anchor.z - P.z) / Lg }, k: EA / Lg, wllKg: gy.wllKg })
    }
    void nt
    if (base.z < 0.5) {
      const rotation = t.basePlate?.reference?.trim() && t.basePlate.rotationalKNmRad != null
        ? Math.max(0, t.basePlate.rotationalKNmRad) * 1000 : K_BASE_ROT
      baseNode.set(t.id, nb)
      springs.push({ n: nb, k: [RIGID, RIGID, RIGID, rotation, rotation, rotation ? 1e6 : 0], id: t.id })
    }
  }
  // horizontal spans: nodes at every load, support and every metre
  for (const t of beams) {
    const [e0, e1] = trussEnds3(t)
    const r = a.trusses[t.id]
    const st = new Set<number>([0, t.length, ...connectedStations(t.id).map((s) => Math.min(t.length, s))])
    for (let s = 1; s < t.length; s += 1) st.add(Math.round(s * 1000) / 1000)
    for (const l of r?.loads ?? []) st.add(Math.max(0, Math.min(t.length, Math.round(l.s * 1000) / 1000)))
    for (const sp of r?.supports ?? []) st.add(Math.max(0, Math.min(t.length, Math.round(sp.s * 1000) / 1000)))
    const ss = [...st].sort((x, y) => x - y).filter((s, i, arr) => i === 0 || s - arr[i - 1] > 0.01)
    const ids = ss.map((s) => nodeAt(lerp(e0, e1, s / t.length), .008))
    for (let i = 0; i < ids.length - 1; i++) addElem(ids[i], ids[i + 1], t.id, t.typeId)
    memberNodes.set(t.id, ids)
    const sec = trussSection(t.typeId)
    const w = (sec.tt.weightPerM + (t.extraKg ?? 0)) * g
    for (let i = 0; i < ss.length - 1; i++) { const half = (ss[i + 1] - ss[i]) * w / 2; loadsG.push({ n: ids[i], f: half }, { n: ids[i + 1], f: half }) }
    const nearest = (s: number) => ids[ss.reduce((bi, v, i) => (Math.abs(v - s) < Math.abs(ss[bi] - s) ? i : bi), 0)]
    stations.set(t.id, new Map(connectedStations(t.id).map((s) => [s, nearest(s)])))
    for (const l of r?.loads ?? []) (cornerIds.has(l.id) ? loadsG : loadsQ).push({ n: nearest(l.s), f: l.kg * g })
    for (let i = 0; i < ss.length - 1; i++) windAreas.push({ n: ids[i], axis: trussAxis(t), area: (ss[i + 1] - ss[i]) * sec.tt.depth * 0.3, cf: 1.6 })
    for (const sp of r?.supports ?? []) {
      const n = nearest(sp.s)
      const h = hoists.get(sp.id)
      if (h && h.suspension !== 'ground' && h.typeId !== 'tower-gs') {
        if (!hoistNode.has(h.id)) { hoistNode.set(h.id, n); springs.push({ n, k: [K_PENDULUM, K_PENDULUM, K_CHAIN, 1e2, 1e2, 1e2], id: h.id }) }
      } else if (towerIds.has(sp.id)) {
        const tn = memberNodes.get(sp.id), top = tn?.[tn.length - 1]
        if (top !== undefined && top !== n) addElem(top, n, 'link', undefined, true)
      } else if (h) { // a ground support marker: treat as a pinned prop to the floor
        if (!hoistNode.has(h.id)) { hoistNode.set(h.id, n); springs.push({ n, k: [K_PENDULUM, K_PENDULUM, RIGID, 1e2, 1e2, 1e2], id: h.id }) }
      }
    }
  }
  // The curved-member model uses a closed polygon along the ring centreline.
  for (const ring of trusses.filter((t) => t.piece === 'ring')) {
    const data = a.ringLoads![ring.id]
    const length = chordLength(ring)
    const count = Math.min(180, Math.max(24, Math.ceil(length / .35)))
    const station = (s: number) => Math.round((s % length) * 1000) / 1000
    const samples = new Set(Array.from({ length: count }, (_, i) => station(i * length / count)))
    for (const point of [...data.loads, ...data.supports]) samples.add(station(point.s))
    const ss = [...samples].sort((x, y) => x - y)
    const ids = ss.map((s) => nodeAt(ringCentreline(ring, s), .003))
    memberNodes.set(ring.id, [...ids, ids[0]])
    const stiffness = findTruss(ring.typeId)
    const weight = (stiffness.weightPerM + (ring.extraKg ?? 0)) * g
    for (let i = 0; i < ids.length; i++) {
      const j = (i + 1) % ids.length
      const ds = j ? ss[j] - ss[i] : length - ss[i]
      addElem(ids[i], ids[j], ring.id, ring.typeId)
      loadsG.push({ n: ids[i], f: ds * weight / 2 }, { n: ids[j], f: ds * weight / 2 })
      const v = new Vector3().subVectors(nodes[ids[j]].p, nodes[ids[i]].p).normalize()
      windAreas.push({ n: ids[i], axis: v, area: ds * stiffness.depth * .3, cf: 1.6 })
    }
    for (const load of data.loads) loadsQ.push({ n: ids[ss.indexOf(station(load.s))], f: load.kg * g })
    for (const support of data.supports) if (!hoistNode.has(support.id)) {
      const n = ids[ss.indexOf(station(support.s))]
      const h = hoists.get(support.id)
      if (!h) continue
      hoistNode.set(h.id, n)
      springs.push({ n, k: [K_PENDULUM, K_PENDULUM, h.suspension === 'ground' ? RIGID : K_CHAIN, 1e2, 1e2, 1e2], id: h.id })
    }
  }
  for (const { joint, b, rating } of connections) {
    const na = stations.get(joint.a.trussId)?.get(roundStation(joint.a.station))
    const nb = stations.get(b.trussId)?.get(roundStation(b.station))
    const check = inspectCoupler(p, joint)
    if (na === undefined || nb === undefined || na === nb || !check.a || !check.b || !check.first || !check.second) continue
    const ra = check.a.clone().sub(nodes[na].p), rb = check.b.clone().sub(nodes[nb].p)
    const direction = [0, 0, 1, ra.y, -ra.x, 0, 0, 0, -1, -rb.y, rb.x, 0]
    const { L, R } = frameAxes(nodes[na].p, nodes[nb].p)
    elems.push({ a: na, b: nb, obj: joint.id, L, R, EA: 0, EIy: 0, EIz: 0, GJ: 0, rigid: true,
      transfer: { direction, k: rating.stiffnessKNm * 1000, limit: rating.limitKg, name: check.first.name + ' ↔ ' + check.second.name } })
  }
  // Insert explicit corner links. A close crossing with no corner or recorded clamp supplies no connection.
  const spans = [...beams, ...towers]
  const ended = new Set<string>()
  for (const c of cubes) {
    const C = lerp(...trussEnds3(c), 0.5)
    const depth = findTruss(c.typeId).depth
    const flanges = c.triCorner && [c.triCorner.a, c.triCorner.b].filter((face) => face.length === 3).map((face) => {
      const centre = face.reduce<Vector3>((sum, point) => sum.add(point), new Vector3()).multiplyScalar(1 / 3)
      return centre.applyEuler(new Euler(c.rot.x * Math.PI / 180, c.rot.y * Math.PI / 180, c.rot.z * Math.PI / 180)).add(c.pos)
    })
    const members = spans.flatMap((span) => {
      const ids = memberNodes.get(span.id)!
      const match = [ids[0], ids.at(-1)!].find((end) => flanges?.length
        ? flanges.some((flange) => D(flange, nodes[end].p) < .03)
        : D(nodes[end].p, C) < depth * .78)
      return match === undefined ? [] : [{ span, match }]
    })
    if (!members.length) continue
    const centre = nodeAt(C, .004)
    for (const { match } of members) if (match !== centre) addElem(match, centre, c.id, undefined, true)
    for (const first of members) for (const second of members) if (first !== second)
      ended.add([first.span.id, second.span.id].sort().join(':'))
    const hoist = hoists.get(a.attached[c.id])
    if (hoist && !hoistNode.has(hoist.id) && hoist.suspension !== 'ground') {
      hoistNode.set(hoist.id, centre)
      springs.push({ n: centre, k: [K_PENDULUM, K_PENDULUM, K_CHAIN, 1e2, 1e2, 1e2], id: hoist.id })
    }
    // A member-attached corner is already in that span's load list.
    if (!Object.values(a.trusses).some((span) => span.loads.some((load) => load.id === c.id)))
      loadsG.push({ n: centre, f: (c.cornerWeightKg ?? (depth * findTruss(c.typeId).weightPerM * 4 + 1)) * g })
  }
  // Retain tight inline end connections where rounding prevents a shared frame node.
  for (const [i, t] of spans.entries()) {
    const ids = memberNodes.get(t.id)!
    for (const other of spans.slice(i + 1)) {
      const key = [t.id, other.id].sort().join(':')
      if (ended.has(key) || declaredPairs.has(key)) continue
      const u = trussAxis(t), v = trussAxis(other)
      if (Math.abs(u.x * v.x + u.y * v.y + u.z * v.z) < .995) continue
      const otherIds = memberNodes.get(other.id)!
      for (const end of [ids[0], ids.at(-1)!]) for (const second of [otherIds[0], otherIds.at(-1)!]) {
        if (end !== second && D(nodes[end].p, nodes[second].p) < .025) addElem(end, second, 'inline', undefined, true)
      }
    }
  }
  // screens hung on spans catch the wind: lumped on the nodes of the span they hang from
  for (const o of p.objects) {
    if (o.kind !== 'box' || o.role !== 'screen') continue
    const host = a.attached[o.id]
    const ids = host ? memberNodes.get(host) : undefined
    if (!ids) continue
    const b = o as BoxObj
    const n = { x: -Math.sin(b.rot.z * Math.PI / 180), y: Math.cos(b.rot.z * Math.PI / 180), z: 0 }
    const near = ids.filter((i) => Math.abs((nodes[i].p.x - b.pos.x) * Math.cos(b.rot.z * Math.PI / 180) + (nodes[i].p.y - b.pos.y) * Math.sin(b.rot.z * Math.PI / 180)) <= b.size.x / 2 + 0.3)
    const share = near.length ? near : ids
    for (const i of share) windAreas.push({ n: i, normal: n, area: (b.size.x * b.size.z) / share.length, cf: 1.3 })
  }
  // a roof canopy over a grid: its weight, and wind uplift and drag, shared over the truss nodes under it
  for (const o of p.objects) {
    if (o.kind !== 'box' || !(o as BoxObj).canopy) continue
    const b = o as BoxObj
    const c = Math.cos(b.rot.z * Math.PI / 180), sn = Math.sin(b.rot.z * Math.PI / 180)
    const under = nodes.map((nd, i) => ({ nd, i })).filter(({ nd }) => {
      const dx = nd.p.x - b.pos.x, dy = nd.p.y - b.pos.y
      const lx = dx * c + dy * sn, ly = -dx * sn + dy * c
      return Math.abs(lx) <= b.size.x / 2 + 0.05 && Math.abs(ly) <= b.size.y / 2 + 0.05 && nd.p.z < b.pos.z + 0.1 && nd.p.z > b.pos.z - 2.5
    })
    // only nodes on spans (not mid-upright) carry the skin
    const onTop = under.filter(({ nd }) => nd.p.z > b.pos.z - 1.2)
    if (!onTop.length) continue
    const area = b.size.x * b.size.y / onTop.length
    for (const { i } of onTop) { loadsG.push({ n: i, f: (b.weightKg * g) / onTop.length }); canopyAreas.push({ n: i, area }) }
  }
  const nNodes = nodes.length
  const G = new Float64Array(nNodes * 6), Q = new Float64Array(nNodes * 6)
  for (const l of loadsG) G[l.n * 6 + 2] -= l.f
  for (const l of loadsQ) Q[l.n * 6 + 2] -= l.f
  return { nodes, elems, springs, G, Q, windAreas, canopyAreas, cables, memberNodes, hoistNode, baseNode }
}

/** Reverse Cuthill–McKee order of the nodes, to keep the stiffness profile narrow. */
function rcm(nNodes: number, elems: Elem[]) {
  const adj: number[][] = Array.from({ length: nNodes }, () => [])
  for (const e of elems) { adj[e.a].push(e.b); adj[e.b].push(e.a) }
  const order: number[] = [], seen = new Uint8Array(nNodes)
  const byDeg = [...Array(nNodes).keys()].sort((x, y) => adj[x].length - adj[y].length)
  for (const s of byDeg) {
    if (seen[s]) continue
    const q = [s]; seen[s] = 1
    while (q.length) {
      const v = q.shift()!
      order.push(v)
      for (const w of adj[v].filter((w) => !seen[w]).sort((x, y) => adj[x].length - adj[y].length)) { seen[w] = 1; q.push(w) }
    }
  }
  order.reverse()
  const perm = new Int32Array(nNodes)
  order.forEach((n, i) => { perm[n] = i })
  return perm
}

interface Solved { u: Float64Array; elemForces: { e: Elem; f: Float64Array }[]; springForce: Map<number, Float64Array>; cableT: Map<string, number> }
interface SolveOpts { removeSpring?: string; /** a motor trimmed high (+) or low (−) by this much, metres */ offset?: { id: string; dz: number }; /** several motors trimmed at once (a lift in progress), metres */ offsets?: Record<string, number> }

/** Solve with the guy wires tension-only: drop any that would push, bring back any that go taut, repeat. */
function solveCase(m: Model, F: Float64Array, opts: SolveOpts = {}): Solved | null {
  let active = new Set(m.cables.map((c) => c.id))
  let s: Solved | null = null
  for (let it = 0; it < 8; it++) {
    s = assembleAndSolve(m, F, opts, active)
    if (!s) return null
    const next = new Set<string>()
    for (const c of m.cables) {
      const ext = -(s.u[c.n * 6] * c.dir.x + s.u[c.n * 6 + 1] * c.dir.y + s.u[c.n * 6 + 2] * c.dir.z)
      if (ext > 0) next.add(c.id)
    }
    if (next.size === active.size && [...next].every((id) => active.has(id))) break
    active = next
  }
  return s
}

function assembleAndSolve(m: Model, F0: Float64Array, opts: SolveOpts, cables: Set<string>): Solved | null {
  const removeSpring = opts.removeSpring
  const F = Float64Array.from(F0)
  const nN = m.nodes.length, n = nN * 6
  const perm = rcm(nN, m.elems)
  const dof = (node: number, k: number) => perm[node] * 6 + k
  const first = new Int32Array(n)
  for (let j = 0; j < n; j++) first[j] = j - (j % 6) // own node block
  for (const e of m.elems) {
    const lo = Math.min(perm[e.a], perm[e.b]) * 6
    for (const nd of [e.a, e.b]) for (let k = 0; k < 6; k++) { const j = dof(nd, k); if (lo < first[j]) first[j] = lo }
  }
  const K = new Skyline(n, first)
  const kls = m.elems.map((e) => e.transfer ? undefined : globalK(e, localK(e)))
  m.elems.forEach((e, ei) => {
    const kg = kls[ei], map = [...Array(6).keys()].map((k) => dof(e.a, k)).concat([...Array(6).keys()].map((k) => dof(e.b, k)))
    for (let i = 0; i < 12; i++) for (let j = i; j < 12; j++) { const v = e.transfer ? e.transfer.k * e.transfer.direction[i] * e.transfer.direction[j] : kg![i * 12 + j]; if (v) K.add(map[i], map[j], i === j ? v : v) }
  })
  for (const s of m.springs) {
    if (s.id === removeSpring) continue
    for (let k = 0; k < 6; k++) K.add(dof(s.n, k), dof(s.n, k), s.k[k])
    if (opts.offset?.id === s.id) F[s.n * 6 + 2] += s.k[2] * opts.offset.dz
    if (opts.offsets?.[s.id]) F[s.n * 6 + 2] += s.k[2] * opts.offsets[s.id]
  }
  for (const c of m.cables) {
    if (!cables.has(c.id)) continue
    const d = [c.dir.x, c.dir.y, c.dir.z]
    for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) K.add(dof(c.n, i), dof(c.n, j), c.k * d[i] * d[j])
  }
  // a tiny stiffness everywhere stops free spins (a span on two motors can roll about its axis)
  for (let j = 0; j < n; j++) K.add(j, j, 1)
  if (!K.factor()) return null
  const b = new Float64Array(n)
  for (let nd = 0; nd < nN; nd++) for (let k = 0; k < 6; k++) b[dof(nd, k)] = F[nd * 6 + k]
  const x = K.solve(b)
  const u = new Float64Array(n)
  for (let nd = 0; nd < nN; nd++) for (let k = 0; k < 6; k++) u[nd * 6 + k] = x[dof(nd, k)]
  const elemForces = m.elems.map((e, ei) => {
    // local end forces f = K_local · T · u_e
    const ue = new Float64Array(12)
    for (let k = 0; k < 6; k++) { ue[k] = u[e.a * 6 + k]; ue[6 + k] = u[e.b * 6 + k] }
    const ul = new Float64Array(12)
    for (let J = 0; J < 4; J++) for (let r = 0; r < 3; r++) { let v = 0; for (let c = 0; c < 3; c++) v += e.R[r * 3 + c] * ue[J * 3 + c]; ul[J * 3 + r] = v }
    const f = new Float64Array(12)
    if (e.transfer) return { e, f }
    const kl = localK(e)
    for (let i = 0; i < 12; i++) { let v = 0; for (let j = 0; j < 12; j++) v += kl[i * 12 + j] * ul[j]; f[i] = v }
    void ei
    return { e, f }
  })
  const springForce = new Map<number, Float64Array>()
  for (const s of m.springs) {
    if (s.id === removeSpring) continue
    const f = new Float64Array(6)
    for (let k = 0; k < 6; k++) f[k] = -s.k[k] * u[s.n * 6 + k] // force from the support on the structure
    if (opts.offset?.id === s.id) f[2] += s.k[2] * opts.offset.dz
    if (opts.offsets?.[s.id]) f[2] += s.k[2] * opts.offsets[s.id]
    springForce.set(s.n, f)
  }
  const cableT = new Map<string, number>()
  for (const c of m.cables) cableT.set(c.id, cables.has(c.id) ? Math.max(0, -c.k * (u[c.n * 6] * c.dir.x + u[c.n * 6 + 1] * c.dir.y + u[c.n * 6 + 2] * c.dir.z)) : 0)
  return { u, elemForces, springForce, cableT }
}

function windVector(m: Model, dirFromDeg: number, q: number) {
  // wind blows from dirFrom (0° = from upstage, matching the weather panel) towards the opposite side
  const a = (dirFromDeg * Math.PI) / 180
  const w = { x: -Math.sin(a), y: -Math.cos(a), z: 0 }
  const F = new Float64Array(m.nodes.length * 6)
  for (const s of m.windAreas) {
    let proj = s.area
    if (s.axis) { const c = s.axis.x * w.x + s.axis.y * w.y + s.axis.z * w.z; proj *= Math.sqrt(Math.max(0, 1 - c * c)) }
    if (s.normal) proj *= Math.abs(s.normal.x * w.x + s.normal.y * w.y)
    const f = q * s.cf * proj
    F[s.n * 6] += f * w.x; F[s.n * 6 + 1] += f * w.y
  }
  // a canopy roof: suction lifts it (net pressure coefficient about −0.9 on plan for an open-sided roof) and friction drags it
  for (const c of m.canopyAreas) {
    F[c.n * 6 + 2] += 0.9 * q * c.area
    F[c.n * 6] += 0.04 * q * c.area * w.x; F[c.n * 6 + 1] += 0.04 * q * c.area * w.y
  }
  return F
}

const STABILITY_FOS = 1.5

export const DESIGN_CODES = {
  working: 'Working loads (truss tables)',
  'ansi-e121': 'ANSI E1.21 (allowable stress)',
  en13814: 'EN 13814 / EN 1990 (partial factors)'
} as const

/** The load cases for the chosen design code. W is the wind at the gust speed set in Outdoor event. */
function loadCases(p: Project, m: Model) {
  const code = p.settings.designCode ?? 'working'
  const cases: FrameCase[] = []
  const add = (c: FrameCase) => { if (!cases.some((x) => x.id === c.id)) cases.push(c) }
  if (code === 'en13814') add({ id: 'U1', name: '1.35 G + 1.5 Q', g: 1.35, q: 1.5, w: 0, ult: true })
  add({ id: 'GQ', name: code === 'ansi-e121' ? 'D + L' : 'Self weight + loads', g: 1, q: 1, w: 0, service: true })
  const wind = p.weather?.on ? Math.max(p.weather.windMs, p.weather.gustMs ?? 0) : 0
  const W: Record<string, Float64Array> = {}
  if (wind > 0) {
    const q = 0.613 * wind * wind
    for (const k of [0, 90, 180, 270]) {
      const dir = ((p.weather!.windFrom ?? 0) + k) % 360
      W[k] = windVector(m, dir, q)
      if (code === 'working') {
        add({ id: `GQW${k}`, name: `+ wind from ${dir}°`, wind: dir, g: 1, q: 1, w: 1, service: true })
        add({ id: `GW${k}`, name: `Self weight + wind from ${dir}°`, wind: dir, g: 1, q: 0, w: 1, service: true })
      } else if (code === 'ansi-e121') {
        add({ id: `DW${k}`, name: `D + W from ${dir}°`, wind: dir, g: 1, q: 0, w: 1, service: true })
        add({ id: `GQW${k}`, name: `D + 0.75 L + 0.75 W from ${dir}°`, wind: dir, g: 1, q: 0.75, w: 0.75, service: true })
        add({ id: `GW${k}`, name: `0.6 D + W from ${dir}° (uplift)`, wind: dir, g: 0.6, q: 0, w: 1, service: true })
      } else {
        add({ id: `GQW${k}`, name: `1.35 G + 1.05 Q + 1.5 W from ${dir}°`, wind: dir, g: 1.35, q: 1.05, w: 1.5, ult: true })
        add({ id: `GW${k}`, name: `1.0 G + 1.5 W from ${dir}° (uplift)`, wind: dir, g: 1, q: 0, w: 1.5, ult: true })
        add({ id: `SW${k}`, name: `G + Q + W from ${dir}° (service)`, wind: dir, g: 1, q: 1, w: 1, service: true })
      }
    }
  }
  const zero = new Float64Array(m.G.length)
  const vectors: Record<string, Float64Array> = {}
  for (const c of cases) {
    const Wv = c.wind !== undefined ? W[Object.keys(W).find((k) => ((p.weather!.windFrom ?? 0) + Number(k)) % 360 === c.wind)!] : zero
    vectors[c.id] = m.G.map((v, i) => c.g * v + c.q * m.Q[i] + c.w * (Wv?.[i] ?? 0))
  }
  return { cases, vectors }
}

/** Every connection and restraint in the model, stated explicitly. */
function frameLinks(p: Project, m: Model): FrameLink[] {
  const objs = new Map(p.objects.map((o) => [o.id, o])), out: FrameLink[] = []
  for (const id of new Set(m.elems.filter((e) => e.rigid && !e.transfer).map((e) => e.obj))) {
    const corner = objs.get(id)
    if (corner?.kind !== 'truss') continue
    const r = corner.structural, resolved = !!r?.reference.trim() && r.momentKNm > 0 && r.shearKN > 0
    out.push({ id, name: corner.name, kind: 'corner', model: 'Rigid joint', resolved, need: resolved ? undefined : 'corner strength and stiffness needed', at: lerp(...trussEnds3(corner), .5) })
  }
  // straight pieces butted end to end, or standing on an upright, with no part recorded between them
  const ends = [...m.memberNodes].flatMap(([id, ids]) => (objs.get(id) as TrussObj).piece ? [] : [ids[0], ids.at(-1)!].map((n) => ({ id, n })))
  const joined = new Map<string, [string, string, number]>()
  const join = (a: string, b: string, n: number) => { if (a !== b) joined.set([a, b].sort().join(':'), [a, b, n]) }
  for (const e of ends) for (const [id, ids] of m.memberNodes) if (ids.includes(e.n)) join(e.id, id, e.n)
  for (const e of m.elems) if (e.obj === 'link' || e.obj === 'inline')
    for (const [a, ids] of m.memberNodes) if (ids.includes(e.a)) for (const [b, other] of m.memberNodes) if (other.includes(e.b)) join(a, b, e.a)
  for (const [key, [a, b, n]] of joined) out.push({ id: a, name: objs.get(a)!.name + ' ↔ ' + objs.get(b)!.name, kind: 'inline', key, model: 'Rigid joint', at: m.nodes[n].p,
    ...(p.jointReferences?.[key]?.trim() ? { resolved: true } : { resolved: false, need: 'joined directly, no connection part or reference recorded' }) })
  for (const joint of p.trussCouplers ?? []) if (joint.b) {
    const check = inspectCoupler(p, joint), rating = structuralCoupler(p, joint)
    const need = !rating ? 'not in the model: coupler stiffness, limit and reference needed'
      : check.alongTube.length && !rating.alongTube ? 'load runs along the tube of ' + check.alongTube.join(' and ') + '. The published straight-pull rating does not cover slip' : undefined
    out.push({ id: joint.id, name: (check.first?.name ?? 'Missing truss') + ' ↔ ' + (check.second?.name ?? 'missing truss'), kind: 'coupler',
      model: rating ? 'Vertical force only, free to turn' : 'Not connected', resolved: !need, need, at: check.a && { x: check.a.x, y: check.a.y, z: check.a.z } })
  }
  for (const [id, n] of m.baseNode) {
    const plate = (objs.get(id) as TrussObj).basePlate, resolved = !!plate?.reference?.trim() && plate.rotationalKNmRad != null
    out.push({ id, name: objs.get(id)!.name + ' base', kind: 'base', model: resolved ? plate!.rotationalKNmRad ? 'Held sideways, ' + plate!.rotationalKNmRad + ' kN·m/rad against tipping' : 'Held sideways, free to tip' : 'Assumed held sideways and nearly fixed against tipping',
      resolved, need: resolved ? undefined : 'base restraint and stiffness reference needed', at: m.nodes[n].p })
  }
  for (const [id, n] of m.hoistNode) out.push({ id, name: objs.get(id)!.name, kind: 'hoist', model: (objs.get(id) as HoistObj).suspension === 'ground' ? 'Vertical prop' : 'Hangs vertically, free to swing', resolved: true, at: m.nodes[n].p })
  return out
}

export function solveFrame(p: Project, a: Analysis): FrameResult {
  const warnings: FrameResult['warnings'] = []
  const m = buildModel(p, a)
  const code = p.settings.designCode ?? 'working'
  const empty: FrameResult = { ok: false, cases: [], members: [], reactions: [], guys: [], links: [], balance: [], unresolved: [], code, shape: { members: [] }, nodes: m.nodes.length, warnings }
  if (!m.elems.some((e) => !e.rigid)) return { ...empty, error: 'No structural truss to analyse yet.' }
  if (!m.springs.length) return { ...empty, error: 'Nothing supports the rig: add motors or uprights that reach the floor.' }
  const { cases, vectors } = loadCases(p, m)
  const solved: Record<string, Solved> = {}
  for (const c of cases) {
    const s = solveCase(m, vectors[c.id])
    if (!s) return { ...empty, error: 'The rig is not stable as modelled (a piece is free to swing or slide). Check that every span reaches a motor, an upright or a joint.' }
    solved[c.id] = s
  }
  const transfers = m.elems.flatMap((element) => {
    const link = element.transfer
    if (!link) return []
    const byCase = Object.fromEntries(cases.map(({ id }) => {
      const u = solved[id].u
      const deformation = link.direction.reduce((sum, coefficient, i) =>
        sum + coefficient * u[(i < 6 ? element.a : element.b) * 6 + i % 6], 0)
      return [id, deformation * link.k / g]
    }))
    const peakKg = Math.max(...cases.filter((c) => c.service).map((c) => Math.abs(byCase[c.id])))
    if (peakKg > link.limit) warnings.push({ id: element.obj, level: 'error', text: `${link.name}: coupler vertical demand ${peakKg.toFixed(1)} kg exceeds ${link.limit} kg.` })
    return [{ id: element.obj, name: link.name, peakKg, limitKg: link.limit, byCase }]
  })
  if (transfers.length < (p.trussCouplers ?? []).filter((joint) => structuralCoupler(p, joint)).length)
    warnings.push({ level: 'error', text: 'One or more specified coupler transfers could not be represented as distinct member nodes.' })
  for (const corner of p.objects) if (corner.kind === 'truss' && isCube(corner) && m.elems.some((element) => element.obj === corner.id)) {
    const rating = corner.structural
    if (!rating?.reference.trim() || !(rating.momentKNm > 0) || !(rating.shearKN > 0)) {
      warnings.push({ id: corner.id, level: 'error', text: corner.name + ': reactions use a rigid corner assumption. The installed corner capacity and restraint need verification.' })
      continue
    }
    let peak = 0
    for (const c of cases.filter((item) => item.service)) for (const { e, f } of solved[c.id].elemForces) {
      if (e.obj !== corner.id) continue
      for (const offset of [0, 6]) peak = Math.max(peak,
        Math.hypot(f[offset + 4], f[offset + 5]) / (rating.momentKNm * 1000),
        Math.hypot(f[offset + 1], f[offset + 2]) / (rating.shearKN * 1000))
    }
    if (peak > 1) warnings.push({ id: corner.id, level: 'error', text: corner.name + ': calculated joint bending or shear exceeds the project limit.' })
  }
  const balance = cases.map(({ id }): FrameBalance => {
    const sum = [0, 1, 2].map((axis) => vectors[id].reduce((total, load, i) => i % 6 === axis ? total + load : total, 0) / g)
    const held = [0, 1, 2].map((axis) => [...solved[id].springForce.values()].reduce((total, force) => total + force[axis], 0) / g +
      m.cables.reduce((total, cable) => total + (solved[id].cableT.get(cable.id) ?? 0) * [cable.dir.x, cable.dir.y, cable.dir.z][axis], 0) / g)
    const residualKg = Math.hypot(...sum.map((v, i) => v + held[i]))
    return { caseId: id, appliedKg: { x: sum[0], y: sum[1], z: sum[2] }, supportKg: { x: held[0], y: held[1], z: held[2] }, residualKg, ok: residualKg <= Math.max(1, Math.hypot(...sum) * .015) }
  })
  const expected = -vectors.GQ.reduce((sum, load, i) => i % 6 === 2 ? sum + load : sum, 0)
  const supported = [...solved.GQ.springForce.values()].reduce((sum, force) => sum + force[2], 0) +
    m.cables.reduce((sum, cable) => sum + (solved.GQ.cableT.get(cable.id) ?? 0) * cable.dir.z, 0)
  if (Math.abs(supported - expected) > Math.max(10, expected * .015))
    warnings.push({ level: 'error', text: 'Vertical reactions do not balance applied loads. Check for disconnected or unsupported members.' })
  // members
  const members: FrameMember[] = []
  const objs = new Map(p.objects.map((o) => [o.id, o]))
  for (const [id, nodeIds] of m.memberNodes) {
    const t = objs.get(id) as TrussObj
    const sec = trussSection(t.typeId, t.structural)
    const upright = isVertical(t)
    let best: FrameMember | undefined
    for (const c of cases) {
      let M = 0, V = 0, N = 0, Ncomp = 0
      for (const { e, f } of solved[c.id].elemForces) {
        if (e.obj !== id) continue
        for (const o of [0, 6]) {
          M = Math.max(M, Math.hypot(f[o + 4], f[o + 5]))
          V = Math.max(V, Math.hypot(f[o + 1], f[o + 2]))
        }
        const ax = -f[0] // + tension
        if (Math.abs(ax) > Math.abs(N)) N = ax
        Ncomp = Math.min(Ncomp, ax)
      }
      // the truss tables are working loads; a factored case is compared with 1.5 × them (the tables' own margin)
      const rf = c.ult ? 1.5 : 1
      const rated = t.structural?.reference.trim() ? t.structural : undefined
      const allowM = (rated?.momentKNm ?? sec.tt.allowMoment) * 1000 * rf
      const allowV = (rated?.shearKN ?? sec.tt.allowShear) * 1000 * rf
      let util = allowM > 0 && allowV > 0 ? Math.max(M / allowM, V / allowV) : NaN
      let allowAxial: number | undefined
      if (Number.isFinite(util) && (upright || Ncomp < -1000)) {
        // column buckling of the whole truss: a free-standing upright is a cantilever (K ≈ 2.1)
        const L = upright ? t.length : (t.length)
        // guyed at the head it is held sideways there (K ≈ 1); in a roof frame the heads sway together (K ≈ 2)
        const guyedTop = (t.guys ?? []).some((gy) => gy.atM === undefined || gy.atM >= t.length * 0.9)
        const K = !upright ? 1 : guyedTop ? 1 : 2.1
        const Pcr = (Math.PI ** 2) * Math.min(sec.EIstrong, sec.EIweak) / (K * L) ** 2
        allowAxial = Math.min(sec.axialAllowN, Pcr / 2.5) * rf
        util = Math.max(util, -Ncomp / allowAxial + M / allowM)
      }
      if (!best || (Number.isFinite(util) ? util > best.util : M + V > best.momentKNm * 1000 + best.shearKN * 1000)) best = { id, name: t.name, role: upright ? 'upright' : 'span', util, caseId: c.id, momentKNm: M / 1000, shearKN: V / 1000, axialKN: N / 1000,
        allowMomentKNm: allowM / (1000 * rf), allowShearKN: allowV / (1000 * rf), allowAxialKN: allowAxial && allowAxial / 1000, deflectionMm: 0, deflectionLimitMm: 0, notes: [], basis: rated && rated.momentKNm > 0 && rated.shearKN > 0 ? 'project' : Number.isFinite(util) ? 'indicative' : 'none' }
    }
    const chart = a.trusses[id]?.chart
    if (best && best.basis !== 'project' && chart?.usable) {
      const push = Math.max(...solved.GQ.elemForces.filter(({ e }) => e.obj === id).map(({ f }) => Math.abs(f[0])))
      if (push < 100) Object.assign(best, { basis: 'chart', util: chart.util, caseId: 'GQ', allowAxialKN: undefined })
      else best.notes.push('carries ' + (push / 1000).toFixed(1) + ' kN along its length, which the load table does not cover')
    }
    // deflection under G+Q: sag of the span relative to the straight line through its ends' supports
    const u = solved.GQ.u
    const dz = nodeIds.map((n) => u[n * 6 + 2])
    let sag = 0
    if (t.piece === 'ring') {
      sag = Math.max(...dz) - Math.min(...dz)
      best!.deflectionLimitMm = ((t.ringDiameter ?? 4) / p.settings.deflectionLimit) * 1000
      best!.notes.push('curved member approximated by straight elements; review ring joints and torsion')
    } else if (!upright) {
      const r = a.trusses[id]
      const sup = (r?.supports ?? []).map((s) => s.s).sort((x, y) => x - y)
      const spanL = Math.max(0.5, ...sup.slice(1).map((s, i) => s - sup[i]), sup.length < 2 ? t.length : 0)
      if (sup.length >= 2) {
        const z0 = dz[0], z1 = dz[dz.length - 1]
        dz.forEach((v, i) => { const lin = z0 + (z1 - z0) * (i / Math.max(1, dz.length - 1)); sag = Math.max(sag, Math.abs(v - lin)) })
        best!.deflectionLimitMm = (spanL / (p.settings.deflectionLimit || 200)) * 1000
      } else {
        // a cantilever (held at one end by a joint or a single point): tip drop relative to the held end, limit 2L/n
        const held = Math.abs(dz[0]) <= Math.abs(dz[dz.length - 1]) ? dz[0] : dz[dz.length - 1]
        sag = Math.max(...dz.map((v) => Math.abs(v - held)))
        best!.deflectionLimitMm = ((2 * t.length) / (p.settings.deflectionLimit || 200)) * 1000
      }
    } else {
      const top = nodeIds[nodeIds.length - 1]
      sag = Math.hypot(u[top * 6], u[top * 6 + 1])
      best!.deflectionLimitMm = (t.length / 100) * 1000 // head sway limit h/100
    }
    best!.deflectionMm = Math.round(sag * 10000) / 10
    if (best!.deflectionMm > best!.deflectionLimitMm) best!.notes.push(`deflects ${best!.deflectionMm.toFixed(0)} mm (limit ${best!.deflectionLimitMm.toFixed(0)} mm)`)
    members.push(best!)
  }
  // reactions
  const reactions: FrameReaction[] = []
  for (const [hid, n] of m.hoistNode) {
    const h = objs.get(hid) as HoistObj
    const byCase: FrameReaction['byCase'] = {}
    let worst = 0, uplift = false
    for (const c of cases) {
      const f = solved[c.id].springForce.get(n)
      if (!f) continue
      byCase[c.id] = { fz: f[2] / g, fx: f[0] / g, fy: f[1] / g }
      // a motor's rating is a working load: only service cases count against it
      if (c.service) worst = Math.max(worst, f[2] / g)
      if (f[2] < -50) uplift = true
    }
    const cap = h.typeId === 'tower-gs' ? undefined : findHoist(h.typeId).capacityKg
    reactions.push({ id: hid, name: h.name, kind: 'hoist', byCase, capacityKg: cap, worstKg: Math.round(worst), uplift })
    if (uplift) warnings.push({ id: hid, level: 'error', text: `${h.name}: chain goes slack (uplift) in a wind case. Add weight or a down-guy, or lower the rig in that wind.` })
    if (cap && worst * (h.dynamicFactor || p.settings.defaultDynamicFactor) > cap) warnings.push({ id: hid, level: 'error', text: `${h.name}: ${Math.round(worst)} kg × dynamic factor exceeds its ${cap} kg rating in the frame solution.` })
  }
  for (const [tid, n] of m.baseNode) {
    const t = objs.get(tid) as TrussObj
    const byCase: FrameReaction['byCase'] = {}
    let worst = 0, uplift = false
    for (const c of cases) {
      const f = solved[c.id].springForce.get(n)
      if (!f) continue
      byCase[c.id] = { fz: f[2] / g, fx: f[0] / g, fy: f[1] / g, m: Math.hypot(f[3], f[4]) / g }
      worst = Math.max(worst, f[2] / g)
      if (f[2] < 0) uplift = true
    }
    reactions.push({ id: tid, name: t.name, kind: 'base', byCase, worstKg: Math.round(worst), uplift })
    if (!t.basePlate?.reference?.trim()) warnings.push({ id: tid, level: 'warn', text: t.name + ': base reactions use assumed restraint. Confirm the plate, anchors or ballast, and bearing surface.' })
    if (uplift) warnings.push({ id: tid, level: 'error', text: `${t.name}: base lifts in a wind case. Ballast the base for at least the uplift shown.` })
  }
  const guys: FrameGuy[] = m.cables.map((c) => {
    const byCase: Record<string, number> = {}
    let worst = 0, worstAny = 0
    const slack: string[] = []
    for (const cs of cases) {
      const T = (solved[cs.id].cableT.get(c.id) ?? 0) / g
      byCase[cs.id] = T
      if (cs.service) worst = Math.max(worst, T)
      worstAny = Math.max(worstAny, T)
      if (T < 1) slack.push(cs.id)
    }
    // the anchor must hold the uplift part of the pull by weight, and the sideways part by friction (μ ≈ 0.5 on tarmac, less on grass)
    const vert = worstAny * Math.max(0, c.dir.z === 0 ? 0 : -c.dir.z), horiz = worstAny * Math.hypot(c.dir.x, c.dir.y)
    const anchorKg = Math.round(STABILITY_FOS * Math.max(vert + horiz / 0.5, 0))
    return { id: c.id, upright: c.upright, name: c.name, byCase, worstKg: Math.round(worst), wllKg: c.wllKg, slack, anchor: c.anchor, anchorKg }
  })
  for (const gy of guys) {
    if (gy.worstKg > gy.wllKg) warnings.push({ id: gy.upright, level: 'error', text: `${gy.name}: ${gy.worstKg} kg tension, over its ${gy.wllKg} kg WLL.` })
  }
  for (const mb of members) {
    if (!Number.isFinite(mb.util)) warnings.push({ id: mb.id, level: 'error', text: mb.name + ' has modelled reactions but no verified member capacity.' })
    if (mb.util > 1) warnings.push({ id: mb.id, level: 'error', text: `${mb.name}: ${(mb.util * 100).toFixed(0)} % in the 3D frame (${cases.find((c) => c.id === mb.caseId)?.name}).` })
    for (const note of mb.notes) warnings.push({ id: mb.id, level: 'warn', text: `${mb.name}: ${note}.` })
  }
  const shape = { members: [...m.memberNodes].map(([id, ids]) => ({ id, points: ids.map((n) => ({ p: m.nodes[n].p, d: { x: solved.GQ.u[n * 6], y: solved.GQ.u[n * 6 + 1], z: solved.GQ.u[n * 6 + 2] } })) })) }
  const links = frameLinks(p, m)
  const unresolved: FrameResult['unresolved'] = [
    ...members.flatMap((mb) => mb.basis === 'none' ? [{ id: mb.id, text: mb.name + ': no strength rating' }] : mb.basis === 'indicative' ? [{ id: mb.id, text: mb.name + ': indicative rating only, not from the manufacturer' }] : []),
    ...links.flatMap((link) => link.resolved ? [] : [{ id: link.kind === 'coupler' ? p.trussCouplers?.find((c) => c.id === link.id)?.a.trussId : link.id, text: link.name + ': ' + link.need }]),
    ...balance.flatMap((b) => b.ok ? [] : [{ text: cases.find((c) => c.id === b.caseId)!.name + ': loads and reactions differ by ' + b.residualKg.toFixed(0) + ' kg' }])
  ]
  return { links, balance, unresolved, ok: !warnings.some((w) => w.level === 'error'), cases, members: members.sort((x, y) => y.util - x.util), reactions, transfers, guys, code, shape, nodes: m.nodes.length, warnings }
}

/** Working bending limit in kN·m: project data first, then the indicative figure, undefined when there is neither. */
const momentLimit = (t: TrussObj) => (t.structural?.reference.trim() ? t.structural.momentKNm : findTruss(t.typeId).allowMoment) || undefined

export interface MotorFailure { /** at least one truss has no bending limit to compare with */ unrated?: boolean; hoistId: string; name: string; worstHoist?: { name: string; kg: number; capacityKg?: number; over: boolean }; worstMember?: { name: string; util: number }; collapses: boolean }

/**
 * Take each motor away in turn (a chain or motor failure, or one left slack at trim) and solve again under
 * self weight + loads: does the load find another path, and does anything then go over its rating?
 */
export function motorFailure(p: Project, a: Analysis, limit = 40): MotorFailure[] {
  const m = buildModel(p, a)
  const F = m.G.map((v, i) => v + m.Q[i])
  const objs = new Map(p.objects.map((o) => [o.id, o]))
  const out: MotorFailure[] = []
  for (const [hid] of [...m.hoistNode].slice(0, limit)) {
    const h = objs.get(hid) as HoistObj
    const s = solveCase(m, F, { removeSpring: hid })
    if (!s) { out.push({ hoistId: hid, name: h.name, collapses: true }); continue }
    // without its motor the span may hang only on the tiny stabilising stiffness: a huge sag means no load path
    const n = m.hoistNode.get(hid)!
    if (Math.abs(s.u[n * 6 + 2]) > 0.5) { out.push({ hoistId: hid, name: h.name, collapses: true }); continue }
    let worstHoist: MotorFailure['worstHoist']
    for (const [oid, on] of m.hoistNode) {
      if (oid === hid) continue
      const f = s.springForce.get(on); if (!f) continue
      const o = objs.get(oid) as HoistObj
      const cap = o.typeId === 'tower-gs' ? undefined : findHoist(o.typeId).capacityKg
      const kg = f[2] / g
      if (!worstHoist || kg / (cap ?? 1e9) > worstHoist.kg / (worstHoist.capacityKg ?? 1e9)) worstHoist = { name: o.name, kg: Math.round(kg), capacityKg: cap, over: !!cap && kg > cap }
    }
    let worstMember: MotorFailure['worstMember'], unrated = false
    for (const [id] of m.memberNodes) {
      const t = objs.get(id) as TrussObj, allow = momentLimit(t)
      if (!allow) { unrated = true; continue }
      let M = 0
      for (const { e, f } of s.elemForces) if (e.obj === id) for (const o of [0, 6]) M = Math.max(M, Math.hypot(f[o + 4], f[o + 5]))
      const util = M / (allow * 1000)
      if (!worstMember || util > worstMember.util) worstMember = { name: t.name, util }
    }
    out.push({ hoistId: hid, name: h.name, worstHoist, worstMember, unrated, collapses: false })
  }
  return out
}

export interface OutOfLevel { unrated?: boolean; hoistId: string; name: string; baseKg: number; raisedKg: number; worstHoist?: { name: string; kg: number; capacityKg?: number; over: boolean }; worstMember?: { name: string; util: number } }

/**
 * Hoists never stop exactly level. Take each motor in turn trimmed high by the tolerance (it then picks up
 * load from its neighbours; one trimmed low does the reverse) and solve under self weight + loads.
 */
export function outOfLevel(p: Project, a: Analysis, tolM = p.settings.levelToleranceM ?? 0.05, limit = 40): OutOfLevel[] {
  const m = buildModel(p, a)
  const F = m.G.map((v, i) => v + m.Q[i])
  const objs = new Map(p.objects.map((o) => [o.id, o]))
  const base = solveCase(m, F)
  if (!base) return []
  const out: OutOfLevel[] = []
  const flown = [...m.hoistNode].filter(([id]) => m.springs.find((s) => s.id === id)?.k[2] !== RIGID)
  for (const [hid, n] of flown.slice(0, limit)) {
    const h = objs.get(hid) as HoistObj
    const s = solveCase(m, F, { offset: { id: hid, dz: tolM } })
    if (!s) continue
    let worstHoist: OutOfLevel['worstHoist']
    for (const [oid, on] of m.hoistNode) {
      const f = s.springForce.get(on); if (!f) continue
      const o = objs.get(oid) as HoistObj
      const cap = o.typeId === 'tower-gs' ? undefined : findHoist(o.typeId).capacityKg
      const kg = f[2] / g
      if (!worstHoist || kg / (cap ?? 1e9) > worstHoist.kg / (worstHoist.capacityKg ?? 1e9)) worstHoist = { name: o.name, kg: Math.round(kg), capacityKg: cap, over: !!cap && kg * (o.dynamicFactor || p.settings.defaultDynamicFactor) > cap }
    }
    let worstMember: OutOfLevel['worstMember'], unrated = false
    for (const [id] of m.memberNodes) {
      const t = objs.get(id) as TrussObj, allow = momentLimit(t)
      if (!allow) { unrated = true; continue }
      let M = 0
      for (const { e, f } of s.elemForces) if (e.obj === id) for (const o of [0, 6]) M = Math.max(M, Math.hypot(f[o + 4], f[o + 5]))
      const util = M / (allow * 1000)
      if (!worstMember || util > worstMember.util) worstMember = { name: t.name, util }
    }
    out.push({ hoistId: hid, name: h.name, baseKg: Math.round((base.springForce.get(n)?.[2] ?? 0) / g), raisedKg: Math.round((s.springForce.get(n)?.[2] ?? 0) / g), worstHoist, worstMember, unrated })
  }
  return out
}

export interface LiftSample { hoistKg: Record<string, number>; worstHoist?: { id: string; name: string; kg: number; capacityKg?: number; util: number }; worstMember?: { id: string; name: string; util: number }; slack: string[] }
/** The frame under the working loads with motors trimmed out of level by `offsets` (metres, + = higher), as
 * during a lift when motors run at different speeds or start at different times. */
export function liftSample(p: Project, a: Analysis, offsets: Record<string, number>): LiftSample | null {
  const m = buildModel(p, a)
  const F = m.G.map((v, i) => v + m.Q[i])
  const s = solveCase(m, F, { offsets })
  if (!s) return null
  const objs = new Map(p.objects.map((o) => [o.id, o]))
  const out: LiftSample = { hoistKg: {}, slack: [] }
  for (const [oid, on] of m.hoistNode) {
    const f = s.springForce.get(on); if (!f) continue
    const o = objs.get(oid) as HoistObj
    const cap = o.typeId === 'tower-gs' ? undefined : findHoist(o.typeId).capacityKg
    const kg = f[2] / g
    out.hoistKg[oid] = kg
    if (kg < 1 && o.typeId !== 'tower-gs') out.slack.push(o.name)
    const util = cap ? (kg * (o.dynamicFactor || p.settings.defaultDynamicFactor)) / cap : 0
    if (!out.worstHoist || util > out.worstHoist.util) out.worstHoist = { id: oid, name: o.name, kg, capacityKg: cap, util }
  }
  for (const [id] of m.memberNodes) {
    const t = objs.get(id) as TrussObj, allow = momentLimit(t)
    if (!allow) continue
    let M = 0
    for (const { e, f } of s.elemForces) if (e.obj === id) for (const o of [0, 6]) M = Math.max(M, Math.hypot(f[o + 4], f[o + 5]))
    const util = M / (allow * 1000)
    if (!out.worstMember || util > out.worstMember.util) out.worstMember = { id, name: t.name, util }
  }
  return out
}
