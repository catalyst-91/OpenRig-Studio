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
  const g = arrayGeometry(a, user)
  const n = a.count
  const maxS = t.maxSplay ?? 10, minS = t.minSplay ?? 0
  // height of each element's acoustic centre below the pick, assuming small angles first
  const zOf = (i: number) => a.pos.z + g.els[Math.min(i, g.els.length - 1)].top.z - t.dims.h / 2
  const targets: number[] = []
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1)
    targets.push(far * Math.pow(near / far, f))
  }
  const aims = targets.map((d, i) => deg(Math.atan2(zOf(i) - listenZ, d)))
  const site = aims[0]
  const splays: number[] = []
  let cur = site
  for (let i = 1; i < n; i++) {
    let s = aims[i] - cur
    s = Math.max(minS, Math.min(maxS, s))
    s = Math.round(s * 2) / 2 // 0.5° rigging steps
    splays.push(s)
    cur += s
  }
  return { siteAngle: Math.round(site * 10) / 10, splays, aims, targets }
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
  const { x0, x1, y0, y1 } = au.audience
  const nx = Math.max(2, Math.ceil((x1 - x0) / res) + 1)
  const ny = Math.max(2, Math.ceil((y1 - y0) / res) + 1)
  const sources: { pos: Vec3; dir: Vec3; spl: number; h: number; v: number; gain: number }[] = []
  for (const o of p.objects) {
    if (o.kind !== 'speaker') continue
    const t = findSpeaker(o.typeId, user)
    if (!t.maxSpl) continue
    const sub = t.kind === 'sub'
    if (au.splFreq !== 'broadband' && sub) continue
    for (const e of elementsWorld(o, user)) sources.push({ pos: e.pos, dir: e.dir, spl: t.maxSpl - 6, h: t.hCov ?? 90, v: t.vCov ?? 10, gain: o.gainDb ?? 0 })
  }
  const airPerM = au.splFreq === '4k' ? 0.03 : au.splFreq === '1k' ? 0.005 : 0.01
  const out = new Float32Array(nx * ny)
  let min = Infinity, max = -Infinity
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const P = { x: x0 + i * res, y: y0 + j * res, z: au.listenZ }
      let pw = 0
      for (const s of sources) {
        const dx = P.x - s.pos.x, dy = P.y - s.pos.y, dz = P.z - s.pos.z
        const r = Math.max(1, Math.hypot(dx, dy, dz))
        // split angle off-axis into horizontal and vertical components relative to the aim
        const fwd = s.dir
        const hz = Math.hypot(fwd.x, fwd.y) || 1
        const fx = fwd.x / hz, fy = fwd.y / hz
        const along = dx * fx + dy * fy
        const side = -dx * fy + dy * fx
        const hAng = Math.abs(deg(Math.atan2(side, Math.max(along, 1e-6))))
        const vAim = deg(Math.atan2(fwd.z, hz))
        const vAng = Math.abs(deg(Math.atan2(dz, Math.hypot(dx, dy))) - vAim)
        const att = (s.h >= 360 ? 0 : Math.min(30, 6 * (hAng / (s.h / 2)) ** 2)) + (s.v >= 360 ? 0 : Math.min(30, 6 * (vAng / Math.max(s.v / 2, 2)) ** 2))
        const behind = along < 0 && s.h < 360 ? 15 : 0
        const L = s.spl + s.gain - 20 * Math.log10(r) - airPerM * r - att - behind
        pw += Math.pow(10, L / 10)
      }
      const L = pw > 0 ? 10 * Math.log10(pw) : 0
      out[j * nx + i] = L
      if (pw > 0) (min = Math.min(min, L)), (max = Math.max(max, L))
    }
  }
  return { nx, ny, res, x0, y0, data: out, min, max, z: au.listenZ }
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
