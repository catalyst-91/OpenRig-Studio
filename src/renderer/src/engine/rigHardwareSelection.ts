import { trussEnds3 } from './joints'
import { Euler, MathUtils, Vector3 } from 'three'
import { findTruss } from '../library/builtin'
import { cataloguePart, publishedWll } from '../library/structuralDb'
import { factValue } from './structuralCatalogue'
import type { Project, TrussObj } from '../lib/types'
import { chordLength, trussChords, type TrussMount } from './trussChords'

export const couplerModels = {
  fixed: { name: '90° fixed coupler', tube: [48, 51], source: 'https://doughty-engineering.co.uk/products/doughty-clamp-90-fixed-coupler/', model: 'Doughty T57102' },
  swivel: { name: 'Swivel coupler', tube: [48, 51], source: 'https://doughty-engineering.co.uk/products/all-weather-doughty-swivel-coupler/', model: 'Doughty IP57100' },
  eye: { name: 'Half coupler with eye bolt', tube: [48, 51], source: 'https://doughty-engineering.co.uk/products/doughty-half-coupler/', model: 'Custom assembly' }
} as const

export interface TrussCoupler {
  id: string
  kind: keyof typeof couplerModels
  a: TrussMount
  b?: TrussMount
  centresMm?: number
  reference?: string
  /** exact catalogue SKU */
  partId?: string
  verticalTransfer?: { /** the limit was given for load running along a tube (slip), which a straight-pull rating is not */ alongTube?: boolean; stiffnessKNm: number; limitKg: number; reference: string; tubeMinMm?: number; tubeMaxMm?: number }
}

/** The chosen SKU when it suits this coupler type, else the reference model. */
export function couplerModel(connection: Pick<TrussCoupler, 'kind' | 'partId'>): { name: string; tube: readonly number[]; source: string; model: string; centresMm?: number; staticKg?: number; liftingKg?: number } {
  const base = couplerModels[connection.kind], part = cataloguePart(connection.partId)
  if (!part || part.couplerKind !== connection.kind) return base
  const wll = publishedWll(part)
  return { name: part.name, tube: [Number(factValue(part, 'tubeMinMm') ?? base.tube[0]), Number(factValue(part, 'tubeMaxMm') ?? base.tube[1])],
    source: wll?.source.url ?? base.source, model: part.maker + ' ' + part.sku, centresMm: Number(factValue(part, 'tubeCentresMm')) || undefined, staticKg: wll?.staticKg, liftingKg: wll?.liftingKg }
}

function chordFrame(t: TrussObj, mount: TrussMount) {
  if (!Number.isFinite(mount.station) || mount.station < 0 || mount.station > chordLength(t)) return undefined
  const chord = trussChords(t).find((item) => item.id === mount.chord)
  if (!chord) return undefined
  const orientation = new Euler(MathUtils.degToRad(t.rot.x), MathUtils.degToRad(t.rot.y), MathUtils.degToRad(t.rot.z))
  const diameter = findTruss(t.typeId).chordD
  const angle = t.piece === 'ring' ? mount.station / ((t.ringDiameter ?? 4) / 2) : 0
  const tangent = t.piece === 'ring' ? new Vector3(-Math.sin(angle), Math.cos(angle), 0) : new Vector3(1, 0, 0)
  const radius = (t.ringDiameter ?? 4) / 2 + chord.y
  const centre = (t.piece === 'ring' ? new Vector3(radius * Math.cos(angle), radius * Math.sin(angle), chord.z)
    : new Vector3(mount.station, chord.y, chord.z)).applyEuler(orientation).add(t.pos)
  return { centre, tangent: tangent.applyEuler(orientation), diameterMm: diameter * 1000 }
}

export function inspectCoupler(project: Project, connection: TrussCoupler) {
  const model = couplerModel(connection)
  const truss = (id?: string) => project.objects.find((o): o is TrussObj => o.kind === 'truss' && o.id === id)
  const first = truss(connection.a.trussId), second = truss(connection.b?.trussId)
  const a = first && chordFrame(first, connection.a), b = second && connection.b && chordFrame(second, connection.b)
  const issues: string[] = []
  if (!a || (connection.kind !== 'eye' && (!b || first === second))) issues.push('Select valid chord stations on the required truss members.')
  const data = connection.verticalTransfer
  const min = data?.tubeMinMm, max = data?.tubeMaxMm
  const range = data?.reference.trim() && min !== undefined && max !== undefined && Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min ? [min, max] : model.tube
  if ([a, b].some((frame) => frame && (frame.diameterMm < range[0] - .01 || frame.diameterMm > range[1] + .01)))
    issues.push('A selected chord is outside the reference clamp diameter range.')
  let angle: number | undefined, distance: number | undefined
  if (a && b) {
    angle = MathUtils.radToDeg(Math.acos(MathUtils.clamp(Math.abs(a.tangent.dot(b.tangent)), 0, 1)))
    const delta = b.centre.clone().sub(a.centre)
    distance = delta.length() * 1000
    if (connection.kind === 'fixed' && Math.abs(angle - 90) > 1) issues.push('The two chord axes are not perpendicular in the drawing.')
    if (!connection.centresMm || Math.abs(distance - connection.centresMm) > 3 ||
      Math.abs(delta.dot(a.tangent)) > .003 || Math.abs(delta.dot(b.tangent)) > .003)
      issues.push('The picked stations do not match the planned centre spacing and transverse alignment.')
  }
  // vertical load runs along any clamped tube that is not close to level
  const alongTube = [a && first, b && second].filter((t, i) => !!t && Math.abs((i ? b : a)!.tangent.z) > .2).map((t) => (t as TrussObj).name)
  if (data && model.staticKg && data.limitKg > model.staticKg) issues.push('The entered limit is above the published ' + model.staticKg + ' kg for ' + model.model + '.')
  return { model, alongTube, first, second, a: a?.centre, b: b?.centre, u: a?.tangent, v: b?.tangent, angle, distance, issues }
}

export function structuralCoupler(project: Project, connection: TrussCoupler) {
  const transfer = connection.verticalTransfer
  if (!connection.b || !transfer?.reference.trim() || !Number.isFinite(transfer.stiffnessKNm) ||
    !Number.isFinite(transfer.limitKg) || transfer.stiffnessKNm <= 0 || transfer.limitKg <= 0) return
  const check = inspectCoupler(project, connection)
  if (!check.issues.length && check.first && check.second && !check.first.piece && !check.second.piece &&
    !check.first.directMount && !check.second.directMount && !check.first.ballastFor && !check.second.ballastFor) return transfer
}

const searchGap = .35
const endTolerance = .075

/** Suggest near-crossing chord stations in 3D, clear of modelled brace nodes. */
export function occupiedCouplerStation(joints: TrussCoupler[], mount: TrussMount) {
  return joints.some((joint) => [joint.a, joint.b].some((end) => end?.trussId === mount.trussId &&
    end.chord === mount.chord && Math.abs(end.station - mount.station) < .002))
}

export function couplerCrossing(first: TrussObj, second: TrussObj, joints: TrussCoupler[] = []) {
  if (first.piece || second.piece) return
  const candidates = trussChords(first).flatMap((ca) => trussChords(second).flatMap((cb) => {
    const a = { trussId: first.id, chord: ca.id, station: 0 }
    const b = { trussId: second.id, chord: cb.id, station: 0 }
    const fa = chordFrame(first, a), fb = chordFrame(second, b)
    if (!fa || !fb) return []
    const u = fa.tangent, v = fb.tangent
    const alignment = u.dot(v)
    const determinant = 1 - alignment * alignment
    if (determinant < .01) return []
    const offset = fb.centre.clone().sub(fa.centre)
    const du = offset.dot(u), dv = offset.dot(v)
    const x = (du - alignment * dv) / determinant
    const y = (alignment * du - dv) / determinant
    if (x < -endTolerance || x > first.length + endTolerance ||
        y < -endTolerance || y > second.length + endTolerance) return []
    const point = fa.centre.clone().addScaledVector(u, MathUtils.clamp(x, 0, first.length))
    const other = fb.centre.clone().addScaledVector(v, MathUtils.clamp(y, 0, second.length))
    const gap = point.distanceTo(other)
    if (gap > searchGap) return []
    const clearStation = (t: TrussObj, station: number) => {
      const bay = t.length / Math.max(1, Math.round(t.length / Math.max(findTruss(t.typeId).chordSpacing, .25)))
      const start = Math.min(t.length - bay, Math.floor(station / bay) * bay)
      const margin = Math.min(.06, bay / 3)
      return Math.max(start + margin, Math.min(start + bay - margin, station))
    }
    a.station = clearStation(first, x)
    b.station = clearStation(second, y)
    if (occupiedCouplerStation(joints, a) || occupiedCouplerStation(joints, b)) return []
    const kind = Math.abs(alignment) <= Math.sin(MathUtils.degToRad(1)) ? 'fixed' as const : 'swivel' as const
    const [min, max] = couplerModels[kind].tube
    const compatible = [fa.diameterMm, fb.diameterMm].every((diameter) => diameter >= min - .01 && diameter <= max + .01)
    const score = Math.abs(gap - .11) + Math.abs(a.station - x) + Math.abs(b.station - y)
    return [{ a, b, point: point.lerp(other, .5), kind, score, compatible }]
  }))
  return candidates.sort((a, b) => a.score - b.score)[0]
}

export function findCouplerCrossings(project: Project, selected: string[], visible: (truss: TrussObj) => boolean) {
  const runs = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && !o.piece && visible(o)).map((truss) => {
    const type = findTruss(truss.typeId)
    const [a, b] = trussEnds3(truss)
    const centre = new Vector3(a.x, a.y, a.z).lerp(b, .5)
    const radius = truss.length / 2 + Math.hypot(type.width ?? type.depth, type.depth) / 2
    return { truss, centre, radius }
  })
  const selectedIds = new Set(selected)
  const candidates = runs.flatMap((a, i) => runs.slice(i + 1).flatMap((b) => {
    const first = a.truss, second = b.truss
    const firstSelected = selectedIds.has(first.id), secondSelected = selectedIds.has(second.id)
    if (selectedIds.size && !firstSelected && !secondSelected) return []
    if (a.centre.distanceToSquared(b.centre) > (a.radius + b.radius + searchGap) ** 2) return []
    const [anchor, moving] = firstSelected && !secondSelected ? [second, first] : [first, second]
    const crossing = couplerCrossing(anchor, moving, project.trussCouplers)
    return crossing ? [{ first: anchor, second: moving, crossing, bothSelected: firstSelected && secondSelected }] : []
  }))
  return candidates.sort((a, b) => Number(b.bothSelected) - Number(a.bothSelected) || a.crossing.score - b.crossing.score)
}

export const shackleSource = 'https://kitocrosby.com/product/crosby-g-2130-s-2130-bolt-type-anchor-shackles/'
export const shackleAngles = 'https://kitocrosby.com/wp-content/uploads/2025/07/17_Warnings-Applications_350_Shackles.pdf#page=3'

// G-2130 metric table. Dimensions are pin diameter D and nominal inside width A with stated tolerance subtracted.
const shackles = [
  ['1019466', '1/4', 500, 6, 10.5],
  ['1019468', '5/16', 750, 8, 12.5],
  ['1019470', '3/8', 1000, 10, 15.5],
  ['1019471', '7/16', 1500, 11, 17.5],
  ['1019472', '1/2', 2000, 13, 19.5],
  ['1019490', '5/8', 3250, 16, 25.5],
  ['1019515', '3/4', 4750, 19, 30.5],
  ['1019533', '7/8', 6500, 22, 35.5],
  ['1019551', '1', 8500, 25, 41.5]
] as const
const angleBands = [[10, 1], [20, .85], [30, .75], [45, .70], [55, .60], [70, .55], [90, .50]] as const

export function checkShackles(demandKg: number, angleFromInline: number, centred: boolean, holeMm = 0, plateMm = 0) {
  if (![demandKg, angleFromInline, holeMm, plateMm].every(Number.isFinite) || demandKg <= 0 ||
    angleFromInline < 0 || angleFromInline > 90 || holeMm < 0 || plateMm < 0 || !centred) return null
  const factor = angleBands.find(([max]) => angleFromInline <= max)![1]
  const candidates = shackles.flatMap(([id, size, wllKg, pinMm, openingMm]) =>
    wllKg * factor >= demandKg && (!holeMm || pinMm < holeMm) && (!plateMm || plateMm < openingMm)
      ? [{ id, size, wllKg, adjustedKg: wllKg * factor, pinMm, openingMm }] : [])
  return { factor, candidates }
}
