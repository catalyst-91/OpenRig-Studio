import type { Project } from '../lib/types'
import type { Analysis } from '../engine/analysis'
import { housePoints } from '../engine/houseRigging'
import { affectedPaperwork, type VenuePin } from '../engine/venueSurvey'
import { escField as e, table } from './fieldReports'
import { plotSvg } from './plot'

export function surveyDrawing(p: Project, a: Analysis, pins: VenuePin[]) {
  return plotSvg(p, a, { kind: 'rigging', width: 960, height: 510, labels: false, underlays: true, marks: pins })
}

export function surveyPinDetails(p: Project, pin: VenuePin, index: number) {
  const photo = /^data:image\/(?:jpeg|png);base64,[a-z0-9+/=]+$/i.test(pin.photo ?? '') ? pin.photo : ''
  const reference = p.objects.find((o) => o.id === pin.objectId)?.name ??
    housePoints(p).find(({ point }) => point.id === pin.rigPointId)?.point.label
  const underlay = p.underlays.find((o) => o.id === pin.underlayId)?.name
  return '<h2>' + (index + 1) + '. ' + e(pin.name) + '</h2><p>' + e([
    pin.kind, pin.area, reference, underlay, pin.measurement,
    [pin.pos.x, pin.pos.y, pin.pos.z].map((n) => Math.round(n * 1000)).join(', ') + ' mm XYZ',
    pin.closed ? 'Resolved' : 'Open', pin.owner
  ].filter(Boolean).join(' · ')) + '</p><p>' + e(pin.note) + '</p>' +
    (photo ? '<img style="max-width:100%;max-height:115mm;object-fit:contain" src="' + photo + '" alt="Survey photo">' : '')
}

export function changeReport(p: Project) {
  return table(['Date', 'Change', 'Object', 'Owner', 'Review', 'Affected paperwork'],
    (p.venueSurvey?.changes ?? []).map((c) => [new Date(c.at).toLocaleString(), c.title + (c.note ? ' · ' + c.note : ''),
      p.objects.find((o) => o.id === c.objectId)?.name ?? '—', c.owner, c.reviewed ? 'Reviewed' : 'Open',
      affectedPaperwork(p, c).join(', ')]))
}
