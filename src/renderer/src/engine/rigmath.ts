// Rigging mathematics. All lengths in metres internally, displayed to the millimetre.
// Forces in kgf (kg) unless stated. g = 9.80665.
import type { HitchStyle, SlingMaterial, Vec3 } from '../lib/types'

export const G = 9.80665

export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z)
export const dist = (a: Vec3, b: Vec3) => len(sub(a, b))
export const deg = (r: number) => (r * 180) / Math.PI
export const rad = (d: number) => (d * Math.PI) / 180
export const mm = (m: number) => Math.round(m * 1000)
export const fmtMM = (m: number) => `${mm(m).toLocaleString('en-GB')} mm`
export const fmtKg = (kg: number) => `${kg.toFixed(1)} kg`

export interface BridleLegResult {
  length: number // m, anchor to apex (pin to pin)
  angleFromVertical: number // deg
  angleFromHorizontal: number // deg
  tensionKg: number
  horizontalKg: number // horizontal component applied to anchor
  verticalKg: number
}

export interface BridleResult {
  legs: BridleLegResult[]
  includedAngle: number // deg between legs (2-leg)
  ok: boolean
  warnings: string[]
}

/**
 * Static solution of an N-leg bridle meeting at an apex carrying a vertical load.
 * 2 legs: exact (load must lie in the plane of the legs; out-of-plane offset is reported).
 * 3+ legs: least-norm solution (statically indeterminate – assumes equal-stiffness legs).
 */
export function solveBridle(anchors: Vec3[], apex: Vec3, loadKg: number): BridleResult {
  const warnings: string[] = []
  const units = anchors.map((a) => {
    const d = sub(a, apex)
    const L = len(d)
    return { L, u: { x: d.x / L, y: d.y / L, z: d.z / L } }
  })
  if (units.some((u) => u.u.z <= 0)) warnings.push('A leg anchor is at or below the apex – leg cannot carry load.')
  let tensions: number[] = []
  if (anchors.length === 1) {
    tensions = [loadKg / Math.max(units[0].u.z, 1e-9)]
  } else if (anchors.length === 2) {
    // Solve in least squares over x,y,z (3 eq, 2 unknowns): A t = [0,0,W]
    const A = [
      [units[0].u.x, units[1].u.x],
      [units[0].u.y, units[1].u.y],
      [units[0].u.z, units[1].u.z]
    ]
    tensions = leastSquares(A, [0, 0, loadKg])
    const res = A.map((r, i) => r[0] * tensions[0] + r[1] * tensions[1] - [0, 0, loadKg][i])
    const resid = Math.hypot(res[0], res[1])
    if (resid > loadKg * 0.01)
      warnings.push(`Apex not in the plane of the legs – the load will swing (${resid.toFixed(1)} kg unbalanced horizontal).`)
  } else {
    const A = [units.map((u) => u.u.x), units.map((u) => u.u.y), units.map((u) => u.u.z)]
    tensions = leastNorm(A, [0, 0, loadKg])
    warnings.push('3+ leg bridle is statically indeterminate – tensions assume equal leg stiffness.')
  }
  const legs = units.map((u, i) => {
    const t = tensions[i]
    const vert = u.u.z
    return {
      length: u.L,
      angleFromVertical: deg(Math.acos(Math.min(1, Math.max(-1, vert)))),
      angleFromHorizontal: deg(Math.asin(Math.min(1, Math.max(-1, vert)))),
      tensionKg: t,
      horizontalKg: t * Math.hypot(u.u.x, u.u.y),
      verticalKg: t * vert
    }
  })
  let included = 0
  if (units.length >= 2) {
    const a = units[0].u
    const b = units[1].u
    included = deg(Math.acos(Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z))))
  }
  if (included > 120) warnings.push(`Included angle ${included.toFixed(1)}° exceeds 120° – leg tension exceeds the load.`)
  else if (included > 90) warnings.push(`Included angle ${included.toFixed(1)}° above 90° – check leg and anchor WLL carefully.`)
  if (tensions.some((t) => t < 0)) warnings.push('A leg would be in compression – geometry is not possible.')
  return { legs, includedAngle: included, ok: !tensions.some((t) => t < 0) && !units.some((u) => u.u.z <= 0), warnings }
}

/** Apex position for a 2-leg bridle given anchor points and leg lengths (the apex hangs in the vertical plane through the anchors). */
export function apexFromLegs(a: Vec3, b: Vec3, la: number, lb: number): Vec3 | null {
  const horiz = Math.hypot(b.x - a.x, b.y - a.y)
  if (horiz < 1e-9) return null
  // 2D: a at (0, a.z), b at (horiz, b.z); find point p (s, z) below with |pa| = la, |pb| = lb
  const ax = 0, az = a.z, bx = horiz, bz = b.z
  const dx = bx - ax, dz = bz - az
  const d = Math.hypot(dx, dz)
  if (d > la + lb || d < Math.abs(la - lb)) return null
  const t = (la * la - lb * lb + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, la * la - t * t))
  const px = ax + (t * dx) / d
  const pz = az + (t * dz) / d
  // two candidates – choose the lower one
  const c1 = { s: px + (h * dz) / d, z: pz - (h * dx) / d }
  const c2 = { s: px - (h * dz) / d, z: pz + (h * dx) / d }
  const c = c1.z < c2.z ? c1 : c2
  const ux = (b.x - a.x) / horiz
  const uy = (b.y - a.y) / horiz
  return { x: a.x + ux * c.s, y: a.y + uy * c.s, z: c.z }
}

/** Leg lengths needed to put the apex at the given point. */
export function legsForApex(anchors: Vec3[], apex: Vec3): number[] {
  return anchors.map((a) => dist(a, apex))
}

// ---------------- sling hitch / mode factors ----------------
// Mode factors after EN 1492-1/-2 (textile), EN 13414-1 (wire rope), EN 818-4 (chain G80).
// Multiply the single-leg straight WLL by the factor to get the assembly WLL.
export function modeFactor(style: HitchStyle, material: SlingMaterial, angleFromVerticalDeg = 0): { factor: number; note: string } {
  const b = angleFromVerticalDeg
  const textile = material === 'roundsling'
  const choke = material === 'chain80' ? 0.8 : textile ? 0.8 : 0.8
  switch (style) {
    case 'straight':
      return { factor: 1, note: 'Straight / vertical lift' }
    case 'choke':
      return { factor: choke, note: 'Choke hitch (natural choke angle ≥120°)' }
    case 'choke-wrap':
      return { factor: choke, note: 'Wrapped choke around chord – keep wrap on chord nodes; protect from sharp edges' }
    case 'basket':
      if (b <= 7) return { factor: 2, note: 'Basket, parallel legs' }
      if (b <= 45) return { factor: 1.4, note: 'Basket, 7°–45° from vertical' }
      if (b <= 60) return { factor: 1.0, note: 'Basket, 45°–60° from vertical' }
      return { factor: 0, note: 'Basket over 60° from vertical – not permitted' }
    case 'basket-wrap':
      if (b <= 7) return { factor: 2, note: 'Basket with wrap, parallel legs (truss chord)' }
      if (b <= 45) return { factor: 1.4, note: 'Basket with wrap, ≤45°' }
      if (b <= 60) return { factor: 1.0, note: 'Basket with wrap, 45°–60°' }
      return { factor: 0, note: 'Over 60° – not permitted' }
    case 'bridle2':
      if (b <= 45) return { factor: 1.4, note: '2-leg bridle ≤45° from vertical' }
      if (b <= 60) return { factor: 1.0, note: '2-leg bridle 45°–60°' }
      return { factor: 0, note: 'Over 60° – not permitted' }
    case 'bridle3':
    case 'bridle4':
      if (b <= 45) return { factor: 2.1, note: `${style === 'bridle3' ? '3' : '4'}-leg bridle ≤45° (only 3 legs assumed loaded)` }
      if (b <= 60) return { factor: 1.5, note: `${style === 'bridle3' ? '3' : '4'}-leg bridle 45°–60°` }
      return { factor: 0, note: 'Over 60° – not permitted' }
  }
}

/** Exact leg tension multiplier for symmetric multi-leg at angle β from vertical: 1/(n·cosβ). */
export function legTensionFactor(legs: number, angleFromVerticalDeg: number) {
  return 1 / (legs * Math.cos(rad(angleFromVerticalDeg)))
}

export const SLING_MATERIALS: Record<SlingMaterial, string> = {
  roundsling: 'Round sling (polyester, EN 1492-2)',
  wirerope: 'Steel wire rope (EN 13414-1)',
  gac: 'GAC / steel flex (wire rope)',
  chain80: 'Chain grade 80 (EN 818-4)'
}

export const HITCHES: Record<HitchStyle, string> = {
  straight: 'Straight (vertical)',
  choke: 'Choke',
  'choke-wrap': 'Choke with wrap (truss chord)',
  basket: 'Basket',
  'basket-wrap': 'Basket with wrap (truss chord)',
  bridle2: '2-leg bridle',
  bridle3: '3-leg bridle',
  bridle4: '4-leg bridle'
}

// ---------------- steel make-up for a bridle leg ----------------
export interface MakeUp {
  parts: { label: string; length: number }[]
  total: number
  deckChain: number // remaining adjustment in deck chain / shortener
}

/**
 * Pick standard steel lengths (largest first) so the remainder can be taken up by deck chain.
 * `hardware` is the fixed length of shackles/hardware pin-to-pin added to the leg (m).
 */
export function steelMakeUp(target: number, stock = [20, 10, 5, 3, 2.5, 2, 1, 0.5], hardware = 0.1, maxDeckChain = 1.0): MakeUp {
  let remain = target - hardware
  const parts: { label: string; length: number }[] = []
  const sorted = [...stock].sort((a, b) => b - a)
  for (const s of sorted) {
    while (remain - s >= 0) {
      parts.push({ label: `${s} m steel`, length: s })
      remain -= s
    }
  }
  remain = Math.round(remain * 1000) / 1000
  if (remain > maxDeckChain && sorted.length) {
    // fall back: use one more smallest piece and accept negative (over-length) – flagged by caller
  }
  parts.push({ label: 'Shackles / hardware', length: hardware })
  return { parts, total: target - remain, deckChain: remain }
}

// ---------------- small dense linear algebra ----------------
export function solveLinear(Ain: number[][], bin: number[]): number[] | null {
  const n = bin.length
  const A = Ain.map((r) => [...r])
  const b = [...bin]
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-12) return null
    ;[A[c], A[p]] = [A[p], A[c]]
    ;[b[c], b[p]] = [b[p], b[c]]
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c]
      if (f === 0) continue
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]
      b[r] -= f * b[c]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]
    x[r] = s / A[r][r]
  }
  return x
}

function transpose(A: number[][]) {
  return A[0].map((_, j) => A.map((r) => r[j]))
}
function matmul(A: number[][], B: number[][]) {
  return A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)))
}
export function leastSquares(A: number[][], b: number[]): number[] {
  const At = transpose(A)
  const AtA = matmul(At, A)
  const Atb = At.map((r) => r.reduce((s, v, k) => s + v * b[k], 0))
  return solveLinear(AtA, Atb) ?? new Array(A[0].length).fill(NaN)
}
export function leastNorm(A: number[][], b: number[]): number[] {
  const At = transpose(A)
  const AAt = matmul(A, At)
  const y = solveLinear(AAt, b) ?? new Array(b.length).fill(NaN)
  return At.map((r) => r.reduce((s, v, k) => s + v * y[k], 0))
}
