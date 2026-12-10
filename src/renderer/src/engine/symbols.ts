// Symbols: one definition with separate plan, front, side and 3D representations, all measured in
// metres from its insertion point. Placed symbols are ordinary set pieces that keep a link to it.
import { Euler, Vector3 } from 'three'
import type { BoxObj, Project, SceneObj, Vec3 } from '../lib/types'
import type { FurniturePart } from '../library/furniture'
import { MODEL_EXTENSIONS, type ModelAsset } from '../library/customModels'
import type { Assembly } from './showOperations'

export type Face = 'plan' | 'front' | 'side'
export const FACES: Record<Face, string> = { plan: 'Plan', front: 'Front', side: 'Side' }
export type Pt = [number, number]
export type Shape =
  | { kind: 'line'; points: Pt[]; closed?: boolean; fill?: boolean }
  | { kind: 'circle'; x: number; y: number; r: number }
  | { kind: 'text'; x: number; y: number; h: number; text: string }
export const PART_SHAPES = { box: 'Box', cyl: 'Upright cylinder', cylx: 'Cylinder along X', cyly: 'Cylinder along Y', sph: 'Sphere', cone: 'Cone' } as const
export interface SymbolPart { shape: keyof typeof PART_SHAPES; pos: Vec3; size: Vec3; color?: string }
export interface SymbolDef {
  id: string; name: string; tags: string; color: string
  views: Record<Face, Shape[]>
  parts: SymbolPart[]
  /** an imported 3D model replaces the parts; centre is where its middle sits */
  model?: { asset: ModelAsset; centre: Vec3 }
  points: { name: string; pos: Vec3 }[]
  /** custom record fields and the value a new placement starts with */
  records: { name: string; value: string }[]
  /** leave empty until it is known */
  weightKg?: number
  notes?: string
}
/** kept on each placed symbol; points are fractions of the object's size from its centre */
export interface SymbolLink { id: string; insertion: Vec3; points: { name: string; pos: Vec3 }[]; records: Record<string, string>; weightUnknown?: boolean }

const AX = ['x', 'y', 'z'] as const
const vec = (f: (a: 'x' | 'y' | 'z') => number): Vec3 => ({ x: f('x'), y: f('y'), z: f('z') })
const turn = (v: Vec3, rot: Vec3) => { const q = new Vector3(v.x, v.y, v.z).applyEuler(new Euler(rot.x * Math.PI / 180, rot.y * Math.PI / 180, rot.z * Math.PI / 180)); return { x: q.x, y: q.y, z: q.z } }
const add = (a: Vec3, b: Vec3, k = 1) => vec((i) => a[i] + b[i] * k)

export const newSymbol = (id: string, name = 'New symbol'): SymbolDef => ({ id, name, tags: '', color: '#8a8f98', views: { plan: [], front: [], side: [] }, parts: [{ shape: 'box', pos: { x: 0, y: 0, z: .5 }, size: { x: 1, y: 1, z: 1 } }], points: [], records: [] })

/** The 3D body: its size and where its middle sits from the insertion point. */
export function symbolBody(s: SymbolDef): { centre: Vec3; size: Vec3 } {
  if (s.model) return { centre: s.model.centre, size: s.model.asset.size }
  if (!s.parts.length) return { centre: { x: 0, y: 0, z: .05 }, size: { x: .1, y: .1, z: .1 } }
  const lo = vec((a) => Math.min(...s.parts.map((p) => p.pos[a] - p.size[a] / 2))), hi = vec((a) => Math.max(...s.parts.map((p) => p.pos[a] + p.size[a] / 2)))
  return { centre: vec((a) => (lo[a] + hi[a]) / 2), size: vec((a) => Math.max(.001, hi[a] - lo[a])) }
}

/** Write a definition into a placed object, keeping its insertion point where it is. */
export function applySymbol(o: BoxObj, s: SymbolDef) {
  const { centre, size } = symbolBody(s), at = insertionPoint(o), fraction = (p: Vec3) => vec((a) => (p[a] - centre[a]) / size[a])
  const own = o.symbol?.records ?? {}, weightFollows = !o.symbol || o.symbol.weightUnknown || o.weightKg === o.symbolWeight
  o.symbol = { id: s.id, insertion: fraction({ x: 0, y: 0, z: 0 }), points: s.points.map((p) => ({ name: p.name, pos: fraction(p.pos) })), records: Object.fromEntries(s.records.map((r) => [r.name, own[r.name] ?? r.value])) }
  if (weightFollows) { o.weightKg = s.weightKg ?? 0; o.symbolWeight = s.weightKg; if (s.weightKg === undefined) o.symbol.weightUnknown = true }
  o.size = { ...size }; o.color = s.color
  o.model = s.model ? { asset: s.model.asset, attachments: s.points.map((p) => ({ name: p.name, offset: add(p.pos, centre, -1) })) } : undefined
  o.furnitureParts = s.model || !s.parts.length ? undefined : s.parts.map((p): FurniturePart => ({ shape: p.shape, color: p.color, pos: vec((a) => (p.pos[a] - centre[a]) / size[a]), size: vec((a) => p.size[a] / size[a]) }))
  // the middle goes wherever keeps the insertion point still
  o.pos = add(at, turn(centre, o.rot))
}
const fromCentre = (o: BoxObj, f: Vec3) => add(o.pos, turn(vec((a) => f[a] * o.size[a]), o.rot))
export const insertionPoint = (o: BoxObj): Vec3 => o.symbol ? fromCentre(o, o.symbol.insertion) : o.pos
export const symbolPoint = (o: SceneObj, name: string) => { const p = o.kind === 'box' && o.symbol?.points.find((x) => x.name === name); return p ? fromCentre(o as BoxObj, p.pos) : undefined }

/** Place a symbol with its insertion point at a position. `box` is a plain set piece to fill in. */
export function placeSymbol(p: Project, s: SymbolDef, box: BoxObj, at: Vec3) {
  if (!p.drafting?.symbols?.some((x) => x.id === s.id)) ((p.drafting ??= {}).symbols ??= []).push(structuredClone(s))
  const def = p.drafting!.symbols!.find((x) => x.id === s.id)!, n = p.objects.filter((o) => o.kind === 'box' && o.symbol?.id === s.id).length
  box.name = def.name + (n ? ' ' + (n + 1) : ''); box.pos = { ...at }; box.symbol = undefined
  applySymbol(box, def)
  p.objects.push(box)
  return box
}

/** Add or change a definition. Every placed copy follows; its position and own record values stay. */
export function saveSymbol(p: Project, s: SymbolDef) {
  const list = (p.drafting ??= {}).symbols ??= [], i = list.findIndex((x) => x.id === s.id), copy = structuredClone(s)
  if (i < 0) list.push(copy)
  else list[i] = copy
  let count = 0
  for (const o of p.objects) if (o.kind === 'box' && o.symbol?.id === s.id) { applySymbol(o, copy); count++ }
  return count
}

// ---------- drawing ----------
/** The outline of the 3D body seen from one side, as a starting point for the 2D drawing. */
export function outlineFromBody(s: SymbolDef, face: Face): Shape[] {
  const [h, v] = face === 'plan' ? ['x', 'y'] as const : face === 'front' ? ['x', 'z'] as const : ['y', 'z'] as const
  const body = symbolBody(s), parts = s.model ? [{ shape: 'box' as const, pos: body.centre, size: body.size }] : s.parts
  return parts.map((p): Shape => {
    const round = p.shape === 'sph' || (face === 'plan' && (p.shape === 'cyl' || p.shape === 'cone')) || (face === 'side' && p.shape === 'cylx') || (face === 'front' && p.shape === 'cyly')
    if (round && Math.abs(p.size[h] - p.size[v]) < .001) return { kind: 'circle', x: p.pos[h], y: p.pos[v], r: p.size[h] / 2 }
    const [l, r, b, t] = [p.pos[h] - p.size[h] / 2, p.pos[h] + p.size[h] / 2, p.pos[v] - p.size[v] / 2, p.pos[v] + p.size[v] / 2]
    return { kind: 'line', closed: true, points: p.shape === 'cone' && face !== 'plan' ? [[l, b], [r, b], [(l + r) / 2, t]] : [[l, b], [r, b], [r, t], [l, t]] }
  })
}

/** Shapes to draw for a placed symbol, in model coordinates of the view. Undefined uses the plain outline. */
export function placedShapes(p: Project, o: SceneObj, plane: Face): { shapes: Shape[]; map: (q: Pt) => Pt; scale: number } | undefined {
  if (o.kind !== 'box' || !o.symbol || Math.abs(o.rot.x) > .01 || Math.abs(o.rot.y) > .01) return undefined
  const s = p.drafting?.symbols?.find((x) => x.id === o.symbol!.id)
  if (!s) return undefined
  const at = insertionPoint(o), body = symbolBody(s), k = vec((a) => o.size[a] / body.size[a]), r = o.rot.z * Math.PI / 180, c = Math.cos(r), n = Math.sin(r)
  if (plane === 'plan') return s.views.plan.length ? { shapes: s.views.plan, scale: (k.x + k.y) / 2, map: ([x, y]) => [at.x + x * k.x * c - y * k.y * n, at.y + x * k.x * n + y * k.y * c] } : undefined
  // an elevation shows the front or side drawing only when the symbol is square to it
  const [fx, fy, base] = plane === 'front' ? [c, -n, at.x] : [n, c, at.y]
  const face = Math.abs(fx) > .9999 ? 'front' : Math.abs(fy) > .9999 ? 'side' : undefined
  if (!face || !s.views[face].length) return undefined
  const dir = Math.sign(face === 'front' ? fx : fy) * (face === 'front' ? k.x : k.y)
  return { shapes: s.views[face], scale: (Math.abs(dir) + k.z) / 2, map: ([h, v]) => [base + h * dir, at.z + v * k.z] }
}

// ---------- libraries and files ----------
export interface ResourceFile { format: 'openrig-resources'; version: 1; symbols: SymbolDef[]; assemblies: Assembly[] }
const LIMIT = 20000
const num = (v: unknown, name: string, min = -1000, max = 1000) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error(name + ' is outside the allowed range.'); return v }
const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : ''
const list = (v: unknown, max: number, name: string): Record<string, unknown>[] => { if (v === undefined) return []; if (!Array.isArray(v) || v.length > max) throw new Error(name + ' could not be read.'); return v }
const point = (v: unknown, name: string, min?: number): Vec3 => { const o = (v ?? {}) as Record<string, unknown>; return vec((a) => num(o[a], name, min)) }
const colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined

/** Rebuild a symbol from file data, keeping only known fields with sensible values. */
export function readSymbol(raw: unknown): SymbolDef {
  const s = (raw ?? {}) as Record<string, unknown>, name = str(s.name, 80).trim()
  if (!name || typeof s.id !== 'string' || !/^[\w-]{1,80}$/.test(s.id)) throw new Error('A symbol has no name or ID.')
  const views = (s.views ?? {}) as Record<string, unknown>
  const shapes = (face: Face): Shape[] => list(views[face], LIMIT, name + ' ' + face + ' drawing').map((x): Shape => {
    if (x.kind === 'circle') return { kind: 'circle', x: num(x.x, name), y: num(x.y, name), r: num(x.r, name, 0) }
    if (x.kind === 'text') return { kind: 'text', x: num(x.x, name), y: num(x.y, name), h: num(x.h, name, .001, 10), text: str(x.text) }
    if (x.kind !== 'line' || !Array.isArray(x.points) || x.points.length < 2 || x.points.length > LIMIT) throw new Error(name + ' has a shape this version cannot read.')
    return { kind: 'line', points: x.points.map((q): Pt => [num(q?.[0], name), num(q?.[1], name)]), closed: x.closed === true || undefined, fill: x.fill === true || undefined }
  })
  const m = s.model as { asset?: Record<string, unknown>; centre?: unknown } | undefined
  let model: SymbolDef['model']
  if (m) {
    const a = m.asset ?? {}
    if (!MODEL_EXTENSIONS.includes(a.format as ModelAsset['format']) || typeof a.data !== 'string' || a.data.length > 65_000_000 || typeof a.id !== 'string') throw new Error(name + ' has a 3D model that cannot be read.')
    model = { centre: point(m.centre, name), asset: { id: a.id, name: str(a.name), format: a.format as ModelAsset['format'], data: a.data, size: point(a.size, name, .0001) } }
  }
  const unique = <T extends { name: string }>(items: T[]) => items.filter((x, i) => x.name && items.findIndex((y) => y.name === x.name) === i)
  return {
    id: s.id, name, tags: str(s.tags), color: colour(s.color) ?? '#8a8f98', views: { plan: shapes('plan'), front: shapes('front'), side: shapes('side') },
    parts: list(s.parts, 500, name + ' 3D parts').map((x) => ({ shape: x.shape as string in PART_SHAPES ? x.shape as SymbolPart['shape'] : 'box', pos: point(x.pos, name), size: point(x.size, name, .0001), color: colour(x.color) })),
    model, points: unique(list(s.points, 100, name + ' points').map((x) => ({ name: str(x.name, 60).trim(), pos: point(x.pos, name) }))),
    records: unique(list(s.records, 100, name + ' records').map((x) => ({ name: str(x.name, 60).trim(), value: str(x.value) }))),
    weightKg: s.weightKg === undefined || s.weightKg === null ? undefined : num(s.weightKg, name + ' weight', 0, 100000), notes: str(s.notes, 2000) || undefined
  }
}
const KINDS = new Set(['truss', 'hoist', 'fixture', 'speaker', 'focus', 'box'])
function readAssembly(raw: unknown): Assembly {
  const a = (raw ?? {}) as unknown as Assembly, name = str(a.name, 80).trim()
  if (!name || typeof a.id !== 'string' || !Array.isArray(a.objects) || !a.objects.length || a.objects.length > 5000) throw new Error('An assembly could not be read.')
  for (const o of a.objects) {
    if (!o || typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.layer !== 'string' || !KINDS.has(o.kind)) throw new Error(name + ' has an object that cannot be read.')
    point(o.pos, name); point(o.rot, name)
    if (o.kind === 'box') point(o.size, name, 0)
    if (o.kind === 'fixture' && !(a.fixtureTypes ?? []).some((f) => f?.id === o.typeId)) throw new Error(name + ' is missing a fixture profile.')
  }
  return { id: a.id, name, objects: a.objects, fixtureTypes: a.fixtureTypes ?? [], speakers: a.speakers, routes: a.routes ?? [], signals: a.signals ?? [], labels: a.labels ?? {}, layers: a.layers, symbols: a.symbols?.map(readSymbol) }
}
export function readResources(text: string): ResourceFile {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(text) } catch { throw new Error('This is not an OpenRig resource file.') }
  if (raw?.format !== 'openrig-resources') throw new Error('This is not an OpenRig resource file.')
  if (raw.version !== 1) throw new Error('This resource file was made by a newer version of OpenRig Studio.')
  return { format: 'openrig-resources', version: 1, symbols: list(raw.symbols, 5000, 'Symbols').map(readSymbol), assemblies: list(raw.assemblies, 1000, 'Assemblies').map(readAssembly) }
}
export const writeResources = (symbols: SymbolDef[], assemblies: Assembly[] = []): string => JSON.stringify({ format: 'openrig-resources', version: 1, symbols, assemblies } satisfies ResourceFile)

const stable = (v: unknown): string => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a < b ? -1 : 1)) : x)
export type ImportState = 'new' | 'same' | 'changed'
/** What bringing items into a library would do, by ID. */
export const compareItems = <T extends { id: string }>(incoming: T[], have: T[]) => incoming.map((item) => { const old = have.find((x) => x.id === item.id); return { item, old, state: (!old ? 'new' : stable(old) === stable(item) ? 'same' : 'changed') as ImportState } })
export const matches = (query: string, ...text: (string | undefined)[]) => { const all = text.join(' ').toLowerCase(); return query.toLowerCase().split(/\s+/).every((w) => all.includes(w)) }
export { AX as SYMBOL_AXES }
