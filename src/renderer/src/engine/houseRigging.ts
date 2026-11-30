import type { HouseRigPoint, Project, Underlay } from '../lib/types'

const pointName = /^(?:RP|HP|PICK|RIG(?:GING)?[ _-]*POINT|HOUSE[ _-]*POINT)[ _:#-]*([A-Z]?\d+[A-Z]?)(?![\w.])/i

export function rigPointLabel(text: string): string | undefined {
  return text.trim().match(pointName)?.[0].trim()
}

export const rigPointLayer = (name: string) =>
  /(?:^|[^a-z])(?:rig(?:ging)?[ _-]*points?|pick[ _-]*points?|roof[ _-]*points?|house[ _-]*points?|hoist[ _-]*points?)(?:$|[^a-z])/i.test(name)

export function housePointWorld(u: Underlay, point: HouseRigPoint) {
  const angle = u.rotation * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  return { x: u.offset.x + point.x * c - point.y * s, y: u.offset.y + point.x * s + point.y * c, z: point.heightM ?? 0 }
}

export function housePoints(project: Pick<Project, 'underlays'>) {
  return project.underlays.flatMap((underlay) => (underlay.rigPoints ?? []).map((point) => ({
    point, underlay, world: housePointWorld(underlay, point)
  })))
}

export function reviewedHousePoint(point: HouseRigPoint): boolean {
  return !point.referenceForPointId && point.selected === true && (point.heightM ?? 0) > 0 && (point.maxKg ?? 0) > 0
}
