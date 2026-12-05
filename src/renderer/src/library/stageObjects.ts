// Stage object library: furniture, walls, backline, foldback, barriers, effects, decor and people.
// Models are procedural 3D (see stageModels.ts), authored in metres and stored as normalised parts so they scale.
import type { Vec3 } from '../lib/types'
import type { ClassId } from '../engine/classes'
import { FURNITURE, type FurniturePart } from './furniture'
import * as M from './stageModels'

export interface StageObject {
  id: string
  name: string
  cat: StageCategory
  size: Vec3 // metres
  color: string
  parts: FurniturePart[]
  kg: number
  cls: ClassId
  tags?: string
  /** Hung items start with their bottom this far above the surface (m). */
  hang?: number
}
export type StageCategory = 'Tables' | 'Seating' | 'Walls & architecture' | 'Backline' | 'Foldback & monitors' | 'Control & FOH' | 'Barriers & access' | 'Effects' | 'Cameras & video' | 'Decor' | 'People'
export const STAGE_CATEGORIES: StageCategory[] = ['Tables', 'Seating', 'Walls & architecture', 'Backline', 'Foldback & monitors', 'Control & FOH', 'Barriers & access', 'Effects', 'Cameras & video', 'Decor', 'People']

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const { C } = M
type Builder = (S: Vec3) => FurniturePart[]
type Row = [name: string, size: Vec3, kg: number, build: Builder, color?: string, tags?: string]
const make = (cat: StageCategory, cls: ClassId, list: Row[]): StageObject[] =>
  list.map(([name, size, kg, build, color, tags]) => ({ id: (cat + '-' + name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, cat, size, color: color ?? C.grey, parts: build(size), kg, cls, tags }))
const wall = (col: string, skirting = true): Builder => (S) => M.mk(S, (b) => {
  b.box(col, [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' })
  if (skirting) for (const sy of [-1, 1]) b.box(C.ivory, [0, sy * (S.y / 2 + 0.006), 0.06], [S.x, 0.012, 0.12], { f: 'gloss' })
})
const doorWall: Builder = (S) => M.mk(S, (b) => {
  const dw = 0.95, dh = 2.1, side = (S.x - dw) / 2
  for (const sx of [-1, 1]) b.box(C.plaster, [sx * (S.x / 2 - side / 2), 0, S.z / 2], [side, S.y, S.z], { f: 'satin' })
  b.box(C.plaster, [0, 0, (S.z + dh) / 2], [dw, S.y, S.z - dh], { f: 'satin' })
  b.box(C.oak, [0, 0, dh / 2], [dw - 0.06, 0.045, dh - 0.02], { f: 'satin' })
  b.sph(C.chrome, [0.36, -0.04, 1.0], [0.05, 0.05, 0.05], { f: 'metal' })
  for (const sx of [-1, 1]) b.box(C.ivory, [sx * (dw / 2 + 0.03), -S.y / 2 - 0.006, dh / 2], [0.06, 0.012, dh], { f: 'gloss' })
  b.box(C.ivory, [0, -S.y / 2 - 0.006, dh + 0.03], [dw + 0.12, 0.012, 0.06], { f: 'gloss' })
})
const windowWall: Builder = (S) => M.mk(S, (b) => {
  const ww = S.x * 0.6, z0 = 0.9, z1 = 2.2
  b.box(C.plaster, [0, 0, z0 / 2], [S.x, S.y, z0], { f: 'satin' }).box(C.plaster, [0, 0, (S.z + z1) / 2], [S.x, S.y, S.z - z1], { f: 'satin' })
  for (const sx of [-1, 1]) b.box(C.plaster, [sx * (S.x / 2 - (S.x - ww) / 4), 0, (z0 + z1) / 2], [(S.x - ww) / 2, S.y, z1 - z0], { f: 'satin' })
  b.box(C.glass, [0, 0, (z0 + z1) / 2], [ww, 0.012, z1 - z0], { f: 'glass' })
  b.box(C.ivory, [0, 0, (z0 + z1) / 2], [0.04, S.y * 0.6, z1 - z0], { f: 'gloss' }).box(C.ivory, [0, 0, (z0 + z1) / 2 + 0.2], [ww, S.y * 0.6, 0.04], { f: 'gloss' })
  b.box(C.ivory, [0, -S.y / 2 - 0.03, z0], [ww + 0.1, 0.08, 0.03], { f: 'gloss' })
})
const fireExit: Builder = (S) => M.mk(S, (b) => {
  for (const sx of [-1, 1]) b.box('#2f7d4a', [sx * (S.x / 2 - 0.04), 0, S.z / 2], [0.08, S.y, S.z], { f: 'satin' })
  b.box('#2f7d4a', [0, 0, S.z - 0.04], [S.x, S.y, 0.08], { f: 'satin' })
  for (const sx of [-1, 1]) b.box(C.metal, [sx * (S.x / 4 - 0.02), -0.02, (S.z - 0.08) / 2], [S.x / 2 - 0.1, 0.05, S.z - 0.1], { f: 'satin' })
  b.rod(C.chrome, [-S.x / 2 + 0.12, -0.07, 1.0], [S.x / 2 - 0.12, -0.07, 1.0], 0.035, { f: 'metal' })
  b.rbox('#11a84a', [0, -0.02, S.z + 0.12 > S.z ? S.z - 0.2 : S.z], [0.4, 0.06, 0.16], { f: 'glow' })
})
const proscenium: Builder = (S) => M.mk(S, (b) => {
  b.box('#2a2526', [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' })
  b.box(C.gold, [0, -S.y / 2 - 0.02, S.z / 2], [0.12, 0.04, S.z - 0.4], { f: 'metal' })
  b.box('#6a1018', [S.x / 2 + 0 - 0.15, 0.1, S.z / 2], [0.3, S.y * 0.6, S.z - 0.2], { f: 'fabric' })
})
const balconyFront: Builder = (S) => M.mk(S, (b) => {
  b.box('#6d5c4d', [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' })
  b.rbox(C.walnut, [0, -0.02, S.z - 0.04], [S.x, S.y + 0.06, 0.08], { f: 'gloss' })
  const n = Math.max(2, Math.round(S.x / 1.0))
  for (let i = 0; i < n; i++) b.box(C.gold, [-S.x / 2 + (i + 0.5) * S.x / n, -S.y / 2 - 0.01, S.z * 0.45], [S.x / n - 0.2, 0.02, S.z * 0.5], { f: 'metal' })
  b.rbox(C.walnut, [0, -0.02, 0.05], [S.x, S.y + 0.04, 0.1], { f: 'gloss' })
})
const riser = (col: string, rail: boolean): Builder => (S) => M.mk(S, (b) => {
  const dh = Math.min(S.z, rail ? 0.4 : S.z)
  b.box(col, [0, 0, dh - 0.01], [S.x, S.y, 0.02], { f: 'satin' })
  b.box(C.ink, [0, -S.y / 2 + 0.005, (dh - 0.02) / 2], [S.x, 0.01, dh - 0.02], { f: 'fabric' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.metal, [sx * (S.x / 2 - 0.06), sy * (S.y / 2 - 0.06), (dh - 0.02) / 2], [0.05, 0.05, dh - 0.02], { f: 'metal' })
  if (rail) for (const [a, c2] of [[[-S.x / 2 + 0.03, S.y / 2 - 0.03], [S.x / 2 - 0.03, S.y / 2 - 0.03]], [[S.x / 2 - 0.03, -S.y / 2 + 0.03], [S.x / 2 - 0.03, S.y / 2 - 0.03]]] as const) {
    b.rod(C.chrome, [a[0], a[1], S.z - 0.02], [c2[0], c2[1], S.z - 0.02], 0.04, { f: 'metal' }).rod(C.chrome, [a[0], a[1], dh + 0.5], [c2[0], c2[1], dh + 0.5], 0.03, { f: 'metal' })
    for (const p of [a, c2]) b.rod(C.chrome, [p[0], p[1], dh], [p[0], p[1], S.z], 0.04, { f: 'metal' })
  }
})
const cableRamp = (ch: number): Builder => (S) => M.mk(S, (b) => {
  b.add('wedge', C.rubber, [0, -S.y * 0.35, S.z / 2], [S.x, S.y * 0.3, S.z])
  b.add('wedge', C.rubber, [0, S.y * 0.35, S.z / 2], [S.x, S.y * 0.3, S.z], { r: [0, 0, 180] })
  b.box(C.yellow, [0, 0, S.z / 2], [S.x, S.y * 0.4, S.z], { f: 'satin' })
  for (let i = 1; i < ch; i++) b.box(C.ink, [0, -S.y * 0.2 + i * (S.y * 0.4 / ch), S.z + 0.001], [S.x, 0.006, 0.002])
})
const ladder: Builder = (S) => M.mk(S, (b) => {
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) b.rod('#c8c3a0', [sx * (S.x / 2 - 0.03), sy * (S.y / 2 - 0.05), 0], [sx * (S.x / 2 - 0.08), sy * 0.05, S.z - 0.06], 0.05, { f: 'satin' })
  b.rbox('#c8c3a0', [0, 0, S.z - 0.03], [S.x - 0.1, 0.2, 0.06], { f: 'satin' })
  for (let i = 1; i < 7; i++) { const t = i / 7, z = t * (S.z - 0.1), y = -(S.y / 2 - 0.05) * (1 - t) - 0.05 * t; b.box(C.alu, [0, y, z], [S.x - 0.08 - t * 0.1, 0.08, 0.02], { f: 'metal' }) }
})
const trussDolly: Builder = (S) => M.mk(S, (b) => {
  b.box(C.metal, [0, 0, 0.12], [S.x, S.y, 0.04], { f: 'metal' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add('cylx', C.rubber, [sx * (S.x / 2 - 0.15), sy * (S.y / 2 - 0.08), 0.05], [0.04, 0.1, 0.1])
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const y = -0.18 + j * 0.36, z0 = 0.2 + i * 0.32
    for (const dy of [-0.13, 0.13]) for (const dz of [0, 0.26]) b.rod(C.alu, [-S.x / 2 + 0.05, y + dy, z0 + dz], [S.x / 2 - 0.05, y + dy, z0 + dz], 0.05, { f: 'metal' })
  }
})
const wheelchairPlatform: Builder = (S) => M.mk(S, (b) => {
  b.box('#3a3f47', [0, 0, 0.29], [S.x, S.y, 0.02], { f: 'satin' }).box(C.ink, [0, -S.y / 2 + 0.005, 0.14], [S.x, 0.01, 0.28], { f: 'fabric' })
  b.add('wedge', '#3a3f47', [S.x / 2 - 0.4, 0, 0.15], [S.y, 0.8, 0.3], { r: [0, 0, -90] })
  for (const sx of [-1, 1]) b.rod(C.chrome, [-S.x / 2 + 0.03, sx * (S.y / 2 - 0.03), S.z - 0.02], [S.x / 2 - 0.85, sx * (S.y / 2 - 0.03), S.z - 0.02], 0.04, { f: 'metal' })
  for (const sx of [-1, 1]) for (const x of [-S.x / 2 + 0.03, S.x / 2 - 0.85]) b.rod(C.chrome, [x, sx * (S.y / 2 - 0.03), 0.3], [x, sx * (S.y / 2 - 0.03), S.z], 0.04, { f: 'metal' })
})
const camPlatform: Builder = (S) => M.mk(S, (b) => {
  const dh = Math.min(1.2, S.z - 0.6 > 0 ? S.z - 1.0 : S.z)
  b.box(C.ink, [0, 0, dh - 0.02], [S.x, S.y, 0.04], { f: 'satin' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(C.alu, [sx * (S.x / 2 - 0.05), sy * (S.y / 2 - 0.05), (dh - 0.04) / 2], [0.05, 0.05, dh - 0.04], { f: 'metal' })
  for (const sy of [-1, 1]) b.rod(C.alu, [-S.x / 2 + 0.05, sy * (S.y / 2 - 0.05), 0.3], [S.x / 2 - 0.05, sy * (S.y / 2 - 0.05), dh - 0.1], 0.035, { f: 'metal' })
  for (const [a, c2] of [[[-S.x / 2 + 0.03, S.y / 2 - 0.03], [S.x / 2 - 0.03, S.y / 2 - 0.03]], [[-S.x / 2 + 0.03, -S.y / 2 + 0.03], [-S.x / 2 + 0.03, S.y / 2 - 0.03]], [[S.x / 2 - 0.03, -S.y / 2 + 0.03], [S.x / 2 - 0.03, S.y / 2 - 0.03]]] as const) {
    b.rod(C.yellow, [a[0], a[1], S.z - 0.03], [c2[0], c2[1], S.z - 0.03], 0.04).rod(C.yellow, [a[0], a[1], dh + 0.5], [c2[0], c2[1], dh + 0.5], 0.03)
    for (const p of [a, c2]) b.rod(C.yellow, [p[0], p[1], dh], [p[0], p[1], S.z], 0.04)
  }
})
const jib: Builder = (S) => M.mk(S, (b) => {
  b.tripod(C.black, 0, 0.3, 0.9, 0.5, 0.04).cyl(C.black, [0, 0.3, 1.1], [0.1, 0.1, 0.4])
  b.rod(C.alu, [0, S.y / 2 - 0.1, 1.0], [0, -S.y / 2 + 0.2, S.z - 0.15], 0.07, { f: 'metal', t: 0.6 })
  b.rbox(C.ink, [0, S.y / 2 - 0.15, 0.98], [0.3, 0.2, 0.25])
  b.rbox(C.ivory, [0, -S.y / 2 + 0.15, S.z - 0.2], [0.14, 0.3, 0.16], { f: 'satin' }).add('cyly', C.ink, [0, -S.y / 2 + 0.03, S.z - 0.2], [0.1, 0.12, 0.1])
  b.rbox(C.ink, [0, 0.55, 1.3], [0.4, 0.04, 0.26], { r: [-15, 0, 0] }).box(C.screen, [0, 0.53, 1.3], [0.36, 0.004, 0.22], { r: [-15, 0, 0], f: 'screen' })
})
const dollyTrack: Builder = (S) => M.mk(S, (b) => {
  for (const sx of [-1, 1]) b.rod(C.alu, [sx * (S.x / 2 - 0.06), -S.y / 2, 0.09], [sx * (S.x / 2 - 0.06), S.y / 2, 0.09], 0.05, { f: 'metal' })
  const n = Math.round(S.y / 0.5)
  for (let i = 0; i <= n; i++) b.box(C.wood, [0, -S.y / 2 + 0.05 + i * ((S.y - 0.1) / n), 0.03], [S.x, 0.08, 0.06], { f: 'satin' })
  b.box(C.ink, [0, -0.2, 0.15], [S.x - 0.05, 0.6, 0.05]).cyl(C.ink, [0, -0.2, 0.3], [0.08, 0.08, 0.3])
})
const confidence: Builder = (S) => M.mk(S, (b) => {
  b.add('wedge', C.black, [0, 0.06, S.z / 2], [S.x, S.y - 0.12, S.z], { r: [0, 0, 180] })
  const dz = 0.65 * S.z, L = Math.hypot(S.y - 0.12, dz), a = Math.asin(dz / L) * 180 / Math.PI
  b.box(C.screen, [0, 0.0, 0.675 * S.z + 0.006], [S.x * 0.9, L * 0.86, 0.006], { r: [-a, 0, 180], f: 'screen' })
})
const tvOnStand: Builder = (S) => M.mk(S, (b) => {
  const sh = S.x * 0.57, sz = S.z - sh / 2 - 0.02
  b.rbox(C.ink, [0, 0, sz], [S.x, 0.06, sh], { f: 'satin' }).box(C.screen, [0, -0.033, sz], [S.x - 0.04, 0.004, sh - 0.04], { f: 'screen' })
  b.rod(C.alu, [0, 0.06, 0.1], [0, 0.06, sz], 0.08, { f: 'metal' })
  for (let i = 0; i < 4; i++) { const ang = (i / 4) * Math.PI * 2 + Math.PI / 4; b.rod(C.alu, [0, 0.06, 0.1], [Math.cos(ang) * S.x * 0.35, 0.06 + Math.sin(ang) * S.y * 0.4, 0.04], 0.05, { f: 'metal' }); b.add('cylx', C.rubber, [Math.cos(ang) * S.x * 0.35, 0.06 + Math.sin(ang) * S.y * 0.4, 0.03], [0.03, 0.06, 0.06]) }
})
const stepRepeat: Builder = (S) => M.mk(S, (b) => {
  b.box(C.ivory, [0, 0, S.z / 2 + 0.02], [S.x, 0.02, S.z - 0.04], { f: 'fabric' })
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) b.rbox((i + j) % 2 ? C.blue : C.red, [-S.x / 2 + (i + 0.5) * S.x / 6, -0.012, 0.25 + j * (S.z - 0.4) / 5], [0.24, 0.004, 0.12])
  for (const sx of [-1, 1]) { b.rod(C.alu, [sx * (S.x / 2 - 0.02), 0, 0], [sx * (S.x / 2 - 0.02), 0, S.z], 0.03, { f: 'metal' }); b.rbox(C.alu, [sx * (S.x / 2 - 0.02), 0, 0.01], [0.1, S.y, 0.02], { f: 'metal' }) }
})
const photoBooth: Builder = (S) => M.mk(S, (b) => {
  // backdrop frame upstage, camera and ring light downstage, prop table to one side
  const by = S.y / 2 - 0.1
  b.box(C.ivory, [0, by, S.z / 2 + 0.02], [S.x - 0.1, 0.02, S.z - 0.08], { f: 'fabric' })
  for (const sx of [-1, 1]) { b.rod(C.alu, [sx * (S.x / 2 - 0.05), by, 0], [sx * (S.x / 2 - 0.05), by, S.z], 0.035, { f: 'metal' }); b.rbox(C.alu, [sx * (S.x / 2 - 0.05), by - 0.1, 0.01], [0.12, 0.4, 0.02], { f: 'metal' }) }
  b.rod(C.alu, [-S.x / 2 + 0.05, by, S.z - 0.02], [S.x / 2 - 0.05, by, S.z - 0.02], 0.035, { f: 'metal' })
  const cy = -S.y / 2 + 0.35
  b.tripod(C.black, 0, cy, 1.2, 0.35, 0.02)
  b.rod(C.black, [0, cy, 1.2], [0, cy, 1.5], 0.03, { f: 'satin' })
  b.rbox(C.ink, [0, cy, 1.58], [0.16, 0.12, 0.12], { f: 'satin' })
  b.cyl(C.black, [0, cy + 0.1, 1.58], [0.07, 0.07, 0.1], { r: [90, 0, 0], f: 'gloss' })
  b.ring(C.ivory, [0, cy + 0.02, 1.58], 0.46, 0.04, 'y', { f: 'glow' })
  b.rbox(C.ink, [0.32, cy, 1.3], [0.3, 0.04, 0.42], { f: 'satin' }).box(C.screen, [0.32, cy - 0.022, 1.3], [0.26, 0.004, 0.36], { f: 'screen' })
  b.rod(C.black, [0.32, cy, 0], [0.32, cy, 1.1], 0.03, { f: 'satin' })
  b.rbox(C.walnut, [-S.x / 2 + 0.4, 0.2, 0.4], [0.6, 0.4, 0.8], { f: 'satin' })
  for (let i = 0; i < 3; i++) b.add('sph', [C.red, C.gold, C.blue][i], [-S.x / 2 + 0.25 + i * 0.15, 0.2, 0.86], [0.1, 0.1, 0.1], { f: 'gloss' })
})
const xmasTree: Builder = (S) => M.mk(S, (b) => {
  b.cyl('#7a2020', [0, 0, 0.15], [0.4, 0.4, 0.3], { f: 'gloss' })
  for (const [z, w, h] of [[0.75, 1, 0.9], [1.3, 0.78, 0.8], [1.8, 0.55, 0.7], [2.25, 0.32, 0.55]] as const) b.add('cone', '#1f5a2e', [0, 0, z * S.z / 2.6], [w * S.x, w * S.y, h * S.z / 2.6], { f: 'fabric' })
  b.sph(C.gold, [0, 0, S.z - 0.06], [0.12, 0.12, 0.12], { f: 'glow' })
  for (let i = 0; i < 18; i++) { const a = i * 2.4, t = (i % 6) / 6, r = (0.45 - t * 0.33) * S.x; b.sph([C.red, C.gold, C.blue][i % 3], [Math.cos(a) * r, Math.sin(a) * r, (0.5 + t * 1.6) * S.z / 2.6], [0.07, 0.07, 0.07], { f: i % 2 ? 'glow' : 'gloss' }) }
})
const flowers: Builder = (S) => M.mk(S, (b) => {
  b.cyl(C.ivory, [0, 0, 0.14], [S.x * 0.45, S.y * 0.45, 0.28], { t: 1.3, f: 'gloss' })
  b.sph(C.leaf, [0, 0, 0.36], [S.x * 0.8, S.y * 0.8, 0.22], { f: 'fabric' })
  for (let i = 0; i < 9; i++) { const a = i * 2.3, r = (i % 3) * 0.08; b.sph(['#c45b8a', C.ivory, '#e07a5f'][i % 3], [Math.cos(a) * r, Math.sin(a) * r, 0.45 + (i % 4) * 0.05], [0.1, 0.1, 0.08], { f: 'fabric' }) }
})
const planterBox: Builder = (S) => M.mk(S, (b) => {
  b.rbox('#2f2f2f', [0, 0, S.z * 0.25], [S.x, S.y, S.z * 0.5], { f: 'satin' })
  for (let i = 0; i < 4; i++) b.sph(C.leaf, [-S.x * 0.36 + i * S.x * 0.24, 0, S.z * 0.65], [S.x * 0.3, S.y * 0.95, S.z * 0.55], { f: 'fabric' })
})
const carpet: Builder = (S) => M.mk(S, (b) => {
  b.box('#9b1a1f', [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'fabric' })
  for (const sx of [-1, 1]) b.box(C.gold, [sx * (S.x / 2 - 0.05), 0, S.z + 0.001], [0.03, S.y, 0.002], { f: 'metal' })
})
const tableSet10: Builder = (S) => {
  const T = v(1.83, 1.83, 0.76), off = (S.x - T.x) / 2
  const table = M.clothedRound(T, C.cloth).map((q) => ({ ...q, pos: { x: q.pos.x * T.x / S.x, y: q.pos.y * T.y / S.y, z: (q.pos.z + 0.5) * T.z / S.z - 0.5 }, size: { x: q.size.x * T.x / S.x, y: q.size.y * T.y / S.y, z: q.size.z * T.z / S.z } }))
  const chairs = M.mk(S, (b) => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, r = T.x / 2 + 0.22, x = Math.cos(a) * r, y = Math.sin(a) * r, deg = a * 180 / Math.PI + 90
      b.rbox(C.ivory, [x, y, 0.47], [0.42, 0.42, 0.05], { r: [0, 0, deg], f: 'fabric' })
      b.rbox(C.gold, [x + Math.cos(a) * 0.2, y + Math.sin(a) * 0.2, 0.72], [0.4, 0.04, 0.45], { r: [0, 0, deg], f: 'gloss' })
      for (const k of [-1, 1]) b.rod(C.gold, [x + Math.cos(a + k * 0.3) * 0.18, y + Math.sin(a + k * 0.3) * 0.18, 0.45], [x + Math.cos(a + k * 0.3) * 0.2, y + Math.sin(a + k * 0.3) * 0.2, 0], 0.025, { f: 'gloss' })
    }
  })
  void off
  return [...table, ...chairs]
}
const buffet: Builder = (S) => M.mk(S, (b) => {
  M.rectTable(S, C.cloth, C.metal, true).forEach((q) => b.parts.push(q))
  for (let i = 0; i < 3; i++) { const x = -S.x / 3 + i * S.x / 3; b.rbox(C.chrome, [x, 0, S.z + 0.06], [0.55, 0.34, 0.12], { f: 'metal' }); b.add('hemi', C.chrome, [x, 0, S.z + 0.15], [0.5, 0.3, 0.1], { f: 'metal' }) }
})
const barCounter: Builder = (S) => M.mk(S, (b) => {
  M.counter(S, C.walnut, C.ink).forEach((q) => b.parts.push(q))
  for (let i = 0; i < 6; i++) b.rod([C.glass, C.amber, C.green][i % 3], [-S.x * 0.35 + i * 0.12, 0.05, S.z], [-S.x * 0.35 + i * 0.12, 0.05, S.z + 0.3], 0.08, { f: 'glass', shape: 'capsule' })
  b.cyl(C.chrome, [S.x * 0.3, 0.05, S.z + 0.12], [0.2, 0.2, 0.24], { f: 'metal' })
})
const theatreRow: Builder = (S) => M.mk(S, (b) => {
  const n = Math.round(S.x / 0.52), w = S.x / n
  for (let i = 0; i < n; i++) {
    const x = -S.x / 2 + w * (i + 0.5)
    b.rbox('#7a1a24', [x, -0.05, 0.45], [w - 0.08, 0.45, 0.08], { r: [-8, 0, 0], f: 'fabric' })
    b.rbox('#7a1a24', [x, S.y / 2 - 0.12, 0.72], [w - 0.06, 0.1, 0.6], { r: [-10, 0, 0], f: 'fabric' })
  }
  for (let i = 0; i <= n; i++) { const x = -S.x / 2 + w * i; b.rbox(C.ink, [x, 0, 0.32], [0.05, S.y - 0.1, 0.64], { f: 'satin' }); b.rbox(C.walnut, [x, -0.03, 0.66], [0.07, 0.4, 0.04], { f: 'gloss' }) }
})
const lounge: Builder = (S) => M.mk(S, (b) => {
  b.rbox('#5b4a3a', [0, 0.02, 0.32], [S.x * 0.9, S.y * 0.85, 0.16], { f: 'fabric' })
  b.rbox('#5b4a3a', [0, S.y / 2 - 0.14, 0.62], [S.x * 0.9, 0.2, 0.5], { r: [-15, 0, 0], f: 'fabric' })
  for (const sx of [-1, 1]) b.rbox('#5b4a3a', [sx * (S.x / 2 - 0.08), 0, 0.45], [0.14, S.y * 0.9, 0.3], { f: 'fabric' })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.rod(C.walnut, [sx * (S.x / 2 - 0.1), sy * (S.y / 2 - 0.1), 0.25], [sx * (S.x / 2 - 0.06), sy * (S.y / 2 - 0.06), 0], 0.035, { t: 0.6 })
})
const directorsChair: Builder = (S) => M.mk(S, (b) => {
  const sh = S.z * 0.5
  b.box('#20252b', [0, 0, sh], [S.x - 0.08, S.y - 0.08, 0.02], { f: 'fabric' })
  b.box('#20252b', [0, S.y / 2 - 0.04, S.z - 0.15], [S.x - 0.04, 0.01, 0.22], { f: 'fabric' })
  for (const sx of [-1, 1]) {
    b.rod(C.wood, [sx * (S.x / 2 - 0.03), -S.y / 2 + 0.03, 0], [sx * (S.x / 2 - 0.03), S.y / 2 - 0.03, sh], 0.035, { f: 'satin' })
    b.rod(C.wood, [sx * (S.x / 2 - 0.03), S.y / 2 - 0.03, 0], [sx * (S.x / 2 - 0.03), -S.y / 2 + 0.03, sh], 0.035, { f: 'satin' })
    b.rod(C.wood, [sx * (S.x / 2 - 0.03), S.y / 2 - 0.03, sh], [sx * (S.x / 2 - 0.03), S.y / 2 - 0.03, S.z], 0.035, { f: 'satin' })
    b.rod(C.wood, [sx * (S.x / 2 - 0.03), -S.y / 2 + 0.03, sh + 0.2], [sx * (S.x / 2 - 0.03), S.y / 2 - 0.03, sh + 0.2], 0.04, { f: 'satin' })
  }
})
const pianoBench: Builder = (S) => M.mk(S, (b) => {
  b.rbox(C.black, [0, 0, S.z - 0.05], [S.x, S.y, 0.1], { f: 'fabric' })
  b.box(C.black, [0, 0, S.z - 0.12], [S.x - 0.04, S.y - 0.04, 0.06], { f: 'gloss' })
  b.legs(C.black, S.x - 0.1, S.y - 0.08, S.z - 0.14, 0.05, { taper: 0.7, f: 'gloss' })
})
const bleacher: Builder = (S) => M.mk(S, (b) => {
  b.rbox('#3d4b5c', [0, 0.1, S.z - 0.04], [S.x, S.y * 0.5, 0.08], { f: 'satin' })
  b.box(C.alu, [0, -0.2, 0.1], [S.x, S.y * 0.4, 0.03], { f: 'metal' })
  const n = Math.round(S.x / 1.0)
  for (let i = 0; i <= n; i++) { const x = -S.x / 2 + 0.05 + i * ((S.x - 0.1) / n); b.rod(C.alu, [x, 0.25, 0], [x, 0.25, S.z - 0.08], 0.04, { f: 'metal' }); b.rod(C.alu, [x, -0.35, 0], [x, -0.35, 0.1], 0.04, { f: 'metal' }); b.rod(C.alu, [x, -0.35, 0.1], [x, 0.25, S.z - 0.08], 0.03, { f: 'metal' }) }
})
const stagebox: Builder = (S) => M.mk(S, (b) => {
  b.rbox('#3a3f47', [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'metal' })
  for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) b.add('cyly', C.ink, [-S.x * 0.4 + i * S.x * 0.115, -S.y / 2 - 0.008, S.z * 0.3 + r * S.z * 0.35], [0.024, 0.016, 0.024])
  for (const sx of [-1, 1]) b.rbox(C.chrome, [sx * (S.x / 2 + 0.01), 0, S.z * 0.7], [0.015, 0.12, 0.04], { f: 'metal' })
})
const iemMixer: Builder = (S) => M.mk(S, (b) => {
  b.tripod(C.black, 0, 0, 0.3, 0.25, 0.016).cyl(C.black, [0, 0, 0.6], [0.025, 0.025, 0.6], { f: 'metal' })
  b.rbox(C.ink, [0, 0, S.z - 0.12], [0.28, 0.1, 0.2], { r: [-20, 0, 0] })
  b.box(C.screen, [0, -0.06, S.z - 0.1], [0.2, 0.004, 0.08], { r: [-20, 0, 0], f: 'screen' })
  for (let i = 0; i < 4; i++) b.cyl(C.grey, [-0.09 + i * 0.06, -0.07, S.z - 0.18], [0.03, 0.03, 0.02], { r: [70, 0, 0] })
})
const fohRiser: Builder = (S) => M.mk(S, (b) => {
  riser(C.ink, true)(S).forEach((q) => b.parts.push(q))
  b.box(C.ivory, [0, -S.y / 2 - 0.004, 0.2], [S.x * 0.3, 0.004, 0.08], { f: 'glow' })
})
const co2Jet: Builder = (S) => M.mk(S, (b) => {
  b.rbox(C.ink, [0, 0, 0.06], [S.x, S.y, 0.12], { f: 'metal' })
  b.rod(C.chrome, [0, 0, 0.12], [0, -S.y * 0.2, S.z - 0.04], 0.08, { f: 'metal', t: 0.7 })
  b.add('cone', C.chrome, [0, -S.y * 0.22, S.z - 0.02], [0.1, 0.1, 0.06], { f: 'metal' })
})
const snowMachine: Builder = (S) => M.mk(S, (b) => {
  M.hazer(S, C.ivory, false).forEach((q) => b.parts.push(q))
  b.ring(C.ink, [0, -S.y / 2 - 0.01, S.z * 0.55], S.z * 0.55, 0.03, 'y')
})
const fogMachine: Builder = (S) => M.hazer(S, C.black, true)
const lowFog: Builder = (S) => M.mk(S, (b) => {
  M.hazer(S, '#d0d4d8', false).forEach((q) => b.parts.push(q))
  b.rbox(C.ink, [0, -S.y / 2 - 0.05, S.z * 0.25], [S.x * 0.7, 0.1, S.z * 0.25])
  b.rod(C.rubber, [S.x * 0.3, -S.y / 2 - 0.05, S.z * 0.25], [S.x * 0.42, -S.y / 2 + 0.02, 0.04], 0.07)
})
const sparkMachine: Builder = (S) => M.mk(S, (b) => {
  b.rbox(C.black, [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' })
  b.cyl(C.metal, [0, 0, S.z + 0.02], [S.x * 0.45, S.y * 0.45, 0.04], { f: 'metal' }).ring(C.amber, [0, 0, S.z + 0.04], S.x * 0.4, 0.01, 'z', { f: 'glow' })
  b.box(C.led, [S.x * 0.3, -S.y / 2 - 0.002, S.z * 0.8], [0.02, 0.004, 0.01], { f: 'glow' })
})
const bubbleMachine: Builder = (S) => M.mk(S, (b) => {
  b.rbox(C.blue, [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'gloss' })
  b.ring('#c0c8d0', [0, -S.y / 2 - 0.02, S.z * 0.6], S.z * 0.7, 0.03, 'y')
  for (let i = 0; i < 4; i++) b.sph(C.glass, [-0.1 + i * 0.06, -S.y / 2 - 0.04 - i * 0.015, S.z * 0.75 + i * 0.03], [0.05, 0.05, 0.05], { f: 'glass' })
})
const pa = (h: number, n: number) => Array.from({ length: n }, () => ({ h, drivers: [{ dia: 0.3, z: -h * 0.12 }, { dia: 0.08, z: h * 0.3 }] }))

const HUNG: Record<string, number> = { 'Mirror ball 50 cm': 4, Chandelier: 3.5 }
export const STAGE_OBJECTS: StageObject[] = ([
  ...make('Tables', 'staging', [
    ['Banquet table 6 ft', v(1.83, 0.76, 0.74), 18, (S) => M.rectTable(S, '#d8d4ca', C.metal)],
    ['Banquet table 6 ft clothed', v(1.83, 0.76, 0.76), 20, (S) => M.rectTable(S, C.cloth, C.metal, true), C.cloth, 'linen skirted'],
    ['Trestle table 8 ft', v(2.44, 0.76, 0.74), 22, (S) => M.rectTable(S, C.oak, C.metal)],
    ['Round table 1.5 m', v(1.52, 1.52, 0.74), 25, (S) => M.roundTable(S, C.oak, C.metal)],
    ['Round table 1.8 m clothed', v(1.83, 1.83, 0.76), 32, (S) => M.clothedRound(S, C.cloth), C.cloth, 'gala dinner banquet place setting'],
    ['Round table 1.8 m set for 10', v(2.75, 2.75, 0.92), 75, tableSet10, C.cloth, 'gala dinner banquet chairs'],
    ['Cocktail / poseur table', v(0.7, 0.7, 1.1), 12, (S) => M.roundTable(S, C.cloth, C.chrome, true), undefined, 'high bar'],
    ['Poseur table with spandex', v(0.7, 0.7, 1.1), 14, (S) => M.spandexBar(S, C.ink), C.ink, 'cocktail high bar lycra'],
    ['Café table', v(0.6, 0.6, 0.74), 8, (S) => M.roundTable(S, C.walnut, C.black)],
    ['Lectern', v(0.6, 0.48, 1.18), 22, (S) => M.lectern(S, C.walnut), undefined, 'podium speech'],
    ['Acrylic lectern', v(0.55, 0.45, 1.15), 15, (S) => M.mk(S, (b) => { b.rbox(C.glass, [0, 0, S.z / 2], [S.x * 0.8, S.y * 0.6, S.z - 0.06], { f: 'glass' }).rbox(C.glass, [0, -0.02, S.z - 0.04], [S.x, S.y, 0.03], { r: [16, 0, 0], f: 'glass' }).rbox(C.chrome, [0, 0, 0.015], [S.x, S.y * 0.8, 0.03], { f: 'metal' }) }), undefined, 'podium clear'],
    ['Panel desk 3 m', v(3, 0.75, 0.74), 40, (S) => M.rectTable(S, C.cloth, C.metal, true), C.cloth, 'conference'],
    ['Registration counter', v(2, 0.6, 1.05), 45, (S) => M.counter(S, '#2c3c55', C.ivory)],
    ['Bar counter 3 m', v(3, 0.7, 1.1), 120, barCounter, C.walnut, 'drinks'],
    ['Buffet station', v(2.44, 0.76, 0.76), 40, buffet, C.cloth, 'catering chafing']
  ]),
  ...make('Seating', 'staging', [
    ['Stacking chair', v(0.46, 0.52, 0.84), 5, (S) => M.stackChair(S, '#2f4a6b', C.chrome)],
    ['Banquet chair (gold)', v(0.42, 0.46, 0.92), 4, (S) => M.chiavari(S, C.gold), C.gold, 'chiavari'],
    ['Chiavari chair (white)', v(0.42, 0.46, 0.92), 4, (S) => M.chiavari(S, C.ivory, C.ivory), C.ivory, 'wedding'],
    ['Folding chair', v(0.45, 0.48, 0.8), 4, (S) => M.foldingChair(S, C.black, C.metal)],
    ['Bar stool', v(0.4, 0.4, 0.76), 6, (S) => M.barStool(S, C.black, C.chrome)],
    ['High-back bar stool', v(0.42, 0.42, 1.05), 7, (S) => M.barStool(S, '#5b4a3a', C.chrome, true)],
    ['Drum throne', v(0.36, 0.36, 0.55), 5, M.throne],
    ['Piano bench', v(0.76, 0.38, 0.5), 10, pianoBench],
    ["Director's chair", v(0.56, 0.5, 0.9), 6, directorsChair],
    ['Sofa 3-seat', v(2.05, 0.86, 0.84), 55, (S) => M.sofa(S, '#3d3a44', 3)],
    ['Sofa 2-seat', v(1.5, 0.86, 0.84), 40, (S) => M.sofa(S, '#2f4a6b', 2)],
    ['Armchair', v(0.9, 0.86, 0.84), 25, (S) => M.sofa(S, '#5b4a3a', 1)],
    ['Lounge chair', v(0.8, 0.85, 0.85), 18, lounge],
    ['Ottoman', v(0.6, 0.6, 0.42), 8, (S) => M.ottoman(S, '#a0522d')],
    ['Theatre seat row (6)', v(3.12, 0.75, 1.0), 90, theatreRow, '#7a1a24', 'auditorium seating'],
    ['Bleacher row (4 m)', v(4, 0.8, 0.45), 60, bleacher, undefined, 'grandstand tier']
  ]),
  ...make('Walls & architecture', 'venue', [
    ['Wall 1 m', v(1, 0.15, 3), 120, wall(C.plaster), C.plaster],
    ['Wall 4 m', v(4, 0.15, 3), 480, wall(C.plaster), C.plaster],
    ['Wall with door', v(2, 0.15, 3), 220, doorWall, C.plaster],
    ['Wall with window', v(2, 0.15, 3), 200, windowWall, C.plaster],
    ['Glass wall panel 2 m', v(2, 0.08, 3), 90, M.glassWall, C.glass, 'partition'],
    ['Archway', v(2.4, 0.4, 3.2), 600, (S) => M.archway(S), C.plaster, 'arch opening'],
    ['Round column', v(0.5, 0.5, 4), 900, (S) => M.column(S), C.plaster, 'pillar fluted'],
    ['Square pillar', v(0.6, 0.6, 4), 1400, wall(C.concrete, false), C.concrete],
    ['Doorway frame (fire exit)', v(1.2, 0.2, 2.4), 60, fireExit, undefined, 'exit egress'],
    ['Balcony front 4 m', v(4, 0.3, 1.1), 300, balconyFront],
    ['Balustrade 2 m', v(2, 0.2, 1.0), 120, M.balustrade, C.plaster, 'railing'],
    ['Staircase 6-step', v(1.2, 1.8, 1.95), 180, (S) => M.stairs(S, 6), C.black, 'steps treads'],
    ['Proscenium leg', v(1.2, 0.6, 7), 2000, proscenium]
  ]),
  ...make('Backline', 'staging', [
    ['Drum kit (5-piece)', v(1.7, 1.5, 1.4), 60, M.drumKit, C.shell, 'drums'],
    ['Electronic drum kit', v(1.3, 1.2, 1.3), 30, M.electronicKit],
    ['Drum riser 2.4 × 2.4 m', v(2.44, 2.44, 0.4), 160, riser(C.black, false), undefined, 'rolling riser'],
    ['Grand piano', v(1.55, 2.1, 1.75), 400, M.grandPiano, C.black],
    ['Upright piano', v(1.5, 0.6, 1.25), 230, M.uprightPiano],
    ['Keyboard on stand', v(1.35, 0.5, 0.95), 25, (S) => M.keyboardStand(S, 1)],
    ['Keyboard rig 2-tier', v(1.4, 0.7, 1.15), 45, (S) => M.keyboardStand(S, 2)],
    ['Organ + rotary speaker', v(2.0, 0.7, 1.2), 190, M.organLeslie, C.walnut, 'hammond leslie b3'],
    ['Guitar combo amp', v(0.6, 0.27, 0.48), 25, (S) => M.comboAmp(S)],
    ['Vintage combo amp', v(0.64, 0.27, 0.5), 28, (S) => M.comboAmp(S, '#d8c9a3'), '#d8c9a3', 'tweed'],
    ['Guitar half stack', v(0.76, 0.36, 1.05), 55, (S) => M.ampStack(S, 1, 0.76)],
    ['Guitar full stack', v(0.76, 0.36, 1.8), 95, (S) => M.ampStack(S, 2, 0.76)],
    ['Bass rig 8×10', v(0.6, 0.4, 1.5), 75, (S) => M.ampStack(S, 1, 1.25)],
    ['Guitar on stand', v(0.4, 0.4, 1.05), 4, (S) => M.guitarOnStand(S, '#b0461c')],
    ['Acoustic guitar on stand', v(0.42, 0.42, 1.05), 4, (S) => M.guitarOnStand(S, C.oak, false, true)],
    ['Bass on stand', v(0.42, 0.75, 1.2), 5, (S) => M.guitarOnStand(S, '#2b3a5c', true)],
    ['Double bass', v(0.7, 0.6, 1.85), 12, M.doubleBass, C.walnut, 'upright contrabass'],
    ['Cello with chair', v(0.6, 0.9, 1.25), 10, M.cello, C.walnut, 'orchestra strings'],
    ['Saxophone on stand', v(0.36, 0.36, 0.75), 4, M.saxophone, C.gold, 'brass'],
    ['Harp', v(0.5, 0.4, 1.8), 36, M.harp, C.oak, 'concert'],
    ['Marimba', v(2.3, 0.9, 0.95), 80, M.marimba, C.walnut, 'percussion xylophone vibraphone'],
    ['Mic on boom stand', v(0.6, 0.9, 1.6), 4, (S) => M.micStand(S, true), C.black, 'vocal microphone'],
    ['Mic on straight stand', v(0.32, 0.32, 1.6), 3, (S) => M.micStand(S, false), C.black, 'vocal microphone'],
    ['Music stand', v(0.5, 0.4, 1.2), 2, (S) => M.mk(S, (b) => { b.tripod(C.black, 0, 0, 0.3, 0.22, 0.012).cyl(C.black, [0, 0, 0.65], [0.02, 0.02, 0.8], { f: 'metal' }).box(C.black, [0, 0, S.z - 0.16], [S.x, 0.01, 0.32], { r: [-20, 0, 0] }).box(C.black, [0, -0.06, S.z - 0.31], [S.x, 0.06, 0.01], { r: [-20, 0, 0] }) })],
    ['Pioneer CDJ-style deck', v(.33, .45, .12), 6, (S) => M.mk(S, (b) => {
      b.box(C.black, [0, 0, .045], [S.x, S.y, .09], { f: 'satin' })
      b.cyl(C.chrome, [.035, .04, .097], [.19, .19, .012], { f: 'metal' })
      b.cyl(C.black, [.035, .04, .106], [.155, .155, .007])
      b.box('#182c46', [0, -.165, .095], [.24, .08, .004], { f: 'gloss' })
      for (let i = 0; i < 4; i++) b.box(i % 2 ? '#1d9aca' : C.grey, [-.11 + i * .044, .177, .096], [.03, .022, .01])
    }), C.black, 'cdj pioneer dj media player deck'],
    ['Pioneer DJM-style mixer', v(.41, .46, .12), 10, (S) => M.mk(S, (b) => {
      b.box(C.black, [0, 0, .047], [S.x, S.y, .094], { f: 'satin' })
      for (let ch = 0; ch < 4; ch++) {
        const x = -.12 + ch * .08
        for (let row = 0; row < 5; row++) b.cyl(row === 0 ? C.chrome : C.grey, [x, -.15 + row * .047, .103], [.024, .024, .017])
        b.box('#161721', [x, .13, .096], [.006, .073, .002])
        b.box(C.chrome, [x, .105 + ch * .01, .103], [.023, .012, .012])
      }
      b.box(C.grey, [0, .196, .105], [.027, .015, .01])
    }), C.black, 'djm pioneer dj mixing desk'],
    ['DJ booth', v(1.8, 0.8, 1.1), 70, M.djBooth, C.black, 'decks cdj mixer'],
    ['Congas pair', v(0.8, 0.5, 0.95), 18, (S) => M.mk(S, (b) => { for (const [x, d, h] of [[-0.18, 0.3, 0.75], [0.18, 0.28, 0.72]] as const) { b.add('cyl', C.wood, [x, 0, h / 2 + 0.12], [d, d, h], { t: 0.85, f: 'gloss' }).cyl(C.ivory, [x, 0, h + 0.125], [d * 0.85, d * 0.85, 0.01]).ring(C.chrome, [x, 0, h + 0.12], d * 0.9, 0.02, 'z', { f: 'metal' }).tripod(C.chrome, x, 0, 0.2, 0.18, 0.016) } })],
    ['Timpani', v(0.8, 0.8, 0.9), 45, (S) => M.mk(S, (b) => { b.add('hemi', '#b5813a', [0, 0, 0.55], [S.x * 0.95, S.y * 0.95, 0.5], { r: [180, 0, 0], f: 'metal' }).cyl(C.ivory, [0, 0, 0.8], [S.x * 0.95, S.y * 0.95, 0.01]).ring(C.chrome, [0, 0, 0.8], S.x, 0.03, 'z', { f: 'metal' }); for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.rod(C.black, [Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.4], [Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.03], 0.03).sph(C.rubber, [Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.03], [0.05, 0.05, 0.05]) } b.box(C.black, [0, -0.38, 0.04], [0.12, 0.2, 0.03], { r: [10, 0, 0] }) })],
    ['Orchestra chair + stand', v(0.6, 0.9, 1.2), 7, (S) => M.mk(S, (b) => { M.stackChair(v(0.46, 0.5, 0.84), C.black, C.metal).forEach((q) => b.parts.push({ ...q, pos: { x: q.pos.x * 0.46 / S.x, y: q.pos.y * 0.5 / S.y + 0.2, z: (q.pos.z + 0.5) * 0.84 / S.z - 0.5 }, size: { x: q.size.x * 0.46 / S.x, y: q.size.y * 0.5 / S.y, z: q.size.z * 0.84 / S.z } })); b.tripod(C.black, 0, -0.3, 0.3, 0.2, 0.012).cyl(C.black, [0, -0.3, 0.65], [0.02, 0.02, 0.8]).box(C.black, [0, -0.3, S.z - 0.16], [0.5, 0.01, 0.3], { r: [-20, 0, 0] }) })],
    ['Backline road case', v(1.2, 0.6, 0.8), 70, (S) => M.roadcase(S), C.black]
  ]),
  ...make('Foldback & monitors', 'audio', [
    ['Wedge 12" (generic)', v(0.55, 0.42, 0.33), 18, (S) => M.wedgeMonitor(S), C.black, 'monitor foldback'],
    ['Wedge 15" (generic)', v(0.62, 0.5, 0.38), 25, (S) => M.wedgeMonitor(S), C.black, 'monitor foldback'],
    ['d&b M4 wedge', v(0.66, 0.53, 0.36), 31, (S) => M.wedgeMonitor(S, '#3a3c40'), C.black, 'monitor foldback dandb'],
    ['L-Acoustics X15 HiQ', v(0.56, 0.47, 0.33), 21, (S) => M.wedgeMonitor(S, '#3a3c40'), C.black, 'monitor foldback lacoustics'],
    ['Low-profile wedge', v(0.7, 0.45, 0.22), 20, (S) => M.wedgeMonitor(S), C.black, 'monitor foldback'],
    ['Drum fill (sub + top)', v(0.6, 0.65, 1.3), 95, (S) => M.stack(S, [{ h: 0.62, drivers: [{ dia: 0.45, z: 0 }] }, { h: 0.66, drivers: [{ dia: 0.36, z: -0.12 }, { dia: 0.1, z: 0.2 }] }]), C.black, 'monitor'],
    ['Side fill stack', v(0.75, 0.8, 2.1), 160, (S) => M.stack(S, [{ h: 0.7, drivers: [{ dia: 0.46, z: 0 }] }, ...pa(0.69, 2)]), C.black, 'monitor sidefill'],
    ['Speaker on pole', v(1.0, 1.0, 1.9), 30, M.speakerOnPole, C.black, 'sub top tripod'],
    ['Stage sub 18"', v(0.6, 0.75, 0.55), 60, (S) => M.stack(S, [{ h: 0.53, drivers: [{ dia: 0.46, z: 0 }] }]), C.black],
    ['Drum sub 15"', v(0.5, 0.6, 0.5), 40, (S) => M.stack(S, [{ h: 0.48, drivers: [{ dia: 0.38, z: 0 }] }]), C.black, 'thumper'],
    ['IEM rack', v(0.55, 0.6, 0.7), 35, (S) => M.rackCase(S, 4), C.black, 'in-ear wireless'],
    ['Wireless mic rack', v(0.55, 0.6, 0.55), 28, (S) => M.rackCase(S, 3), C.black, 'radio mics receivers'],
    ['Personal monitor mixer', v(0.5, 0.5, 1.3), 4, iemMixer, C.black, 'aviom me-1 iem'],
    ['Stage box 32/16', v(0.48, 0.34, 0.25), 15, stagebox, '#3a3f47', 'stagebox snake'],
    ['Monitor mixing position', v(1.4, 0.9, 1.15), 60, (S) => M.consoleDesk(S, 'audio')]
  ]),
  ...make('Control & FOH', 'audio', [
    ['FOH audio console', v(1.55, 0.81, 1.25), 60, (S) => M.consoleDesk(S, 'audio'), undefined, 'mixing desk'],
    ['Monitor mixing desk', v(1.13, 0.72, 1.2), 45, (S) => M.consoleDesk(S, 'audio')],
    ['Lighting console', v(1.22, 0.73, 1.2), 45, (S) => M.consoleDesk(S, 'lighting'), undefined, 'grandma desk'],
    ['Video switcher desk', v(1.37, 0.74, 1.2), 40, (S) => M.consoleDesk(S, 'video'), undefined, 'vision mixer'],
    ['Production desk', v(1.83, 0.76, 0.76), 25, (S) => M.rectTable(S, C.ink, C.metal, true), C.ink],
    ['Crew work table', v(1.52, 0.75, 0.76), 20, (S) => M.rectTable(S, '#d8d4ca', C.metal)],
    ['Laptop', v(0.35, 0.25, 0.23), 2, M.laptopModel],
    ['Multiview monitor', v(0.74, 0.24, 0.48), 8, M.monitorOnStand],
    ['Desktop computer', v(0.21, 0.47, 0.45), 9, (S) => M.mk(S, (b) => { b.rbox(C.ink, [0, 0, S.z / 2], [S.x, S.y, S.z], { f: 'satin' }).box(C.blue, [0, -S.y / 2 - 0.002, S.z * 0.85], [0.01, 0.004, 0.01], { f: 'glow' }).box(C.grey, [0, -S.y / 2 - 0.002, S.z * 0.5], [S.x * 0.7, 0.004, S.z * 0.6]) })],
    ['Video processor rack', v(0.59, 0.65, 0.37), 18, (S) => M.rackCase(S, 2)],
    ['Media server rack', v(0.61, 0.83, 0.96), 45, (S) => M.rackCase(S, 6)],
    ['Amplifier rack', v(0.62, 0.74, 1.18), 110, (S) => M.rackCase(S, 8)],
    ['Network rack', v(0.6, 0.72, 1.26), 55, (S) => M.rackCase(S, 10)],
    ['Dimmer / power distro', v(0.6, 0.6, 0.9), 70, (S) => M.rackCase(S, 5, '#2b2f36'), undefined, 'distribution powerlock'],
    ['FOH riser 3 × 2.4 m', v(3, 2.44, 0.95), 220, fohRiser, undefined, 'mix position'],
    ['FOH tent 3 × 3 m', v(3, 3, 3), 60, M.tent, C.cloth, 'gazebo canopy']
  ]).map((o) => (/switcher|multiview|video processor|media server/i.test(o.name) ? { ...o, cls: 'video' as ClassId } : /lighting console|dimmer/i.test(o.name) ? { ...o, cls: 'lighting' as ClassId } : o)),
  ...make('Barriers & access', 'staging', [
    ['Crowd barrier 1 m', v(1, 1.1, 1.2), 50, M.crowdBarrier, C.alu, 'front of house pit mojo'],
    ['Crowd barrier corner', v(1.1, 1.1, 1.2), 55, (S) => M.mk(S, (b) => { const fy = -S.y / 2 + 0.06, fx = -S.x / 2 + 0.06; b.box(C.alu, [0, fy, S.z / 2], [S.x, 0.04, S.z], { f: 'metal' }).box(C.alu, [fx, 0, S.z / 2], [0.04, S.y, S.z], { f: 'metal' }).rbox(C.alu, [0, fy, S.z - 0.03], [S.x, 0.12, 0.06], { f: 'metal' }).rbox(C.alu, [fx, 0, S.z - 0.03], [0.12, S.y, 0.06], { f: 'metal' }).box(C.alu, [0.1, 0.1, 0.02], [S.x - 0.25, S.y - 0.25, 0.04], { f: 'metal' }).rod(C.alu, [fx + 0.03, fy + 0.03, S.z - 0.08], [S.x / 2 - 0.1, S.y / 2 - 0.1, 0.04], 0.06, { f: 'metal' }) }), C.alu],
    ['Pedestrian barrier 2.3 m', v(2.3, 0.5, 1.1), 15, M.pedestrianBarrier, C.chrome, 'bike rack'],
    ['Cable ramp 5-channel 0.9 m', v(0.9, 0.5, 0.08), 18, cableRamp(5), C.yellow, 'cable protector'],
    ['Cable ramp 2-channel', v(0.9, 0.3, 0.05), 6, cableRamp(2), C.yellow],
    ['Stage stairs 3-tread', v(1.2, 0.9, 1.5), 40, (S) => M.stairs(S, 3)],
    ['A-frame ladder 2.4 m', v(0.6, 1.2, 2.4), 14, ladder],
    ['Wheelchair platform', v(2.4, 1.5, 1.4), 200, wheelchairPlatform, undefined, 'accessible viewing ramp'],
    ['Road case 1200', v(1.2, 0.6, 0.75), 55, (S) => M.roadcase(S), C.black, 'flight case'],
    ['Road case 600', v(0.6, 0.6, 0.75), 30, (S) => M.roadcase(S), C.black, 'flight case'],
    ['Cable trunk', v(1.2, 0.6, 0.6), 40, (S) => M.roadcase(S, '#2b3a5c'), '#2b3a5c', 'flight case'],
    ['Truss dolly stack', v(3, 0.8, 0.9), 80, trussDolly]
  ]),
  ...make('Effects', 'lighting', [
    ['Hazer', v(0.45, 0.3, 0.25), 12, (S) => M.hazer(S), C.black, 'haze atmosphere'],
    ['Fog machine', v(0.6, 0.3, 0.25), 15, fogMachine, C.black, 'smoke'],
    ['Low fog machine', v(0.7, 0.5, 0.55), 40, lowFog, undefined, 'dry ice'],
    ['Snow machine', v(0.5, 0.4, 0.35), 15, snowMachine, C.ivory, 'snowfall'],
    ['Fan (effects)', v(0.6, 0.35, 0.65), 15, M.fan],
    ['Follow spot on stand', v(0.6, 1.3, 1.9), 60, M.followSpot, C.black, 'followspot'],
    ['Mirror ball 50 cm', v(0.5, 0.5, 0.75), 6, M.mirrorBall, C.chrome, 'disco glitter'],
    ['Confetti cannon', v(0.25, 0.25, 0.8), 6, (S) => M.confettiCannon(S)],
    ['CO2 jet', v(0.3, 0.3, 0.5), 8, co2Jet, C.chrome, 'cryo'],
    ['Flame unit', v(0.5, 0.5, 0.5), 35, M.flameUnit, undefined, 'pyro'],
    ['Spark machine', v(0.3, 0.3, 0.35), 8, sparkMachine, undefined, 'cold spark sparkular'],
    ['Bubble machine', v(0.35, 0.3, 0.3), 5, bubbleMachine]
  ]),
  ...make('Cameras & video', 'video', [
    ['Broadcast camera on pedestal', v(0.8, 0.9, 1.75), 90, (S) => M.broadcastCamera(S)],
    ['Cinema camera on tripod', v(0.9, 0.9, 1.6), 25, (S) => M.broadcastCamera(S, true)],
    ['PTZ camera', v(0.23, 0.25, 0.23), 3, M.ptzCamera],
    ['Camera platform 2 × 2 m', v(2, 2, 2.2), 220, camPlatform, undefined, 'riser tower'],
    ['Camera tower 4 m', v(1.5, 1.5, 4), 400, M.towerScaffold, undefined, 'scaffold'],
    ['Jib / crane', v(1, 4, 2.2), 180, jib],
    ['Camera dolly track 3 m', v(0.7, 3, 0.4), 50, dollyTrack],
    ['Confidence monitor', v(0.75, 0.5, 0.5), 15, confidence, undefined, 'prompter foldback screen'],
    ['TV on stand 65"', v(1.5, 0.7, 1.9), 55, tvOnStand],
    ['Autocue / teleprompter', v(0.6, 0.7, 1.6), 20, M.teleprompter]
  ]),
  ...make('Decor', 'staging', [
    ['Potted plant (small)', v(0.5, 0.5, 0.9), 15, (S) => M.potPlant(S, 0.35)],
    ['Potted tree', v(0.9, 0.9, 2.2), 40, (S) => M.potPlant(S, 0.45, true)],
    ['Palm tree', v(1.8, 1.8, 3), 60, M.palmTree],
    ['Flower arrangement', v(0.6, 0.6, 0.7), 8, flowers],
    ['Planter box 1.2 m', v(1.2, 0.4, 0.9), 60, planterBox],
    ['Floor lamp', v(0.45, 0.45, 1.7), 6, M.floorLamp, C.gold, 'standard lamp'],
    ['Chandelier', v(1.0, 1.0, 1.2), 25, M.chandelier, C.gold, 'crystal'],
    ['Neon sign', v(1.2, 0.08, 0.6), 6, (S) => M.neonSign(S, '#ff3fa4'), '#ff3fa4', 'led flex'],
    ['Light-up letters', v(2.4, 0.2, 1.2), 30, (S) => M.letters(S, 'LOVE', C.amber), C.amber, 'marquee'],
    ['Pipe & drape bay 3 m', v(3, 0.45, 2.4), 20, (S) => M.pipeDrape(S), C.black],
    ['Christmas tree', v(1.4, 1.4, 2.6), 30, xmasTree],
    ['Red carpet runner 6 m', v(1.2, 6, 0.02), 25, carpet],
    ['Step & repeat wall 3 m', v(3, 0.4, 2.4), 45, stepRepeat, undefined, 'media wall backdrop'],
    ['Photo booth', v(2.4, 2.4, 2.3), 60, photoBooth, undefined, 'selfie backdrop camera ring light']
  ]),
  ...make('People', 'staging', [
    ['Performer (standing)', v(0.6, 0.32, 1.78), 75, (S) => M.person(S, '#c23b3b', { armsUp: true }), undefined, 'scale figure person'],
    ['Singer with mic', v(0.6, 0.4, 1.72), 70, (S) => M.person(S, '#1c1d20', { mic: true, skin: C.skin2, hair: '#141010' }), undefined, 'scale figure person vocalist'],
    ['Guitarist', v(0.6, 0.45, 1.8), 78, (S) => M.person(S, '#2b2b2b', { guitar: true, legs: C.ink }), undefined, 'scale figure person musician'],
    ['Presenter (standing)', v(0.6, 0.32, 1.7), 70, (S) => M.person(S, '#2c3e60', { legs: '#2a2f3a' }), undefined, 'scale figure person'],
    ['Audience member (standing)', v(0.6, 0.32, 1.72), 75, (S) => M.person(S, '#557a55', { skin: C.skin2 }), undefined, 'scale figure person crowd'],
    ['Seated person', v(0.6, 0.75, 1.35), 75, (S) => M.seatedPerson(S, '#8a6aa8'), undefined, 'scale figure person'],
    ['Wheelchair user', v(0.7, 1.0, 1.35), 95, (S) => M.wheelchairUser(S, '#3b6b8a'), undefined, 'scale figure person accessible']
  ])
] as StageObject[]).map((o) => (HUNG[o.name] ? { ...o, hang: HUNG[o.name], tags: `${o.tags ?? ''} hanging flown`.trim() } : o))

/** The older built-in furniture presets, kept so existing files and imports still match. */
export const LEGACY_FURNITURE = FURNITURE
