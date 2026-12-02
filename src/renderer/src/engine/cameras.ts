// Broadcast and IMAG camera planning: positions with real lenses and sensors, the field of view and what
// it takes in, and the camera-side risks on a lit, LED-heavy stage: moiré on LED walls, banding from LED
// refresh, and flicker from mains-driven sources at the chosen frame rate and shutter.
import { findLedPanel } from '../library/power'
import type { BoxObj, FixtureObj, Project, Vec3 } from '../lib/types'

export const SENSORS = {
  b4: { name: '2/3" broadcast (B4)', w: 9.59, h: 5.39, px: 1920 },
  mft: { name: 'Micro Four Thirds', w: 17.3, h: 9.73, px: 3840 },
  s35: { name: 'Super 35', w: 24.9, h: 14.0, px: 4096 },
  ff: { name: 'Full frame', w: 36, h: 20.25, px: 3840 }
} as const
export type SensorId = keyof typeof SENSORS

export interface ShowCamera {
  id: string; name: string; pos: Vec3; target: Vec3
  sensor: SensorId; focalMm: number
  /** a zoom lens: the focal range, for "how tight can it get" */
  zoomMm?: [number, number]
  fps: number; shutterDeg: number
}

export interface CameraChecks {
  hfovDeg: number; vfovDeg: number
  /** picture width at the target, m */
  frameWidthM: number; distanceM: number
  /** a performer's height in the frame at the target (1.75 m person), % of picture height; at the long end too */
  personPct: number; personPctTight?: number
  shutterS: number
  inFrame: { id: string; name: string; kind: 'led' | 'screen' | 'fixture'; coverPct?: number }[]
  issues: { level: 'warn' | 'info'; text: string }[]
}

const D2R = Math.PI / 180

/** Field of view (degrees) from the sensor and focal length. */
export function fov(sensor: SensorId, focalMm: number) {
  const s = SENSORS[sensor]
  return { h: (2 * Math.atan(s.w / 2 / focalMm)) / D2R, v: (2 * Math.atan(s.h / 2 / focalMm)) / D2R }
}

function basis(c: ShowCamera) {
  const f = { x: c.target.x - c.pos.x, y: c.target.y - c.pos.y, z: c.target.z - c.pos.z }
  const L = Math.hypot(f.x, f.y, f.z) || 1
  const fw = { x: f.x / L, y: f.y / L, z: f.z / L }
  let r = { x: fw.y, y: -fw.x, z: 0 }; const rl = Math.hypot(r.x, r.y) || 1; r = { x: r.x / rl, y: r.y / rl, z: 0 }
  const u = { x: r.y * fw.z - r.z * fw.y, y: r.z * fw.x - r.x * fw.z, z: r.x * fw.y - r.y * fw.x }
  return { fw, r, u, L }
}

/** Project a point into the camera picture: [-1, 1] across and up, and depth in metres (≤ 0 behind). */
export function toPicture(c: ShowCamera, q: Vec3) {
  const { fw, r, u } = basis(c), f = fov(c.sensor, c.focalMm)
  const d = { x: q.x - c.pos.x, y: q.y - c.pos.y, z: q.z - c.pos.z }
  const z = d.x * fw.x + d.y * fw.y + d.z * fw.z
  const x = d.x * r.x + d.y * r.y + d.z * r.z, y = d.x * u.x + d.y * u.y + d.z * u.z
  return { u: z > 0 ? x / z / Math.tan((f.h * D2R) / 2) : NaN, v: z > 0 ? y / z / Math.tan((f.v * D2R) / 2) : NaN, depth: z }
}

function boxCorners(b: BoxObj) {
  const c = Math.cos(b.rot.z * D2R), s = Math.sin(b.rot.z * D2R)
  const pts: Vec3[] = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = (sx * b.size.x) / 2
    pts.push({ x: b.pos.x + lx * c, y: b.pos.y + lx * s, z: b.pos.z + (sz * b.size.z) / 2 })
  }
  return pts
}

export function cameraChecks(p: Project, c: ShowCamera, opts: { ledRefreshHz?: number; mainsHz?: number } = {}): CameraChecks {
  const f = fov(c.sensor, c.focalMm)
  const { L } = basis(c)
  const issues: CameraChecks['issues'] = []
  const shutterS = c.shutterDeg / 360 / c.fps
  const mainsHz = opts.mainsHz ?? ((p.power?.voltage ?? 230) < 180 ? 60 : 50)
  const refresh = opts.ledRefreshHz ?? 3840
  const sensor = SENSORS[c.sensor]
  const photosite = sensor.w / sensor.px // mm
  const frameWidthM = 2 * L * Math.tan((f.h * D2R) / 2)
  const personPct = (1.75 / (2 * L * Math.tan((f.v * D2R) / 2))) * 100
  const tight = c.zoomMm ? fov(c.sensor, c.zoomMm[1]) : undefined
  const personPctTight = tight ? (1.75 / (2 * L * Math.tan((tight.v * D2R) / 2))) * 100 : undefined
  const inFrame: CameraChecks['inFrame'] = []
  for (const o of p.objects) {
    if (o.kind === 'box' && o.role === 'screen') {
      const pts = boxCorners(o).map((q) => toPicture(c, q))
      const vis = pts.filter((q) => q.depth > 0)
      if (!vis.length) continue
      const us = vis.map((q) => Math.max(-1, Math.min(1, q.u))), vs = vis.map((q) => Math.max(-1, Math.min(1, q.v)))
      const area = ((Math.max(...us) - Math.min(...us)) * (Math.max(...vs) - Math.min(...vs))) / 4
      if (area <= 0.001) continue
      const kind = o.led ? 'led' : 'screen'
      inFrame.push({ id: o.id, name: o.name, kind, coverPct: area * 100 })
      if (o.led) {
        const panel = findLedPanel(o.led.panelId)
        const dist = Math.hypot(o.pos.x - c.pos.x, o.pos.y - c.pos.y, o.pos.z - c.pos.z)
        if (panel) {
          // the LED pixel grid imaged on the sensor, in photosites: under ~2.5 and in focus, the grids beat (moiré)
          const imaged = (panel.pitch * c.focalMm) / (dist * 1000) / photosite
          const inFocus = Math.abs(dist - L) < Math.max(1.5, L * 0.25)
          if (imaged < 2.5 && inFocus) issues.push({ level: 'warn', text: `${o.name}: ${panel.pitch} mm pixels image at ${imaged.toFixed(1)} photosites and sit near the focus distance: moiré likely. Focus off the wall, use a longer lens from further back, or add diffusion.` })
          else if (imaged < 2.5) issues.push({ level: 'info', text: `${o.name}: fine pixel grid on the sensor (${imaged.toFixed(1)} photosites) but out of the focus plane; watch for moiré if the focus pulls to the wall.` })
        }
        const cycles = refresh * shutterS
        if (refresh < 1920 || cycles < 8) issues.push({ level: 'warn', text: `${o.name}: ${refresh} Hz refresh gives ${cycles.toFixed(1)} refresh cycles per ${(1 / shutterS).toFixed(0)}th exposure: rolling bands likely. Raise the processor's refresh or open the shutter.` })
      }
    }
    if (o.kind === 'fixture') {
      const q = toPicture(c, o.pos)
      if (q.depth > 0 && Math.abs(q.u) <= 1 && Math.abs(q.v) <= 1) inFrame.push({ id: o.id, name: o.name, kind: 'fixture' })
    }
  }
  // mains flicker: discharge, tungsten dimmed and cheap LED drivers pulse at twice the mains frequency
  const pulses = shutterS * 2 * mainsHz
  const whole = Math.abs(pulses - Math.round(pulses)) < 0.08 && pulses >= 0.9
  if (!whole && pulses < 6) issues.push({ level: 'warn', text: `At ${c.fps} fps and ${c.shutterDeg}° the exposure is 1/${(1 / shutterS).toFixed(0)} s, ${pulses.toFixed(2)} mains pulses (${mainsHz} Hz supply): mains-driven sources may flicker. Use 1/${2 * mainsHz} s or 1/${mainsHz} s, or flicker-free sources.` })
  const fixturesInFrame = inFrame.filter((x) => x.kind === 'fixture').map((x) => p.objects.find((o) => o.id === x.id) as FixtureObj)
  const ledFixtures = fixturesInFrame.filter((fx) => !/tungsten|halogen|incandescent/i.test(p.fixtureTypes[fx.typeId]?.name ?? ''))
  if (c.fps >= 100 && ledFixtures.length) issues.push({ level: 'warn', text: `${c.fps} fps slow motion: ${ledFixtures.length} LED fixtures in frame. Their PWM may strobe at high frame rates; set them to a high-frequency or flicker-free mode.` })
  if (personPct < 8) issues.push({ level: 'info', text: `A performer fills only ${personPct.toFixed(0)} % of the picture height here${personPctTight ? ` (${personPctTight.toFixed(0)} % at ${c.zoomMm![1]} mm)` : ''}: wide shot only.` })
  return { hfovDeg: f.h, vfovDeg: f.v, frameWidthM, distanceM: L, personPct, personPctTight, shutterS, inFrame, issues }
}
