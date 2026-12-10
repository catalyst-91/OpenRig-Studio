import { sheetProblems } from './viewports'
import { zoneIntersections } from './fieldWork'
import { waitingFor } from './loadIn'
import type { Project, SpeakerType } from '../lib/types'
import { cableRun } from './production'
import { analyse } from './analysis'
import { checkPatch } from './patchcheck'
import { planPower } from './power'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { projectionPlan, projectionSurface } from './projection'
import type { StepId } from '../lib/store'

export interface Finding {
  level: 'error' | 'warn' | 'info'
  step: StepId
  text: string
  id?: string
  reviewShowDay?: boolean
  reviewHouse?: boolean
  reviewVenue?: boolean
  reviewLoadIn?: boolean
  reviewSheets?: boolean
  routeId?: string
  patchView?: 'power' | 'dmx'
}

export const mediaFiles = (p: Project) => p.objects.flatMap((o) =>
  o.kind === 'box' && (o.media?.kind === 'video' || (o.media?.kind === 'image' && !o.media.imageData)) && o.media.path
    ? [{ path: o.media.path, id: o.id, name: o.name, projection: !!o.projection }]
    : []
)

export function preflight(p: Project, user: SpeakerType[], missing: ReadonlySet<string> = new Set()): Finding[] {
  const power = planPower(p)
  const findings: Finding[] = [
    ...analyse(p, user).warnings.map((item): Finding => ({ ...item, step: 'structural' })),
    ...checkPatch(p).issues.map((item): Finding => ({ ...item, step: 'patch' })),
    ...power.warnings.map((text): Finding => ({ level: 'warn', step: 'patch', patchView: 'power', text })),
    ...power.unassigned.map((load): Finding => ({ level: 'error', step: 'patch', patchView: 'power', id: load.planOnly ? undefined : load.id,
      text: load.name + ': ' + load.amps.toFixed(1) + ' A is unassigned in the power plan.' })),
    ...power.unknown.map((load): Finding => ({ level: 'warn', step: 'patch', patchView: 'power', id: load.id, text: load.name + ': mains draw is unknown.' }))
  ]
  for (const problem of sheetProblems(p, user)) findings.push({ level: 'warn', step: 'plot', text: problem.text, reviewSheets: true })
  for (const issue of p.showDay?.issues ?? []) {
    if (issue.status === 'resolved') continue
    findings.push({ level: issue.severity === 'blocker' ? 'error' : 'warn', id: issue.objectId, step: 'plot',
      text: 'Show-day issue · ' + issue.title + (issue.owner ? ' · ' + issue.owner : ''), reviewShowDay: true })
  }
  for (const { point } of housePoints(p)) {
    if (point.selected && !reviewedHousePoint(point)) findings.push({ level: 'error', step: 'rigging', reviewHouse: true, text: point.label + ': confirm roof height and permitted load.' })
  }
  for (const o of p.objects) {
    if (o.kind !== 'box') continue
    const step = o.projection ? 'projection' : 'visualise'
    if (o.media?.kind === 'window' || o.media?.kind === 'camera') {
      findings.push({ level: 'info', id: o.id, step, text: o.name + ': live source needs to be connected at the venue.' })
    } else if ((o.media?.kind === 'video' && !o.media.path) || (o.media?.kind === 'image' && !o.media.path && !o.media.imageData)) {
      findings.push({ level: 'warn', id: o.id, step, text: o.name + ': no image or video file selected.' })
    }
    if (!o.projection) continue
    const surface = projectionSurface(o.size, o.projection)
    const plan = projectionPlan(surface.width, surface.height, o.projection)
    if (!plan?.fits) findings.push({ level: 'error', step, id: o.id, text: o.name + (plan ? ': ' + plan.selected.name + ' is outside the throw range.' : ': check target and lens dimensions.') })
    if (plan && (plan.coverageW < surface.width + 2 * Math.abs(surface.offsetX) - 0.001 ||
      plan.coverageH < surface.height + 2 * Math.abs(surface.offsetV) - 0.001)) {
      findings.push({ level: 'warn', step, id: o.id, text: o.name + ': projection offset leaves part of the target uncovered.' })
    }
  }
  for (const route of p.production?.routes ?? []) {
    const run = cableRun(p, route)
    const issue = run.lostAnchor ? 'a waypoint is linked to a missing object' : run.overLimit ? 'the run exceeds its configured limit' :
      !run.enoughPoints ? 'the route needs at least two distinct waypoints' : !run.stockM ? 'no single stock cable fits' : ''
    if (issue) findings.push({ level: run.lostAnchor || run.overLimit ? 'error' : 'warn', step: 'structural', routeId: route.id,
      text: route.name + ': ' + issue + '.' })
  }
  if (p.venueReference && !p.venueReference.confirmed) findings.push({
    level: 'warn', step: 'venue', reviewVenue: true,
    text: p.venueReference.name + ': reconfirm carried-over venue details before using the template for this show.'
  })
  for (const task of p.loadIn ?? []) {
    if (!task.done) {
      const waiting = waitingFor(p.loadIn ?? [], task).length
      findings.push({ level: 'warn', step: 'plot', id: task.objectId, reviewLoadIn: true,
        text: task.department + ' · ' + task.title + (waiting ? ' · waiting on ' + waiting + ' prerequisite(s).' : ' · check outstanding.') })
    }
  }
  for (const media of mediaFiles(p)) {
    if (missing.has(media.path)) findings.push({ level: 'error', id: media.id, step: media.projection ? 'projection' : 'visualise', text: media.name + ': source media file could not be read.' })
  }
  for (const zone of p.fieldWork?.zones ?? []) {
    if (zone.kind === 'audience') continue
    for (const object of zoneIntersections(p, zone)) findings.push({ level: 'warn', step: 'venue', id: object.id, text: object.name + ' overlaps ' + zone.name + '.' })
  }
  for (const object of p.objects) {
    const source = p.fieldWork?.sources?.[object.id]
    if (source && !source.verified) findings.push({ level: 'warn', step: 'plot', id: object.id, text: object.name + ': recorded equipment data is awaiting review.' })
  }
  const order = { error: 0, warn: 1, info: 2 }
  return findings.sort((a, b) => order[a.level] - order[b.level])
}
