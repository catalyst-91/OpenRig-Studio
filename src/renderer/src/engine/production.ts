import { ledCanvasIndex } from './ledCanvas'
import type { Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'
import { findHoist, findSpeaker, findTruss } from '../library/builtin'
import { ROOF_ATTACH, TRUSS_ATTACH } from '../library/hardware'
import { analyse, trussEnds } from './analysis'
import { elecOf, ledBuild } from './led'
import { planPower } from './power'
import { projectionPlan, projectionSurface } from './projection'
import { checkPatch } from './patchcheck'

export const CABLE_TYPES = {
  power: { name: 'Power', stock: [3, 5, 10, 15, 20, 25, 30, 50] },
  dmx: { name: 'DMX', stock: [1, 3, 5, 10, 15, 25, 30, 50, 100] },
  network: { name: 'Network', stock: [1, 3, 5, 10, 15, 25, 30, 50, 75, 90] },
  fibre: { name: 'Fibre', stock: [10, 25, 50, 75, 100, 150, 200, 300] },
  audio: { name: 'Audio', stock: [1, 3, 5, 10, 15, 20, 30, 50, 100] },
  custom: { name: 'Custom', stock: [] as number[] }
} as const
export type CableType = keyof typeof CABLE_TYPES
export interface RoutePoint { pos: Vec3; objectId?: string; trussEnd?: 0 | 1 }
export interface CableRoute {
  id: string; name: string; type: CableType; spec: string
  autoCable?: { batch: string; key: string; audioOutput?: string; retained?: boolean }
  from: string; to: string
  points: RoutePoint[]; slackM: number; limitM?: number; stockM?: number[]; quantity: number
}
export interface StockItem { available?: number; spare?: number; unitCost?: number }
export interface ProductionData {
  routes?: CableRoute[]
  audioOuts?: import('./autoCable').AudioOut[]
  stock?: Record<string, StockItem>
  currency?: string
  cases?: Record<string, string>
}
export type VariantDesign = Omit<Project, 'variants' | 'activeVariant' | 'revisions'>
export interface ShowVariant { id: string; name: string; design: VariantDesign }

export function routePoint(project: Project, point: RoutePoint) {
  const obj = point.objectId && project.objects.find((o) => o.id === point.objectId)
  if (!obj) return point.pos
  if (obj.kind === 'truss' && obj.piece !== 'ring' && point.trussEnd !== undefined) return trussEnds(obj)[point.trussEnd]
  return obj.pos
}

export function cableRun(project: Project, route: CableRoute) {
  const points = route.points.map((point) => routePoint(project, point))
  const routeM = points.slice(1).reduce((total, v, i) => {
    const previous = points[i]
    return total + Math.hypot(v.x - previous.x, v.y - previous.y, v.z - previous.z)
  }, 0)
  const requiredM = routeM + Math.max(0, route.slackM)
  const enoughPoints = points.length >= 2 && routeM > 0
  const limit = route.limitM && route.limitM > 0 ? route.limitM : Infinity
  const sizes = route.stockM ?? CABLE_TYPES[route.type].stock
  const stockM = enoughPoints ? [...sizes].filter((v) => Number.isFinite(v) && v > 0 && v >= requiredM - 1e-6 && v <= limit).sort((a, b) => a - b)[0] : undefined
  const lostAnchor = route.points.some((point) => point.objectId && !project.objects.some((o) => o.id === point.objectId))
  return { points, routeM, requiredM, stockM, enoughPoints, overLimit: requiredM > limit, lostAnchor }
}

export function gearName(project: Project, object: SceneObj, user: SpeakerType[]) {
  if (object.kind === 'fixture') {
    const f = project.fixtureTypes[object.typeId]
    return f ? f.manufacturer + ' ' + f.name : object.name
  }
  if (object.kind === 'hoist') return findHoist(object.typeId).name
  if (object.kind === 'truss') {
    const t = findTruss(object.typeId)
    return t.maker + ' ' + t.model + (object.piece === 'cube' ? ' cube' : object.piece === 'ring' ? ' ring' : ' · ' + object.length.toFixed(2) + ' m')
  }
  if (object.kind === 'speaker') {
    const s = findSpeaker(object.typeId, user)
    return s ? s.maker + ' ' + s.model : object.name
  }
  return object.name
}

export interface PickLine {
  id: string; group: string; name: string; count: number; spare: number
  total: number; available?: number; shortage?: number; unitCost?: number
}

export function pickList(project: Project, user: SpeakerType[]) {
  const canvases = ledCanvasIndex(project)
  const counts = new Map<string, { group: string; name: string; count: number }>()
  const add = (group: string, name: string, count = 1) => {
    if (!Number.isFinite(count) || count <= 0) return
    const id = group + ':' + name
    const item = counts.get(id)
    if (item) item.count += count
    else counts.set(id, { group, name, count })
  }
  for (const o of project.objects) {
    if (o.kind === 'truss') add('Truss', gearName(project, o, user))
    if (o.kind === 'hoist') {
      add('Motors & blocks', gearName(project, o, user))
      const roof = ROOF_ATTACH.find((x) => x.id === o.rig?.roofItem)
      const lower = TRUSS_ATTACH.find((x) => x.id === o.rig?.trussItem)
      if (roof && roof.id !== 'none') add('Rigging hardware', roof.name)
      if (lower && lower.id !== 'none') add('Rigging hardware', lower.name)
    }
    if (o.kind === 'fixture') {
      add('Lighting', gearName(project, o, user))
      if (o.clampKg > 0) add('Rigging hardware', 'Fixture clamp allowance')
    }
    if (o.kind === 'speaker') {
      add('Speakers', gearName(project, o, user), o.count)
      const speaker = findSpeaker(o.typeId, user)
      const frame = findSpeaker(o.bumperId ?? speaker?.bumperId ?? '', user)
      if (!o.stack && frame?.kind === 'bumper') {
        add('PA hardware', frame.maker + ' ' + frame.model)
        if (o.bumperExt && frame.rig?.extName) add('PA hardware', frame.rig.extName)
      }
    }
    if (o.kind === 'box' && o.patchEquipment?.preset.startsWith('smart-')) add('Infrastructure', o.name)
    if (o.kind === 'box' && o.venueModel && o.venueModel.kind !== 'presenter') add('Furniture', o.venueModel.kind)
    if (o.kind === 'box' && o.id.startsWith('auto-design-scenic-')) add('Scenery', o.name.replace(/ \d+$/, ''))
    if (o.kind === 'box' && o.effectId) add('Special FX', o.name)
    if (o.kind === 'box' && o.led) {
      const b = ledBuild(o, elecOf(project.power))
      if (!b) continue
      add('LED panels', b.panel.name, b.n)
      const canvas = canvases.get(o.id)
      if (!canvas || canvas.leader.id === o.id) add('LED control', b.proc.name, canvas?.ports.processors ?? b.processors)
      if (b.rig) add('LED hardware', b.rig.name, b.bars.length)
      for (const e of (!canvas || canvas.leader.id === o.id ? o.led.extenders : []) ?? []) add('LED control', e.modelId, e.quantity)
    }
    if (o.kind === 'box' && o.projection) {
      const surface = projectionSurface(o.size, o.projection)
      const plan = projectionPlan(surface.width, surface.height, o.projection)
      if (plan) {
        add('Projection', plan.name, plan.tiles.length)
        add('Projection lenses', plan.name + ' / ' + plan.selected.name, plan.tiles.length)
      }
    }
  }
  for (const load of project.power?.extraLoads ?? []) add('Additional power equipment', load.name, load.quantity)
  const power = planPower(project)
  for (const distro of power.distros) add('Power', distro.profile ?? distro.supplyA + ' A distro')
  for (const cable of project.production?.routes ?? []) {
    const run = cableRun(project, cable)
    if (run.stockM && !run.lostAnchor) add('Cables', (cable.spec.trim() || CABLE_TYPES[cable.type].name) + ' · ' + run.stockM + ' m', cable.quantity)
  }
  return [...counts.entries()].map(([id, item]): PickLine => {
    const stock = project.production?.stock?.[id]
    const spare = stock?.spare ?? 0
    const total = item.count + spare
    return { id, ...item, spare, total, ...stock, shortage: stock?.available === undefined ? undefined : Math.max(0, total - stock.available) }
  }).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
}

export function captureDesign(project: Project): VariantDesign {
  const { variants: _variants, activeVariant: _active, revisions: _revisions, ...design } = project
  return structuredClone(design)
}

export function switchDesign(project: Project, id: string) {
  const destination = project.variants?.find((v) => v.id === id)
  if (!destination || project.activeVariant === id) return
  const previous = project.variants?.find((v) => v.id === project.activeVariant)
  if (previous) previous.design = captureDesign(project)
  const stock = project.production?.stock
  const currency = project.production?.currency
  const incoming = structuredClone(destination.design)
  Object.assign(project, incoming, { power: incoming.power, loadIn: incoming.loadIn, paperwork: incoming.paperwork, venueReference: incoming.venueReference, production: { ...incoming.production, stock, currency }, activeVariant: id })
}

export function variantMetrics(project: Project, user: SpeakerType[]) {
  const pick = pickList(project, user)
  const rig = analyse(project, user)
  const patch = checkPatch(project)
  return {
    knownCost: pick.reduce((sum, row) => sum + (row.unitCost ?? 0) * row.total, 0),
    unpriced: pick.filter((row) => row.unitCost === undefined).length,
    powerKW: planPower(project).totals.watts / 1000,
    flownKg: rig.totals.flownKg,
    fixtures: rig.totals.fixtures,
    universes: patch.universes.length,
    patchErrors: patch.issues.filter((f) => f.level === 'error').length
  }
}

export const crewTargets = (project: Project) => project.objects.filter((o) =>
  o.kind === 'truss' || o.kind === 'speaker' || (o.kind === 'box' && (o.projection || o.led)))
