// Photometrics: IES LM-63 files, candela lookup, and illuminance (lux) from the rig at any point.
// Without an IES file a fixture gets a smooth beam built from its beam angle and an estimated output.
// Illuminance here is direct light only: no shadows from scenery and no bounce light.
import * as THREE from 'three'
import type { FixtureObj, FixtureType, Project, Vec3 } from '../lib/types'
import type { CueLook } from './showTimeline'

export interface IesData {
  /** vertical angles, degrees from straight down (nadir) */
  v: number[]
  /** horizontal angles, degrees */
  h: number[]
  /** candela[h][v] */
  cd: number[][]
  lumens: number
  watts?: number
  peak: number
  /** angle where intensity falls to half of peak (beam) and a tenth (field), degrees full angle */
  beam: number
  field: number
}

export function parseIes(text: string): IesData {
  const lines = text.replace(/\r/g, '').split('\n')
  const tiltAt = lines.findIndex((l) => /^\s*TILT\s*=/i.test(l))
  if (tiltAt < 0) throw new Error('This is not an IES photometric file (no TILT line).')
  let rest = lines.slice(tiltAt + 1)
  if (!/TILT\s*=\s*NONE/i.test(lines[tiltAt])) {
    // TILT=INCLUDE: lamp-to-luminaire geometry, angle count, angles and factors precede the data
    const nums = rest.join(' ').trim().split(/[\s,]+/).map(Number)
    const n = nums[1]
    const skip = 2 + n * 2
    rest = [nums.slice(skip).join(' ')]
  }
  const nums = rest.join(' ').trim().split(/[\s,]+/).filter(Boolean).map(Number)
  if (nums.length < 13 || nums.some((n) => !Number.isFinite(n))) throw new Error('The IES file has missing or invalid numbers.')
  let i = 0
  const lamps = nums[i++], lumensPerLamp = nums[i++], mult = nums[i++], nV = nums[i++], nH = nums[i++]
  i += 5 // photometric type, units, width, length, height
  i += 2 // ballast factor, future use
  const watts = nums[i++]
  if (nV < 1 || nH < 1 || nums.length < i + nV + nH + nV * nH) throw new Error('The IES file is shorter than its angle counts say.')
  const v = nums.slice(i, i += nV)
  const h = nums.slice(i, i += nH)
  const cd: number[][] = []
  for (let k = 0; k < nH; k++) cd.push(nums.slice(i, i += nV).map((x) => x * mult))
  // absolute photometry (LED files) gives -1 lumens: integrate the distribution instead
  const lumens = lumensPerLamp > 0 ? lumensPerLamp * Math.max(1, lamps) : integrateLumens(v, cd)
  const data: IesData = { v, h, cd, lumens, watts: watts > 0 ? watts : undefined, peak: 0, beam: 0, field: 0 }
  data.peak = Math.max(...cd.flat())
  data.beam = spreadAt(data, 0.5) * 2
  data.field = spreadAt(data, 0.1) * 2
  return data
}

function integrateLumens(v: number[], cd: number[][]) {
  // average over horizontal planes, then lumens = Σ I(θ)·2π·(cosθa − cosθb)
  let total = 0
  for (let k = 0; k < v.length - 1; k++) {
    const a = v[k] * Math.PI / 180, b = v[k + 1] * Math.PI / 180
    let mean = 0
    for (const row of cd) mean += (row[k] + row[k + 1]) / 2
    mean /= cd.length
    total += mean * 2 * Math.PI * (Math.cos(a) - Math.cos(b))
  }
  return total
}

function spreadAt(d: IesData, frac: number) {
  const row = d.cd[0], peak = Math.max(...row)
  for (let k = 1; k < d.v.length; k++) if (row[k] < peak * frac) {
    const a = row[k - 1], b = row[k], t = (a - peak * frac) / Math.max(1e-9, a - b)
    return d.v[k - 1] + (d.v[k] - d.v[k - 1]) * t
  }
  return d.v[d.v.length - 1]
}

const interp = (xs: number[], x: number): [number, number, number] => {
  if (x <= xs[0]) return [0, 0, 0]
  const n = xs.length - 1
  if (x >= xs[n]) return [n, n, 0]
  let k = 0
  while (k < n && xs[k + 1] < x) k++
  return [k, k + 1, (x - xs[k]) / Math.max(1e-9, xs[k + 1] - xs[k])]
}

/** Candela at an angle off the beam axis (theta, degrees) and around it (phi, degrees). */
export function iesCandela(d: IesData, theta: number, phi = 0): number {
  const [v0, v1, tv] = interp(d.v, theta)
  if (d.h.length === 1) { const r = d.cd[0]; return r[v0] + (r[v1] - r[v0]) * tv }
  // fold the horizontal angle into the range the file covers (symmetry)
  const hMax = d.h[d.h.length - 1]
  let p = ((phi % 360) + 360) % 360
  if (hMax <= 90) { p = p % 180; if (p > 90) p = 180 - p }
  else if (hMax <= 180) { if (p > 180) p = 360 - p }
  const [h0, h1, th] = interp(d.h, p)
  const at = (h: number) => d.cd[h][v0] + (d.cd[h][v1] - d.cd[h][v0]) * tv
  return at(h0) + (at(h1) - at(h0)) * th
}

/** Estimated output in lumens for a fixture without photometric data. */
export function estimatedLumens(ft?: FixtureType) {
  if (ft?.lumens) return ft.lumens
  const w = ft?.powerW ?? 300
  const efficacy = ft?.cls === 'moving' ? 28 : ft?.cls === 'strobe' || ft?.cls === 'blinder' ? 35 : 40
  return Math.round(w * efficacy)
}

const D2R = Math.PI / 180
const iesCache = new Map<string, IesData | null>()
export function iesOf(ft?: FixtureType): IesData | undefined {
  if (!ft?.ies) return
  let d = iesCache.get(ft.id + ':' + ft.ies.length)
  if (d === undefined) { try { d = parseIes(ft.ies) } catch { d = null } iesCache.set(ft.id + ':' + ft.ies.length, d) }
  return d ?? undefined
}

/** Candela of a fixture at theta degrees off its axis, for its current zoom. */
export function fixtureCandela(ft: FixtureType | undefined, zoom: number, theta: number): number {
  const ies = iesOf(ft)
  const nominal = ies?.beam || ft?.beamAngle || 25
  const k = zoom > 0 ? nominal / zoom : 1
  if (ies) {
    // zooming squeezes the distribution; peak rises so the lumens stay the same
    return iesCandela(ies, theta * k) * k * k
  }
  // smooth beam: half intensity at half the beam angle, lumens conserved
  const half = Math.max(0.5, zoom / 2) * D2R
  const s = half / Math.sqrt(Math.LN2)
  const peak = estimatedLumens(ft) * 0.7 / (Math.PI * s * s) // 70 % of the output inside the beam
  return peak * Math.exp(-(((theta * D2R) / s) ** 2))
}

/** Beam axis of a fixture in the stage frame. */
export function beamAxis(f: FixtureObj, pan: number, tilt: number): THREE.Vector3 {
  const s = Math.sin(tilt * D2R)
  const d = new THREE.Vector3(-Math.sin(pan * D2R) * s, Math.cos(pan * D2R) * s, -Math.cos(tilt * D2R))
  return d.applyEuler(new THREE.Euler(f.rot.x * D2R, f.rot.y * D2R, f.rot.z * D2R, 'XYZ')).normalize()
}

export interface LightSource { pos: THREE.Vector3; axis: THREE.Vector3; zoom: number; dimmer: number; ft?: FixtureType; colour: string }

/** Every fixture as a light source: show looks win, then live aim (focus points), then the fixture's own values. */
export function lightSources(p: Project, looks?: Map<string, CueLook> | null, aim?: (f: FixtureObj) => { pan: number; tilt: number } | undefined): LightSource[] {
  const out: LightSource[] = []
  for (const o of p.objects) {
    if (o.kind !== 'fixture') continue
    const look = looks?.get(o.id)
    const a = look ? undefined : aim?.(o)
    const dimmer = look?.intensity ?? o.intensity
    if (dimmer <= 0) continue
    out.push({ pos: new THREE.Vector3(o.pos.x, o.pos.y, o.pos.z), axis: beamAxis(o, look?.pan ?? a?.pan ?? o.pan, look?.tilt ?? a?.tilt ?? o.tilt), zoom: look?.zoom ?? o.zoom, dimmer, ft: p.fixtureTypes[o.typeId], colour: look?.color ?? o.beamColor })
  }
  return out
}

const tmp = new THREE.Vector3()
/** Illuminance (lux) on a surface at a point with the given normal. */
export function illuminance(sources: LightSource[], point: Vec3, normal: Vec3 = { x: 0, y: 0, z: 1 }): number {
  let e = 0
  for (const s of sources) {
    tmp.set(point.x - s.pos.x, point.y - s.pos.y, point.z - s.pos.z)
    const d2 = tmp.lengthSq()
    if (d2 < 1e-4) continue
    tmp.divideScalar(Math.sqrt(d2))
    const cosIn = -(tmp.x * normal.x + tmp.y * normal.y + tmp.z * normal.z)
    if (cosIn <= 0) continue
    const theta = Math.acos(Math.max(-1, Math.min(1, tmp.dot(s.axis)))) / D2R
    if (theta > 90) continue
    e += fixtureCandela(s.ft, s.zoom, theta) * s.dimmer * cosIn / d2
  }
  return e
}

/** Lux on a grid over a rectangle (stage frame, at height z). Row-major from minY to maxY. */
export function luxGrid(sources: LightSource[], min: { x: number; y: number }, max: { x: number; y: number }, z: number, step: number, normal?: Vec3) {
  const nx = Math.max(2, Math.min(400, Math.round((max.x - min.x) / step) + 1)), ny = Math.max(2, Math.min(400, Math.round((max.y - min.y) / step) + 1))
  const values = new Float32Array(nx * ny)
  let peak = 0, sum = 0
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = illuminance(sources, { x: min.x + (max.x - min.x) * i / (nx - 1), y: min.y + (max.y - min.y) * j / (ny - 1), z }, normal)
    values[j * nx + i] = v; peak = Math.max(peak, v); sum += v
  }
  return { nx, ny, values, peak, mean: sum / values.length }
}

/** False-colour scale for lux, log steps: blue (dark) → green → yellow → red → white (very bright). */
export const LUX_STOPS: [number, string][] = [[0, '#0b0d3a'], [50, '#1d3fbf'], [150, '#1fa3a8'], [300, '#3fbf4a'], [600, '#d6d23a'], [1200, '#e8822a'], [2500, '#e02b2b'], [5000, '#ffffff']]
export function luxColour(lux: number, out = new THREE.Color()) {
  for (let i = 1; i < LUX_STOPS.length; i++) if (lux <= LUX_STOPS[i][0]) {
    const [a, ca] = LUX_STOPS[i - 1], [b, cb] = LUX_STOPS[i]
    return out.set(ca).lerp(tmpC.set(cb), (lux - a) / (b - a))
  }
  return out.set(LUX_STOPS[LUX_STOPS.length - 1][1])
}
const tmpC = new THREE.Color()
