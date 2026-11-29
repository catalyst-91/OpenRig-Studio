import { frequencyOf, splBandLabel } from './splBands'
// Planning-grade acoustics: array aiming, auto-splay, delay alignment and an approximate SPL map.
// Not a replacement for manufacturer prediction software (Soundvision, ArrayCalc, MAPP 3D, EASE Focus).
import type { AudioSettings, Project, SpeakerArrayObj, SpeakerType, Vec3 } from '../lib/types'
import { arrayGeometry, rotZ } from './analysis'
import { findSpeaker } from '../library/builtin'
import { deg, rad } from './rigmath'

export const defaultAudio = (): AudioSettings => ({
  listenZ: 1.6,
  temperatureC: 20,
  haasMs: 0,
  audience: { x0: -15, x1: 15, y0: -40, y1: -2 },
  showSpl: false,
  splFreq: 'broadband'
})

export const speedOfSound = (tC: number) => 331.3 * Math.sqrt(1 + tC / 273.15)

/** World positions and aim directions of each element in an array. Front of an array faces local −Y. */
export function elementsWorld(a: SpeakerArrayObj, user: SpeakerType[]) {
  const g = arrayGeometry(a, user)
  return g.els.map((e) => {
    const sgn = a.stack ? -1 : 1
    // acoustic centre ≈ middle of the front face
    const c = Math.cos(rad(e.angle)), s = Math.sin(rad(e.angle))
    const local = { x: 0, y: e.top.y + (0 * c - (-g.type.dims.h / 2) * s), z: sgn * (e.top.z + (0 * s + (-g.type.dims.h / 2) * c)) }
    const w = rotZ(local, a.rot.z)
    const pos = { x: a.pos.x + w.x, y: a.pos.y + w.y, z: a.pos.z + w.z }
    // aim: local −Y tilted down by angle (stack: tilted up by −angle)
    const tilt = a.stack ? -e.angle : e.angle
    const dirL = { x: 0, y: -Math.cos(rad(tilt)), z: -Math.sin(rad(tilt)) }
    const dir = rotZ(dirL, a.rot.z)
    return { pos, dir, angle: tilt, type: g.type }
  })
}

/** Where each element's axis meets the listening plane (horizontal distance from array, m), or null if aimed above it. */
export function aimPoints(a: SpeakerArrayObj, user: SpeakerType[], listenZ: number) {
  return elementsWorld(a, user).map((e) => {
    if (e.dir.z >= -1e-6) return null
    const t = (listenZ - e.pos.z) / e.dir.z
    const hit = { x: e.pos.x + e.dir.x * t, y: e.pos.y + e.dir.y * t, z: listenZ }
    return { hit, dist: Math.hypot(hit.x - a.pos.x, hit.y - a.pos.y) }
  })
}

/**
 * Auto-splay: top box aims at the far seat, bottom box at the near seat, intermediate boxes
 * spaced so each covers a roughly equal share of the throw (geometric spacing in distance),
 * respecting the element's min/max splay.
 */
export function autoSplay(a: SpeakerArrayObj, user: SpeakerType[], near: number, far: number, listenZ: number) {
  const t = findSpeaker(a.typeId, user)
  const n = Math.max(1, a.count)
  const minS = t.minSplay ?? 0, maxS = t.maxSplay ?? 10
  const nearM = Math.max(.1, Math.min(near, far)), farM = Math.max(nearM, Math.max(near, far))
  const steps = t.splaySteps?.filter((value) => Number.isFinite(value) && value >= minS && value <= maxS)
  const targets = Array.from({ length: n }, (_, i) => farM * Math.pow(nearM / farM, n === 1 ? 0 : i / (n - 1)))
  let siteAngle = a.siteAngle, splays = a.splays, aims: number[] = []
  // Re-evaluate acoustic centre heights after each geometry update.
  for (let iteration = 0; iteration < 3; iteration++) {
    const centres = elementsWorld({ ...a, siteAngle, splays }, user)
    aims = targets.map((d, i) => deg(Math.atan2((centres[i]?.pos.z ?? a.pos.z) - listenZ, d)))
    siteAngle = Math.round(aims[0] * 10) / 10
    splays = []
    let cur = siteAngle
    for (let i = 1; i < n; i++) {
      const delta = Math.max(minS, Math.min(maxS, aims[i] - cur))
      const splay = steps?.length ? steps.reduce((best, candidate) => Math.abs(candidate - delta) < Math.abs(best - delta) ? candidate : best)
        : Math.max(minS, Math.min(maxS, Math.round(delta * 2) / 2))
      splays.push(splay)
      cur += splay
    }
  }
  return { siteAngle, splays, aims, targets }
}

/** Delay for array `a` relative to its reference, measured at point P (the centre of a's coverage on the listening plane). */
export function delayFor(p: Project, a: SpeakerArrayObj, user: SpeakerType[]) {
  const au = p.settings.audio ?? defaultAudio()
  const ref = p.objects.find((o) => o.id === a.delayRefId) as SpeakerArrayObj | undefined
  if (!ref) return null
  const c = speedOfSound(au.temperatureC)
  const aims = aimPoints(a, user, au.listenZ).filter(Boolean) as { hit: Vec3; dist: number }[]
  let P: Vec3
  if (aims.length) {
    const mid = aims[Math.floor(aims.length / 2)].hit
    P = mid
  } else {
    const fwd = rotZ({ x: 0, y: -8, z: 0 }, a.rot.z)
    P = { x: a.pos.x + fwd.x, y: a.pos.y + fwd.y, z: au.listenZ }
  }
  const acc = (arr: SpeakerArrayObj) => {
    const els = elementsWorld(arr, user)
    const m = els[Math.floor(els.length / 2)]?.pos ?? arr.pos
    return m
  }
  const dRef = dist3(acc(ref), P)
  const dSelf = dist3(acc(a), P)
  const ms = ((dRef - dSelf) / c) * 1000 + au.haasMs
  return { ms: Math.max(0, ms), dRef, dSelf, point: P, c, negative: ms < 0 }
}

const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** Approximate SPL grid on the listening plane (incoherent power sum). */
export function splGrid(p: Project, user: SpeakerType[], res = 1) {
  const au = p.settings.audio ?? defaultAudio()
  const x0 = Math.min(au.audience.x0, au.audience.x1), x1 = Math.max(au.audience.x0, au.audience.x1)
  const y0 = Math.min(au.audience.y0, au.audience.y1), y1 = Math.max(au.audience.y0, au.audience.y1)
  res = Math.max(.1, res, (x1 - x0) / 190, (y1 - y0) / 190)
  const cellCount = () => [Math.max(2, Math.ceil((x1 - x0) / res) + 1), Math.max(2, Math.ceil((y1 - y0) / res) + 1)] as const
  const selected = p.objects.some((o) => o.kind === 'speaker' && o.id === au.splSourceId) ? au.splSourceId : undefined
  const freq = frequencyOf(au.splFreq)
  let supplied = 0, estimated = 0
  const sources: { pos: Vec3; dir: Vec3; spl: number; h: number; v: number; gain: number; pattern?: 'omni' | 'cardioid'; fx: number; fy: number; elevation: number }[] = []
  for (const o of p.objects) {
    if (o.kind !== 'speaker' || (selected && o.id !== selected)) continue
    const t = findSpeaker(o.typeId, user)
    const sub = t.kind === 'sub'
    const band = Number.isFinite(freq) ? (o.acousticBands ?? t.acousticBands)?.find((entry) => entry.hz === freq && Number.isFinite(entry.spl)) : undefined
    if (au.splFreq === 'sub' && !sub) continue
    if (!band && (!t.maxSpl || (Number.isFinite(freq) && (sub ? freq > 250 : freq < 63)))) continue
    let level = band?.spl ?? (t.maxSpl! - 6)
    if (!band && Number.isFinite(freq)) {
      // A generic pink-spectrum estimate, with an approximate roll-off at the edges of the modelled passband.
      level -= sub ? 4 : 9
      if (sub && freq > 125) level -= 12 * Math.log2(freq / 125)
      if (!sub && freq < 125) level -= 12 * Math.log2(125 / freq)
      if (!sub && freq > 8000) level -= 6 * Math.log2(freq / 8000)
    }
    for (const e of elementsWorld(o, user)) {
      const hz = Math.hypot(e.dir.x, e.dir.y) || 1
      sources.push({ pos: e.pos, dir: e.dir, spl: level, h: band?.horizontal ?? t.hCov ?? 90,
        v: band?.vertical ?? t.vCov ?? 10, gain: o.gainDb ?? 0,
        pattern: sub ? o.subPattern ?? 'omni' : undefined, fx: e.dir.x / hz, fy: e.dir.y / hz, elevation: deg(Math.atan2(e.dir.z, hz)) })
      if (band) supplied++
      else estimated++
    }
  }
  const [initialX, initialY] = cellCount()
  const scale = Math.sqrt(initialX * initialY * Math.max(1, sources.length) / 1_400_000)
  if (scale > 1) res *= scale
  const [nx, ny] = cellCount()
  const airPerM = Number.isFinite(freq) ? Math.max(.0002, .005 * (freq / 1000) ** 1.3) : au.splFreq === 'sub' ? .001 : .01
  const dx = (x1 - x0) / (nx - 1), dy = (y1 - y0) / (ny - 1)
  const out = new Float32Array(nx * ny)
  let min = Infinity, max = -Infinity
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const P = { x: x0 + i * dx, y: y0 + j * dy, z: au.listenZ }
      let pw = 0
      for (const s of sources) {
        const dx = P.x - s.pos.x, dy = P.y - s.pos.y, dz = P.z - s.pos.z
        const r = Math.max(1, Math.hypot(dx, dy, dz))
        // split angle off-axis into horizontal and vertical components relative to the aim
        const along = dx * s.fx + dy * s.fy
        const side = -dx * s.fy + dy * s.fx
        let att = 0, behind = 0
        if (s.pattern === 'cardioid') {
          const cos = along / (Math.hypot(dx, dy) || 1)
          att = -20 * Math.log10(Math.max(.178, .5 + .5 * cos))
        } else if (!s.pattern) {
          const hAng = Math.abs(deg(Math.atan2(side, Math.max(along, 1e-6))))
          const vAng = Math.abs(deg(Math.atan2(dz, Math.hypot(dx, dy))) - s.elevation)
          att = (s.h >= 360 ? 0 : Math.min(30, 6 * (hAng / (s.h / 2)) ** 2)) +
            (s.v >= 360 ? 0 : Math.min(30, 6 * (vAng / Math.max(s.v / 2, 2)) ** 2))
          behind = along < 0 && s.h < 360 ? 15 : 0
        }
        const L = s.spl + s.gain - 20 * Math.log10(r) - airPerM * r - att - behind
        pw += Math.pow(10, L / 10)
      }
      const L = pw > 0 ? 10 * Math.log10(pw) : 0
      out[j * nx + i] = L
      if (pw > 0) (min = Math.min(min, L)), (max = Math.max(max, L))
    }
  }
  return { nx, ny, res, x0, y0, x1, y1, dx, dy, data: out, min, max, z: au.listenZ, supplied, estimated,
    band: splBandLabel(au.splFreq), reference: Number.isFinite(au.splReferenceDb) ? au.splReferenceDb! : max }
}

export function splColor(L: number, ref: number) {
  // ref = max; 0 dB below → red, −6 → yellow, −12 → green, −18 → blue, −24 → dark
  const d = Math.max(0, Math.min(24, ref - L)) / 24
  const stops = [[214, 60, 50], [230, 190, 60], [80, 180, 100], [60, 120, 210], [30, 30, 60]]
  const f = d * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(f))
  const t = f - i
  return stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * t))
}
