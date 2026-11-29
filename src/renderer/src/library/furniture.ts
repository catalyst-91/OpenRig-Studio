import type { Vec3 } from '../lib/types'

export interface FurniturePart { pos: Vec3; size: Vec3 }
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
    triple(v.size, true) && Array.isArray(v.parts) && v.parts.length > 0 && v.parts.length <= 100 &&
    v.parts.every((p: FurniturePart) => p && triple(p.pos, false) && triple(p.size, true)))) {
    throw new Error('Use a preset JSON with a name, metre dimensions and normalised part positions and sizes.')
  }
  return list.map((v) => ({ name: v.name.trim().slice(0, 80), size: v.size, parts: v.parts,
    color: typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : undefined }))
}
