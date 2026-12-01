// Procedural 3D models for the stage object library, authored in real metres.
// B converts metre positions/sizes (z measured up from the floor) into the normalised FurniturePart format,
// so every model still scales with its object size.
import type { Vec3 } from '../lib/types'
import type { FurniturePart, PartFinish, PartShape } from './furniture'

export type V3 = [number, number, number]
export interface Ext { r?: V3; t?: number; f?: PartFinish }
const R2D = 180 / Math.PI

// ---------- colours ----------
export const C = {
  black: '#1c1d20', ink: '#121316', metal: '#8d939b', chrome: '#c9ced4', alu: '#b4b9bf', wood: '#8a6440', oak: '#b88a57', walnut: '#5e3f27',
  cloth: '#ece9e2', grey: '#4b4f56', grille: '#2a2c30', skin: '#c9a07e', skin2: '#8d5f43', denim: '#3b4e6b', shell: '#7a1f22', cymbal: '#c9a548',
  green: '#3f7a3a', leaf: '#2f6b35', terra: '#9b5a3c', ivory: '#f2efe6', gold: '#c9a24d', rubber: '#26272a', screen: '#3d6fb3', led: '#46d17a',
  red: '#b8322f', amber: '#e0a030', blue: '#2d6fb0', plaster: '#d4cfc5', concrete: '#a9a59d', glass: '#a9cbe0', yellow: '#e0b62c'
}

export class B {
  parts: FurniturePart[] = []
  constructor(public S: Vec3) {}
  add(shape: PartShape, color: string, c: V3, s: V3, e: Ext = {}): this {
    const S = this.S
    this.parts.push({
      pos: { x: c[0] / S.x, y: c[1] / S.y, z: c[2] / S.z - 0.5 },
      size: { x: Math.max(1e-4, s[0] / S.x), y: Math.max(1e-4, s[1] / S.y), z: Math.max(1e-4, s[2] / S.z) },
      ...(shape !== 'box' ? { shape } : {}), color,
      ...(e.r && (e.r[0] || e.r[1] || e.r[2]) ? { rot: { x: e.r[0], y: e.r[1], z: e.r[2] } } : {}),
      ...(e.t !== undefined ? { taper: e.t } : {}), ...(e.f ? { finish: e.f } : {})
    })
    return this
  }
  box(col: string, c: V3, s: V3, e?: Ext) { return this.add('box', col, c, s, e) }
  rbox(col: string, c: V3, s: V3, e?: Ext) { return this.add('rbox', col, c, s, e) }
  cyl(col: string, c: V3, s: V3, e?: Ext) { return this.add('cyl', col, c, s, e) }
  sph(col: string, c: V3, s: V3, e?: Ext) { return this.add('sph', col, c, s, e) }
  /** A cylinder (or capsule/cone) running from a to b. */
  rod(col: string, a: V3, b: V3, dia: number, e: Ext & { shape?: PartShape; dia2?: number } = {}) {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const L = Math.hypot(...d) || 1e-3
    const ry = Math.acos(Math.max(-1, Math.min(1, d[2] / L))) * R2D
    const rz = Math.atan2(d[1], d[0]) * R2D
    return this.add(e.shape ?? 'cyl', col, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [e.dia2 ?? dia, dia, L], { ...e, r: [0, ry, rz] })
  }
  /** Ring lying flat (axis up) or, with face='y', facing the audience. */
  ring(col: string, c: V3, dia: number, thick: number, face: 'z' | 'y' | 'x' = 'z', e: Ext = {}) {
    return this.add('torus', col, c, [dia, dia, thick], { ...e, r: face === 'y' ? [90, 0, 0] : face === 'x' ? [0, 90, 0] : e.r })
  }
  /** Three splayed legs from a hub down to the floor (tripod stands). */
  tripod(col: string, x: number, y: number, hubZ: number, spread: number, dia = 0.02, f: PartFinish = 'metal') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2
      this.rod(col, [x, y, hubZ], [x + Math.cos(a) * spread, y + Math.sin(a) * spread, 0.01], dia, { f })
    }
    return this
  }
  /** Drum: shell, batter head and two hoops; tilt in degrees towards the player (+Y). */
  drum(col: string, c: V3, dia: number, depth: number, tilt = 0) {
    const a = -tilt / R2D
    const ax: V3 = [0, -Math.sin(a), Math.cos(a)]
    const at = (k: number): V3 => [c[0] + ax[0] * k, c[1] + ax[1] * k, c[2] + ax[2] * k]
    this.cyl(col, c, [dia, dia, depth], { r: [a * R2D, 0, 0], f: 'gloss' })
    this.cyl(C.ivory, at(depth / 2), [dia * 0.97, dia * 0.97, 0.006], { r: [a * R2D, 0, 0] })
    this.add('torus', C.chrome, at(depth / 2), [dia * 1.03, dia * 1.03, 0.018], { r: [a * R2D, 0, 0], f: 'metal' })
    this.add('torus', C.chrome, at(-depth / 2), [dia * 1.03, dia * 1.03, 0.018], { r: [a * R2D, 0, 0], f: 'metal' })
    return this
  }
  cymbal(c: V3, dia: number, tilt: V3 = [0, 0, 0]) {
    return this.add('cone', C.cymbal, c, [dia, dia, dia * 0.07], { r: tilt, f: 'metal' })
  }
  /** Four legs at the corners of a w × d rectangle. */
  legs(col: string, w: number, d: number, h: number, dia: number, opts: { shape?: PartShape; taper?: number; splay?: number; f?: PartFinish } = {}) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const s = opts.splay ?? 0
      this.rod(col, [sx * w / 2, sy * d / 2, h], [sx * (w / 2 + s), sy * (d / 2 + s), 0], dia, { shape: opts.shape ?? (opts.taper !== undefined ? 'cyl' : 'cyl'), t: opts.taper, f: opts.f })
    }
    return this
  }
}
export const mk = (S: Vec3, fn: (b: B) => void): FurniturePart[] => { const b = new B(S); fn(b); return b.parts }

// ---------- furniture ----------
export const rectTable = (S: Vec3, top: string, leg: string, clothed = false) => mk(S, (b) => {
  const h = S.z
  if (clothed) {
    b.rbox(top, [0, 0, h - 0.015], [S.x, S.y, 0.03], { f: 'fabric' })
    b.box(top, [0, -S.y / 2 + 0.005, h / 2], [S.x, 0.01, h - 0.02], { f: 'fabric' })
    b.box(top, [-S.x / 2 + 0.005, 0, h / 2], [0.01, S.y, h - 0.02], { f: 'fabric' })
    b.box(top, [S.x / 2 - 0.005, 0, h / 2], [0.01, S.y, h - 0.02], { f: 'fabric' })
    return
  }
  b.rbox(top, [0, 0, h - 0.02], [S.x, S.y, 0.04], { f: 'satin' })
  b.box(C.grey, [0, 0, h - 0.06], [S.x - 0.12, S.y - 0.1, 0.04])
  b.legs(leg, S.x - 0.16, S.y - 0.14, h - 0.08, 0.035, { f: 'metal' })
  b.rod(leg, [-(S.x - 0.16) / 2, 0, 0.18], [(S.x - 0.16) / 2, 0, 0.18], 0.022, { f: 'metal' })
  for (const sx of [-1, 1]) b.rod(leg, [sx * (S.x - 0.16) / 2, -(S.y - 0.14) / 2, 0.18], [sx * (S.x - 0.16) / 2, (S.y - 0.14) / 2, 0.18], 0.022, { f: 'metal' })
})

export const roundTable = (S: Vec3, top: string, base: string, standing = false) => mk(S, (b) => {
  const h = S.z
  b.cyl(top, [0, 0, h - 0.02], [S.x, S.y, 0.04], { f: 'satin' })
  b.cyl(base, [0, 0, h - 0.06], [S.x * 0.35, S.y * 0.35, 0.04], { f: 'metal' })
  b.cyl(base, [0, 0, h / 2], [0.07, 0.07, h - 0.1], { f: 'metal' })
  const r = Math.min(S.x, standing ? 0.6 : 0.7) / 2
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; b.rod(base, [0, 0, 0.06], [Math.cos(a) * r, Math.sin(a) * r, 0.015], 0.04, { f: 'metal' }) }
  b.cyl(base, [0, 0, 0.05], [0.12, 0.12, 0.1], { f: 'metal' })
})

export const clothedRound = (S: Vec3, cloth: string, setting = true) => mk(S, (b) => {
  const h = S.z
  b.cyl(cloth, [0, 0, h / 2], [S.x, S.y, h], { t: 0.93, f: 'fabric' })
  b.cyl(cloth, [0, 0, h - 0.01], [S.x * 0.94, S.y * 0.94, 0.02], { f: 'fabric' })
  b.ring(cloth, [0, 0, 0.02], S.x * 1.0, 0.04, 'z', { f: 'fabric' })
  if (!setting) return
  const n = 8, r = S.x * 0.36
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    b.cyl(C.ivory, [Math.cos(a) * r, Math.sin(a) * r, h + 0.006], [0.27, 0.27, 0.012], { f: 'gloss' })
    b.rod(C.glass, [Math.cos(a + 0.25) * r * 0.82, Math.sin(a + 0.25) * r * 0.82, h], [Math.cos(a + 0.25) * r * 0.82, Math.sin(a + 0.25) * r * 0.82, h + 0.16], 0.07, { f: 'glass', t: 1.2 })
  }
  b.cyl(C.ivory, [0, 0, h + 0.1], [0.14, 0.14, 0.2], { t: 1.3, f: 'glass' })
  b.sph('#c45b8a', [0, 0, h + 0.25], [0.26, 0.26, 0.18], { f: 'fabric' })
})

export const spandexBar = (S: Vec3, col: string) => mk(S, (b) => {
  const h = S.z
  b.cyl(col, [0, 0, h - 0.015], [S.x, S.y, 0.03], { f: 'fabric' })
  b.cyl(col, [0, 0, h * 0.72], [S.x * 0.98, S.y * 0.98, h * 0.53], { t: 0.28, f: 'fabric' })  // top cone narrowing down... drawn upside: taper makes top narrow
  b.cyl(col, [0, 0, h * 0.72], [S.x * 0.28, S.y * 0.28, h * 0.53], { t: 3.5, f: 'fabric' })
  b.cyl(col, [0, 0, h * 0.23], [S.x * 0.9, S.y * 0.9, h * 0.46], { t: 0.3, f: 'fabric' })
})

export const stackChair = (S: Vec3, seat: string, frame: string) => mk(S, (b) => {
  const sh = 0.46, w = S.x, d = S.y
  b.rbox(seat, [0, -0.02, sh], [w - 0.02, d * 0.82, 0.06], { f: 'fabric' })
  b.rbox(seat, [0, d / 2 - 0.05, sh + 0.24], [w - 0.04, 0.05, Math.min(0.38, S.z - sh - 0.08)], { r: [-8, 0, 0], f: 'fabric' })
  for (const sx of [-1, 1]) {
    b.rod(frame, [sx * (w / 2 - 0.03), -d / 2 + 0.05, sh - 0.03], [sx * (w / 2 - 0.02), -d / 2 + 0.02, 0], 0.02, { f: 'metal' })
    b.rod(frame, [sx * (w / 2 - 0.03), d / 2 - 0.08, sh - 0.03], [sx * (w / 2 - 0.02), d / 2 - 0.02, 0], 0.02, { f: 'metal' })
    b.rod(frame, [sx * (w / 2 - 0.03), d / 2 - 0.08, sh - 0.03], [sx * (w / 2 - 0.03), d / 2 - 0.02, S.z - 0.02], 0.02, { f: 'metal' })
  }
})

export const chiavari = (S: Vec3, col: string, pad = C.ivory) => mk(S, (b) => {
  const sh = 0.45, w = S.x, d = S.y
  b.rbox(pad, [0, -0.01, sh + 0.035], [w - 0.06, d * 0.78, 0.05], { f: 'fabric' })
  b.box(col, [0, -0.01, sh], [w - 0.03, d * 0.82, 0.03], { f: 'gloss' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.rod(col, [sx * (w / 2 - 0.03), sy * (d / 2 - 0.05), sh], [sx * (w / 2 - 0.015), sy * (d / 2 - 0.02), 0], 0.025, { f: 'gloss', t: 0.8 })
  for (const sx of [-1, 1]) b.rod(col, [sx * (w / 2 - 0.03), d / 2 - 0.05, sh], [sx * (w / 2 - 0.04), d / 2 - 0.02, S.z], 0.022, { f: 'gloss' })
  for (const z of [0.58, 0.72, S.z - 0.03]) b.rod(col, [-(w / 2 - 0.04), d / 2 - 0.03, z], [w / 2 - 0.04, d / 2 - 0.03, z], 0.018, { f: 'gloss' })
  for (const x of [-0.06, 0.06]) b.rod(col, [x, d / 2 - 0.03, 0.58], [x, d / 2 - 0.03, S.z - 0.03], 0.014, { f: 'gloss' })
  for (const z of [0.12, 0.22]) b.rod(col, [-(w / 2 - 0.03), -(d / 2 - 0.04), z], [w / 2 - 0.03, -(d / 2 - 0.04), z], 0.014, { f: 'gloss' })
})

export const foldingChair = (S: Vec3, col: string, frame: string) => mk(S, (b) => {
  const sh = 0.45, w = S.x, d = S.y
  b.rbox(col, [0, 0, sh], [w - 0.04, d * 0.72, 0.04], { f: 'satin' })
  b.rbox(col, [0, d / 2 - 0.06, S.z - 0.12], [w - 0.06, 0.03, 0.18], { r: [-10, 0, 0], f: 'satin' })
  for (const sx of [-1, 1]) {
    b.rod(frame, [sx * (w / 2 - 0.02), d / 2 - 0.05, S.z], [sx * (w / 2 - 0.02), -d / 2 + 0.03, 0], 0.022, { f: 'metal' })
    b.rod(frame, [sx * (w / 2 - 0.04), -d / 2 + 0.06, sh], [sx * (w / 2 - 0.04), d / 2 - 0.02, 0], 0.02, { f: 'metal' })
  }
  b.rod(frame, [-(w / 2 - 0.02), -d / 2 + 0.08, 0.1], [w / 2 - 0.02, -d / 2 + 0.08, 0.1], 0.016, { f: 'metal' })
})

export const barStool = (S: Vec3, seat: string, frame: string, back = false) => mk(S, (b) => {
  const h = S.z - (back ? 0.32 : 0)
  b.cyl(seat, [0, 0, h - 0.04], [S.x, S.y, 0.08], { f: 'fabric' })
  b.add('hemi', seat, [0, 0, h + 0.005], [S.x * 0.96, S.y * 0.96, 0.03], { f: 'fabric' })
  b.cyl(frame, [0, 0, h / 2], [0.05, 0.05, h - 0.08], { f: 'metal' })
  b.ring(frame, [0, 0, h * 0.36], S.x * 0.8, 0.02, 'z', { f: 'metal' })
  b.cyl(frame, [0, 0, 0.012], [S.x * 0.95, S.y * 0.95, 0.024], { t: 0.85, f: 'metal' })
  if (back) { b.rbox(seat, [0, S.y / 2 - 0.05, S.z - 0.14], [S.x * 0.9, 0.05, 0.24], { r: [-10, 0, 0], f: 'fabric' }); b.rod(frame, [0, S.y / 2 - 0.08, h], [0, S.y / 2 - 0.06, S.z - 0.2], 0.03, { f: 'metal' }) }
})

export const throne = (S: Vec3) => mk(S, (b) => {
  const h = S.z
  b.cyl(C.black, [0, 0, h - 0.05], [S.x, S.y, 0.1], { f: 'fabric' })
  b.add('hemi', C.black, [0, 0, h], [S.x * 0.9, S.y * 0.9, 0.03], { f: 'fabric' })
  b.cyl(C.chrome, [0, 0, h * 0.55], [0.035, 0.035, h * 0.6], { f: 'metal' })
  b.tripod(C.chrome, 0, 0, h * 0.3, S.x * 0.5, 0.022)
})

export const sofa = (S: Vec3, col: string, seats: number) => mk(S, (b) => {
  const arm = 0.16, w = S.x - 2 * arm, d = S.y
  b.rbox(col, [0, 0.02, 0.24], [w, d - 0.04, 0.2], { f: 'fabric' })
  const cw = w / seats
  for (let i = 0; i < seats; i++) {
    const x = -w / 2 + cw * (i + 0.5)
    b.rbox(col, [x, -0.06, 0.4], [cw - 0.02, d - 0.28, 0.13], { f: 'fabric' })
    b.rbox(col, [x, d / 2 - 0.16, 0.6], [cw - 0.03, 0.18, 0.38], { r: [-10, 0, 0], f: 'fabric' })
  }
  b.rbox(col, [0, d / 2 - 0.06, 0.5], [w, 0.12, S.z - 0.1], { f: 'fabric' })
  for (const sx of [-1, 1]) b.rbox(col, [sx * (S.x / 2 - arm / 2), 0, 0.35], [arm, d, 0.6], { f: 'fabric' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.walnut, [sx * (S.x / 2 - 0.08), sy * (d / 2 - 0.08), 0.03], [0.04, 0.04, 0.06], { t: 0.7 })
})

export const ottoman = (S: Vec3, col: string) => mk(S, (b) => {
  b.rbox(col, [0, 0, S.z / 2 + 0.03], [S.x, S.y, S.z - 0.06], { f: 'fabric' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.walnut, [sx * (S.x / 2 - 0.06), sy * (S.y / 2 - 0.06), 0.03], [0.035, 0.035, 0.06])
})

export const lectern = (S: Vec3, col: string) => mk(S, (b) => {
  b.rbox(col, [0, 0.03, (S.z - 0.12) / 2 + 0.04], [S.x * 0.8, S.y * 0.7, S.z - 0.2], { f: 'satin' })
  b.rbox(col, [0, 0, 0.03], [S.x, S.y * 0.9, 0.06], { f: 'satin' })
  b.rbox(col, [0, -0.02, S.z - 0.07], [S.x, S.y * 0.9, 0.05], { r: [18, 0, 0], f: 'satin' })
  b.box(C.chrome, [0, -S.y * 0.35 - 0.005, S.z * 0.65], [S.x * 0.5, 0.01, 0.16], { f: 'metal' })
  // gooseneck mic
  b.rod(C.black, [0.12, -S.y * 0.3, S.z - 0.03], [0.1, -S.y * 0.42, S.z + 0.18], 0.012).sph(C.black, [0.1, -S.y * 0.44, S.z + 0.2], [0.03, 0.05, 0.03])
  b.box(C.amber, [-0.12, -S.y * 0.25, S.z - 0.02], [0.08, 0.02, 0.02], { f: 'glow' })
})

export const counter = (S: Vec3, body: string, top: string) => mk(S, (b) => {
  b.rbox(body, [0, 0.03, S.z / 2 - 0.02], [S.x - 0.04, S.y - 0.06, S.z - 0.04], { f: 'satin' })
  b.rbox(top, [0, -0.02, S.z - 0.02], [S.x, S.y + 0.04, 0.04], { f: 'gloss' })
  b.box(C.black, [0, -S.y / 2 + 0.04, 0.05], [S.x - 0.08, 0.02, 0.1])
  b.box(C.amber, [0, -S.y / 2 + 0.02, S.z - 0.07], [S.x - 0.1, 0.01, 0.015], { f: 'glow' })
})

// ---------- audio ----------
/** Speaker box with grille, handles and optional visible drivers. */
export function speaker(b: B, c: V3, w: number, d: number, h: number, opts: { grille?: string; drivers?: { dia: number; z: number; x?: number }[]; body?: string } = {}) {
  const body = opts.body ?? C.black
  b.rbox(body, c, [w, d, h], { f: 'satin' })
  if (opts.drivers?.length) {
    b.box(C.ink, [c[0], c[1] - d / 2 + 0.004, c[2]], [w * 0.92, 0.008, h * 0.94])
    for (const dr of opts.drivers) {
      const p: V3 = [c[0] + (dr.x ?? 0), c[1] - d / 2 - 0.004, c[2] + dr.z]
      b.ring(C.rubber, p, dr.dia, 0.02, 'y')
      b.add('cone', C.grey, [p[0], p[1] + 0.03, p[2]], [dr.dia * 0.85, dr.dia * 0.85, 0.06], { r: [-90, 0, 0] })
      b.sph(C.ink, [p[0], p[1] - 0.005, p[2]], [dr.dia * 0.22, 0.03, dr.dia * 0.22])
    }
  } else b.box(opts.grille ?? C.grille, [c[0], c[1] - d / 2 - 0.004, c[2]], [w * 0.92, 0.01, h * 0.92], { f: 'fabric' })
  for (const sx of [-1, 1]) b.rbox(C.ink, [c[0] + sx * (w / 2 + 0.006), c[1], c[2] + h * 0.15], [0.014, Math.min(0.14, d * 0.4), 0.05])
  return b
}

export const wedgeMonitor = (S: Vec3, face = C.grille) => mk(S, (b) => {
  b.add('wedge', C.black, [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' })
  const dz = 0.65 * S.z, L = Math.hypot(S.y, dz), a = -Math.asin(dz / L) * R2D
  const nz = S.y / L, ny = dz / L
  b.box(face, [0, ny * 0.006, 0.675 * S.z + nz * 0.006], [S.x * 0.9, L * 0.86, 0.012], { r: [a, 0, 0], f: 'fabric' })
  b.box(C.chrome, [S.x * 0.32, ny * 0.012 + S.y * 0.32, 0.675 * S.z - dz * 0.32 + nz * 0.012], [0.08, 0.02, 0.004], { r: [a, 0, 0], f: 'metal' })
  for (const sx of [-1, 1]) b.rbox(C.ink, [sx * (S.x / 2 + 0.005), -S.y * 0.1, S.z * 0.55], [0.012, 0.12, 0.045])
  b.rbox(C.rubber, [0, 0, 0.008], [S.x * 0.96, S.y * 0.96, 0.016])
})

export const speakerOnPole = (S: Vec3) => mk(S, (b) => {
  const top = 0.62
  speaker(b, [0, 0, S.z - top / 2], 0.4, 0.36, top, { drivers: [{ dia: 0.3, z: -0.12 }, { dia: 0.1, z: 0.2 }] })
  b.cyl(C.black, [0, 0, (S.z - top) / 2 + 0.25], [0.035, 0.035, S.z - top - 0.2], { f: 'metal' })
  b.cyl(C.black, [0, 0, 0.28], [0.05, 0.05, 0.5])
  b.tripod(C.black, 0, 0, 0.5, Math.min(S.x, S.y) / 2 - 0.02, 0.025)
})

export const stack = (S: Vec3, cabs: { h: number; drivers?: { dia: number; z: number; x?: number }[] }[]) => mk(S, (b) => {
  let z = 0.02
  b.rbox(C.rubber, [0, 0, 0.01], [S.x * 0.9, S.y * 0.9, 0.02])
  for (const c of cabs) { speaker(b, [0, 0, z + c.h / 2], S.x, S.y, c.h - 0.005, { drivers: c.drivers }); z += c.h }
})

export const micStand = (S: Vec3, boom: boolean) => mk(S, (b) => {
  const top = boom ? S.z * 0.72 : S.z - 0.08
  b.tripod(C.black, 0, boom ? 0.18 : 0, 0.3, 0.26, 0.016)
  b.cyl(C.black, [0, boom ? 0.18 : 0, 0.3 + (top - 0.3) / 2], [0.02, 0.02, top - 0.3], { f: 'metal' })
  b.cyl(C.black, [0, boom ? 0.18 : 0, top], [0.035, 0.035, 0.04], { f: 'metal' })
  if (boom) {
    b.rod(C.black, [0, 0.38, top - 0.18], [0, -S.y / 2 + 0.08, S.z - 0.08], 0.014, { f: 'metal' })
    b.rod(C.black, [0, -S.y / 2 + 0.08, S.z - 0.08], [0, -S.y / 2 + 0.02, S.z - 0.05], 0.03, { shape: 'capsule' })
    b.sph(C.chrome, [0, -S.y / 2 + 0.01, S.z - 0.04], [0.05, 0.05, 0.05], { f: 'metal' })
  } else {
    b.rod(C.black, [0, 0, top + 0.01], [0, -0.06, top + 0.06], 0.03, { shape: 'capsule' })
    b.sph(C.chrome, [0, -0.08, top + 0.07], [0.05, 0.05, 0.05], { f: 'metal' })
  }
})

export const rackCase = (S: Vec3, units = 6, color = C.black) => mk(S, (b) => {
  b.rbox(color, [0, 0, S.z / 2 + 0.04], [S.x, S.y, S.z - 0.08], { f: 'satin' })
  for (const sx of [-1, 1]) for (const sz of [0.08, S.z - 0.04]) b.box(C.alu, [sx * (S.x / 2 + 0.002), 0, sz], [0.006, S.y + 0.004, 0.04], { f: 'metal' })
  b.box(C.ink, [0, -S.y / 2 - 0.002, S.z / 2 + 0.04], [S.x - 0.08, 0.006, S.z - 0.2])
  const uh = (S.z - 0.26) / units
  for (let i = 0; i < units; i++) {
    const z = 0.16 + uh * (i + 0.5)
    b.box(C.grey, [0, -S.y / 2 - 0.008, z], [S.x - 0.12, 0.012, uh * 0.86], { f: 'satin' })
    b.box(i % 3 === 0 ? C.blue : C.led, [-S.x / 2 + 0.12, -S.y / 2 - 0.016, z], [0.02, 0.004, 0.01], { f: 'glow' })
    b.box(C.ink, [S.x * 0.12, -S.y / 2 - 0.016, z], [S.x * 0.3, 0.004, uh * 0.3], { f: 'screen' })
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add('cylx', C.rubber, [sx * (S.x / 2 - 0.06), sy * (S.y / 2 - 0.06), 0.04], [0.035, 0.08, 0.08])
})

export const roadcase = (S: Vec3, color = C.black) => mk(S, (b) => {
  const wh = 0.1
  b.rbox(color, [0, 0, wh + (S.z - wh) / 2], [S.x, S.y, S.z - wh], { f: 'satin' })
  for (const z of [wh + 0.015, S.z - 0.015, wh + (S.z - wh) * 0.72]) {
    b.box(C.alu, [0, -S.y / 2 - 0.002, z], [S.x + 0.004, 0.006, 0.03], { f: 'metal' })
    b.box(C.alu, [0, S.y / 2 + 0.002, z], [S.x + 0.004, 0.006, 0.03], { f: 'metal' })
    b.box(C.alu, [-S.x / 2 - 0.002, 0, z], [0.006, S.y + 0.004, 0.03], { f: 'metal' })
    b.box(C.alu, [S.x / 2 + 0.002, 0, z], [0.006, S.y + 0.004, 0.03], { f: 'metal' })
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    b.sph(C.chrome, [sx * (S.x / 2 - 0.01), sy * (S.y / 2 - 0.01), S.z - 0.01], [0.04, 0.04, 0.04], { f: 'metal' })
    b.add('cylx', C.rubber, [sx * (S.x / 2 - 0.08), sy * (S.y / 2 - 0.08), 0.045], [0.035, 0.08, 0.08])
    b.box(C.metal, [sx * (S.x / 2 - 0.08), sy * (S.y / 2 - 0.08), 0.09], [0.06, 0.06, 0.02], { f: 'metal' })
  }
  for (const sx of [-1, 1]) b.rbox(C.chrome, [sx * (S.x / 2 + 0.01), 0, S.z * 0.6], [0.015, 0.14, 0.05], { f: 'metal' })
  for (const x of [-S.x * 0.3, S.x * 0.3]) b.box(C.chrome, [x, -S.y / 2 - 0.008, wh + (S.z - wh) * 0.72], [0.06, 0.012, 0.05], { f: 'metal' })
})

// ---------- backline ----------
export const drumKit = (S: Vec3) => mk(S, (b) => {
  // player sits at +Y, audience at −Y
  b.box('#5a2b2b', [0, 0.05, 0.005], [S.x * 0.95, S.y * 0.9, 0.01], { f: 'fabric' }) // rug
  b.add('cyly', C.shell, [0, -0.2, 0.29], [0.56, 0.42, 0.56], { f: 'gloss' }) // kick (axis along Y)
  b.add('cyly', C.ivory, [0, -0.415, 0.29], [0.54, 0.006, 0.54])
  b.add('cyly', C.black, [0, -0.42, 0.29], [0.18, 0.006, 0.18])
  b.ring(C.chrome, [0, -0.41, 0.29], 0.58, 0.03, 'y', { f: 'metal' }).ring(C.chrome, [0, 0.01, 0.29], 0.58, 0.03, 'y', { f: 'metal' })
  for (const sx of [-1, 1]) b.rod(C.chrome, [sx * 0.24, -0.33, 0.14], [sx * 0.36, -0.42, 0.01], 0.014, { f: 'metal' })
  b.box(C.black, [0, 0.08, 0.04], [0.1, 0.28, 0.04], { r: [12, 0, 0], f: 'metal' })
  // rack toms on the kick
  b.rod(C.chrome, [0, -0.2, 0.56], [0, -0.2, 0.68], 0.03, { f: 'metal' })
  b.drum(C.shell, [-0.15, -0.16, 0.78], 0.27, 0.2, 14).drum(C.shell, [0.16, -0.16, 0.8], 0.3, 0.22, 14)
  // snare + stand
  b.drum(C.chrome, [-0.32, 0.12, 0.64], 0.36, 0.14, 6)
  b.cyl(C.chrome, [-0.32, 0.12, 0.3], [0.025, 0.025, 0.56], { f: 'metal' }).tripod(C.chrome, -0.32, 0.12, 0.25, 0.2, 0.016)
  // floor tom
  b.drum(C.shell, [0.42, 0.14, 0.44], 0.4, 0.38, 0)
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.rod(C.chrome, [0.42 + Math.cos(a) * 0.2, 0.14 + Math.sin(a) * 0.2, 0.45], [0.42 + Math.cos(a) * 0.26, 0.14 + Math.sin(a) * 0.26, 0.01], 0.014, { f: 'metal' }) }
  // hi-hat
  b.cyl(C.chrome, [-0.6, 0.0, 0.45], [0.022, 0.022, 0.86], { f: 'metal' }).tripod(C.chrome, -0.6, 0.0, 0.3, 0.2, 0.016)
  b.cymbal([-0.6, 0.0, 0.86], 0.36).cymbal([-0.6, 0.0, 0.89], 0.36, [180, 0, 0])
  // crash on boom
  b.cyl(C.chrome, [-0.5, -0.45, 0.5], [0.022, 0.022, 0.96], { f: 'metal' }).tripod(C.chrome, -0.5, -0.45, 0.32, 0.22, 0.016)
  b.rod(C.chrome, [-0.5, -0.45, 0.98], [-0.42, -0.3, 1.2], 0.016, { f: 'metal' }).cymbal([-0.42, -0.3, 1.22], 0.42, [-12, 10, 0])
  // ride on boom
  b.cyl(C.chrome, [0.62, -0.35, 0.45], [0.022, 0.022, 0.86], { f: 'metal' }).tripod(C.chrome, 0.62, -0.35, 0.3, 0.22, 0.016)
  b.rod(C.chrome, [0.62, -0.35, 0.88], [0.55, -0.15, 1.04], 0.016, { f: 'metal' }).cymbal([0.55, -0.15, 1.06], 0.52, [-8, -8, 0])
  // throne
  b.cyl(C.black, [0, 0.45, 0.55], [0.36, 0.36, 0.1], { f: 'fabric' }).cyl(C.chrome, [0, 0.45, 0.3], [0.035, 0.035, 0.45], { f: 'metal' }).tripod(C.chrome, 0, 0.45, 0.2, 0.24, 0.02)
})

export const electronicKit = (S: Vec3) => mk(S, (b) => {
  b.rod(C.chrome, [-0.5, 0.0, 0.0], [-0.5, 0.0, 0.9], 0.04, { f: 'metal' }).rod(C.chrome, [0.5, 0.0, 0.0], [0.5, 0.0, 0.9], 0.04, { f: 'metal' })
  b.rod(C.chrome, [-0.5, 0.0, 0.62], [0.5, 0.0, 0.62], 0.04, { f: 'metal' }).rod(C.chrome, [-0.5, -0.25, 0.4], [0.5, -0.25, 0.4], 0.04, { f: 'metal' })
  for (const sx of [-1, 1]) b.rod(C.chrome, [sx * 0.5, -0.3, 0.02], [sx * 0.5, 0.3, 0.02], 0.04, { f: 'metal' })
  for (const [x, y, z, dd] of [[-0.18, -0.08, 0.78, 0.22], [0.12, -0.08, 0.8, 0.22], [0.42, 0.12, 0.55, 0.28], [-0.3, 0.15, 0.62, 0.3]] as const) b.cyl(C.black, [x, y, z], [dd, dd, 0.05], { r: [-12, 0, 0] }).cyl(C.grey, [x, y, z + 0.026], [dd * 0.92, dd * 0.92, 0.006], { r: [-12, 0, 0], f: 'fabric' })
  b.cymbal([-0.5, 0.0, 1.0], 0.3).cymbal([0.5, -0.1, 1.05], 0.36)
  b.add('cyly', C.black, [0, -0.15, 0.2], [0.24, 0.2, 0.3])
  b.rbox(C.black, [-0.3, -0.3, 0.92], [0.24, 0.08, 0.16], { r: [-30, 0, 0] }).box(C.screen, [-0.3, -0.33, 0.95], [0.12, 0.004, 0.05], { r: [-30, 0, 0], f: 'screen' })
  b.cyl(C.black, [0, 0.42, 0.52], [0.34, 0.34, 0.09], { f: 'fabric' }).tripod(C.chrome, 0, 0.42, 0.2, 0.22, 0.02).cyl(C.chrome, [0, 0.42, 0.3], [0.03, 0.03, 0.42], { f: 'metal' })
})

export const grandPiano = (S: Vec3) => mk(S, (b) => {
  const z = 0.62, ch = 0.3
  // case: straight bass side on −X, curved treble side on +X, keyboard at −Y (audience sees the curve)
  b.rbox(C.black, [0, -0.5, z + ch / 2], [S.x, 1.0, ch], { f: 'gloss' })
  b.cyl(C.black, [0.1, 0.15, z + ch / 2], [S.x - 0.2, 1.1, ch], { f: 'gloss' })
  b.cyl(C.black, [-0.2, 0.55, z + ch / 2], [0.9, 0.9, ch], { f: 'gloss' })
  b.box(C.black, [-S.x / 2 + 0.25, 0.3, z + ch / 2], [0.5, 1.4, ch], { f: 'gloss' })
  // lid propped open on the treble side
  b.box(C.black, [0.12, -0.05, z + ch + 0.36], [S.x * 0.92, 1.85, 0.02], { r: [0, -32, 0], f: 'gloss' })
  b.rod(C.black, [0.55, -0.1, z + ch], [0.5, -0.1, z + ch + 0.55], 0.02)
  // keys and cheeks
  b.box(C.black, [0, -S.y / 2 + 0.17, z - 0.02], [S.x - 0.08, 0.3, 0.06], { f: 'gloss' })
  b.box(C.ivory, [0, -S.y / 2 + 0.12, z + 0.025], [S.x - 0.2, 0.15, 0.025], { f: 'satin' })
  for (let i = 0; i < 36; i++) if (![2, 6, 9, 13].includes(i % 7 === 0 ? 2 : i % 7)) b.box(C.ink, [-S.x / 2 + 0.12 + i * ((S.x - 0.24) / 36), -S.y / 2 + 0.14, z + 0.045], [0.012, 0.09, 0.015], { f: 'gloss' })
  for (const sx of [-1, 1]) b.box(C.black, [sx * (S.x / 2 - 0.05), -S.y / 2 + 0.12, z + 0.05], [0.08, 0.2, 0.1], { f: 'gloss' })
  b.box(C.black, [0, -S.y / 2 + 0.32, z + ch + 0.13], [0.8, 0.02, 0.24], { r: [-15, 0, 0], f: 'gloss' }) // music desk
  // legs, casters, lyre and pedals
  for (const [x, y] of [[-S.x / 2 + 0.12, -S.y / 2 + 0.2], [S.x / 2 - 0.12, -S.y / 2 + 0.2], [-0.1, S.y / 2 - 0.25]] as const) {
    b.cyl(C.black, [x, y, z / 2 + 0.04], [0.11, 0.11, z - 0.08], { t: 0.7, f: 'gloss' }).sph(C.chrome, [x, y, 0.035], [0.06, 0.06, 0.06], { f: 'metal' })
  }
  b.box(C.black, [0, -S.y / 2 + 0.4, 0.3], [0.2, 0.04, 0.5], { f: 'gloss' })
  for (const x of [-0.05, 0, 0.05]) b.box(C.gold, [x, -S.y / 2 + 0.34, 0.06], [0.03, 0.1, 0.012], { f: 'metal' })
})

export const uprightPiano = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.black, [0, 0.12, S.z / 2], [S.x, S.y - 0.24, S.z], { f: 'gloss' })
  b.box(C.black, [0, -0.12, 0.69], [S.x, 0.3, 0.06], { f: 'gloss' })
  b.box(C.ivory, [0, -0.16, 0.73], [S.x - 0.12, 0.15, 0.025], { f: 'satin' })
  for (let i = 0; i < 36; i++) if (i % 7 !== 2 && i % 7 !== 6) b.box(C.ink, [-S.x / 2 + 0.1 + i * ((S.x - 0.2) / 36), -0.14, 0.75], [0.012, 0.09, 0.015], { f: 'gloss' })
  for (const sx of [-1, 1]) { b.box(C.black, [sx * (S.x / 2 - 0.04), -0.12, 0.75], [0.07, 0.3, 0.12], { f: 'gloss' }); b.rbox(C.black, [sx * (S.x / 2 - 0.05), -S.y / 2 + 0.08, 0.35], [0.06, 0.06, 0.66], { f: 'gloss' }) }
  b.box(C.black, [0, -0.02, 1.0], [S.x * 0.6, 0.02, 0.2], { r: [-10, 0, 0], f: 'gloss' })
  for (const x of [-0.05, 0, 0.05]) b.box(C.gold, [x, -0.08, 0.06], [0.03, 0.1, 0.012], { f: 'metal' })
})

export const keyboardStand = (S: Vec3, tiers: 1 | 2) => mk(S, (b) => {
  const z1 = tiers === 2 ? 0.82 : 0.86
  const kbd = (y: number, z: number, w: number) => {
    b.rbox(C.black, [0, y, z], [w, 0.32, 0.1], { f: 'satin' })
    b.box(C.ivory, [0, y - 0.07, z + 0.045], [w - 0.16, 0.14, 0.02], { f: 'satin' })
    for (let i = 0; i < 30; i++) if (i % 7 !== 2 && i % 7 !== 6) b.box(C.ink, [-(w - 0.16) / 2 + 0.02 + i * ((w - 0.2) / 30), y - 0.05, z + 0.058], [0.011, 0.08, 0.012])
    b.box(C.screen, [0.25, y + 0.07, z + 0.052], [0.12, 0.05, 0.004], { f: 'screen' })
    for (let i = 0; i < 6; i++) b.cyl(C.grey, [-0.45 + i * 0.05, y + 0.08, z + 0.06], [0.02, 0.02, 0.02])
  }
  kbd(-0.05, z1, S.x - 0.05)
  if (tiers === 2) { kbd(0.18, S.z - 0.08, S.x - 0.2); for (const sx of [-1, 1]) b.rod(C.metal, [sx * 0.35, 0.02, z1 - 0.05], [sx * 0.35, 0.2, S.z - 0.13], 0.025, { f: 'metal' }) }
  for (const sx of [-1, 1]) { b.rod(C.metal, [sx * 0.35, -0.2, 0], [sx * 0.35, 0.15, z1 - 0.05], 0.03, { f: 'metal' }); b.rod(C.metal, [sx * 0.35, 0.15, 0], [sx * 0.35, -0.2, z1 - 0.05], 0.03, { f: 'metal' }) }
})

export const comboAmp = (S: Vec3, col = C.black) => mk(S, (b) => {
  speaker(b, [0, 0, S.z / 2], S.x, S.y, S.z, { body: col, grille: '#3a3a36' })
  b.box(C.gold, [0, -S.y / 2 - 0.01, S.z - 0.06], [S.x * 0.88, 0.012, 0.08], { f: 'metal' })
  for (let i = 0; i < 8; i++) b.cyl(C.ink, [-S.x * 0.35 + i * S.x * 0.09, -S.y / 2 - 0.02, S.z - 0.06], [0.02, 0.02, 0.02], { r: [90, 0, 0] })
  b.rbox(C.ink, [0, 0, S.z + 0.005], [0.18, 0.04, 0.02])
})

export const ampStack = (S: Vec3, heads: number, cabH: number) => mk(S, (b) => {
  let z = 0.02
  for (let i = 0; i < heads; i++) { speaker(b, [0, 0, z + cabH / 2], S.x, S.y, cabH - 0.005, { grille: '#3a3a36' }); z += cabH }
  const hh = S.z - z
  b.rbox(C.black, [0, 0.02, z + hh / 2], [S.x * 0.98, S.y * 0.8, hh - 0.005], { f: 'satin' })
  b.box(C.gold, [0, -S.y * 0.38, z + hh / 2], [S.x * 0.9, 0.012, hh * 0.5], { f: 'metal' })
  for (let i = 0; i < 10; i++) b.cyl(C.ink, [-S.x * 0.38 + i * S.x * 0.085, -S.y * 0.4, z + hh / 2], [0.025, 0.025, 0.02], { r: [90, 0, 0] })
  b.box(C.red, [S.x * 0.42, -S.y * 0.4, z + hh / 2], [0.015, 0.006, 0.015], { f: 'glow' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.rubber, [sx * (S.x / 2 - 0.06), sy * (S.y / 2 - 0.06), 0.012], [0.05, 0.05, 0.024])
})

/** Electric (solid) or acoustic guitar body on an A-frame stand, leaning back. */
export const guitarOnStand = (S: Vec3, body: string, bass = false, acoustic = false) => mk(S, (b) => {
  const lean: V3 = [-14, 0, 0]
  const bz = acoustic ? 0.34 : 0.3
  const bw = acoustic ? 0.38 : 0.33
  const back = (z: number): V3 => [0, 0.02 + z * 0.25, z] // lean towards +Y as height grows
  b.sph(body, back(bz - 0.06), [bw, acoustic ? 0.11 : 0.05, 0.3], { r: lean, f: 'gloss' })
  b.sph(body, back(bz + 0.14), [bw * 0.8, acoustic ? 0.11 : 0.05, 0.24], { r: lean, f: 'gloss' })
  if (acoustic) b.cyl(C.ink, [0, back(bz + 0.07)[1] - 0.06, bz + 0.07], [0.09, 0.09, 0.005], { r: [76, 0, 0] })
  else for (const z of [bz, bz + 0.07]) b.box(C.ink, [0, back(z)[1] - 0.03, z], [0.08, 0.01, 0.025], { r: lean })
  const neckTop = bass ? S.z - 0.12 : S.z - 0.1
  b.rod(C.walnut, back(bz + 0.25), back(neckTop), 0.05)
  b.rbox(C.ink, back(neckTop + 0.07), [0.08, 0.025, 0.16], { r: lean })
  // stand
  b.rod(C.black, [-0.15, -0.12, 0.0], [0, 0.16, 0.24], 0.02).rod(C.black, [0.15, -0.12, 0.0], [0, 0.16, 0.24], 0.02)
  b.rod(C.black, [0, 0.16, 0.24], [0, 0.18, 0.0], 0.02).rod(C.black, [0, 0.12, 0.1], [0, 0.03 + (neckTop - 0.1) * 0.25, neckTop - 0.1], 0.016)
  b.rod(C.rubber, [-0.15, -0.1, 0.12], [0.15, -0.1, 0.12], 0.035)
})

export const doubleBass = (S: Vec3) => mk(S, (b) => {
  const lean: V3 = [-10, 0, 0]
  const y = (z: number) => z * 0.17
  b.sph(C.walnut, [0, y(0.45), 0.45], [0.62, 0.22, 0.6], { r: lean, f: 'gloss' })
  b.sph(C.walnut, [0, y(0.85), 0.85], [0.48, 0.2, 0.42], { r: lean, f: 'gloss' })
  b.rod(C.ink, [0, y(1.0) - 0.08, 1.0], [0, y(1.7) - 0.03, S.z - 0.12], 0.05)
  b.rod(C.walnut, [0, y(1.0), 1.05], [0, y(S.z - 0.05), S.z - 0.05], 0.06, { f: 'gloss' })
  b.add('torus', C.walnut, [0, y(S.z - 0.05) - 0.02, S.z - 0.04], [0.09, 0.09, 0.03], { r: [0, 90, 0], f: 'gloss' })
  b.rod(C.metal, [0, y(0.15), 0.15], [0, 0.0, 0.0], 0.012, { f: 'metal' })
  b.box(C.ink, [0, y(0.6) - 0.12, 0.6], [0.14, 0.02, 0.04], { r: lean })
  b.rod(C.black, [-0.2, -0.15, 0], [0, 0.2, 0.3], 0.02).rod(C.black, [0.2, -0.15, 0], [0, 0.2, 0.3], 0.02)
})

export const cello = (S: Vec3) => mk(S, (b) => {
  // seated cellist's chair + cello
  b.rbox(C.black, [0, 0.12, 0.47], [0.42, 0.4, 0.05], { f: 'fabric' }).rbox(C.black, [0, 0.31, 0.72], [0.42, 0.04, 0.4], { r: [-6, 0, 0], f: 'fabric' })
  b.legs(C.metal, 0.38, 0.36, 0.45, 0.02, { f: 'metal' })
  const lean: V3 = [-25, 0, 0]
  b.sph(C.walnut, [0, -0.12, 0.3], [0.42, 0.16, 0.36], { r: lean, f: 'gloss' }).sph(C.walnut, [0, -0.05, 0.56], [0.34, 0.14, 0.26], { r: lean, f: 'gloss' })
  b.rod(C.walnut, [0, -0.0, 0.66], [0, 0.18, S.z - 0.05], 0.045, { f: 'gloss' }).rod(C.metal, [0, -0.2, 0.12], [0, -0.32, 0.0], 0.01, { f: 'metal' })
  b.rbox(C.black, [0, -S.y / 2 + 0.06, 1.0], [0.48, 0.04, 0.3], { r: [10, 0, 0] }).rod(C.black, [0, -S.y / 2 + 0.06, 0.85], [0, -S.y / 2 + 0.06, 0.0], 0.02)
})

export const saxophone = (S: Vec3) => mk(S, (b) => {
  b.tripod(C.black, 0, 0, 0.18, 0.18, 0.014).cyl(C.black, [0, 0, 0.25], [0.02, 0.02, 0.2])
  b.rod(C.gold, [0, 0, 0.12], [0, 0, 0.62], 0.06, { f: 'metal', t: 0.6 })
  b.add('torus', C.gold, [0.06, 0, 0.12], [0.14, 0.14, 0.05], { r: [90, 0, 0], f: 'metal' })
  b.rod(C.gold, [0.12, 0, 0.12], [0.14, 0, 0.3], 0.07, { f: 'metal', t: 1.8 })
  b.cyl(C.gold, [0.145, 0, 0.32], [0.12, 0.12, 0.04], { f: 'metal' })
  b.rod(C.gold, [0, 0, 0.62], [-0.06, 0, 0.7], 0.025, { f: 'metal' }).rod(C.ink, [-0.06, 0, 0.7], [-0.09, 0, 0.7], 0.02)
})

export const harp = (S: Vec3) => mk(S, (b) => {
  b.rod(C.oak, [0.12, 0.05, 0.05], [-0.08, -0.05, 1.2], 0.2, { f: 'gloss', t: 0.45 }) // soundbox
  b.rod(C.gold, [-0.16, 0, 0.05], [-0.16, 0, S.z - 0.05], 0.06, { f: 'metal' }) // column
  b.add('cyl', C.gold, [-0.16, 0, S.z - 0.03], [0.1, 0.1, 0.06], { f: 'metal' })
  b.rod(C.oak, [-0.16, 0, S.z - 0.08], [0.0, 0, 1.4], 0.06, { f: 'gloss' }).rod(C.oak, [0.0, 0, 1.4], [-0.07, -0.04, 1.22], 0.06, { f: 'gloss' })
  for (let i = 0; i < 12; i++) { const t = i / 11; b.rod(i % 7 === 0 ? C.red : C.ivory, [0.1 - t * 0.17, 0.04 - t * 0.08, 0.1 + t * 1.1], [-0.13, 0, S.z - 0.15 - t * 0.05], 0.004) }
  b.rbox(C.oak, [0, 0, 0.04], [0.42, 0.34, 0.08], { f: 'gloss' })
})

export const marimba = (S: Vec3) => mk(S, (b) => {
  const n = 20, z = S.z - 0.04
  for (let i = 0; i < n; i++) {
    const x = -S.x / 2 + 0.08 + (i / (n - 1)) * (S.x - 0.16), len = 0.5 - (i / n) * 0.2
    b.rbox(C.walnut, [x, -0.1, z], [0.06, len * 0.9, 0.025], { f: 'satin' })
    b.rbox(C.walnut, [x, 0.22, z + 0.04], [0.05, len * 0.6, 0.025], { f: 'satin' })
    b.cyl(C.gold, [x, -0.1, z - 0.2 - len * 0.4], [0.05, 0.05, 0.35 + len * 0.8], { f: 'metal' })
  }
  for (const sx of [-1, 1]) { b.rbox(C.black, [sx * (S.x / 2 - 0.03), 0, z / 2], [0.05, S.y * 0.8, z - 0.05]); b.cyl(C.rubber, [sx * (S.x / 2 - 0.03), 0, 0.04], [0.06, 0.06, 0.08]) }
  b.rod(C.black, [-S.x / 2 + 0.05, 0, 0.3], [S.x / 2 - 0.05, 0, 0.3], 0.04)
})

export const organLeslie = (S: Vec3) => mk(S, (b) => {
  const ox = -S.x / 2 + 0.62
  b.rbox(C.walnut, [ox, 0.08, 0.5], [1.2, 0.5, 0.95], { f: 'gloss' }).rbox(C.walnut, [ox, -0.14, 0.88], [1.2, 0.22, 0.05], { f: 'gloss' })
  for (const z of [0.86, 0.95]) b.box(C.ivory, [ox, -0.22 + (z - 0.86) * 1.4, z], [0.9, 0.12, 0.02], { f: 'satin' })
  for (let i = 0; i < 9; i++) b.box([C.red, C.walnut, C.ivory, C.ink][i % 4], [ox - 0.3 + i * 0.075, -0.05, 1.04], [0.02, 0.02, 0.08], { f: 'gloss' })
  b.box(C.walnut, [ox, -0.12, 0.03], [0.9, 0.28, 0.04], { f: 'satin' })
  const lx = S.x / 2 - 0.3
  b.rbox(C.walnut, [lx, 0.05, 0.6], [0.55, 0.5, 1.15], { f: 'gloss' })
  for (const z of [0.3, 0.95]) b.box('#3a2a20', [lx, -0.205, z], [0.42, 0.01, 0.25], { f: 'fabric' })
})

export const djBooth = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.black, [0, 0.03, S.z / 2 - 0.03], [S.x, S.y - 0.06, S.z - 0.06], { f: 'satin' })
  b.box('#d8dbe0', [0, -S.y / 2 + 0.005, S.z / 2 - 0.04], [S.x - 0.08, 0.01, S.z - 0.18], { f: 'satin' })
  b.box(C.blue, [0, -S.y / 2 - 0.002, 0.06], [S.x - 0.1, 0.004, 0.02], { f: 'glow' })
  b.rbox(C.black, [0, 0, S.z - 0.02], [S.x + 0.04, S.y + 0.04, 0.04], { f: 'gloss' })
  for (const x of [-0.45, 0.45]) {
    b.rbox(C.grey, [x, 0.05, S.z + 0.04], [0.32, 0.4, 0.08], { f: 'satin' })
    b.cyl(C.ink, [x, 0.0, S.z + 0.085], [0.22, 0.22, 0.012], { f: 'gloss' }).ring(C.chrome, [x, 0.0, S.z + 0.09], 0.23, 0.01, 'z', { f: 'metal' })
    b.box(C.screen, [x, 0.18, S.z + 0.082], [0.14, 0.06, 0.004], { f: 'screen' })
  }
  b.rbox('#3a3f47', [0, 0.05, S.z + 0.045], [0.32, 0.38, 0.09], { f: 'satin' })
  for (let i = 0; i < 4; i++) b.box(C.ink, [-0.1 + i * 0.066, 0.12, S.z + 0.095], [0.012, 0.12, 0.004])
  b.rbox(C.ink, [0.55, 0.3, S.z + 0.13], [0.34, 0.24, 0.02], { r: [-60, 0, 0] }).box(C.screen, [0.55, 0.29, S.z + 0.14], [0.3, 0.004, 0.18], { r: [-60, 0, 0], f: 'screen' })
})

// ---------- people ----------
/** Standing figure; height in metres comes from S.z. */
export const person = (S: Vec3, shirt: string, opts: { skin?: string; legs?: string; hair?: string; armsUp?: boolean; mic?: boolean; guitar?: boolean } = {}) => mk(S, (b) => {
  const k = S.z / 1.78, skin = opts.skin ?? C.skin, leg = opts.legs ?? C.denim
  for (const sx of [-1, 1]) {
    b.rbox(C.ink, [sx * 0.1, -0.03, 0.035], [0.11, 0.27, 0.07])
    b.rod(leg, [sx * 0.1, 0, 0.07], [sx * 0.105, 0, 0.92 * k], 0.15, { shape: 'capsule' })
  }
  b.rbox(leg, [0, 0, 0.95 * k], [0.36, 0.21, 0.18 * k])
  b.rbox(shirt, [0, 0, 1.24 * k], [0.4, 0.23, 0.48 * k], { f: 'fabric' })
  b.cyl(skin, [0, 0, 1.5 * k], [0.1, 0.1, 0.1 * k])
  b.sph(skin, [0, -0.01, 1.64 * k], [0.19, 0.22, 0.25 * k])
  b.add('hemi', opts.hair ?? '#3a2a1c', [0, 0.01, 1.71 * k], [0.2, 0.23, 0.13 * k])
  for (const sx of [-1, 1]) {
    const sh: V3 = [sx * 0.24, 0, 1.43 * k]
    if (opts.armsUp && sx > 0) { b.rod(shirt, sh, [0.3, -0.05, 1.7 * k], 0.1, { shape: 'capsule' }); b.rod(skin, [0.3, -0.05, 1.7 * k], [0.3, -0.08, 1.95 * k > S.z ? S.z - 0.05 : 1.95 * k], 0.08, { shape: 'capsule' }); continue }
    if (opts.mic && sx > 0) { b.rod(shirt, sh, [0.26, -0.05, 1.12 * k], 0.1, { shape: 'capsule' }); b.rod(skin, [0.26, -0.05, 1.12 * k], [0.12, -0.15, 1.45 * k], 0.08, { shape: 'capsule' }); b.rod(C.ink, [0.12, -0.15, 1.45 * k], [0.08, -0.17, 1.6 * k], 0.035); b.sph(C.chrome, [0.07, -0.175, 1.62 * k], [0.05, 0.05, 0.05], { f: 'metal' }); continue }
    if (opts.guitar) { b.rod(shirt, sh, [sx * 0.26, -0.04, 1.12 * k], 0.1, { shape: 'capsule' }); b.rod(skin, [sx * 0.26, -0.04, 1.12 * k], [sx * 0.08, -0.2, 1.05 * k], 0.08, { shape: 'capsule' }); continue }
    b.rod(shirt, sh, [sx * 0.26, 0, 1.12 * k], 0.1, { shape: 'capsule' })
    b.rod(skin, [sx * 0.26, 0, 1.12 * k], [sx * 0.27, -0.03, 0.82 * k], 0.08, { shape: 'capsule' })
  }
  if (opts.guitar) {
    b.sph('#b0461c', [-0.04, -0.17, 1.0 * k], [0.34, 0.06, 0.26], { r: [0, 30, 0], f: 'gloss' })
    b.rod(C.walnut, [0.06, -0.18, 1.08 * k], [0.28, -0.2, 1.36 * k], 0.045)
    b.rod(C.ink, [-0.2, -0.1, 1.45 * k], [0.18, -0.1, 0.9 * k], 0.03)
  }
})

export const seatedPerson = (S: Vec3, shirt: string, skin = C.skin) => mk(S, (b) => {
  const sz = 0.45
  for (const sx of [-1, 1]) {
    b.rod(C.denim, [sx * 0.1, 0.12, sz + 0.06], [sx * 0.1, -0.3, sz + 0.06], 0.15, { shape: 'capsule' })
    b.rod(C.denim, [sx * 0.1, -0.3, sz + 0.04], [sx * 0.1, -0.32, 0.08], 0.13, { shape: 'capsule' })
    b.rbox(C.ink, [sx * 0.1, -0.36, 0.035], [0.11, 0.26, 0.07])
  }
  b.rbox(C.denim, [0, 0.15, sz + 0.1], [0.36, 0.25, 0.18])
  b.rbox(shirt, [0, 0.18, sz + 0.42], [0.4, 0.23, 0.48], { r: [-6, 0, 0], f: 'fabric' })
  b.cyl(skin, [0, 0.2, sz + 0.71], [0.1, 0.1, 0.1]).sph(skin, [0, 0.19, sz + 0.84], [0.19, 0.22, 0.25]).add('hemi', '#3a2a1c', [0, 0.2, sz + 0.91], [0.2, 0.23, 0.13])
  for (const sx of [-1, 1]) { b.rod(shirt, [sx * 0.24, 0.2, sz + 0.62], [sx * 0.25, 0.12, sz + 0.33], 0.1, { shape: 'capsule' }); b.rod(skin, [sx * 0.25, 0.12, sz + 0.33], [sx * 0.15, -0.15, sz + 0.2], 0.08, { shape: 'capsule' }) }
  // the chair underneath
  b.rbox(C.grey, [0, 0.08, sz - 0.03], [0.46, 0.46, 0.05], { f: 'fabric' }).rbox(C.grey, [0, 0.33, sz + 0.3], [0.44, 0.05, 0.42], { r: [-8, 0, 0], f: 'fabric' })
  for (const sx of [-1, 1]) for (const y of [-0.12, 0.3]) b.rod(C.metal, [sx * 0.2, y, sz - 0.05], [sx * 0.21, y, 0], 0.02, { f: 'metal' })
})

export const wheelchairUser = (S: Vec3, shirt: string) => mk(S, (b) => {
  const sz = 0.5
  for (const sx of [-1, 1]) {
    b.ring(C.ink, [sx * 0.3, 0.1, 0.3], 0.6, 0.035, 'x').ring(C.chrome, [sx * 0.33, 0.1, 0.3], 0.52, 0.015, 'x', { f: 'metal' })
    b.ring(C.ink, [sx * 0.22, -0.32, 0.07], 0.14, 0.03, 'x')
    b.rod(C.chrome, [sx * 0.22, 0.25, sz], [sx * 0.22, 0.3, 0.95], 0.025, { f: 'metal' }).rod(C.chrome, [sx * 0.22, 0.3, 0.95], [sx * 0.22, 0.42, 0.95], 0.025, { f: 'metal' })
    b.rod(C.chrome, [sx * 0.22, -0.2, sz - 0.05], [sx * 0.22, -0.35, 0.12], 0.022, { f: 'metal' })
    b.rod(C.denim, [sx * 0.09, 0.12, sz + 0.07], [sx * 0.09, -0.26, sz + 0.07], 0.14, { shape: 'capsule' }).rod(C.denim, [sx * 0.09, -0.26, sz + 0.05], [sx * 0.09, -0.32, 0.16], 0.12, { shape: 'capsule' })
  }
  b.rbox(C.ink, [0, 0.0, sz - 0.02], [0.44, 0.44, 0.04], { f: 'fabric' }).rbox(C.ink, [0, 0.25, sz + 0.24], [0.42, 0.03, 0.4], { f: 'fabric' })
  b.rbox(shirt, [0, 0.12, sz + 0.4], [0.38, 0.22, 0.46], { f: 'fabric' })
  b.sph(C.skin, [0, 0.12, sz + 0.8], [0.19, 0.22, 0.25]).add('hemi', '#2a2018', [0, 0.13, sz + 0.87], [0.2, 0.23, 0.13]).cyl(C.skin, [0, 0.12, sz + 0.67], [0.1, 0.1, 0.08])
  for (const sx of [-1, 1]) b.rod(shirt, [sx * 0.22, 0.12, sz + 0.58], [sx * 0.24, 0.0, sz + 0.25], 0.09, { shape: 'capsule' })
})

// ---------- control & video ----------
export const consoleDesk = (S: Vec3, kind: 'audio' | 'lighting' | 'video') => mk(S, (b) => {
  const deskZ = 0.74
  // table with the console on top
  b.rbox(C.black, [0, 0, deskZ - 0.02], [S.x, S.y, 0.04], { f: 'satin' })
  b.legs(C.metal, S.x - 0.1, S.y - 0.1, deskZ - 0.04, 0.04, { f: 'metal' })
  const cw = S.x - 0.12, cd = S.y - 0.16
  b.rbox(C.grey, [0, 0.02, deskZ + 0.05], [cw, cd, 0.06], { f: 'satin' })
  b.rbox(C.grey, [0, cd * 0.25, deskZ + 0.14], [cw, cd * 0.4, 0.1], { r: [-18, 0, 0], f: 'satin' })
  const strips = kind === 'audio' ? Math.round(cw / 0.04) : kind === 'lighting' ? 10 : 0
  for (let i = 0; i < strips; i++) {
    const x = -cw / 2 + 0.04 + i * ((cw - 0.08) / Math.max(1, strips - 1))
    b.box(C.ink, [x, -cd * 0.3, deskZ + 0.081], [0.008, 0.1, 0.004])
    b.box(C.chrome, [x, -cd * 0.3 + ((i * 37) % 7) * 0.008, deskZ + 0.09], [0.018, 0.01, 0.014], { f: 'metal' })
    if (kind === 'audio') for (let j = 0; j < 3; j++) b.cyl(j === 0 ? C.amber : C.ink, [x, -cd * 0.05 + j * 0.035, deskZ + 0.088], [0.014, 0.014, 0.012])
  }
  if (kind === 'video') {
    for (let r = 0; r < 3; r++) for (let i = 0; i < 12; i++) b.rbox(r === 0 ? C.red : r === 1 ? C.led : C.ivory, [-cw / 2 + 0.12 + i * 0.05, -cd * 0.25 + r * 0.05, deskZ + 0.088], [0.035, 0.035, 0.012], { f: r < 2 ? 'glow' : 'satin' })
    b.cyl(C.ink, [cw / 2 - 0.15, -cd * 0.15, deskZ + 0.13], [0.03, 0.03, 0.1]).rod(C.ink, [cw / 2 - 0.15, -cd * 0.15, deskZ + 0.08], [cw / 2 - 0.15, -cd * 0.05, deskZ + 0.16], 0.02)
  }
  // screens on the meter bridge
  const nScr = kind === 'lighting' ? 2 : kind === 'audio' ? Math.max(1, Math.round(cw / 0.6)) : 1
  for (let i = 0; i < nScr; i++) {
    const x = nScr === 1 ? 0 : -cw / 2 + cw * (i + 0.5) / nScr
    const sw = Math.min(0.45, cw / nScr - 0.06)
    b.rbox(C.ink, [x, cd * 0.42, deskZ + 0.32], [sw + 0.03, 0.03, sw * 0.62 + 0.03], { r: [-12, 0, 0] })
    b.box(C.screen, [x, cd * 0.42 - 0.018, deskZ + 0.32], [sw, 0.004, sw * 0.62], { r: [-12, 0, 0], f: 'screen' })
  }
  if (kind === 'lighting') for (const sx of [-1, 1]) { b.rbox(C.grey, [sx * (cw / 2 - 0.12), -cd * 0.1, deskZ + 0.1], [0.2, 0.25, 0.04]); for (let j = 0; j < 4; j++) b.cyl(C.ink, [sx * (cw / 2 - 0.12), -cd * 0.2 + j * 0.06, deskZ + 0.125], [0.03, 0.03, 0.02]) }
  b.box(C.amber, [0, cd * 0.05, deskZ + 0.4], [0.02, 0.02, 0.02], { f: 'glow' })
  b.rod(C.black, [-cw / 2 + 0.05, cd * 0.4, deskZ + 0.09], [-cw / 2 + 0.05, cd * 0.2, deskZ + 0.3], 0.008).sph(C.amber, [-cw / 2 + 0.05, cd * 0.19, deskZ + 0.31], [0.03, 0.03, 0.03], { f: 'glow' }) // gooseneck lamp
})

export const laptopModel = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.alu, [0, 0, 0.01], [S.x, S.y * 0.95, 0.02], { f: 'metal' })
  b.box(C.ink, [0, -0.02, 0.021], [S.x * 0.86, S.y * 0.45, 0.002])
  b.rbox(C.alu, [0, S.y / 2 - 0.04, S.z / 2 + 0.01], [S.x, 0.012, S.z - 0.03], { r: [-15, 0, 0], f: 'metal' })
  b.box(C.screen, [0, S.y / 2 - 0.048, S.z / 2 + 0.01], [S.x * 0.9, 0.002, S.z * 0.78], { r: [-15, 0, 0], f: 'screen' })
})

export const monitorOnStand = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.ink, [0, 0, S.z * 0.6], [S.x, 0.04, S.z * 0.78], { f: 'satin' })
  b.box(C.screen, [0, -0.022, S.z * 0.6], [S.x - 0.03, 0.004, S.z * 0.78 - 0.03], { f: 'screen' })
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) b.box(['#4c8fd6', '#a85bd6', '#d6a04c'][(i + j) % 3], [-S.x / 3 + i * S.x / 3, -0.025, S.z * 0.6 - S.z * 0.25 + j * S.z * 0.25], [S.x / 3 - 0.03, 0.002, S.z * 0.22], { f: 'screen' })
  b.box(C.ink, [0, 0.02, S.z * 0.12], [0.06, 0.03, S.z * 0.22]).rbox(C.ink, [0, 0, 0.01], [S.x * 0.4, S.y, 0.02])
})

export const ptzCamera = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.ivory, [0, 0, S.z * 0.12], [S.x, S.y, S.z * 0.24], { f: 'satin' })
  for (const sx of [-1, 1]) b.rbox(C.ivory, [sx * S.x * 0.38, 0, S.z * 0.55], [S.x * 0.12, S.y * 0.5, S.z * 0.6], { f: 'satin' })
  b.add('cyly', C.ink, [0, 0, S.z * 0.62], [S.x * 0.62, S.y * 0.9, S.x * 0.62], { f: 'gloss' })
  b.add('cyly', C.glass, [0, -S.y * 0.45, S.z * 0.62], [S.x * 0.4, 0.01, S.x * 0.4], { f: 'glass' })
  b.box(C.red, [S.x * 0.2, -S.y * 0.3, S.z * 0.85], [0.01, 0.01, 0.01], { f: 'glow' })
})

export const broadcastCamera = (S: Vec3, tripod = false) => mk(S, (b) => {
  const hz = S.z - 0.28
  if (tripod) { b.tripod(C.black, 0, 0.05, hz - 0.15, Math.min(S.x, S.y) * 0.45, 0.03); b.cyl(C.black, [0, 0.05, hz - 0.08], [0.06, 0.06, 0.16]) }
  else {
    b.cyl(C.grey, [0, 0.05, hz / 2], [0.1, 0.1, hz], { f: 'metal' }).cyl(C.grey, [0, 0.05, 0.2], [0.24, 0.24, 0.36])
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + Math.PI / 2; b.rod(C.grey, [0, 0.05, 0.08], [Math.cos(a) * S.x * 0.42, 0.05 + Math.sin(a) * S.y * 0.42, 0.08], 0.06); b.sph(C.rubber, [Math.cos(a) * S.x * 0.42, 0.05 + Math.sin(a) * S.y * 0.42, 0.04], [0.08, 0.08, 0.08]) }
    b.ring(C.grey, [0, 0.05, hz - 0.3], 0.45, 0.025, 'z', { f: 'metal' })
  }
  b.rbox(C.black, [0, 0.05, hz + 0.02], [0.18, 0.18, 0.06]) // head
  for (const sx of [-1, 1]) b.rod(C.black, [sx * 0.08, 0.1, hz + 0.02], [sx * 0.2, S.y / 2 - 0.02, hz - 0.08], 0.025) // pan bars
  b.rbox(C.ivory, [0, 0.1, hz + 0.16], [0.16, 0.36, 0.2], { f: 'satin' }) // body
  b.add('cyly', C.ink, [0, -0.18, hz + 0.16], [0.14, 0.32, 0.14], { f: 'satin', t: 0.87 }) // lens
  b.add('cyly', C.glass, [0, -0.345, hz + 0.16], [0.13, 0.008, 0.13], { f: 'glass' })
  b.rbox(C.ink, [0, 0.12, S.z - 0.04], [0.18, 0.2, 0.08]).box(C.screen, [0, 0.23, S.z - 0.04], [0.14, 0.004, 0.06], { f: 'screen' })
  b.box(C.red, [0.07, -0.05, hz + 0.27], [0.03, 0.01, 0.015], { f: 'glow' })
})

export const teleprompter = (S: Vec3) => mk(S, (b) => {
  b.tripod(C.black, 0, 0.05, 0.9, 0.3, 0.025).cyl(C.black, [0, 0.05, 1.0], [0.05, 0.05, 0.2])
  b.rbox(C.ink, [0, 0.08, 1.15], [0.36, 0.22, 0.12])
  b.box(C.glass, [0, -0.12, S.z - 0.18], [0.36, 0.004, 0.32], { r: [45, 0, 0], f: 'glass' })
  b.box(C.ink, [0, -0.08, 1.2], [0.4, 0.3, 0.012]).box(C.screen, [0, -0.08, 1.207], [0.36, 0.25, 0.002], { f: 'screen' })
  b.box(C.ink, [0, -0.25, S.z - 0.2], [0.42, 0.01, 0.38]).add('cyly', C.ink, [0, 0.0, S.z - 0.16], [0.14, 0.3, 0.14])
})

// ---------- staging, barriers, effects, decor ----------
export const crowdBarrier = (S: Vec3) => mk(S, (b) => {
  const fy = -S.y / 2 + 0.06
  b.box(C.alu, [0, fy, S.z / 2], [S.x, 0.04, S.z], { f: 'metal' }) // front face (audience side)
  b.rbox(C.alu, [0, fy, S.z - 0.03], [S.x, 0.12, 0.06], { f: 'metal' })
  b.box(C.alu, [0, 0.1, 0.02], [S.x, S.y - 0.25, 0.04], { f: 'metal' }) // footplate
  for (const sx of [-1, 1]) {
    b.box(C.alu, [sx * (S.x / 2 - 0.03), fy, S.z / 2], [0.05, 0.08, S.z], { f: 'metal' })
    b.rod(C.alu, [sx * (S.x / 2 - 0.04), fy + 0.03, S.z - 0.08], [sx * (S.x / 2 - 0.04), S.y / 2 - 0.05, 0.04], 0.05, { f: 'metal' })
  }
  b.box(C.yellow, [0, fy - 0.025, S.z - 0.15], [S.x * 0.4, 0.004, 0.08])
  b.rod(C.alu, [0, fy, S.z * 0.4], [0, S.y / 2 - 0.15, 0.04], 0.04, { f: 'metal' })
})

export const pedestrianBarrier = (S: Vec3) => mk(S, (b) => {
  const top = S.z - 0.05
  b.rod(C.chrome, [-S.x / 2 + 0.02, 0, top], [S.x / 2 - 0.02, 0, top], 0.03, { f: 'metal' })
  b.rod(C.chrome, [-S.x / 2 + 0.02, 0, 0.12], [S.x / 2 - 0.02, 0, 0.12], 0.03, { f: 'metal' })
  for (const sx of [-1, 1]) {
    b.rod(C.chrome, [sx * (S.x / 2 - 0.02), 0, 0.03], [sx * (S.x / 2 - 0.02), 0, top], 0.03, { f: 'metal' })
    b.rod(C.metal, [sx * (S.x / 2 - 0.12), -S.y / 2, 0.01], [sx * (S.x / 2 - 0.12), S.y / 2, 0.01], 0.04, { f: 'metal' })
  }
  const n = Math.round(S.x / 0.12)
  for (let i = 1; i < n; i++) b.rod(C.metal, [-S.x / 2 + i * (S.x / n), 0, 0.12], [-S.x / 2 + i * (S.x / n), 0, top], 0.012, { f: 'metal' })
})

export const stairs = (S: Vec3, treads: number) => mk(S, (b) => {
  const deck = S.z - 0.9, rise = deck / treads, run = S.y / treads
  for (let i = 0; i < treads; i++) b.rbox(C.black, [0, -S.y / 2 + run * (i + 0.5), rise * (i + 1) - 0.02], [S.x - 0.08, run + 0.01, 0.04], { f: 'satin' })
  for (const sx of [-1, 1]) {
    b.box(C.ink, [sx * (S.x / 2 - 0.03), 0, deck / 2], [0.04, S.y, deck])
    b.rod(C.chrome, [sx * (S.x / 2 - 0.03), -S.y / 2 + 0.05, rise + 0.88], [sx * (S.x / 2 - 0.03), S.y / 2 - 0.05, S.z - 0.02], 0.035, { f: 'metal' })
    for (const y of [-S.y / 2 + 0.05, S.y / 2 - 0.05]) b.rod(C.chrome, [sx * (S.x / 2 - 0.03), y, y < 0 ? rise : deck], [sx * (S.x / 2 - 0.03), y, y < 0 ? rise + 0.88 : S.z - 0.02], 0.03, { f: 'metal' })
  }
  b.box(C.ivory, [0, -S.y / 2 + run * 0.08, rise + 0.003], [S.x - 0.1, 0.02, 0.005], { f: 'glow' })
})

export const hazer = (S: Vec3, col = C.black, nozzle = true) => mk(S, (b) => {
  b.rbox(col, [0, 0, S.z / 2 + 0.01], [S.x, S.y, S.z - 0.02], { f: 'satin' })
  for (let i = 0; i < 6; i++) b.box(C.ink, [-S.x * 0.3 + i * 0.03, S.y / 2 + 0.002, S.z * 0.55], [0.012, 0.004, S.z * 0.5])
  if (nozzle) b.add('cyly', C.metal, [S.x * 0.2, -S.y / 2 - 0.03, S.z * 0.6], [0.05, 0.06, 0.05], { f: 'metal', t: 0.6 })
  b.box(C.led, [-S.x * 0.3, -S.y / 2 - 0.002, S.z * 0.7], [0.02, 0.004, 0.008], { f: 'glow' }).box(C.screen, [-S.x * 0.15, -S.y / 2 - 0.002, S.z * 0.7], [0.06, 0.004, 0.025], { f: 'screen' })
  b.rbox(C.ink, [0, 0, S.z + 0.02], [S.x * 0.4, 0.03, 0.03])
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.rubber, [sx * (S.x / 2 - 0.04), sy * (S.y / 2 - 0.04), 0.008], [0.03, 0.03, 0.016])
})

export const fan = (S: Vec3) => mk(S, (b) => {
  const c: V3 = [0, 0, S.z * 0.58], d = Math.min(S.x, S.z) * 0.85
  b.ring(C.black, c, d, 0.04, 'y')
  b.add('cyly', C.black, c, [d * 0.96, 0.12, d * 0.96])
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.rod(C.metal, c, [Math.cos(a) * d * 0.45, -0.07, c[2] + Math.sin(a) * d * 0.45], 0.008, { f: 'metal' }) }
  for (let i = 0; i < 5; i++) b.box(C.grey, [0, 0, c[2]], [d * 0.8, 0.01, d * 0.18], { r: [20, (i / 5) * 180, 0] })
  b.add('cyly', C.ink, [0, 0.05, c[2]], [0.14, 0.12, 0.14])
  for (const sx of [-1, 1]) b.rod(C.black, [sx * d * 0.5, 0, c[2]], [sx * d * 0.4, 0, 0.03], 0.03)
  b.rbox(C.black, [0, 0, 0.02], [S.x * 0.8, S.y, 0.04])
})

export const followSpot = (S: Vec3) => mk(S, (b) => {
  const hz = S.z - 0.15
  b.tripod(C.black, 0, 0.1, 0.8, 0.35, 0.035).cyl(C.black, [0, 0.1, 1.0], [0.06, 0.06, 0.5])
  b.rbox(C.black, [0, 0.1, hz - 0.17], [0.12, 0.12, 0.08])
  b.add('cyly', C.black, [0, 0.0, hz], [0.28, 0.95, 0.28], { f: 'satin', t: 0.85 })
  b.add('cyly', C.black, [0, -0.55, hz], [0.32, 0.18, 0.32], { f: 'satin' })
  b.add('cyly', C.glass, [0, -0.645, hz], [0.28, 0.01, 0.28], { f: 'glow' })
  for (const sx of [-1, 1]) b.rod(C.metal, [sx * 0.16, 0.42, hz], [sx * 0.2, 0.62, hz - 0.05], 0.02, { f: 'metal' })
  b.rod(C.black, [0, 0.3, hz + 0.14], [0, 0.05, hz + 0.14], 0.03).sph(C.glass, [0, 0.05, hz + 0.18], [0.05, 0.08, 0.05], { f: 'glass' })
})

export const confettiCannon = (S: Vec3, col = '#c43a5a') => mk(S, (b) => {
  b.rbox(C.black, [0, 0, 0.06], [S.x, S.y, 0.12])
  b.rod(col, [0, 0, 0.12], [0, -S.y * 0.25, S.z - 0.02], Math.min(S.x, S.y) * 0.55, { f: 'gloss', t: 1.15 })
  b.ring(C.chrome, [0, -S.y * 0.25, S.z - 0.02], Math.min(S.x, S.y) * 0.62, 0.02, 'z', { f: 'metal' })
})

export const flameUnit = (S: Vec3) => mk(S, (b) => {
  b.rbox('#3a3a3a', [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'metal' })
  b.box(C.yellow, [0, -S.y / 2 - 0.002, S.z * 0.5], [S.x * 0.7, 0.004, 0.06])
  b.cyl(C.metal, [0, 0, S.z + 0.04], [0.08, 0.08, 0.08], { f: 'metal', t: 0.7 })
  b.ring(C.metal, [0, 0, S.z + 0.005], 0.24, 0.02, 'z', { f: 'metal' })
  b.box(C.red, [S.x * 0.3, -S.y / 2 - 0.002, S.z * 0.8], [0.03, 0.004, 0.03], { f: 'glow' })
})

export const mirrorBall = (S: Vec3) => mk(S, (b) => {
  const d = Math.min(S.x, S.y)
  b.sph(C.chrome, [0, 0, d / 2], [d, d, d], { f: 'metal' })
  b.rod(C.metal, [0, 0, d], [0, 0, S.z - 0.08], 0.01, { f: 'metal' })
  b.rbox(C.black, [0, 0, S.z - 0.05], [0.12, 0.12, 0.1])
})

export const potPlant = (S: Vec3, potH: number, tree = false, col = C.leaf) => mk(S, (b) => {
  b.cyl(C.terra, [0, 0, potH / 2], [S.x * 0.55, S.y * 0.55, potH], { t: 1.25, f: 'satin' })
  b.ring(C.terra, [0, 0, potH], S.x * 0.68, 0.04, 'z')
  b.cyl('#3a2a1c', [0, 0, potH - 0.01], [S.x * 0.6, S.y * 0.6, 0.02])
  if (tree) {
    b.rod(C.walnut, [0, 0, potH], [0.03, 0, S.z * 0.6], 0.06, { t: 0.6 })
    for (const [x, y, z, r] of [[0, 0, 0.75, 0.6], [0.18, 0.1, 0.65, 0.4], [-0.18, -0.08, 0.68, 0.42], [0.05, -0.15, 0.88, 0.38], [-0.05, 0.16, 0.85, 0.36]] as const) b.sph(col, [x * S.x, y * S.y, z * S.z], [r * S.x, r * S.y, r * S.z * 0.55], { f: 'fabric' })
  } else for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    b.add('cone', col, [Math.cos(a) * S.x * 0.18, Math.sin(a) * S.y * 0.18, potH + (S.z - potH) * 0.45], [S.x * 0.22, S.y * 0.1, (S.z - potH) * 0.9], { r: [Math.sin(a) * 25, -Math.cos(a) * 25, 0], f: 'fabric' })
  }
})

export const palmTree = (S: Vec3) => mk(S, (b) => {
  b.cyl(C.terra, [0, 0, 0.2], [0.5, 0.5, 0.4], { t: 1.2 })
  b.rod('#7a5a3a', [0, 0, 0.4], [0.08, 0, S.z - 0.35], 0.12, { t: 0.7 })
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    b.rod(C.leaf, [0.08, 0, S.z - 0.35], [0.08 + Math.cos(a) * S.x * 0.45, Math.sin(a) * S.y * 0.45, S.z - 0.6 + (i % 2) * 0.15], 0.14, { shape: 'capsule', dia2: 0.3, f: 'fabric' })
  }
  b.rod(C.leaf, [0.08, 0, S.z - 0.35], [0.08, 0, S.z - 0.02], 0.12, { shape: 'capsule', f: 'fabric' })
})

export const floorLamp = (S: Vec3) => mk(S, (b) => {
  b.cyl(C.walnut, [0, 0, 0.015], [0.3, 0.3, 0.03], { f: 'gloss' })
  b.rod(C.gold, [0, 0, 0.03], [0, 0, S.z - 0.3], 0.02, { f: 'metal' })
  b.cyl(C.ivory, [0, 0, S.z - 0.16], [S.x, S.y, 0.3], { t: 0.65, f: 'glow' })
})

export const chandelier = (S: Vec3) => mk(S, (b) => {
  b.rod(C.gold, [0, 0, S.z], [0, 0, S.z * 0.45], 0.02, { f: 'metal' })
  b.sph(C.gold, [0, 0, S.z * 0.42], [0.12, 0.12, 0.12], { f: 'metal' })
  for (const [r, z, n] of [[0.45, 0.35, 8], [0.28, 0.55, 6]] as const) {
    b.ring(C.gold, [0, 0, S.z * z], S.x * r * 2, 0.02, 'z', { f: 'metal' })
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a) * S.x * r, y = Math.sin(a) * S.y * r
      b.rod(C.gold, [0, 0, S.z * 0.42], [x, y, S.z * z], 0.012, { f: 'metal' })
      b.cyl(C.ivory, [x, y, S.z * z + 0.06], [0.025, 0.025, 0.1]).sph(C.amber, [x, y, S.z * z + 0.13], [0.03, 0.03, 0.05], { f: 'glow' })
      b.add('cone', C.glass, [x, y, S.z * z - 0.08], [0.04, 0.04, 0.12], { r: [180, 0, 0], f: 'glass' })
    }
  }
})

export const letters = (S: Vec3, word: string, col: string) => mk(S, (b) => {
  const n = word.length, w = S.x / n
  for (let i = 0; i < n; i++) {
    const x = -S.x / 2 + w * (i + 0.5)
    b.rbox(C.ivory, [x, 0, S.z / 2], [w * 0.82, S.y, S.z], { f: 'satin' })
    b.box(col, [x, -S.y / 2 - 0.003, S.z / 2], [w * 0.62, 0.006, S.z * 0.86], { f: 'glow' })
  }
})

export const neonSign = (S: Vec3, col: string) => mk(S, (b) => {
  b.box(C.glass, [0, 0.02, S.z / 2], [S.x, 0.01, S.z], { f: 'glass' })
  b.ring(col, [-S.x * 0.25, -0.01, S.z / 2], S.z * 0.7, 0.025, 'y', { f: 'glow' })
  b.rod(col, [S.x * 0.02, -0.01, S.z * 0.2], [S.x * 0.15, -0.01, S.z * 0.8], 0.025, { f: 'glow' }).rod(col, [S.x * 0.15, -0.01, S.z * 0.8], [S.x * 0.28, -0.01, S.z * 0.2], 0.025, { f: 'glow' })
  b.rod(col, [S.x * 0.33, -0.01, S.z * 0.2], [S.x * 0.45, -0.01, S.z * 0.8], 0.025, { f: 'glow' })
})

export const pipeDrape = (S: Vec3, col = C.black) => mk(S, (b) => {
  for (const sx of [-1, 1]) { b.rod(C.chrome, [sx * (S.x / 2 - 0.02), 0, 0.02], [sx * (S.x / 2 - 0.02), 0, S.z], 0.04, { f: 'metal' }); b.rbox(C.metal, [sx * (S.x / 2 - 0.08), 0, 0.01], [0.2, S.y, 0.02], { f: 'metal' }) }
  b.rod(C.chrome, [-S.x / 2, 0, S.z - 0.03], [S.x / 2, 0, S.z - 0.03], 0.03, { f: 'metal' })
  const folds = Math.round(S.x / 0.15)
  for (let i = 0; i < folds; i++) b.add('cyl', col, [-S.x / 2 + 0.08 + i * ((S.x - 0.16) / (folds - 1)), (i % 2 ? 0.02 : -0.02), S.z / 2], [0.11, 0.05, S.z - 0.08], { f: 'fabric' })
})

export const column = (S: Vec3, col = C.plaster) => mk(S, (b) => {
  b.rbox(col, [0, 0, 0.08], [S.x * 1.2 > S.x ? S.x : S.x, S.y, 0.16]) // plinth fits the footprint
  b.cyl(col, [0, 0, 0.2], [S.x * 0.9, S.y * 0.9, 0.08])
  b.cyl(col, [0, 0, S.z / 2], [S.x * 0.78, S.y * 0.78, S.z - 0.5], { t: 0.92 })
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.cyl(col, [Math.cos(a) * S.x * 0.37, Math.sin(a) * S.y * 0.37, S.z / 2], [0.03, 0.03, S.z - 0.6], { f: 'satin' }) }
  b.cyl(col, [0, 0, S.z - 0.2], [S.x * 0.9, S.y * 0.9, 0.08]).rbox(col, [0, 0, S.z - 0.08], [S.x, S.y, 0.16])
})

export const archway = (S: Vec3, col = C.plaster) => mk(S, (b) => {
  const open = S.x * 0.56, side = (S.x - open) / 2, spring = S.z * 0.62
  for (const sx of [-1, 1]) b.box(col, [sx * (S.x / 2 - side / 2), 0, S.z / 2], [side, S.y, S.z])
  b.box(col, [0, 0, S.z - 0.15], [open, S.y, 0.3])
  const n = 9, r = open / 2
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI
    const p0: V3 = [Math.cos(a0) * r, 0, spring + Math.sin(a0) * r * 0.8], p1: V3 = [Math.cos(a1) * r, 0, spring + Math.sin(a1) * r * 0.8]
    const top = S.z - 0.3, mid = (p0[2] + p1[2]) / 2
    b.box(col, [(p0[0] + p1[0]) / 2, 0, (mid + top) / 2], [Math.abs(p1[0] - p0[0]) + 0.01, S.y, Math.max(0.02, top - mid)])
  }
  b.box(C.oak, [0, 0, S.z - 0.02], [S.x + 0.04, S.y + 0.04, 0.04], { f: 'satin' })
})

export const glassWall = (S: Vec3) => mk(S, (b) => {
  b.box(C.glass, [0, 0, S.z / 2], [S.x - 0.06, 0.012, S.z - 0.06], { f: 'glass' })
  for (const sx of [-1, 1]) b.box(C.alu, [sx * (S.x / 2 - 0.02), 0, S.z / 2], [0.04, S.y, S.z], { f: 'metal' })
  for (const z of [0.02, S.z - 0.02]) b.box(C.alu, [0, 0, z], [S.x, S.y, 0.04], { f: 'metal' })
})

export const balustrade = (S: Vec3) => mk(S, (b) => {
  b.rbox(C.oak, [0, 0, S.z - 0.03], [S.x, S.y, 0.06], { f: 'gloss' })
  b.box(C.plaster, [0, 0, 0.05], [S.x, S.y * 0.9, 0.1])
  const n = Math.round(S.x / 0.15)
  for (let i = 0; i < n; i++) { const x = -S.x / 2 + 0.075 + i * ((S.x - 0.15) / Math.max(1, n - 1)); b.cyl(C.plaster, [x, 0, S.z * 0.35], [0.07, 0.07, S.z * 0.5], { t: 0.6 }); b.sph(C.plaster, [x, 0, S.z * 0.65], [0.08, 0.08, 0.14]) }
})

export const tent = (S: Vec3) => mk(S, (b) => {
  const eave = S.z * 0.78
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.rod(C.alu, [sx * (S.x / 2 - 0.03), sy * (S.y / 2 - 0.03), 0], [sx * (S.x / 2 - 0.03), sy * (S.y / 2 - 0.03), eave], 0.05, { f: 'metal' })
  b.add('cone', C.cloth, [0, 0, eave + (S.z - eave) / 2], [S.x * 1.04, S.y * 1.04, S.z - eave], { f: 'fabric' })
  b.box(C.cloth, [0, S.y / 2 - 0.01, eave / 2 + 0.2], [S.x, 0.01, eave - 0.4], { f: 'fabric' })
  b.box(C.cloth, [0, 0, eave - 0.1], [S.x, S.y, 0.2], { f: 'fabric' })
})

export const towerScaffold = (S: Vec3) => mk(S, (b) => {
  const lifts = Math.max(2, Math.round(S.z / 1.0))
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.rod(C.alu, [sx * (S.x / 2 - 0.03), sy * (S.y / 2 - 0.03), 0], [sx * (S.x / 2 - 0.03), sy * (S.y / 2 - 0.03), S.z + 1 > S.z ? S.z - 0.05 : S.z], 0.048, { f: 'metal' })
  for (let i = 1; i <= lifts; i++) {
    const z = (i / lifts) * (S.z - 1.05) + 0.15
    for (const s of [-1, 1]) { b.rod(C.alu, [-S.x / 2 + 0.03, s * (S.y / 2 - 0.03), z], [S.x / 2 - 0.03, s * (S.y / 2 - 0.03), z], 0.04, { f: 'metal' }); b.rod(C.alu, [s * (S.x / 2 - 0.03), -S.y / 2 + 0.03, z], [s * (S.x / 2 - 0.03), S.y / 2 - 0.03, z], 0.04, { f: 'metal' }) }
    if (i < lifts) b.rod(C.alu, [-S.x / 2 + 0.03, -S.y / 2 + 0.03, z], [S.x / 2 - 0.03, -S.y / 2 + 0.03, (i + 1) / lifts * (S.z - 1.05) + 0.15], 0.035, { f: 'metal' })
  }
  b.rbox(C.wood, [0, 0, S.z - 1.0], [S.x - 0.04, S.y - 0.04, 0.04])
  for (const s of [-1, 1]) { b.rod(C.yellow, [-S.x / 2 + 0.03, s * (S.y / 2 - 0.03), S.z - 0.1], [S.x / 2 - 0.03, s * (S.y / 2 - 0.03), S.z - 0.1], 0.04); b.rod(C.yellow, [s * (S.x / 2 - 0.03), -S.y / 2 + 0.03, S.z - 0.1], [s * (S.x / 2 - 0.03), S.y / 2 - 0.03, S.z - 0.1], 0.04) }
})
