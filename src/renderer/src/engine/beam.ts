// 1-D Euler–Bernoulli beam FEM for truss spans on point supports (hoists / towers).
// Handles any number of supports, cantilevers, point loads and UDL. SI units inside (m, N).
import { G, solveLinear } from './rigmath'

export interface BeamInput {
  length: number // m
  EI: number // N·m²
  udlKgPerM: number // self weight + allowances
  supports: { s: number; id: string }[]
  loads: { s: number; kg: number; id: string; label?: string }[]
}

export interface BeamResult {
  ok: boolean
  error?: string
  reactions: { id: string; s: number; kg: number }[]
  maxMomentKNm: number
  maxMomentAt: number
  maxShearKN: number
  maxDeflection: number // m (absolute)
  maxDeflectionAt: number
  maxSpan: number
  maxCantilever: number
  diagram: { s: number; M: number; V: number; v: number }[] // kNm, kN, m
  totalKg: number
}

export function aluminiumEI(chordD: number, chordT: number, spacing: number, chords: number, E = 70e9): number {
  const r0 = chordD / 2
  const ri = r0 - chordT
  const A = Math.PI * (r0 * r0 - ri * ri)
  const Ic = (Math.PI / 4) * (r0 ** 4 - ri ** 4)
  // chords at ±spacing/2 from neutral axis (box: 4 chords, 2 each side; tri: 1 top 2 bottom; ladder: 2)
  let I = 0
  if (chords === 4) I = 4 * (Ic + A * (spacing / 2) ** 2)
  else if (chords === 3) {
    const h = (spacing * Math.sqrt(3)) / 2
    I = 3 * Ic + A * ((2 * h) / 3) ** 2 + 2 * A * (h / 3) ** 2
  } else I = 2 * (Ic + A * (spacing / 2) ** 2)
  return E * I
}

export function solveBeam(inp: BeamInput): BeamResult {
  const L = inp.length
  const empty: BeamResult = {
    ok: false,
    reactions: [],
    maxMomentKNm: 0,
    maxMomentAt: 0,
    maxShearKN: 0,
    maxDeflection: 0,
    maxDeflectionAt: 0,
    maxSpan: 0,
    maxCantilever: 0,
    diagram: [],
    totalKg: inp.udlKgPerM * L + inp.loads.reduce((s, l) => s + l.kg, 0)
  }
  const sup = [...inp.supports].filter((s) => s.s >= -1e-6 && s.s <= L + 1e-6).sort((a, b) => a.s - b.s)
  if (sup.length < 2) {
    return { ...empty, error: sup.length === 0 ? 'No supports – truss is not hung.' : 'Only one support – truss is unstable (needs 2 or more).' }
  }
  // nodes
  const pts = new Set<number>([0, L])
  sup.forEach((s) => pts.add(clamp(s.s, 0, L)))
  inp.loads.forEach((l) => pts.add(clamp(l.s, 0, L)))
  const steps = Math.max(8, Math.ceil(L / 0.1))
  for (let i = 1; i < steps; i++) pts.add((L * i) / steps)
  const xs = [...pts].map((x) => Math.round(x * 1e6) / 1e6).sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1] > 1e-6)
  const n = xs.length
  const dof = 2 * n
  const K = Array.from({ length: dof }, () => new Array(dof).fill(0))
  const F = new Array(dof).fill(0)
  const w = inp.udlKgPerM * G // N/m downward
  const EI = inp.EI
  const feq: number[][] = []
  for (let e = 0; e < n - 1; e++) {
    const le = xs[e + 1] - xs[e]
    const k = (EI / le ** 3) * 1
    const ke = [
      [12, 6 * le, -12, 6 * le],
      [6 * le, 4 * le * le, -6 * le, 2 * le * le],
      [-12, -6 * le, 12, -6 * le],
      [6 * le, 2 * le * le, -6 * le, 4 * le * le]
    ].map((r) => r.map((v) => v * k))
    const idx = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3]
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) K[idx[i]][idx[j]] += ke[i][j]
    // equivalent nodal loads for UDL (downward = negative)
    const fe = [(-w * le) / 2, (-w * le * le) / 12, (-w * le) / 2, (w * le * le) / 12]
    feq.push(fe)
    for (let i = 0; i < 4; i++) F[idx[i]] += fe[i]
  }
  const nodeOf = (s: number) => {
    let best = 0
    for (let i = 1; i < n; i++) if (Math.abs(xs[i] - s) < Math.abs(xs[best] - s)) best = i
    return best
  }
  inp.loads.forEach((l) => (F[2 * nodeOf(clamp(l.s, 0, L))] += -l.kg * G))
  const fixed = new Set(sup.map((s) => 2 * nodeOf(s.s)))
  const free = [...Array(dof).keys()].filter((i) => !fixed.has(i))
  const Kff = free.map((i) => free.map((j) => K[i][j]))
  const Ff = free.map((i) => F[i])
  const uf = solveLinear(Kff, Ff)
  if (!uf) return { ...empty, error: 'Structure is a mechanism – check support positions.' }
  const u = new Array(dof).fill(0)
  free.forEach((i, k) => (u[i] = uf[k]))
  // reactions R = K u - F at fixed dofs
  const reactions = sup.map((s) => {
    const d = 2 * nodeOf(s.s)
    const r = K[d].reduce((acc, v, j) => acc + v * u[j], 0) - F[d]
    return { id: s.id, s: s.s, kg: r / G }
  })
  // merge duplicate supports at the same node (two hoists at same point share equally)
  const byNode = new Map<number, string[]>()
  sup.forEach((s) => {
    const nd = nodeOf(s.s)
    byNode.set(nd, [...(byNode.get(nd) ?? []), s.id])
  })
  const reacFixed = reactions.map((r) => {
    const share = byNode.get(nodeOf(r.s))!.length
    return { ...r, kg: r.kg / share }
  })
  // element end forces → M, V
  const diagram: BeamResult['diagram'] = []
  let maxM = 0, maxMAt = 0, maxV = 0, maxD = 0, maxDAt = 0
  for (let e = 0; e < n - 1; e++) {
    const le = xs[e + 1] - xs[e]
    const k = EI / le ** 3
    const ue = [u[2 * e], u[2 * e + 1], u[2 * e + 2], u[2 * e + 3]]
    const ke = [
      [12, 6 * le, -12, 6 * le],
      [6 * le, 4 * le * le, -6 * le, 2 * le * le]
    ]
    const f0 = ke[0].reduce((s, v, j) => s + v * k * ue[j], 0) - feq[e][0]
    const m0 = ke[1].reduce((s, v, j) => s + v * k * ue[j], 0) - feq[e][1]
    const V = f0 / 1000 // kN (shear at left end)
    const M = -m0 / 1000 // sagging positive
    diagram.push({ s: xs[e], M, V, v: u[2 * e] })
    if (Math.abs(M) > Math.abs(maxM)) (maxM = M), (maxMAt = xs[e])
    maxV = Math.max(maxV, Math.abs(V), Math.abs(V - (w * le) / 1000))
    if (Math.abs(u[2 * e]) > maxD) (maxD = Math.abs(u[2 * e])), (maxDAt = xs[e])
  }
  // last node
  {
    const e = n - 2
    const le = xs[e + 1] - xs[e]
    const k = EI / le ** 3
    const ue = [u[2 * e], u[2 * e + 1], u[2 * e + 2], u[2 * e + 3]]
    const row = [6 * le, 2 * le * le, -6 * le, 4 * le * le]
    const m1 = row.reduce((s, v, j) => s + v * k * ue[j], 0) - feq[e][3]
    diagram.push({ s: xs[n - 1], M: m1 / 1000, V: 0, v: u[2 * (n - 1)] })
    if (Math.abs(u[2 * (n - 1)]) > maxD) (maxD = Math.abs(u[2 * (n - 1)])), (maxDAt = xs[n - 1])
  }
  for (const d of diagram) if (Math.abs(d.M) > Math.abs(maxM)) (maxM = d.M), (maxMAt = d.s)
  let maxSpan = 0
  for (let i = 1; i < sup.length; i++) maxSpan = Math.max(maxSpan, sup[i].s - sup[i - 1].s)
  const maxCant = Math.max(sup[0].s, L - sup[sup.length - 1].s)
  return {
    ok: true,
    reactions: reacFixed,
    maxMomentKNm: Math.abs(maxM),
    maxMomentAt: maxMAt,
    maxShearKN: maxV,
    maxDeflection: maxD,
    maxDeflectionAt: maxDAt,
    maxSpan,
    maxCantilever: maxCant,
    diagram,
    totalKg: empty.totalKg
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v))
}

// ---------------- manufacturer-style span table checks ----------------
export type SpanLoadCase = 'UDL' | 'CPL' | 'TPL' | 'QPL' | 'FPL'
export const SPAN_CASES: Record<SpanLoadCase, string> = {
  UDL: 'Uniformly distributed load',
  CPL: 'Centre point load',
  TPL: 'Third point loads (2 points)',
  QPL: 'Quarter point loads (3 points)',
  FPL: 'Fifth point loads (4 points)'
}

export type SpanSupport = 'simple' | 'continuous2' | 'cantilever'
export const SPAN_SUPPORTS: Record<SpanSupport, string> = {
  simple: 'Single span – supported both ends',
  continuous2: 'Two equal spans – 3 supports',
  cantilever: 'Single span with cantilever at one end'
}

/** Max allowable total load (kg) for a load case on a span, governed by moment, shear and deflection. */
export function allowableForSpan(
  span: number,
  lc: SpanLoadCase,
  allowMomentKNm: number,
  allowShearKN: number,
  EI: number,
  selfKgPerM: number,
  deflLimitRatio = 200,
  support: SpanSupport = 'simple',
  cantilever = 0
): { totalKg: number; perPointKg: number; governing: string; defl: number } {
  // numeric: scale a unit load case with the FEM solver and find the governing multiplier
  const unit = buildCase(span, lc, 1, support, cantilever)
  const self = solveBeam({ ...unit, udlKgPerM: selfKgPerM, loads: [] })
  const one = solveBeam({ ...unit, udlKgPerM: (lc === 'UDL' ? unit.udl : 0) + 0, EI })
  const mSelf = self.maxMomentKNm
  const mUnit = one.maxMomentKNm
  const vUnit = one.maxShearKN
  const dUnit = one.maxDeflection
  const byM = mUnit > 0 ? Math.max(0, allowMomentKNm - mSelf) / mUnit : Infinity
  const byV = vUnit > 0 ? Math.max(0, allowShearKN - self.maxShearKN) / vUnit : Infinity
  const dLimit = span / deflLimitRatio
  const byD = dUnit > 0 ? Math.max(0, dLimit - self.maxDeflection) / dUnit : Infinity
  const k = Math.min(byM, byV, byD)
  const governing = k === byM ? 'bending moment' : k === byV ? 'shear' : `deflection (L/${deflLimitRatio})`
  const points = { UDL: 1, CPL: 1, TPL: 2, QPL: 3, FPL: 4 }[lc]
  const total = lc === 'UDL' ? k * span : k * points
  return { totalKg: total, perPointKg: lc === 'UDL' ? k : k, governing, defl: dLimit }

  function buildCase(L: number, c: SpanLoadCase, kg: number, sp: SpanSupport, cant: number) {
    const total = sp === 'continuous2' ? 2 * L : L + (sp === 'cantilever' ? cant : 0)
    const supports =
      sp === 'continuous2'
        ? [{ s: 0, id: 'A' }, { s: L, id: 'B' }, { s: 2 * L, id: 'C' }]
        : [{ s: 0, id: 'A' }, { s: L, id: 'B' }]
    const spans = sp === 'continuous2' ? [0, L] : [0]
    const loads: BeamInput['loads'] = []
    const fr = { UDL: [], CPL: [0.5], TPL: [1 / 3, 2 / 3], QPL: [0.25, 0.5, 0.75], FPL: [0.2, 0.4, 0.6, 0.8] }[c]
    for (const o of spans) fr.forEach((f, i) => loads.push({ s: o + f * L, kg, id: `P${o}-${i}` }))
    return { length: total, EI, udlKgPerM: 0, supports, loads, udl: c === 'UDL' ? kg : 0 }
  }
}
