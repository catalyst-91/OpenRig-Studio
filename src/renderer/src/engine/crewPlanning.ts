import { Euler, Quaternion, Ray, Vector3 } from 'three'
import type { Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'
import { analyse, rotZ, trussEnds } from './analysis'
import { cableRun, CABLE_TYPES } from './production'
import { elecOf, ledBuild } from './led'
import { ledCanvasIndex } from './ledCanvas'
import { checkPatch } from './patchcheck'
import { previewBounds } from './showPreview'
import { applyVenue, type VenueTemplate } from './venueTemplates'
import { syncChordMounts } from './trussChords'

export interface SetoutReading { pos: Vec3 }
export interface CrewCheck { source: string; result: 'pass' | 'issue'; owner: string; note: string; assignedTo?: string; at?: string }
export interface LoadRoutePoint { id: string; pos: Vec3; checkpointId?: string }
export interface FitPoint { id: string; name: string; width: number; height: number; depth?: number; pitch: number; yaw: number; turn: boolean }
export interface WorkState { id: string; name: string; instructions: string; phase?: 'build' | 'strike'; showRoute?: boolean; view?: 'rigging' | 'front' | 'side'; overrides: Record<string, SceneObj>; omitted: string[] }
export interface CrewPlanning {
  setout?: { origin: Vec3; baseline: Vec3; tolerance: number; readings: Record<string, SetoutReading> }
  commissioning?: Record<string, CrewCheck>
  clearance?: { size: Vec3; allowance: number; points: FitPoint[]; route?: LoadRoutePoint[] }
  workStates?: WorkState[]
  changeovers?: Record<string, Record<string, string[]>>
}

export const delta3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })

export function setoutRows(setup: NonNullable<CrewPlanning['setout']>, objects: SceneObj[]) {
  const line = delta3(setup.baseline, setup.origin)
  const span = Math.hypot(line.x, line.y)
  if (span < .001) throw new Error('Set two distinct baseline points in plan.')
  const targets = objects.flatMap((o) => o.kind === 'truss' && o.piece !== 'ring'
    ? trussEnds(o).map((pos, index) => ({ id: o.id + ':' + index, name: o.name + ' end ' + (index + 1), pos }))
    : [{ id: o.id, name: o.name, pos: o.pos }])
  return targets.map(({ id, name, pos }) => {
    const d = delta3(pos, setup.origin)
    const measured = setup.readings[id]?.pos
    const error = measured && length(delta3(measured, pos))
    return { id, name, pos, along: (d.x * line.x + d.y * line.y) / span, left: (d.y * line.x - d.x * line.y) / span,
      height: d.z, fromA: Math.hypot(d.x, d.y), fromB: Math.hypot(pos.x - setup.baseline.x, pos.y - setup.baseline.y),
      error, outside: error !== undefined && error > setup.tolerance }
  })
}

export function department(o: SceneObj) {
  if (o.kind === 'fixture' || o.kind === 'focus') return 'Lighting'
  if (o.kind === 'truss' || o.kind === 'hoist') return 'Rigging'
  if (o.kind === 'speaker') return 'Audio'
  if (o.led || o.projection || o.projectorSource || o.role === 'screen') return 'Video'
  return 'Venue'
}

export function changeoverRows(before: SceneObj[], after: SceneObj[]) {
  const old = new Map(before.map((o) => [o.id, o])), next = new Map(after.map((o) => [o.id, o]))
  return [...new Set([...old.keys(), ...next.keys()])].map((id) => {
    const a = old.get(id), b = next.get(id), object = (b ?? a)!
    const moved = a && b && (length(delta3(a.pos, b.pos)) > .001 || JSON.stringify(a.rot) !== JSON.stringify(b.rot))
    const details = (o: SceneObj) => {
      const { pos, rot, ...rest } = o
      return JSON.stringify(rest)
    }
    const changed = a && b && details(a) !== details(b)
    return { id, name: object.name, department: department(object), action: !a ? 'Add' : !b ? 'Strike' : moved ? 'Move' : changed ? 'Reconfigure' : 'Stay',
      from: a?.pos, to: b?.pos, changed: !!changed }
  }).sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name))
}

export function dependencyOrder(ids: string[], dependencies: Record<string, string[]>) {
  const allowed = new Set(ids), visited = new Set<string>(), stack = new Set<string>(), order: string[] = []
  const visit = (id: string) => {
    if (stack.has(id)) throw new Error('The changeover dependencies contain a loop.')
    if (visited.has(id)) return
    stack.add(id)
    for (const next of dependencies[id] ?? []) if (allowed.has(next)) visit(next)
    stack.delete(id); visited.add(id); order.push(id)
  }
  ids.forEach(visit)
  return order
}

export function commissioningRows(p: Project) {
  const issues = checkPatch(p).issues
  const canvases = ledCanvasIndex(p)
  return p.objects.flatMap((o) => {
    const make = (id: string, expected: string, fingerprint = expected) => ({ id: o.id + ':' + id, objectId: o.id, name: o.name, group: department(o), expected, fingerprint })
    if (o.kind === 'fixture') return [make('patch', o.address ? 'Confirm DMX ' + o.universe + '.' + o.address + ' · ' + o.mode +
      (issues.some((issue) => issue.level === 'error' && issue.id === o.id) ? ' · patch has an error' : '') : 'Assign and verify a DMX address')]
    if (o.kind === 'speaker') {
      const channel = p.fieldWork?.audio?.[o.id]
      const address = [channel?.rack, channel?.amp, channel?.dsp, channel?.circuit].filter(Boolean).join(' / ')
      return [make('output', 'Verify signal and polarity · ' + (address || o.typeId) + (channel?.polarity ? ' · ' + channel.polarity : ''), JSON.stringify([o.typeId, o.count, channel]))]
    }
    if (o.kind === 'box' && o.led) {
      const led = ledBuild(o, elecOf(p.power))
      if (!led) return []
      const canvas = canvases.get(o.id)
      const ports = canvas?.ports ?? led.portPlan
      const dataRuns = canvas
        ? canvas.runs.filter((run) => run.id.startsWith(o.id + ':')).map((run) => ({ run, over: run.over }))
        : led.dataRuns
      const byPort = new Map(ports.outputs.map((port) => [port.id, port.label]))
      const data = dataRuns.map(({ run, over }) => {
        const route = ports.routes[run.id]
        const primary = byPort.get(route?.primary ?? '') ?? 'Primary unassigned'
        const secondary = (canvas?.leader.led?.redundant ?? o.led?.redundant) ? ' · backup ' + (byPort.get(route?.secondary ?? '') ?? 'unassigned') : ''
        const expected = run.name + ' · ' + (canvas?.proc ?? led.proc).name + ' · ' + primary + secondary + (over ? ' · over limit' : '')
        return make('data:' + run.id, expected, JSON.stringify([expected, run.cells, led.resW, led.resH]))
      })
      return [...data, ...led.powerRuns.map(({ run, amps, over }) => {
        const expected = run.name + ' · verify power chain · ' + amps.toFixed(1) + ' A' + (over ? ' · over limit' : '')
        return make('power:' + run.id, expected, JSON.stringify([expected, run.cells]))
      })]
    }
    if (o.kind === 'box' && (o.projection || o.projectorSource)) {
      const linked = o.projectorSource?.id ? p.objects.find((other) => other.id === o.projectorSource?.id) : undefined
      const linkedGeometry = linked?.kind === 'box' ? [linked.pos, linked.size, linked.rot, linked.projection] : undefined
      return [make('alignment', 'Verify projector framing, focus and blend on the surface', JSON.stringify([o.projection, o.projectorSource, o.pos, o.size, o.rot, linkedGeometry]))]
    }
    return []
  })
}

export function cableOrder(p: Project) {
  const counts = new Map<string, { name: string; quantity: number }>()
  const addItem = (name: string, quantity: number) => {
    const existing = counts.get(name)
    if (existing) existing.quantity += quantity
    else counts.set(name, { name, quantity })
  }
  const routes = (p.production?.routes ?? []).map((route) => {
    const run = cableRun(p, route), detail = p.crewCableEnds?.[route.id]
    const quantity = Math.max(1, route.quantity || 1)
    const verticalM = run.points.slice(1).reduce((n, v, i) => n + Math.abs(v.z - run.points[i].z), 0)
    const name = CABLE_TYPES[route.type].name + (route.spec ? ' · ' + route.spec : '')
    if (run.stockM && !run.lostAnchor) addItem(name + ' · ' + run.stockM + ' m', quantity)
    const connectorCounts = !detail?.from || !detail.to ? [] : [detail.from, detail.to]
    connectorCounts.forEach((type) => addItem('Connector · ' + type, quantity))
    detail?.adapters.split(',').map((value) => value.trim()).filter(Boolean).forEach((value) => addItem('Adapter · ' + value, quantity))
    return { ...run, verticalM, id: route.id, name: route.name, quantity, serviceM: Math.max(0, route.slackM), connectorCounts }
  })
  return { routes, stock: [...counts.values()] }
}

export function fitThrough(size: Vec3, allowance: number, points: FitPoint[]) {
  return points.map((point) => {
    const yaw = point.yaw * Math.PI / 180, pitch = point.pitch * Math.PI / 180
    const footprintDepth = Math.abs(size.y * Math.cos(pitch)) + Math.abs(size.z * Math.sin(pitch))
    const width = point.turn ? Math.hypot(size.x, footprintDepth)
      : Math.abs(size.x * Math.cos(yaw)) + Math.abs(footprintDepth * Math.sin(yaw))
    const depth = point.turn ? Math.hypot(size.x, footprintDepth)
      : Math.abs(size.x * Math.sin(yaw)) + Math.abs(footprintDepth * Math.cos(yaw))
    const height = Math.abs(size.z * Math.cos(pitch)) + Math.abs(size.y * Math.sin(pitch))
    const widthMargin = point.width - width - 2 * allowance, heightMargin = point.height - height - 2 * allowance
    const depthMargin = point.depth === undefined ? undefined : point.depth - depth - 2 * allowance
    return { ...point, widthNeeded: width + 2 * allowance, heightNeeded: height + 2 * allowance, depthNeeded: depth + 2 * allowance, widthMargin, heightMargin, depthMargin, fits: widthMargin >= 0 && heightMargin >= 0 && (depthMargin === undefined || depthMargin >= 0) }
  })
}

export function audienceSightlines(p: Project, target: Vec3, targetId: string | undefined, eyeHeight: number) {
  const seats = p.objects.filter((o) => o.kind === 'box' && o.seatingSection && o.furnitureParts?.length)
    .map((o) => ({ name: o.name, section: o.kind === 'box' ? o.seatingSection! : '', id: o.id, eye: { ...o.pos, z: o.pos.z - (o.kind === 'box' ? o.size.z / 2 : 0) + eyeHeight } }))
  const samples = seats.length ? seats : (p.fieldWork?.zones ?? []).filter((z) => z.kind === 'audience').flatMap((zone) =>
    [-.33, 0, .33].flatMap((x, row) => [-.33, 0, .33].map((y, col) => ({
      name: zone.name + ' ' + (row * 3 + col + 1), section: zone.name, id: zone.id + ':' + row + col,
      eye: { x: zone.pos.x + x * zone.size.x, y: zone.pos.y + y * zone.size.y, z: zone.pos.z - zone.size.z / 2 + eyeHeight }
    }))))
  const solids = p.objects.filter((o) => o.kind !== 'focus' && o.id !== targetId && !(o.kind === 'box' && o.seatingSection && o.furnitureParts?.length))
    .map((o) => ({ name: o.name, id: o.id, box: previewBounds(o) }))
  const end = new Vector3(target.x, target.y, target.z)
  return samples.map((sample) => {
    const start = new Vector3(sample.eye.x, sample.eye.y, sample.eye.z), reach = start.distanceTo(end)
    const ray = new Ray(start, end.clone().sub(start).normalize())
    let nearest = reach - .005
    let blocker: string | undefined
    for (const solid of solids) {
      if (solid.box.containsPoint(start)) continue
      const hit = ray.intersectBox(solid.box, new Vector3())
      const distance = hit && hit.distanceTo(start)
      if (distance != null && distance > .005 && distance < nearest) { nearest = distance; blocker = solid.name }
    }
    return { ...sample, blocked: !!blocker, blocker }
  })
}

export function workDesign(project: Project, state: WorkState): Project {
  const draft = { ...project, objects: structuredClone(project.objects.filter((item) => !state.omitted.includes(item.id)).map((item) => state.overrides[item.id] ?? item)) }
  syncChordMounts(draft)
  return draft
}

export function rebookVenue(project: Project, template: VenueTemplate, source: Vec3, target: Vec3, yaw: number, id: () => string, addStage: boolean, useHouse: boolean) {
  const p = structuredClone(project)
  const move = (pos: Vec3) => add(target, rotZ(delta3(pos, source), yaw))
  p.underlays = []
  p.venueReference = undefined
  p.power = { ...p.power, house: [], houseOn: false }
  p.fieldWork = { ...p.fieldWork, zones: [], surveys: [], datum: target, feeds: {} }
  p.venueSurvey = undefined
  p.issues = []
  p.revisions = []
  p.paperwork = []
  p.variants = []
  p.activeVariant = undefined
  p.crewPlanning = {}
  const radians = Math.PI / 180
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), yaw * radians)
  for (const o of p.objects) {
    const dz = target.z - source.z
    o.pos = move(o.pos)
    const angles = new Euler().setFromQuaternion(new Quaternion().setFromEuler(new Euler(o.rot.x * radians, o.rot.y * radians, o.rot.z * radians)).premultiply(rotation))
    o.rot = { x: angles.x / radians, y: angles.y / radians, z: angles.z / radians }
    if (o.kind === 'hoist') {
      o.housePointId = undefined
      o.pointName = 'Unassigned roof point'
      if (o.hookHeight !== undefined) o.hookHeight += dz
      if (o.apexZ !== undefined) o.apexZ += dz
      if (o.rig) o.rig.steelZ += dz
      o.legs = o.legs.map((leg) => ({ ...leg, anchor: move(leg.anchor) }))
    }
    o.circuit = undefined
  }
  p.production?.routes?.forEach((route) => { route.points = route.points.map((point) => ({ ...point, pos: move(point.pos) })) })
  p.preview = p.preview && { ...p.preview, readings: [], shots: p.preview.shots?.map((shot) => ({ ...shot, eye: move(shot.eye), target: move(shot.target) })),
    motions: p.preview.motions?.map((motion) => ({ ...motion, start: move(motion.start), end: move(motion.end) })) }
  applyVenue(p, { ...template, stage: addStage ? template.stage : [], datum: target }, id, useHouse)
  p.underlays.forEach((u) => { u.rigPoints?.forEach((point) => { point.selected = false }) })
  syncChordMounts(p)
  return p
}

export function rebookChecks(p: Project, speakers: SpeakerType[]) {
  const missingHouse = p.objects.filter((o) => o.kind === 'hoist' && o.suspension !== 'ground' && !o.housePointId)
    .map((o) => o.name + ': confirm the destination roof points and capacities.')
  return [...missingHouse, ...analyse(p, speakers).warnings.filter((w) => w.level !== 'info').map((w) => w.text)]
}
