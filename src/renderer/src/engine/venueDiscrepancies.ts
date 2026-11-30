import type { Project, Underlay } from '../lib/types'
import { housePointWorld, reviewedHousePoint } from './houseRigging'

export function drawingPointChanges(original: Underlay, revised: Underlay, tolerance = .01) {
  const before = original.rigPoints ?? [], after = revised.rigPoints ?? []
  const label = (s: string) => s.trim().toLowerCase().replace(/[\s_:#-]+/g, '')
  const rows = before.map((point) => {
    const matches = after.filter((other) => label(other.label) === label(point.label))
    const unique = before.filter((other) => label(other.label) === label(point.label)).length === 1
    const match = matches.length === 1 && unique ? matches[0] : undefined
    const was = housePointWorld(original, point)
    const now = match && housePointWorld(revised, match)
    const movement = now ? Math.hypot(now.x - was.x, now.y - was.y) : undefined
    const status = !unique || matches.length > 1 ? 'Ambiguous label' : !match ? 'Missing from revised drawing'
      : movement! > tolerance || point.heightM !== match.heightM || point.maxKg !== match.maxKg ? 'Changed' : 'Unchanged'
    return { point, match, movement, was, now, status }
  })
  return { rows, added: after.filter((point) => !before.some((o) => label(o.label) === label(point.label))) }
}

export function confirmedDrawingMatch(originalId: string, match: NonNullable<Underlay['rigPoints']>[number]) {
  return reviewedHousePoint({ ...match, referenceForPointId: match.referenceForPointId === originalId ? undefined : match.referenceForPointId })
}

export function applyDrawingPoint(p: Project, originalId: string, revisedId: string, pointId: string) {
  const original = p.underlays.find((u) => u.id === originalId)
  const revised = p.underlays.find((u) => u.id === revisedId)
  if (!original || !revised || original === revised) throw new Error('Choose two different drawings.')
  const row = drawingPointChanges(original, revised).rows.find((item) => item.point.id === pointId)
  if (!row?.match || !row.now || !confirmedDrawingMatch(row.point.id, row.match) || row.status !== 'Changed')
    throw new Error('Confirm the revised point height and load limit in Review house points first.')
  if (p.objects.some((item) => item.kind === 'hoist' && item.housePointId === row.match!.id))
    throw new Error('The revised point is already assigned to a motor. Clear that assignment before confirming the match.')
  row.match.referenceForPointId = row.point.id
  const angle = -original.rotation * Math.PI / 180
  const x = row.now.x - original.offset.x, y = row.now.y - original.offset.y
  Object.assign(row.point, { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle),
    heightM: row.match.heightM, maxKg: row.match.maxKg, selected: true })
}
