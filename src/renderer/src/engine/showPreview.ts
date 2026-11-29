import { Box3, Euler, Vector3 } from 'three'
import type { Project, SceneObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'

export interface Shot { id: string; name: string; eye: Vec3; target: Vec3; focalMm: number; sensorMm: number; seconds: number; notes?: string }
export interface Motion { id: string; objectId: string; name: string; start: Vec3; end: Vec3; seconds: number }
export interface SignalLink { id: string; kind: string; from: string; output: string; to: string; input: string; backup: boolean }
export interface Measurement { id: string; name: string; pos: Vec3; hz?: number; spl?: number; delayMs?: number }
export interface PreviewPlan { shots?: Shot[]; motions?: Motion[]; signals?: SignalLink[]; readings?: Measurement[]; schematics?: import('./schematic').SchematicPage[] }

export const verticalFov = (shot: Shot, aspect: number) => 2 * Math.atan(shot.sensorMm / (2 * shot.focalMm * aspect)) * 180 / Math.PI
export const between = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t })

export function previewSolid(object: SceneObj, pos = object.pos) {
  const type = object.kind === 'truss' ? findTruss(object.typeId) : undefined
  const size = object.kind === 'box' ? object.size
    : object.kind === 'truss' ? { x: object.piece === 'ring' ? object.ringDiameter ?? 4 : object.length,
      y: object.piece === 'ring' ? object.ringDiameter ?? 4 : type!.width ?? type!.depth, z: type!.depth }
    : { x: .45, y: .45, z: .45 }
  const rotation = new Euler(object.rot.x * Math.PI / 180, object.rot.y * Math.PI / 180, object.rot.z * Math.PI / 180)
  const origin = new Vector3(pos.x, pos.y, pos.z)
  const parts = object.kind === 'box' && object.furnitureParts?.length ? object.furnitureParts
    : [{ pos: { x: object.kind === 'truss' && object.piece !== 'ring' ? .5 : 0, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } }]
  return parts.map((part) => {
    const points: Vector3[] = []
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) {
      points.push(new Vector3((part.pos.x + x * part.size.x) * size.x, (part.pos.y + y * part.size.y) * size.y,
        (part.pos.z + z * part.size.z) * size.z).applyEuler(rotation).add(origin))
    }
    return points
  })
}

export function previewBounds(object: SceneObj, pos = object.pos) {
  return new Box3().setFromPoints(previewSolid(object, pos).flat())
}

export function shotObstructions(project: Project, shot: Shot) {
  const start = new Vector3(shot.eye.x, shot.eye.y, shot.eye.z)
  const end = new Vector3(shot.target.x, shot.target.y, shot.target.z)
  const distance = start.distanceTo(end)
  if (distance < .02) return []
  const direction = end.clone().sub(start).normalize()
  const right = direction.clone().cross(new Vector3(0, 0, 1))
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
  right.normalize()
  const up = right.clone().cross(direction).normalize()
  const half = distance * shot.sensorMm / (2 * shot.focalMm)
  const rays = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) =>
    end.clone().addScaledVector(right, x * half).addScaledVector(up, y * half * 9 / 16)))
  return project.objects.filter((object) => {
    if (object.kind === 'focus' || (object.kind === 'box' && object.role === 'deck')) return false
    const bounds = previewBounds(object).expandByScalar(-.002)
    return !bounds.containsPoint(start) && !bounds.containsPoint(end) && rays.some((target) => segmentHit(start, target, bounds))
  })
}

function segmentHit(a: Vector3, b: Vector3, bounds: Box3) {
  let lo = 0, hi = 1
  for (const axis of ['x', 'y', 'z'] as const) {
    const move = b[axis] - a[axis]
    if (Math.abs(move) < 1e-8) {
      if (a[axis] < bounds.min[axis] || a[axis] > bounds.max[axis]) return false
      continue
    }
    const p = (bounds.min[axis] - a[axis]) / move, q = (bounds.max[axis] - a[axis]) / move
    lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q))
    if (hi < lo) return false
  }
  return true
}

export function motionClashes(project: Project, motion: Motion) {
  const model = project.objects.find((o) => o.id === motion.objectId)
  if (!model) return []
  const swept = previewBounds(model, motion.start).union(previewBounds(model, motion.end)).expandByScalar(-.005)
  const items = project.objects.filter((o) => o.id !== model.id && o.kind !== 'focus' && swept.intersectsBox(previewBounds(o))).map((o) => o.name)
  const zones = (project.fieldWork?.zones ?? []).filter((zone) => swept.intersectsBox(new Box3().setFromCenterAndSize(
    new Vector3(zone.pos.x, zone.pos.y, zone.pos.z), new Vector3(zone.size.x, zone.size.y, zone.size.z)
  ))).map((zone) => zone.name)
  return [...items, ...zones]
}

export function signalChecks(project: Project) {
  const objects = new Set(project.objects.map((o) => o.id))
  const inputs = new Map<string, string>()
  const outputs = new Map<string, SignalLink>()
  const warnings: string[] = []
  const normalize = (name: string) => name.trim().toLowerCase()
  for (const link of project.preview?.signals ?? []) {
    const label = link.kind + ' ' + link.output + ' → ' + link.input
    if (!objects.has(link.from) || !objects.has(link.to) || !link.output.trim() || !link.input.trim()) warnings.push(label + ': incomplete endpoints.')
    if (link.from === link.to) warnings.push(label + ': source and destination are the same device.')
    const target = link.to + ':' + normalize(link.input)
    const origin = link.from + ':' + normalize(link.output)
    if (inputs.has(target)) warnings.push(label + ': input is already assigned.')
    if (outputs.has(origin)) warnings.push(label + ': output is used by multiple links. Model the splitter or distribution port explicitly.')
    inputs.set(target, link.id); outputs.set(origin, link)
  }
  return warnings
}

export function traceSignal(project: Project, start: string, backup: boolean) {
  const links = (project.preview?.signals ?? []).filter((link) => link.backup === backup)
  const visited = new Set<string>()
  const queue = [start]
  while (queue.length) {
    const object = queue.shift()
    for (const link of links) if (link.from === object && !visited.has(link.id)) {
      visited.add(link.id)
      queue.push(link.to)
    }
  }
  return links.filter((link) => visited.has(link.id))
}

export function readMeasurements(source: string): Omit<Measurement, 'id'>[] {
  return source.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).flatMap((line, i) => {
    if (!line.trim()) return []
    const [name, x, y, z, hz, spl, delay] = line.split(/[,\t;]/).map((part) => part.trim())
    const n = (value?: string) => value ? Number(value) : undefined
    if (![x, y, z].every((value) => Number.isFinite(n(value))) || [hz, spl, delay].some((value) => value && !Number.isFinite(n(value))) || (!spl && !delay))
      throw new Error('Check measurement row ' + (i + 2) + '. Supply metre coordinates and a measured SPL or delay.')
    return [{ name: name || 'Reading ' + (i + 1), pos: { x: Number(x), y: Number(y), z: Number(z) }, hz: n(hz), spl: n(spl), delayMs: n(delay) }]
  })
}
