import { Euler, MathUtils, Vector3 } from 'three'
import { findTruss } from '../library/builtin'
import type { Project, TrussObj } from '../lib/types'
import { chordLength, chordPosition, trussChords, type TrussMount } from './trussChords'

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
}

function chordFrame(t: TrussObj, mount: TrussMount) {
  if (!Number.isFinite(mount.station) || mount.station < 0 || mount.station > chordLength(t)) return undefined
  const point = chordPosition(t, mount)
  if (!point) return undefined
  const orientation = new Euler(MathUtils.degToRad(t.rot.x), MathUtils.degToRad(t.rot.y), MathUtils.degToRad(t.rot.z))
  const diameter = findTruss(t.typeId).chordD
  const angle = t.piece === 'ring' ? mount.station / ((t.ringDiameter ?? 4) / 2) : 0
  const tangent = t.piece === 'ring' ? new Vector3(-Math.sin(angle), Math.cos(angle), 0) : new Vector3(1, 0, 0)
  const centre = new Vector3(point.x, point.y, point.z).add(new Vector3(0, 0, diameter / 2).applyEuler(orientation))
  return { centre, tangent: tangent.applyEuler(orientation), diameterMm: diameter * 1000 }
}

export function inspectCoupler(project: Project, connection: TrussCoupler) {
  const model = couplerModels[connection.kind]
  const truss = (id?: string) => project.objects.find((o): o is TrussObj => o.kind === 'truss' && o.id === id)
  const first = truss(connection.a.trussId), second = truss(connection.b?.trussId)
  const a = first && chordFrame(first, connection.a), b = second && connection.b && chordFrame(second, connection.b)
  const issues: string[] = []
  if (!a || (connection.kind !== 'eye' && (!b || first === second))) issues.push('Select valid chord stations on the required truss members.')
  if ([a, b].some((frame) => frame && (frame.diameterMm < model.tube[0] - .01 || frame.diameterMm > model.tube[1] + .01)))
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
  return { model, first, second, a: a?.centre, b: b?.centre, u: a?.tangent, v: b?.tangent, angle, distance, issues }
}

/** Suggest mating stations near the plan crossing, clear of modelled brace nodes. */
export function couplerCrossing(first: TrussObj, second: TrussObj) {
  if (first.piece || second.piece) return
  const candidates = trussChords(first).flatMap((ca) => trussChords(second).flatMap((cb) => {
    const a = { trussId: first.id, chord: ca.id, station: 0 }
    const b = { trussId: second.id, chord: cb.id, station: 0 }
    const fa = chordFrame(first, a), fb = chordFrame(second, b)
    if (!fa || !fb) return []
    const u = fa.tangent, v = fb.tangent
    const determinant = u.x * v.y - u.y * v.x
    if (Math.abs(determinant) < .01) return []
    const dx = fb.centre.x - fa.centre.x, dy = fb.centre.y - fa.centre.y
    const x = (dx * v.y - dy * v.x) / determinant
    const y = (dx * u.y - dy * u.x) / determinant
    if (x < 0 || x > first.length || y < 0 || y > second.length) return []
    const clearStation = (t: TrussObj, station: number) => {
      const bay = t.length / Math.max(1, Math.round(t.length / Math.max(findTruss(t.typeId).chordSpacing, .25)))
      const start = Math.min(t.length - bay, Math.floor(station / bay) * bay)
      const margin = Math.min(.06, bay / 3)
      return Math.max(start + margin, Math.min(start + bay - margin, station))
    }
    a.station = clearStation(first, x)
    b.station = clearStation(second, y)
    const point = fa.centre.clone().addScaledVector(u, x)
    const other = fb.centre.clone().addScaledVector(v, y)
    const score = Math.abs(point.z - other.z) + Math.abs(a.station - x) + Math.abs(b.station - y)
    const kind = Math.abs(u.dot(v)) <= Math.sin(MathUtils.degToRad(1)) ? 'fixed' as const : 'swivel' as const
    return [{ a, b, point: point.lerp(other, .5), kind, score }]
  }))
  return candidates.sort((a, b) => a.score - b.score)[0]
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
