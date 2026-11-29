import type { Project, SpeakerType, Vec3 } from '../lib/types'
import { analyse } from '../engine/analysis'
import { housePoints } from '../engine/houseRigging'
import { powerFeedRows, voltageDrop } from '../engine/fieldWork'
import { PRINT_CSS, titleBlockHtml } from './reports'

export const escField = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
export const mmCoords = (pos: Vec3) => [pos.x, pos.y, pos.z].map((n) => Math.round(n * 1000)).join(' / ') + ' mm'
export const cells = (values: unknown[]) => '<tr>' + values.map((v) => '<td>' + escField(v) + '</td>').join('') + '</tr>'
export const table = (head: string[], rows: unknown[][]) => '<table><thead><tr>' + head.map((v) => '<th>' + escField(v) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(cells).join('') + '</tbody></table>'

export function fieldPdf(project: Project, pages: { title: string; body: string }[]) {
  return '<!doctype html><meta charset="utf-8"><style>' + PRINT_CSS +
    'section.field-page{break-after:page}section.field-page:last-child{break-after:auto}svg{max-width:100%}</style>' +
    pages.map(({ title, body }, i) => '<section class="field-page"><h1>' + escField(title) + '</h1>' +
      body + titleBlockHtml(project.titleBlock, title, String(i + 1)) + '</section>').join('')
}

export function rigPickPages(project: Project, speakers: SpeakerType[]) {
  const result = analyse(project, speakers)
  const anchors = new Map(housePoints(project).map(({ point }) => [point.id, point]))
  return project.objects.flatMap((object) => {
    if (object.kind !== 'hoist' || object.suspension === 'ground') return []
    const rig = result.hoists[object.id]
    const roof = object.rig?.steelZ ?? object.hookHeight
    const bend = object.rig ? [object.rig.roofItem, object.typeId, 'Chain', object.rig.trussItem].join(' → ') : object.typeId
    const anchor = object.housePointId && anchors.get(object.housePointId)
    const diagram = '<svg viewBox="0 0 420 176" width="420" role="img" aria-label="Rigging stack schematic"><path d="M45 14h100m-50 0v30m0 36v52m-45 0h100" stroke="black" fill="none"/><rect x="78" y="44" width="34" height="36" fill="white" stroke="black"/><text x="160" y="19">Roof ' +
      escField(roof == null ? 'unassigned' : Math.round(roof * 1000) + ' mm') + '</text><text x="160" y="68">Hoist</text><text x="160" y="108">Chain ' +
      Math.round(rig.chainLength * 1000) + ' mm</text><text x="160" y="138">Load trim ' + Math.round(object.pos.z * 1000) + ' mm</text></svg>'
    return [{ title: object.name + ' · Rigging pick', body: diagram + table(['Detail', 'Plan'], [
      ['Roof point', anchor ? anchor.label : 'Unassigned'], ['XYZ', mmCoords(object.pos)], ['Attachment order', bend],
      ['Hook / design / building load', [rig.loadKg, rig.designKg, rig.buildingKg].map((n) => n.toFixed(1)).join(' / ') + ' kg'],
      ['Measured trim', '________________ mm'], ['Checked by', '________________']
    ]) + '<p>Planning estimate. Confirm the roof rating, exact hardware and installation geometry.</p>' }]
  })
}

export function powerLinePage(project: Project) {
  const rows = powerFeedRows(project)
  const diagram = '<svg viewBox="0 0 760 ' + (Math.min(rows.length, 20) * 30 + 20) + '" width="760" role="img" aria-label="Power distribution diagram">' + rows.slice(0, 20).map((row, i) => {
    const y = i * 30 + 16
    const stages = row.path.split(' → ')
    const via = project.fieldWork?.feeds?.[row.id]?.via
    if (via) stages.splice(1, 0, via)
    const step = Math.floor(710 / stages.length)
    return '<path d="M15 ' + y + 'H730" stroke="#315978" fill="none"/>' + stages.map((name, index) => {
      const x = 20 + index * step
      return '<rect x="' + x + '" y="' + (y - 11) + '" width="' + (step - 18) + '" height="22" rx="3" fill="white" stroke="#315978"/>' +
        '<text x="' + (x + 6) + '" y="' + (y + 4) + '" font-size="11">' + escField(name.slice(0, 26)) + '</text>'
    }).join('')
  }).join('') + '</svg>'
  return { title: 'Power single-line schedule', body: diagram + table(['Supply → distribution → circuit', 'Phase', 'Load', 'Connector', 'Length', 'Copper', 'Estimated drop'], rows.map((row) => {
    const feed = project.fieldWork?.feeds?.[row.id]
    const drop = feed && voltageDrop(feed, row.current)
    return [row.path + (feed?.via ? ' via ' + feed.via : ''), row.phase, row.current.toFixed(2) + ' A', feed?.connector, feed && feed.lengthM + ' m',
      feed && feed.areaMm2 + ' mm²', drop == null ? '—' : drop.toFixed(2) + ' V']
  })) + '<p>Steady-state resistive estimate. The three-phase calculation assumes a balanced copper feeder. Confirm protection, cable ratings and total circuit drop with the power provider. <a href="https://www.electrical-installation.org/enwiki/Calculation_of_voltage_drop_in_steady_load_conditions">Calculation reference</a>.</p>' }
}
