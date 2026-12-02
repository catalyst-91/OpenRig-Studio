// Kinetic arrays: grids of DMX winches each lowering a lit shape (balls, tubes, squares, rings, triangles,
// bars, cubes, pyramids, hexagons, diamonds, teardrops, stars, discs). Formations are keyed against the show
// clock (waves, ripples, domes, tilts, pyramids, spirals...) and checked for winch speed, drop, load and
// clashes. Each winch loads the truss it hangs from, draws power and takes a DMX footprint.
import type { Project, Vec3 } from '../lib/types'

export type KineticShape = 'ball' | 'cylinder' | 'square' | 'square-frame' | 'ring' | 'triangle' | 'bar' | 'cube' | 'pyramid' | 'hexagon' | 'diamond' | 'teardrop' | 'star' | 'disc'
export const SHAPES: { id: KineticShape; name: string; kgPerM: number }[] = [
  { id: 'ball', name: 'Ball / sphere', kgPerM: 6 }, { id: 'cylinder', name: 'Cylinder / tube (vertical)', kgPerM: 4 },
  { id: 'bar', name: 'Bar / batten (horizontal)', kgPerM: 3 }, { id: 'square', name: 'Square panel', kgPerM: 8 },
  { id: 'square-frame', name: 'Square frame', kgPerM: 3 }, { id: 'ring', name: 'Ring / circle frame', kgPerM: 3 },
  { id: 'triangle', name: 'Triangle frame', kgPerM: 3 }, { id: 'disc', name: 'Disc', kgPerM: 6 },
  { id: 'cube', name: 'Cube', kgPerM: 10 }, { id: 'pyramid', name: 'Pyramid / cone', kgPerM: 7 },
  { id: 'hexagon', name: 'Hexagon panel', kgPerM: 7 }, { id: 'diamond', name: 'Diamond (octahedron)', kgPerM: 7 },
  { id: 'teardrop', name: 'Teardrop', kgPerM: 6 }, { id: 'star', name: 'Star', kgPerM: 5 }
]

/** Indicative winch classes: enter the maker's figures for the units you use. */
export interface WinchType { id: string; name: string; maxKg: number; maxDropM: number; speedMps: number; bodyKg: number; powerW: number }
export const WINCHES: WinchType[] = [
  { id: 'kw-light', name: 'Kinetic winch, light (pixel balls, small tubes)', maxKg: 3, maxDropM: 8, speedMps: 0.6, bodyKg: 4, powerW: 40 },
  { id: 'kw-medium', name: 'Kinetic winch, medium', maxKg: 10, maxDropM: 12, speedMps: 0.8, bodyKg: 8, powerW: 80 },
  { id: 'kw-heavy', name: 'Kinetic winch, heavy (frames, panels, bars)', maxKg: 30, maxDropM: 15, speedMps: 1, bodyKg: 16, powerW: 150 },
  { id: 'kw-auto', name: 'Automation point hoist (variable speed)', maxKg: 250, maxDropM: 20, speedMps: 0.4, bodyKg: 35, powerW: 750 }
]
export const findWinch = (id: string) => WINCHES.find((w) => w.id === id) ?? WINCHES[1]

export type Formation = 'flat' | 'wave-x' | 'wave-y' | 'ripple' | 'tilt' | 'dome' | 'bowl' | 'pyramid' | 'chevron' | 'checker' | 'spiral' | 'random'
export const FORMATIONS: { id: Formation; name: string }[] = [
  { id: 'flat', name: 'Flat' }, { id: 'wave-x', name: 'Wave across' }, { id: 'wave-y', name: 'Wave up/downstage' }, { id: 'ripple', name: 'Ripple from centre' },
  { id: 'tilt', name: 'Tilted plane' }, { id: 'dome', name: 'Dome (centre low)' }, { id: 'bowl', name: 'Bowl (edges low)' }, { id: 'pyramid', name: 'Pyramid' },
  { id: 'chevron', name: 'V / chevron' }, { id: 'checker', name: 'Checkerboard' }, { id: 'spiral', name: 'Spiral' }, { id: 'random', name: 'Random drift' }
]
export interface KineticKey { id: string; t: number; fade: number; formation: Formation; level: number; amp: number; rate: number; wavelength: number; angle: number; colour: string; colour2: string }
export interface KineticArray {
  id: string; name: string; winchId: string; shape: KineticShape; sizeM: number; elementKg: number
  pixels: number; colourMode: 'rgb' | 'rgbw' | 'white'
  origin: Vec3; rows: number; cols: number; spacingX: number; spacingY: number; rotZ: number
  minHeightM: number; homeDrop: number; universe: number; address: number
  keys: KineticKey[]
}

export function newKey(t = 0, formation: Formation = 'flat'): KineticKey {
  return { id: Math.random().toString(36).slice(2, 10), t, fade: 5, formation, level: 0.5, amp: 0.15, rate: 0.08, wavelength: 6, angle: 0, colour: '#ffffff', colour2: '#2f7dff' }
}
export function newArray(p: Project, at: Vec3, n = 0): KineticArray {
  return { id: Math.random().toString(36).slice(2, 10), name: `Kinetic array ${n + 1}`, winchId: 'kw-light', shape: 'ball', sizeM: 0.3, elementKg: 1.5, pixels: 1, colourMode: 'rgb',
    origin: at, rows: 4, cols: 8, spacingX: 1, spacingY: 1, rotZ: 0, minHeightM: 2.5, homeDrop: 0.3, universe: Math.max(1, ...p.objects.filter((o) => o.kind === 'fixture').map((o) => (o.kind === 'fixture' ? o.universe : 0))) + 1, address: 1, keys: [{ ...newKey(0, 'flat'), fade: 15 }, { ...newKey(20, 'wave-x'), fade: 8 }] }
}

export const footprint = (a: KineticArray) => 3 + a.pixels * (a.colourMode === 'rgbw' ? 4 : a.colourMode === 'white' ? 1 : 3) // 16-bit position + speed + colour

export interface Winch { i: number; j: number; n: number; pos: Vec3; local: { x: number; y: number }; universe: number; address: number }
export function winches(a: KineticArray): Winch[] {
  const out: Winch[] = []
  const c = Math.cos((a.rotZ * Math.PI) / 180), s = Math.sin((a.rotZ * Math.PI) / 180)
  const fp = footprint(a)
  let u = a.universe, ad = a.address
  for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) {
    const x = (j - (a.cols - 1) / 2) * a.spacingX, y = (i - (a.rows - 1) / 2) * a.spacingY
    if (ad + fp - 1 > 512) { u++; ad = 1 }
    out.push({ i, j, n: out.length + 1, local: { x, y }, pos: { x: a.origin.x + x * c - y * s, y: a.origin.y + x * s + y * c, z: a.origin.z }, universe: u, address: ad })
    ad += fp
  }
  return out
}

/** Height the elements can travel: winch drop, down to the lowest allowed height. */
export const usableDrop = (a: KineticArray) => Math.max(0, Math.min(findWinch(a.winchId).maxDropM, a.origin.z - a.minHeightM - a.sizeM))

function shapeOf(k: KineticKey, a: KineticArray, w: Winch, t: number): number {
  const hx = Math.max(0.5, ((a.cols - 1) * a.spacingX) / 2), hy = Math.max(0.5, ((a.rows - 1) * a.spacingY) / 2)
  const { x, y } = w.local, r = Math.hypot(x / hx, y / hy) / Math.SQRT2, ph = 2 * Math.PI * k.rate * t, lam = Math.max(0.1, k.wavelength)
  switch (k.formation) {
    case 'flat': return 0
    case 'wave-x': return Math.sin((2 * Math.PI * x) / lam - ph)
    case 'wave-y': return Math.sin((2 * Math.PI * y) / lam - ph)
    case 'ripple': return Math.sin((2 * Math.PI * Math.hypot(x, y)) / lam - ph)
    case 'tilt': { const A = (k.angle * Math.PI) / 180; return (x * Math.cos(A) + y * Math.sin(A)) / Math.hypot(hx, hy) }
    case 'dome': return 1 - 2 * r * r
    case 'bowl': return 2 * r * r - 1
    case 'pyramid': return 1 - 2 * Math.max(Math.abs(x) / hx, Math.abs(y) / hy)
    case 'chevron': return (2 * Math.abs(x)) / hx - 1
    case 'checker': return ((w.i + w.j) % 2 ? 1 : -1) * Math.cos(ph)
    case 'spiral': return Math.sin(Math.atan2(y, x) + (2 * Math.PI * Math.hypot(x, y)) / lam - ph)
    case 'random': { const sd = w.n * 12.9898; return 0.6 * Math.sin(sd + ph) + 0.4 * Math.sin(sd * 1.7 + ph * 1.9) }
  }
}
const ease = (u: number) => u * u * (3 - 2 * u)
const mixHex = (a: string, b: string, u: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * u).toString(16).padStart(2, '0')).join('')
}

/** Drop (m below the winch) and colour of every element at show time t. */
export function kineticState(a: KineticArray, t: number, ws = winches(a)): { drop: number; colour: string }[] {
  const usable = usableDrop(a)
  const keys = [...a.keys].sort((x, y) => x.t - y.t)
  const one = (k: KineticKey | undefined, w: Winch) => {
    if (!k) return { drop: Math.min(usable, a.homeDrop), colour: '#000000' }
    const v = shapeOf(k, a, w, t - k.t)
    return { drop: Math.max(0, Math.min(usable, k.level * usable + k.amp * usable * v)), colour: mixHex(k.colour, k.colour2, (v + 1) / 2) }
  }
  let ki = -1
  for (let i = 0; i < keys.length; i++) if (keys[i].t <= t) ki = i
  const cur = keys[ki], prev = keys[ki - 1]
  const u = cur && cur.fade > 0 ? Math.min(1, (t - cur.t) / cur.fade) : 1
  return ws.map((w) => {
    const b = one(cur, w)
    if (u >= 1 || !cur) return b
    const p = one(prev, w), e = ease(u)
    return { drop: p.drop + (b.drop - p.drop) * e, colour: mixHex(p.colour, b.colour, e) }
  })
}

export interface KineticCheck { level: 'error' | 'warn'; text: string }
export function checkKinetic(p: Project, a: KineticArray, attachedTo: (pos: Vec3) => string | undefined): KineticCheck[] {
  const out: KineticCheck[] = []
  const w = findWinch(a.winchId), ws = winches(a)
  if (a.elementKg > w.maxKg) out.push({ level: 'error', text: `Each ${a.shape} weighs ${a.elementKg} kg, over the winch's ${w.maxKg} kg.` })
  if (usableDrop(a) <= 0) out.push({ level: 'error', text: `No travel: the array is mounted at ${a.origin.z.toFixed(1)} m, too low for elements of ${a.sizeM} m to stay above ${a.minHeightM} m.` })
  const width = a.shape === 'bar' ? a.sizeM : a.sizeM
  if (width > Math.min(a.cols > 1 ? a.spacingX : Infinity, a.rows > 1 ? a.spacingY : Infinity) - 0.05) out.push({ level: 'error', text: `Elements ${a.sizeM} m across on ${Math.min(a.spacingX, a.spacingY)} m spacing will touch when they pass each other.` })
  // speed through the timeline
  const end = Math.max(0, ...a.keys.map((k) => k.t + Math.max(k.fade, 10)))
  let prev = kineticState(a, 0, ws), worst = 0, worstT = 0
  for (let t = 0.1; t <= end; t += 0.1) {
    const st = kineticState(a, t, ws)
    for (let i = 0; i < st.length; i++) { const v = Math.abs(st[i].drop - prev[i].drop) / 0.1; if (v > worst) { worst = v; worstT = t } }
    prev = st
  }
  if (worst > w.speedMps * 1.001) out.push({ level: 'warn', text: `Elements need ${worst.toFixed(2)} m/s at ${worstT.toFixed(1)} s; the winch does ${w.speedMps} m/s. Lengthen the fade, slow the rate or reduce the amplitude.` })
  const loose = ws.filter((x) => !attachedTo(x.pos)).length
  if (loose) out.push({ level: 'warn', text: `${loose} of ${ws.length} winches are not on a truss: their ${(w.bodyKg + a.elementKg).toFixed(1)} kg each goes straight to the roof.` })
  // patch clashes with fixtures
  const used = new Map<number, [number, number][]>()
  for (const o of p.objects) if (o.kind === 'fixture') { const fp = p.fixtureTypes[o.typeId]?.modes.find((m) => m.name === o.mode)?.footprint ?? 1; (used.get(o.universe) ?? used.set(o.universe, []).get(o.universe)!).push([o.address, o.address + fp - 1]) }
  const fp = footprint(a)
  const clash = ws.find((x) => (used.get(x.universe) ?? []).some(([s0, s1]) => x.address <= s1 && x.address + fp - 1 >= s0))
  if (clash) out.push({ level: 'error', text: `Winch ${clash.n} at ${clash.universe}.${clash.address} overlaps a fixture's DMX addresses.` })
  if (a.minHeightM < 2.5) out.push({ level: 'warn', text: `Elements can come down to ${a.minHeightM} m: keep them out of reach over audience and crew, or fence the area below.` })
  return out
}

/** Position track for programming the winch controller: one row per frame, one column per winch (metres of drop). */
export function positionCsv(a: KineticArray, fps = 25, from = 0, to?: number) {
  const ws = winches(a)
  const end = to ?? Math.max(0, ...a.keys.map((k) => k.t + Math.max(k.fade, 10)))
  const lines = ['time_s,' + ws.map((w) => `W${w.n}`).join(',')]
  for (let f = Math.round(from * fps); f <= Math.round(end * fps); f++) {
    const t = f / fps
    lines.push(t.toFixed(3) + ',' + kineticState(a, t, ws).map((s) => s.drop.toFixed(3)).join(','))
  }
  return lines.join('\n')
}
export function patchCsv(a: KineticArray) {
  const fp = footprint(a)
  return ['Winch,Row,Column,Universe,Address,Channels,x,y'].concat(winches(a).map((w) => `W${w.n},${w.i + 1},${w.j + 1},${w.universe},${w.address},${fp},${w.pos.x.toFixed(2)},${w.pos.y.toFixed(2)}`)).join('\n')
}
