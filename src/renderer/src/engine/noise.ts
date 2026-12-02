// Off-site noise prediction: octave-band levels from the PA at noise-sensitive receivers (houses,
// schools, hospitals), tied to the level the mix position runs at, in dB(A) and dB(C) against each
// receiver's limit. Propagation follows the shape of ISO 9613-2: spherical spreading, air absorption
// per octave, a ground term and any screening entered by hand. The prediction is downwind and planning
// grade: an acoustic consultant's survey and the licence conditions govern.
import type { Project, SpeakerArrayObj, SpeakerType, Vec3 } from '../lib/types'
import { findSpeaker } from '../library/builtin'
import { defaultAudio, elementsWorld } from './acoustics'
import { deg, rad } from './rigmath'

export const OCTAVES = [63, 125, 250, 500, 1000, 2000, 4000, 8000] as const
export type Octave = (typeof OCTAVES)[number]
/** A and C weighting per octave centre */
export const A_WEIGHT: Record<Octave, number> = { 63: -26.2, 125: -16.1, 250: -8.6, 500: -3.2, 1000: 0, 2000: 1.2, 4000: 1.0, 8000: -1.1 }
export const C_WEIGHT: Record<Octave, number> = { 63: -0.8, 125: -0.2, 250: 0, 500: 0, 1000: 0, 2000: -0.2, 4000: -0.8, 8000: -3.0 }
/** ISO 9613-1 air absorption, dB/km, at 10 °C and 70 % relative humidity */
export const AIR_DB_KM: Record<Octave, number> = { 63: 0.1, 125: 0.4, 250: 1.0, 500: 1.9, 1000: 3.7, 2000: 9.7, 4000: 32.8, 8000: 117 }

export type Ground = 'hard' | 'mixed' | 'soft'
export interface Receiver {
  id: string; name: string
  /** stage frame, m */
  x: number; y: number; z: number
  limitA: number
  limitC?: number
  /** extra screening from buildings, bunds or barriers in the way, dB */
  screenDb?: number
}
export interface NoiseSettings {
  receivers: Receiver[]
  /** where the show level is measured and controlled (stage frame) */
  foh: { x: number; y: number; z: number }
  /** the show's level at the mix position, LAeq and (optionally) LCeq */
  fohA: number
  fohC?: number
  ground: Ground
}
export const NOISE_DEFAULTS = (p: Project): NoiseSettings => {
  const au = p.settings.audio ?? defaultAudio()
  return { receivers: [], foh: { x: (au.audience.x0 + au.audience.x1) / 2, y: au.audience.y1 - (au.audience.y1 - au.audience.y0) * 0.6, z: 1.6 }, fohA: 100, ground: 'mixed' }
}
export const noiseSettings = (p: Project): NoiseSettings => ({ ...NOISE_DEFAULTS(p), ...(p.noise ?? {}) })

type Spectrum = Record<Octave, number>
const zero = (): Spectrum => ({ 63: 0, 125: 0, 250: 0, 500: 0, 1000: 0, 2000: 0, 4000: 0, 8000: 0 })
const db = (pw: number) => (pw > 0 ? 10 * Math.log10(pw) : -Infinity)
export const weighted = (s: Spectrum, w: Record<Octave, number>) => db(OCTAVES.reduce((a, f) => a + Math.pow(10, (s[f] + w[f]) / 10), 0))

interface Source { arrayId: string; name: string; pos: Vec3; fx: number; fy: number; elevation: number; h: number; v: number; sub: boolean; cardioid: boolean; spl: Spectrum; gain: number }

/** Octave levels at 1 m per element: the box's own data, else a generic estimate from its peak SPL. */
function bandsFor(t: SpeakerType, o: SpeakerArrayObj): Spectrum {
  const out = zero(), sub = t.kind === 'sub'
  const data = o.acousticBands ?? t.acousticBands
  for (const f of OCTAVES) {
    const b = data?.find((x) => x.hz === f)
    if (b) { out[f] = b.spl; continue }
    let L = (t.maxSpl ?? 130) - 6 - (sub ? 4 : 9)
    if (sub && f > 125) L -= 12 * Math.log2(f / 125)
    if (!sub && f < 125) L -= 12 * Math.log2(125 / f)
    if (!sub && f > 8000) L -= 6 * Math.log2(f / 8000)
    out[f] = L
  }
  return out
}

export function noiseSources(p: Project, user: SpeakerType[], yaw: Record<string, number> = {}): Source[] {
  const out: Source[] = []
  for (const o of p.objects) {
    if (o.kind !== 'speaker') continue
    const t = findSpeaker(o.typeId, user)
    if (t.kind === 'bumper') continue
    const spl = bandsFor(t, o)
    const turned = yaw[o.id] ? { ...o, rot: { ...o.rot, z: o.rot.z + yaw[o.id] } } : o
    for (const e of elementsWorld(turned, user)) {
      const hz = Math.hypot(e.dir.x, e.dir.y) || 1
      out.push({ arrayId: o.id, name: o.name, pos: e.pos, fx: e.dir.x / hz, fy: e.dir.y / hz, elevation: deg(Math.atan2(e.dir.z, hz)), h: t.hCov ?? 90, v: t.vCov ?? 10, sub: t.kind === 'sub', cardioid: o.subPattern === 'cardioid', spl, gain: o.gainDb ?? 0 })
    }
  }
  return out
}

/** ISO 9613-2 ground term, simplified: hard ground reflects (−3 dB), porous ground absorbs mid and high bands. */
function groundDb(g: Ground, f: Octave, d: number, hs: number, hr: number): number {
  if (g === 'hard') return -3
  const hm = (hs + hr) / 2
  const soft = f <= 125 ? -1.5 : Math.max(0, 4.8 - (2 * hm / d) * (17 + 300 / d))
  return g === 'soft' ? soft : (soft - 3) / 2
}

/** Spectrum at a point from the sources (unweighted octave levels, before calibration). */
export function spectrumAt(src: Source[], P: Vec3, ground: Ground, screenDb = 0, only?: string): Spectrum {
  const pw = zero()
  for (const s of src) {
    if (only && s.arrayId !== only) continue
    const dx = P.x - s.pos.x, dy = P.y - s.pos.y, dz = P.z - s.pos.z
    const r = Math.max(1, Math.hypot(dx, dy, dz)), rh = Math.max(1, Math.hypot(dx, dy))
    const along = dx * s.fx + dy * s.fy, side = -dx * s.fy + dy * s.fx
    for (const f of OCTAVES) {
      let att = 0
      if (s.sub) att = s.cardioid ? -20 * Math.log10(Math.max(0.1, 0.5 + 0.5 * along / rh)) : 0
      else {
        // pattern control narrows with frequency: low mids spill round the back of a cabinet
        const ctl = f <= 125 ? 0.25 : f <= 250 ? 0.5 : f <= 500 ? 0.8 : 1
        const hAng = Math.abs(deg(Math.atan2(side, Math.max(along, 1e-6))))
        const vAng = Math.abs(deg(Math.atan2(dz, rh)) - s.elevation)
        att = ctl * (Math.min(30, 6 * (hAng / (s.h / 2)) ** 2) + Math.min(30, 6 * (vAng / Math.max(s.v / 2, 2)) ** 2) + (along < 0 ? 15 : 0))
      }
      const L = s.spl[f] + s.gain - 20 * Math.log10(r) - (AIR_DB_KM[f] * r) / 1000 - (r > 50 ? groundDb(ground, f, r, s.pos.z, P.z) : 0) - att - screenDb
      pw[f] += Math.pow(10, L / 10)
    }
  }
  const out = zero()
  for (const f of OCTAVES) out[f] = db(pw[f])
  return out
}

export interface ReceiverResult {
  id: string; name: string; distanceM: number; bearing: number
  A: number; C: number; limitA: number; limitC?: number
  marginA: number; marginC?: number
  status: 'ok' | 'near' | 'over'
  spectrum: Spectrum
  /** loudest array at this receiver, with its share in dB(A) */
  dominant?: { id: string; name: string; A: number }
}
export interface Suggestion { text: string; gainDb: number; arrayId?: string; yaw?: number; audienceDb?: number }
export interface NoiseResult {
  receivers: ReceiverResult[]
  /** calibration: dB added to the model so the mix position reads the show level */
  offsetA: number; offsetC: number
  /** the highest mix-position level that meets every limit */
  fohMaxA?: number
  suggestions: Suggestion[]
  noSources: boolean
}

/** Bearing from the stage to a point, degrees from north, given which way the audience faces. */
export function bearingOf(x: number, y: number, audienceBearing = 180) {
  // clockwise angle from the audience direction (−Y); +X (stage left) is 90° anticlockwise of it
  return ((audienceBearing + deg(Math.atan2(-x, -y))) % 360 + 360) % 360
}
/** Stage-frame position of a point at a bearing (degrees from north) and distance from the stage. */
export function fromBearing(bearing: number, dist: number, audienceBearing = 180) {
  const t = rad(bearing - audienceBearing)
  return { x: -dist * Math.sin(t), y: -dist * Math.cos(t) }
}

function audiencePts(p: Project) {
  const au = p.settings.audio ?? defaultAudio()
  const cx = (au.audience.x0 + au.audience.x1) / 2, cy = (au.audience.y0 + au.audience.y1) / 2
  return [{ x: cx, y: cy, z: au.listenZ }, { x: au.audience.x0 * 0.7 + cx * 0.3, y: cy, z: au.listenZ }, { x: au.audience.x1 * 0.7 + cx * 0.3, y: cy, z: au.listenZ }]
}

export function predictNoise(p: Project, user: SpeakerType[] = [], settings?: NoiseSettings): NoiseResult {
  const s = settings ?? noiseSettings(p)
  const src = noiseSources(p, user)
  if (!src.length) return { receivers: [], offsetA: 0, offsetC: 0, suggestions: [], noSources: true }
  const atFoh = spectrumAt(src, s.foh, s.ground)
  const offsetA = s.fohA - weighted(atFoh, A_WEIGHT)
  const offsetC = s.fohC != null ? s.fohC - weighted(atFoh, C_WEIGHT) : offsetA
  const arrays = [...new Set(src.map((x) => x.arrayId))]
  const audienceBearing = p.weather?.audienceBearing ?? 180
  const receivers: ReceiverResult[] = s.receivers.map((r) => {
    const P = { x: r.x, y: r.y, z: r.z }
    const spec = spectrumAt(src, P, s.ground, r.screenDb ?? 0)
    const cal = zero()
    for (const f of OCTAVES) cal[f] = spec[f] + offsetA
    const A = weighted(spec, A_WEIGHT) + offsetA, C = weighted(spec, C_WEIGHT) + offsetC
    let dominant: ReceiverResult['dominant']
    for (const id of arrays) {
      const a = weighted(spectrumAt(src, P, s.ground, r.screenDb ?? 0, id), A_WEIGHT) + offsetA
      if (!dominant || a > dominant.A) dominant = { id, name: src.find((x) => x.arrayId === id)!.name, A: a }
    }
    const marginA = r.limitA - A, marginC = r.limitC != null ? r.limitC - C : undefined
    const worst = Math.min(marginA, marginC ?? Infinity)
    return { id: r.id, name: r.name, distanceM: Math.hypot(r.x, r.y), bearing: bearingOf(r.x, r.y, audienceBearing), A, C, limitA: r.limitA, limitC: r.limitC, marginA, marginC, status: worst < 0 ? 'over' : worst < 3 ? 'near' : 'ok', spectrum: cal, dominant }
  })

  const suggestions: Suggestion[] = []
  const worstMargin = Math.min(...receivers.map((r) => Math.min(r.marginA, r.marginC ?? Infinity)), Infinity)
  const fohMaxA = Number.isFinite(worstMargin) ? s.fohA + worstMargin : undefined
  const over = receivers.filter((r) => r.status !== 'ok')
  if (over.length) {
    // turn each array a little and see what the worst receiver gains against what the audience loses
    const aud = audiencePts(p)
    const audA = (yaw: Record<string, number>) => { const ss = noiseSources(p, user, yaw); return aud.map((q) => weighted(spectrumAt(ss, q, s.ground), A_WEIGHT)) }
    const base = audA({})
    const worstOf = (yaw: Record<string, number>) => {
      const ss = noiseSources(p, user, yaw)
      return Math.min(...s.receivers.map((r) => { const sp = spectrumAt(ss, { x: r.x, y: r.y, z: r.z }, s.ground, r.screenDb ?? 0); return Math.min(r.limitA - (weighted(sp, A_WEIGHT) + offsetA), r.limitC != null ? r.limitC - (weighted(sp, C_WEIGHT) + offsetC) : Infinity) }))
    }
    const mains = p.objects.filter((o): o is SpeakerArrayObj => o.kind === 'speaker' && findSpeaker(o.typeId, user).kind !== 'sub' && findSpeaker(o.typeId, user).kind !== 'bumper')
    for (const a of mains) {
      let best: Suggestion | undefined
      for (const yaw of [-20, -15, -10, -5, 5, 10, 15, 20]) {
        const y = { [a.id]: yaw }
        const gain = worstOf(y) - worstMargin
        const aDrop = Math.max(...audA(y).map((v, i) => base[i] - v))
        if (gain > 0.5 && aDrop < 1.5 && (!best || gain > best.gainDb)) best = { text: `Turn ${a.name} ${Math.abs(yaw)}° towards stage ${yaw > 0 ? 'left' : 'right'}: ${gain.toFixed(1)} dB better at the worst receiver, audience down ${aDrop.toFixed(1)} dB at most.`, gainDb: gain, arrayId: a.id, yaw, audienceDb: aDrop }
      }
      if (best) suggestions.push(best)
    }
    if (over.some((r) => r.marginC != null && r.marginC < 0) && p.objects.some((o) => o.kind === 'speaker' && findSpeaker(o.typeId, user).kind === 'sub' && o.subPattern !== 'cardioid'))
      suggestions.push({ text: 'Low frequency is over the dB(C) limit: set the subs to a cardioid pattern, or arc them, to cut the energy behind and around the stage.', gainDb: 0 })
    if (fohMaxA !== undefined && fohMaxA < s.fohA) suggestions.push({ text: `Or hold the mix position at ${fohMaxA.toFixed(1)} dB(A) LAeq to meet every limit as the PA is aimed now.`, gainDb: s.fohA - fohMaxA })
  }
  return { receivers, offsetA, offsetC, fohMaxA, suggestions: [...suggestions.filter((x) => x.yaw).sort((a, b) => b.gainDb - a.gainDb), ...suggestions.filter((x) => !x.yaw)], noSources: false }
}

/** dB(A) on a plan grid around the site, for the noise map. */
export function noiseGrid(p: Project, user: SpeakerType[], s: NoiseSettings, radius: number, n = 48): { x0: number; y0: number; step: number; n: number; data: Float32Array; offsetA: number } {
  const src = noiseSources(p, user)
  const offsetA = s.fohA - weighted(spectrumAt(src, s.foh, s.ground), A_WEIGHT)
  const step = (2 * radius) / (n - 1), data = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = weighted(spectrumAt(src, { x: -radius + i * step, y: -radius + j * step, z: 1.5 }, s.ground), A_WEIGHT) + offsetA
  return { x0: -radius, y0: -radius, step, n, data, offsetA }
}

const csvCell = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
export function noiseCsv(r: NoiseResult): string {
  return [['Receiver', 'Distance m', 'Bearing', 'LAeq dB(A)', 'Limit A', 'Margin A', 'LCeq dB(C)', 'Limit C', 'Margin C', 'Loudest array', ...OCTAVES.map((f) => `${f} Hz`)],
    ...r.receivers.map((x) => [x.name, x.distanceM.toFixed(0), x.bearing.toFixed(0), x.A.toFixed(1), x.limitA, x.marginA.toFixed(1), x.C.toFixed(1), x.limitC ?? '', x.marginC?.toFixed(1) ?? '', x.dominant?.name ?? '', ...OCTAVES.map((f) => x.spectrum[f].toFixed(1))])]
    .map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}
