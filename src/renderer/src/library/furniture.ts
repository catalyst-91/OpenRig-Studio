import type { Vec3 } from '../lib/types'

export type PartShape = 'box' | 'rbox' | 'cyl' | 'cylx' | 'cyly' | 'sph' | 'hemi' | 'cone' | 'torus' | 'capsule' | 'wedge'
export type PartFinish = 'matte' | 'satin' | 'metal' | 'gloss' | 'screen' | 'glow' | 'glass' | 'fabric'
/**
 * pos/size are fractions of the object's size, centred on the object (−0.5..0.5).
 * cyl = upright cylinder (cylx/cyly lie along X/Y), cone = upright cone, hemi = dome (flat side down),
 * torus = upright-axis ring (size.z is the tube thickness), capsule = upright pill, rbox = rounded box,
 * wedge = slopes down towards +Y. rot is degrees about X, Y, Z (applied after sizing, about the part centre).
 * taper scales the top of a cyl/cylx/cyly (0 = cone point, 1 = straight).
 */
export interface FurniturePart { pos: Vec3; size: Vec3; shape?: PartShape; color?: string; rot?: Vec3; taper?: number; finish?: PartFinish }
export interface FurniturePreset { name: string; size: Vec3; color?: string; parts: FurniturePart[] }
const vec = (x: number, y: number, z: number) => ({ x, y, z })
const part = (x: number, y: number, z: number, w: number, d: number, h: number): FurniturePart =>
  ({ pos: vec(x, y, z), size: vec(w, d, h) })
const legs = (height: number) => [-.38, .38].flatMap((x) => [-.36, .36].map((y) => part(x, y, -.5 + height / 2, .10, .10, height)))
const table = [part(0, 0, .43, 1, 1, .14), ...legs(.88)]
const chair = [part(0, 0, -.02, .96, .84, .12), part(0, .39, .23, .96, .13, .54), ...legs(.44)]
const couch = [part(0, 0, -.13, .88, .77, .34), part(0, .36, .16, 1, .23, .68),
  ...[-.46, .46].map((x) => part(x, 0, .01, .08, .9, .55))]
export const FURNITURE: FurniturePreset[] = [
  { name: 'Chair', size: vec(.49, .52, .87), parts: chair },
  { name: 'Bar stool', size: vec(.42, .42, .76), parts: table },
  { name: 'Banquet table', size: vec(1.83, .76, .76), parts: table },
  { name: 'Coffee table', size: vec(1.05, .55, .45), parts: table },
  { name: 'Sofa', size: vec(2.05, .86, .84), parts: couch },
  { name: 'Armchair', size: vec(.90, .86, .84), parts: couch },
  { name: 'Lectern', size: vec(.60, .44, 1.18), parts: [part(0, 0, .43, 1, 1, .14), part(0, 0, -.02, .6, .5, .78), part(0, 0, -.46, 1, .95, .08)] },
  { name: 'Service counter', size: vec(1.5, .62, 1.03), parts: [part(0, 0, -.02, .91, .86, .92), part(0, 0, .45, 1, 1, .10)] }
]

const desk = [part(0, 0, -.19, 1, 1, .62), part(0, .05, .36, .94, .80, .28), part(0, .32, .49, .74, .12, .09)]
const rack = [part(0, 0, 0, .92, .88, 1), ...[-.34, -.12, .1, .32].map((z) => part(0, -.46, z, .74, .06, .12))]
const camera = [part(0, 0, .32, .55, .58, .25), part(0, -.39, .32, .29, .22, .14), part(0, 0, -.11, .12, .12, .72),
  ...[-.34, .34].map((x) => part(x, 0, -.45, .26, .71, .09))]
export const CONTROL_EQUIPMENT: FurniturePreset[] = [
  { name: 'Broadcast camera on pedestal', size: vec(.74, .85, 1.72), parts: camera },
  { name: 'Cinema camera on tripod', size: vec(.71, .78, 1.55), parts: camera },
  { name: 'PTZ camera', size: vec(.23, .25, .23), parts: [part(0, 0, -.34, 1, 1, .3), part(0, 0, .12, .75, .75, .63), part(0, -.42, .12, .38, .15, .35)] },
  { name: 'FOH audio console', size: vec(1.55, .81, 1.03), parts: desk },
  { name: 'Monitor mixing desk', size: vec(1.13, .72, 1.01), parts: desk },
  { name: 'Lighting console', size: vec(1.22, .73, 1.04), parts: desk },
  { name: 'Video switcher desk', size: vec(1.37, .74, 1.02), parts: desk },
  { name: 'Production desk', size: vec(1.83, .76, .76), parts: table },
  { name: 'Desktop computer', size: vec(.21, .47, .45), parts: rack },
  { name: 'Laptop', size: vec(.35, .25, .23), parts: [part(0, 0, -.44, 1, 1, .12), part(0, .40, .03, 1, .09, .94)] },
  { name: 'Multiview monitor', size: vec(.74, .24, .48), parts: [part(0, 0, .09, 1, .29, .82), part(0, 0, -.39, .55, 1, .12)] },
  { name: 'Video processor rack', size: vec(.59, .65, .37), parts: rack },
  { name: 'Media server rack', size: vec(.61, .83, .96), parts: rack },
  { name: 'Amplifier rack', size: vec(.62, .74, 1.18), parts: rack },
  { name: 'Network rack', size: vec(.6, .72, 1.26), parts: rack },
  { name: 'Stagebox', size: vec(.47, .33, .12), parts: rack },
  { name: 'Folding chair', size: vec(.46, .47, .82), parts: chair },
  { name: 'Crew work table', size: vec(1.52, .75, .76), parts: table }
].map((preset) => ({ ...preset, color: '#465460' }))

export function readFurniture(data: unknown): FurniturePreset[] {
  const list = Array.isArray(data) ? data : [data]
  const triple = (v: unknown, positive: boolean): v is Vec3 => {
    if (!v || typeof v !== 'object') return false
    return ['x', 'y', 'z'].every((key) => {
      const n = (v as Record<string, unknown>)[key]
      return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= (positive ? 100 : 2) && (!positive || n > 0)
    })
  }
  if (!list.length || list.length > 150 || !list.every((v) => v && typeof v.name === 'string' && v.name.trim() &&
    triple(v.size, true) && Array.isArray(v.parts) && v.parts.length > 0 && v.parts.length <= 400 &&
    v.parts.every((p: FurniturePart) => p && triple(p.pos, false) && triple(p.size, true)))) {
    throw new Error('Use a preset JSON with a name, metre dimensions and normalised part positions and sizes.')
  }
  const shapes = ['box', 'rbox', 'cyl', 'cylx', 'cyly', 'sph', 'hemi', 'cone', 'torus', 'capsule', 'wedge']
  const finishes = ['matte', 'satin', 'metal', 'gloss', 'screen', 'glow', 'glass', 'fabric']
  const rot = (r: unknown): r is Vec3 => !!r && typeof r === 'object' && ['x', 'y', 'z'].every((k) => { const n = (r as Record<string, unknown>)[k]; return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 360 })
  const clean = (p: FurniturePart): FurniturePart => ({ pos: p.pos, size: p.size,
    ...(typeof p.shape === 'string' && shapes.includes(p.shape) ? { shape: p.shape } : {}),
    ...(rot(p.rot) ? { rot: p.rot } : {}),
    ...(typeof p.taper === 'number' && p.taper >= 0 && p.taper <= 4 ? { taper: p.taper } : {}),
    ...(typeof p.finish === 'string' && finishes.includes(p.finish) ? { finish: p.finish } : {}),
    ...(typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? { color: p.color } : {}) })
  return list.map((v) => ({ name: v.name.trim().slice(0, 80), size: v.size, parts: v.parts.map(clean),
    color: typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : undefined }))
}
