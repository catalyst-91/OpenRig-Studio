import { inspectCoupler, type TrussCoupler } from './rigHardwareSelection'
import { Euler, Quaternion, Vector3, MathUtils } from 'three'
import type { FixtureObj, Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { isLocked } from './classes'
import { validateDraft } from './drafting'
import { trussEnds3 } from './joints'
import { chordLength, chordPosition, mountStation, trussChords } from './trussChords'
import { findTruss } from '../library/builtin'

const vector = (v: Vec3) => new Vector3(v.x, v.y, v.z)
const quaternion = (r: Vec3) => new Quaternion().setFromEuler(new Euler(
  MathUtils.degToRad(r.x), MathUtils.degToRad(r.y), MathUtils.degToRad(r.z)
))
const angles = (q: Quaternion): Vec3 => {
  const e = new Euler().setFromQuaternion(q)
  return { x: MathUtils.radToDeg(e.x), y: MathUtils.radToDeg(e.y), z: MathUtils.radToDeg(e.z) }
}

export function rigConnections(project: Project, attached: Record<string, string>) {
  const graph = new Map(project.objects.map((o) => [o.id, new Set<string>()]))
  const link = (a?: string, b?: string) => {
    if (!a || !b || a === b || !graph.has(a) || !graph.has(b)) return
    graph.get(a)!.add(b); graph.get(b)!.add(a)
  }
  for (const o of project.objects) {
    link(o.id, o.trussMount?.trussId)
    for (const support of attached[o.id]?.split(', ') ?? []) link(o.id, support)
    if (o.kind === 'hoist') { link(o.id, o.supportTrussId); link(o.id, o.directLoadId) }
    if (o.kind === 'truss') { link(o.id, o.ledWallId); link(o.id, o.ballastFor) }
  }
  for (const joint of project.trussCouplers ?? []) if (!inspectCoupler(project, joint).issues.length) link(joint.a.trussId, joint.b?.trussId)
  for (const pair of project.layoutLinks ?? []) link(pair.anchor, pair.target)
  const spans = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.piece !== 'ring').map((o) => {
    const ends = trussEnds3(o).map(vector)
    return { o, ends, middle: ends[0].clone().lerp(ends[1], .5) }
  })
  for (const [i, a] of spans.entries()) for (let j = i + 1; j < spans.length; j++) {
    const b = spans[j]
    if (a.o.piece === 'cube' && b.o.piece === 'cube') continue
    const cube = a.o.piece === 'cube' ? a : b.o.piece === 'cube' ? b : undefined
    const touching = cube
      ? (cube === a ? b : a).ends.some((end) => end.distanceTo(cube.middle) <= findTruss(cube.o.typeId).depth * .75)
      : a.ends.some((end) => b.ends.some((point) => point.distanceTo(end) <= .025))
    if (touching) link(a.o.id, b.o.id)
  }
  return graph
}

export function connectedIds(graph: ReturnType<typeof rigConnections>, start: string, exclude?: string) {
  const ids = new Set([start])
  for (const id of ids) for (const other of graph.get(id) ?? []) if (other !== exclude) ids.add(other)
  return ids
}

export function assertMovable(project: Project, ids: Set<string>) {
  const blocked = project.objects.find((o) => ids.has(o.id) && (isLocked(project, o) || o.directMount ||
    (o.kind === 'hoist' && (o.housePointId || o.legs.length > 0)) || (o.kind === 'truss' && o.guys?.length)))
  if (blocked) throw new Error(blocked.name + ' is locked or has a fixed support. Review that connection before moving the structure.')
}

export function rigTransform(anchor: SceneObj, pos: Vec3, rot: Vec3) {
  const from = vector(anchor.pos), to = vector(pos)
  const change = quaternion(rot).multiply(quaternion(anchor.rot).invert())
  return (object: SceneObj) => ({
    pos: vector(object.pos).sub(from).applyQuaternion(change).add(to),
    rot: object.kind === 'hoist' ? object.rot : angles(change.clone().multiply(quaternion(object.rot)))
  })
}

function moveObject(o: SceneObj, pos: Vec3, rot: Vec3 = o.rot) {
  const dz = pos.z - o.pos.z
  o.pos = { x: pos.x, y: pos.y, z: pos.z }
  o.rot = { ...rot }
  if (o.kind === 'hoist') {
    if (o.hookHeight != null) o.hookHeight += dz
    if (o.apexZ != null) o.apexZ += dz
    if (o.rig) o.rig.steelZ += dz
  }
}

export function moveRig(project: Project, anchor: SceneObj, ids: Set<string>, pos: Vec3, rot: Vec3) {
  assertMovable(project, ids)
  const transformed = rigTransform(anchor, pos, rot)
  const draft = structuredClone(project)
  for (const o of draft.objects) if (ids.has(o.id)) {
    const pose = transformed(o)
    const mount = o.trussMount
    if (mount && !ids.has(mount.trussId)) {
      const support = draft.objects.find((member): member is TrussObj => member.kind === 'truss' && member.id === mount.trussId)
      if (support) {
        const before = chordPosition(support, mount)
        const offset = before ? vector(o.pos).sub(vector(before)) : new Vector3()
        const station = mountStation(support, vector(pose.pos).sub(offset))
        const nextMount = { ...mount, station }
        const after = chordPosition(support, nextMount)
        if (!after || vector(after).add(offset).distanceTo(pose.pos) > .003)
          throw new Error(o.name + ' is fixed to a truss chord. Move along the chord or include its truss.')
        o.trussMount = nextMount
      }
    }
    moveObject(o, pose.pos, pose.rot)
  }
  return validateDraft(project, draft)
}

/** Extend a straight member from its start and carry the branch at the far end. */
export function resizeRigSpan(project: Project, truss: TrussObj, graph: ReturnType<typeof rigConnections>, length: number, adjustConnected = true) {
  if (truss.piece || !Number.isFinite(length) || length < .1) throw new Error('Enter a straight span length of at least 100 mm.')
  if (project.trussCouplers?.some((joint) => joint.a.trussId === truss.id || joint.b?.trussId === truss.id))
    throw new Error('Remove or relocate this span’s coupler connections before changing its length.')
  if (!Number.isFinite(truss.length) || truss.length <= 0) throw new Error('Set a valid starting length for the truss first.')
  const [start, end] = trussEnds3(truss).map(vector)
  const axis = end.clone().sub(start).normalize()
  const travel = length - truss.length
  const draft = structuredClone(project)
  const atStart = new Set<string>(), atEnd = new Set<string>()
  const byId = new Map(draft.objects.map((o) => [o.id, o]))
  const mounted = draft.objects.filter((o) => o.trussMount?.trussId === truss.id)
  const loose = new Map<string, number>()
  for (const id of graph.get(truss.id) ?? []) {
    const o = byId.get(id)!
    if (o.trussMount?.trussId === truss.id) continue
    if (o.kind === 'truss') {
      if (!adjustConnected) continue
      const other = trussEnds3(o).map(vector)
      const distance = (p: Vector3) => Math.min(...other.map((v) => p.distanceTo(v)))
      const branch = distance(start) < distance(end) ? atStart : atEnd
      connectedIds(graph, id, truss.id).forEach((member) => branch.add(member))
    } else if (adjustConnected || [...(graph.get(id) ?? [])].every((other) => other === truss.id)) {
      loose.set(id, MathUtils.clamp(vector(o.pos).sub(start).dot(axis) / truss.length, 0, 1))
    }
  }
  if ([...atEnd].some((id) => atStart.has(id) || mounted.some((o) => o.id === id)) ||
      [...loose.keys()].some((id) => !atStart.has(id) && !atEnd.has(id) && [...(graph.get(id) ?? [])].some((other) => other !== truss.id))) throw new Error('This span is part of a closed or cross-connected structure. Disconnect the branch before resizing.')
  assertMovable(project, new Set([truss.id, ...mounted.map((o) => o.id), ...loose.keys(), ...atEnd]))
  const span = byId.get(truss.id) as TrussObj
  span.length = length
  for (const load of span.lineLoads ?? []) { load.from *= length / truss.length; load.to *= length / truss.length }
  for (const o of mounted) o.trussMount!.station *= length / truss.length
  for (const o of draft.objects) {
    const fraction = atEnd.has(o.id) ? 1 : atStart.has(o.id) ? 0 : loose.get(o.id)
    if (fraction) moveObject(o, vector(o.pos).addScaledVector(axis, travel * fraction))
  }
  return validateDraft(project, draft)
}

export interface FixtureLayout { chord: string; inset: number; fan: number }
export function arrangeFixtures(project: Project, truss: TrussObj, ids: string[], config: FixtureLayout) {
  const draft = structuredClone(project)
  const chosen = new Set(ids)
  const fixtures = draft.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && chosen.has(o.id))
  if (!fixtures.length || !trussChords(truss).some((chord) => chord.id === config.chord)) throw new Error('Choose a valid truss chord and at least one fixture.')
  assertMovable(project, chosen)
  if (fixtures.some((o) => o.trussMount && o.trussMount.trussId !== truss.id)) throw new Error('Select fixtures on this truss or fixtures with no chord assignment.')
  const length = chordLength(truss), inset = Math.max(0, config.inset)
  if (!Number.isFinite(inset) || !Number.isFinite(config.fan) || 2 * inset >= length) throw new Error('Leave some usable span between the end insets.')
  if (truss.piece === 'ring' && inset === 0 && fixtures.length > 1) throw new Error('Use an inset on the ring to keep the first and last fixtures apart.')
  const station = (o: FixtureObj) => o.trussMount?.station ?? mountStation(truss, o.pos)
  fixtures.sort((a, b) => station(a) - station(b) || a.fid - b.fid)
  const base = quaternion(truss.rot)
  for (const [i, o] of fixtures.entries()) {
    const fraction = fixtures.length === 1 ? .5 : i / (fixtures.length - 1)
    o.trussMount = { ...o.trussMount, trussId: truss.id, chord: config.chord, station: inset + (length - 2 * inset) * fraction }
    o.rot = angles(base.clone().multiply(quaternion({ x: 0, y: 0, z: config.fan * (fraction - .5) })))
  }
  return validateDraft(project, draft)
}

export function spanAngles(truss: TrussObj) {
  const axis = new Vector3(1, 0, 0).applyQuaternion(quaternion(truss.rot))
  return { heading: MathUtils.radToDeg(Math.atan2(axis.y, axis.x)), pitch: MathUtils.radToDeg(Math.asin(MathUtils.clamp(axis.z, -1, 1))) }
}

export const snapTrussAngle = (angle: number, increment: number) => increment > 0 ? Math.round(angle / increment) * increment : angle

export function spanRotation(truss: TrussObj, heading: number, pitch: number) {
  const yaw = MathUtils.degToRad(heading), rise = MathUtils.degToRad(pitch)
  const desired = new Vector3(Math.cos(rise) * Math.cos(yaw), Math.cos(rise) * Math.sin(yaw), Math.sin(rise))
  const current = quaternion(truss.rot)
  const axis = new Vector3(1, 0, 0).applyQuaternion(current)
  return angles(new Quaternion().setFromUnitVectors(axis, desired).multiply(current))
}


export function positionCoupler(project: Project, joint: TrussCoupler, attached: Record<string, string>) {
  const { first, second, a, b, u, v, angle } = inspectCoupler(project, joint)
  if (!first || !second || first.id === second.id || !a || !b || !u || !v || !(joint.centresMm && joint.centresMm > 0))
    throw new Error('Choose two chord stations and enter the verified tube centres.')
  if (joint.kind === 'fixed' && Math.abs((angle ?? 0) - 90) > 1) throw new Error('Rotate the second truss to 90° before mating these chord stations.')
  const ids = connectedIds(rigConnections(project, attached), second.id)
  if (ids.has(first.id)) {
    const { issues } = inspectCoupler(project, joint)
    if (!issues.length) return project
    throw new Error('These trusses are already linked. Choose chord stations that fit in their current positions.')
  }
  const offset = b.clone().sub(a)
  const normal = u.clone().cross(v)
  if (normal.lengthSq() < 1e-8) normal.copy(offset).addScaledVector(u, -offset.dot(u))
  if (normal.lengthSq() < 1e-8) throw new Error('Offset the trusses to the intended sides before mating parallel chords.')
  normal.normalize()
  if (offset.dot(normal) < 0) normal.negate()
  const adjusted = vector(second.pos).add(a).addScaledVector(normal, joint.centresMm / 1000).sub(b)
  const draft = moveRig(project, second, ids, adjusted, second.rot)
  const check = inspectCoupler(draft, joint)
  if (check.issues.length) throw new Error(check.issues.join(' '))
  return draft
}
