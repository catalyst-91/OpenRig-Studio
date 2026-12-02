// The show timeline: lighting cues with fades, waveform effects on fixture groups, camera moves,
// moving scenery, special-effect triggers, fireworks and drone formations, all keyed to show time
// (seconds) and shown as SMPTE timecode. `evaluateShow` gives the state of everything at a moment.
import type { FixtureObj, Project, SceneObj, Vec3 } from '../lib/types'

export interface CueLook { intensity: number; color: string; pan: number; tilt: number; zoom?: number; gobo?: string }
export interface Cue { id: string; name: string; t: number; fade: number; looks: Record<string, CueLook> }
export type EffectParam = 'intensity' | 'pan' | 'tilt' | 'color' | 'zoom'
export type EffectShape = 'sine' | 'square' | 'saw' | 'ramp' | 'triangle' | 'pulse' | 'random' | 'custom'
export type EffectOrder = 'selection' | 'left-right' | 'right-left' | 'centre-out' | 'outside-in' | 'random'
export interface ShowEffect {
  id: string; name: string; t: number; duration: number; fixtureIds: string[]
  param: EffectParam; shape: EffectShape
  /** cycles per second */
  rate: number
  /** intensity: depth 0..1; pan/tilt/zoom: degrees either side; colour: blend to colourB */
  size: number
  /** phase spread across the group, degrees (360 = one full wave across the fixtures) */
  spread: number
  order: EffectOrder
  /** groups of fixtures that move together (wings), 1 = none */
  groups?: number
  colourB?: string
  /** ramp in and out, seconds */
  fade: number
  /** custom waveform, 0..1 values sampled evenly over one cycle */
  points?: number[]
}
export interface CameraKey { id: string; t: number; eye: Vec3; target: Vec3; focalMm: number }
export type Ease = 'linear' | 'smooth' | 'in' | 'out'
export interface SceneryKey { id: string; t: number; pos: Vec3; rot: Vec3; ease: Ease }
export interface SceneryTrack { id: string; objectId: string; keys: SceneryKey[] }
export interface SfxEvent { id: string; objectId: string; t: number; duration: number }
export type FireworkKind = 'peony' | 'chrysanthemum' | 'willow' | 'ring' | 'palm' | 'strobe' | 'comet' | 'crossette'
export interface FireworkEvent { id: string; t: number; pos: Vec3; kind: FireworkKind; colour: string; colour2?: string; caliberMm: number; height: number; count: number; spread: number }
export type DroneShape = 'grid' | 'circle' | 'sphere' | 'heart' | 'spiral' | 'wave' | 'star' | 'text'
export interface DroneFormation { id: string; t: number; shape: DroneShape; text?: string; colour: string; size: number; height: number }
export interface DroneShow { count: number; origin: Vec3; transit: number; formations: DroneFormation[] }
export interface Marker { id: string; t: number; name: string }
export interface ShowAudio { name: string; data: string; offset: number; duration?: number }

export interface ShowData {
  length: number
  fps: 24 | 25 | 30
  /** timecode of show time 0, seconds (e.g. 3600 = 01:00:00:00) */
  tcStart: number
  bpm?: number
  audio?: ShowAudio
  markers: Marker[]
  cues: Cue[]
  effects: ShowEffect[]
  camera: CameraKey[]
  scenery: SceneryTrack[]
  sfx: SfxEvent[]
  fireworks: FireworkEvent[]
  drones?: DroneShow
}

export const emptyShow = (): ShowData => ({ length: 120, fps: 25, tcStart: 0, markers: [], cues: [], effects: [], camera: [], scenery: [], sfx: [], fireworks: [] })

// ---------- timecode ----------
export function timecode(t: number, fps: number, start = 0): string {
  const total = Math.max(0, t + start)
  const frames = Math.floor(total * fps + 1e-6)
  const ff = frames % fps, s = Math.floor(frames / fps)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(ff)}`
}
/** "01:02:03:04", "1:02.5", "62.5" or "2m" → seconds of show time. */
export function parseTime(text: string, fps: number, start = 0): number | undefined {
  const s = text.trim()
  if (!s) return
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const tc = s.match(/^(\d{1,2}):(\d{2}):(\d{2})[:;.](\d{2})$/)
  if (tc) return Number(tc[1]) * 3600 + Number(tc[2]) * 60 + Number(tc[3]) + Number(tc[4]) / fps - start
  const ms = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/)
  if (ms) return Number(ms[1]) * 60 + Number(ms[2])
  return
}

// ---------- helpers ----------
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) })
export function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const rgbHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
export const mixColour = (a: string, b: string, t: number) => { const x = hexRgb(a), y = hexRgb(b); return rgbHex(lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)) }
export function ease(kind: Ease, t: number) {
  t = clamp01(t)
  return kind === 'smooth' ? t * t * (3 - 2 * t) : kind === 'in' ? t * t : kind === 'out' ? 1 - (1 - t) * (1 - t) : t
}
const angleLerp = (a: number, b: number, t: number) => a + (b - a) * t

/** A fixture's own resting look (what it shows with no cue). */
export function baseLook(f: FixtureObj): CueLook {
  return { intensity: f.intensity, color: f.beamColor, pan: f.pan, tilt: f.tilt, zoom: f.zoom, gobo: f.gobo }
}

// ---------- waveforms ----------
/** One cycle of a shape: phase in cycles, result 0..1. */
export function wave(shape: EffectShape, phase: number, points?: number[], seed = 0): number {
  const p = phase - Math.floor(phase)
  switch (shape) {
    case 'sine': return 0.5 - 0.5 * Math.cos(p * Math.PI * 2)
    case 'square': return p < 0.5 ? 1 : 0
    case 'saw': return p
    case 'ramp': return 1 - p
    case 'triangle': return p < 0.5 ? p * 2 : 2 - p * 2
    case 'pulse': return p < 0.15 ? 1 : 0
    case 'random': { const k = Math.floor(phase) + seed * 7.13; const r = Math.sin(k * 12.9898 + 78.233) * 43758.5453; return r - Math.floor(r) }
    case 'custom': {
      if (!points?.length) return 0
      const x = p * points.length, i = Math.floor(x), f = x - i
      return lerp(points[i % points.length], points[(i + 1) % points.length], f)
    }
  }
}

/** Order fixtures for the phase spread. */
export function effectOrder(fixtures: FixtureObj[], order: EffectOrder, ids: string[]): Map<string, number> {
  const list = [...fixtures]
  const cx = list.reduce((s, f) => s + f.pos.x, 0) / Math.max(1, list.length)
  if (order === 'left-right') list.sort((a, b) => a.pos.x - b.pos.x || a.pos.y - b.pos.y)
  else if (order === 'right-left') list.sort((a, b) => b.pos.x - a.pos.x || a.pos.y - b.pos.y)
  else if (order === 'centre-out') list.sort((a, b) => Math.abs(a.pos.x - cx) - Math.abs(b.pos.x - cx))
  else if (order === 'outside-in') list.sort((a, b) => Math.abs(b.pos.x - cx) - Math.abs(a.pos.x - cx))
  else if (order === 'random') list.sort((a, b) => hashStr(a.id) - hashStr(b.id))
  else list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  const m = new Map<string, number>()
  if (order === 'centre-out' || order === 'outside-in') {
    // mirrored pairs share a step
    const steps = [...new Set(list.map((f) => Math.round(Math.abs(f.pos.x - cx) * 100)))]
    list.forEach((f) => m.set(f.id, steps.indexOf(Math.round(Math.abs(f.pos.x - cx) * 100)) / Math.max(1, steps.length)))
  } else list.forEach((f, i) => m.set(f.id, i / Math.max(1, list.length)))
  return m
}
const hashStr = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h }

/** The envelope of an effect at time t: 0 outside, ramping over `fade` at each end. */
export function envelope(e: Pick<ShowEffect, 't' | 'duration' | 'fade'>, t: number) {
  if (t < e.t || t > e.t + e.duration) return 0
  const f = Math.max(0.0001, Math.min(e.fade, e.duration / 2))
  return clamp01(Math.min((t - e.t) / f, (e.t + e.duration - t) / f))
}

// ---------- evaluation ----------
export interface ShowState {
  looks: Map<string, CueLook>
  poses: Map<string, { pos: Vec3; rot: Vec3 }>
  sfxOn: Set<string>
  /** objects whose effects are driven by the timeline (others keep their manual switch) */
  sfxDriven: Set<string>
  camera?: { eye: Vec3; target: Vec3; focalMm: number }
}

function cueValue(cues: Cue[], id: string, t: number, base: CueLook): CueLook {
  let prev: CueLook = base, cur: Cue | undefined
  for (const c of cues) {
    if (c.t > t) break
    const look = c.looks[id]
    if (!look) continue
    if (cur) prev = cur.looks[id]
    cur = c
  }
  if (!cur) return base
  const to = cur.looks[id]
  const k = cur.fade > 0 ? clamp01((t - cur.t) / cur.fade) : 1
  if (k >= 1) return to
  return {
    intensity: lerp(prev.intensity, to.intensity, k), color: mixColour(prev.color, to.color, k),
    pan: angleLerp(prev.pan, to.pan, k), tilt: angleLerp(prev.tilt, to.tilt, k),
    zoom: to.zoom != null && prev.zoom != null ? lerp(prev.zoom, to.zoom, k) : to.zoom ?? prev.zoom,
    gobo: k < 0.5 ? prev.gobo : to.gobo
  }
}

export function sceneryPose(track: SceneryTrack, t: number): { pos: Vec3; rot: Vec3 } | undefined {
  const keys = track.keys
  if (!keys.length) return
  if (t <= keys[0].t) return { pos: keys[0].pos, rot: keys[0].rot }
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i], k = ease(b.ease, (t - a.t) / Math.max(1e-6, b.t - a.t))
      return { pos: lerpV(a.pos, b.pos, k), rot: lerpV(a.rot, b.rot, k) }
    }
  }
  const last = keys[keys.length - 1]
  return { pos: last.pos, rot: last.rot }
}

export function cameraPose(keys: CameraKey[], t: number) {
  if (!keys.length) return
  if (t <= keys[0].t) return keys[0]
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i], k = ease('smooth', (t - a.t) / Math.max(1e-6, b.t - a.t))
      return { eye: lerpV(a.eye, b.eye, k), target: lerpV(a.target, b.target, k), focalMm: lerp(a.focalMm, b.focalMm, k) }
    }
  }
  return keys[keys.length - 1]
}

/** Sort every keyed list by time (call after edits). */
export function sortShow(s: ShowData) {
  const by = (a: { t: number }, b: { t: number }) => a.t - b.t
  s.cues.sort(by); s.effects.sort(by); s.camera.sort(by); s.sfx.sort(by); s.fireworks.sort(by); s.markers.sort(by)
  s.scenery.forEach((tr) => tr.keys.sort(by))
  s.drones?.formations.sort(by)
}

export function evaluateShow(p: Project, show: ShowData, t: number): ShowState {
  const fixtures = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const looks = new Map<string, CueLook>()
  const cued = new Set<string>()
  for (const c of show.cues) for (const id of Object.keys(c.looks)) cued.add(id)
  const affected = new Set(cued)
  for (const e of show.effects) for (const id of e.fixtureIds) affected.add(id)
  const byId = new Map(fixtures.map((f) => [f.id, f]))
  for (const id of affected) {
    const f = byId.get(id)
    if (!f) continue
    looks.set(id, cued.has(id) ? cueValue(show.cues, id, t, baseLook(f)) : baseLook(f))
  }
  for (const e of show.effects) {
    const env = envelope(e, t)
    if (env <= 0) continue
    const group = e.fixtureIds.map((id) => byId.get(id)).filter((f): f is FixtureObj => !!f)
    const order = effectOrder(group, e.order, e.fixtureIds)
    const groups = Math.max(1, Math.round(e.groups ?? 1))
    for (const f of group) {
      const look = { ...looks.get(f.id)! }
      let pos = order.get(f.id) ?? 0
      if (groups > 1) pos = (pos * groups) % 1
      const phase = (t - e.t) * e.rate - (pos * e.spread) / 360
      const w = wave(e.shape, phase, e.points, hashStr(f.id))
      if (e.param === 'intensity') look.intensity = look.intensity * (1 - e.size * env + e.size * env * w)
      else if (e.param === 'pan') look.pan += (w * 2 - 1) * e.size * env
      else if (e.param === 'tilt') look.tilt += (w * 2 - 1) * e.size * env
      else if (e.param === 'zoom') look.zoom = Math.max(1, (look.zoom ?? f.zoom) + (w * 2 - 1) * e.size * env)
      else if (e.param === 'color') look.color = mixColour(look.color, e.colourB ?? '#ffffff', w * env * Math.min(1, e.size || 1))
      looks.set(f.id, look)
    }
  }
  const poses = new Map<string, { pos: Vec3; rot: Vec3 }>()
  for (const tr of show.scenery) { const pose = sceneryPose(tr, t); if (pose) poses.set(tr.objectId, pose) }
  const sfxOn = new Set<string>(), sfxDriven = new Set<string>()
  for (const e of show.sfx) { sfxDriven.add(e.objectId); if (t >= e.t && t <= e.t + e.duration) sfxOn.add(e.objectId) }
  const cam = cameraPose(show.camera, t)
  return { looks, poses, sfxOn, sfxDriven, camera: cam ? { eye: cam.eye, target: cam.target, focalMm: cam.focalMm } : undefined }
}

/** Snapshot of the fixtures' current values as a cue. */
export function snapshotCue(fixtures: FixtureObj[], aim?: (f: FixtureObj) => { pan: number; tilt: number } | undefined): Record<string, CueLook> {
  const looks: Record<string, CueLook> = {}
  for (const f of fixtures) {
    const a = aim?.(f)
    looks[f.id] = { ...baseLook(f), ...(a ?? {}) }
  }
  return looks
}

// ---------- drones ----------
/** Points of a formation (count of them), centred on 0,0 in the XZ plane facing −Y, metres. */
export function formationPoints(f: DroneFormation, count: number, textPoints?: (text: string, n: number) => { x: number; z: number }[]): Vec3[] {
  const n = Math.max(1, count), S = f.size, out: Vec3[] = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const u = i / n
    switch (f.shape) {
      case 'grid': { const c = Math.ceil(Math.sqrt(n)), r = Math.ceil(n / c); out.push({ x: ((i % c) / Math.max(1, c - 1) - 0.5) * S, y: 0, z: (Math.floor(i / c) / Math.max(1, r - 1) - 0.5) * S * (r / c) }); break }
      case 'circle': out.push({ x: Math.cos(u * Math.PI * 2) * S / 2, y: 0, z: Math.sin(u * Math.PI * 2) * S / 2 }); break
      case 'sphere': { const z = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - z * z), a = i * golden; out.push({ x: Math.cos(a) * r * S / 2, y: Math.sin(a) * r * S / 2, z: z * S / 2 }); break }
      case 'heart': { const a = u * Math.PI * 2; out.push({ x: 16 * Math.sin(a) ** 3 / 34 * S, y: 0, z: (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 34 * S }); break }
      case 'spiral': { const a = u * Math.PI * 8; out.push({ x: Math.cos(a) * u * S / 2, y: Math.sin(a) * u * S / 2, z: (u - 0.5) * S }); break }
      case 'wave': { const c = Math.ceil(Math.sqrt(n)); const gx = (i % c) / Math.max(1, c - 1) - 0.5, gy = Math.floor(i / c) / Math.max(1, Math.ceil(n / c) - 1) - 0.5; out.push({ x: gx * S, y: gy * S, z: Math.sin(gx * 6) * S * 0.12 }); break }
      case 'star': { const k = i % 10, a = (k / 10) * Math.PI * 2 - Math.PI / 2, r = (k % 2 ? 0.4 : 1) * S / 2, t2 = Math.floor(i / 10) / Math.max(1, Math.ceil(n / 10)); const b = ((k + 1) / 10) * Math.PI * 2 - Math.PI / 2, r2 = ((k + 1) % 2 ? 0.4 : 1) * S / 2; out.push({ x: lerp(Math.cos(a) * r, Math.cos(b) * r2, t2), y: 0, z: -lerp(Math.sin(a) * r, Math.sin(b) * r2, t2) }); break }
      case 'text': break
    }
  }
  if (f.shape === 'text') {
    const pts = textPoints?.(f.text || 'SHOW', n) ?? []
    for (let i = 0; i < n; i++) { const q = pts[i % Math.max(1, pts.length)] ?? { x: 0, z: 0 }; out.push({ x: q.x * S, y: 0, z: q.z * S }) }
  }
  return out
}

/** Drone positions and colours at time t (world metres): in formation, or flying between them. */
export function dronePositions(d: DroneShow, t: number, textPoints?: (text: string, n: number) => { x: number; z: number }[]): { pos: Vec3[]; colour: string[]; lit: number } | undefined {
  const fs = d.formations
  if (!fs.length || t < fs[0].t - d.transit) return
  const place = (f: DroneFormation) => formationPoints(f, d.count, textPoints).map((q) => ({ x: d.origin.x + q.x, y: d.origin.y + q.y, z: d.origin.z + f.height + q.z }))
  const ground = Array.from({ length: d.count }, (_, i) => { const c = Math.ceil(Math.sqrt(d.count)); return { x: d.origin.x + ((i % c) - c / 2) * 1.5, y: d.origin.y + (Math.floor(i / c) - c / 2) * 1.5, z: d.origin.z } })
  let k = fs.length - 1
  for (let i = 0; i < fs.length; i++) if (fs[i].t > t) { k = i - 1; break }
  const next = fs[k + 1]
  if (k < 0) {
    // lifting off towards the first formation
    const s = ease('smooth', 1 - (fs[0].t - t) / Math.max(0.1, d.transit))
    const to = place(fs[0])
    return { pos: ground.map((g, i) => lerpV(g, to[i], s)), colour: to.map(() => fs[0].colour), lit: s }
  }
  const cur = fs[k], here = place(cur)
  if (next && t > next.t - d.transit) {
    const s = ease('smooth', 1 - (next.t - t) / Math.max(0.1, Math.min(d.transit, next.t - cur.t)))
    const to = place(next)
    return { pos: here.map((h, i) => lerpV(h, to[i], s)), colour: here.map(() => mixColour(cur.colour, next.colour, s)), lit: 1 }
  }
  return { pos: here, colour: here.map(() => cur.colour), lit: 1 }
}

// ---------- moving scenery checks ----------
export interface MotionIssue { t: number; level: 'error' | 'warn'; text: string }

/**
 * Times to check a scenery move: every key and points between them.
 */
export function sampleTimes(track: SceneryTrack, between = 4): number[] {
  const ts: number[] = []
  track.keys.forEach((k, i) => {
    ts.push(k.t)
    const n = track.keys[i + 1]
    if (n) for (let j = 1; j < between; j++) ts.push(k.t + (n.t - k.t) * j / between)
  })
  return ts
}

/** Project with one object (and anything clamped to it) moved to a pose. */
export function projectAtPose(p: Project, objectId: string, pose: { pos: Vec3; rot: Vec3 }, sync: (p: Project) => void): Project {
  const objects = p.objects.map((o) => o.id === objectId ? ({ ...o, pos: { ...pose.pos }, rot: { ...pose.rot } } as SceneObj) : o.trussMount?.trussId === objectId ? ({ ...o, pos: { ...o.pos } } as SceneObj) : o)
  const q = { ...p, objects }
  sync(q)
  return q
}
