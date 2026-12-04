import type { Analysis } from '../engine/analysis'
import { loadPaths, reviewChanges } from '../engine/loadPaths'
import { inspectCoupler } from '../engine/rigHardwareSelection'
import type { Project } from '../lib/types'
import { escField, table } from './fieldReports'

const mm = (n: number) => Math.round(n * 1000) + ' mm'
const signoff = '<p style="margin-top:22px">Site check by ____________________ &nbsp; Date ____________ &nbsp; Signature ____________________</p>'

export function connectionDetailObjects(project: Project) {
  return project.objects.filter((o) => o.kind !== 'focus' && ((o.kind === 'hoist' && o.suspension !== 'ground') ||
    o.directMount || project.connectionReviews?.[o.id]))
}

export function connectionDetailCount(project: Project) {
  return (project.trussCouplers?.length ?? 0) + connectionDetailObjects(project).length
}

export function connectionDetailPages(project: Project, analysis: Analysis) {
  const joints = (project.trussCouplers ?? []).map((joint, i) => {
    const check = inspectCoupler(project, joint)
    const a = check.first?.name ?? 'Missing truss', b = check.second?.name
    const angle = (check.angle ?? 0) * Math.PI / 180
    const dx = Math.cos(angle) * 60, dy = Math.sin(angle) * 60
    const sketch = joint.b
      ? `<svg viewBox="0 0 510 145" role="img" aria-label="Coupler chord axes and centre spacing" style="width: 65%;max-height:170px">
          <path d="M45 78H205 M${125 - dx} ${78 + dy}L${125 + dx} ${78 - dy}" stroke="#315372" stroke-width="7"/>
          <circle cx="125" cy="78" r="8" fill="#de9940"/><text x="10" y="18" fill="#192b3a">Chord axes</text>
          <path d="M300 45H440 M300 105H440 M370 45V105" stroke="#315372" stroke-width="3"/>
          <path d="M355 45H385 M355 105H385" stroke="#de9940" stroke-width="3"/>
          <text x="290" y="18" fill="#192b3a">Tube centres</text>
          <text x="385" y="81" fill="#192b3a">${check.distance?.toFixed(1) ?? '—'} mm</text>
        </svg>`
      : '<svg viewBox="0 0 230 125" role="img" aria-label="Half coupler and eye pickup" style="width:40%;max-height:145px"><path d="M22 35H208" stroke="#315372" stroke-width="12"/><circle cx="115" cy="35" r="17" fill="none" stroke="#de9940" stroke-width="7"/><path d="M115 52V71" stroke="#315372" stroke-width="7"/><ellipse cx="115" cy="87" rx="13" ry="17" fill="none" stroke="#315372" stroke-width="7"/></svg>'
    return {
      title: 'Coupler detail ' + (i + 1) + ' · ' + a + (b ? ' / ' + b : ''),
      body: sketch + table(['Connection', 'Recorded detail'], [
        ['Hardware', check.model.name + ' · ' + check.model.model], ['Reference', joint.reference],
        ['First chord', a + ' · ' + joint.a.chord + ' at ' + mm(joint.a.station)],
        ['Second chord', joint.b ? (b ?? 'Missing truss') + ' · ' + joint.b.chord + ' at ' + mm(joint.b.station) : 'Eye pickup'],
        ['Modelled angle / centres', joint.b ? (check.angle?.toFixed(1) ?? '—') + '° / ' + (check.distance?.toFixed(1) ?? '—') + ' mm' : '—'],
        ['Geometry check', check.issues.join(' ') || 'Matches recorded geometry']
      ]) + '<p>Schematic only. Verify the hardware, chord capacity and load direction at the connection.</p>' + signoff
    }
  })
  const paths = connectionDetailObjects(project).map((o) => {
    const routes = loadPaths(project, analysis, o.id)
    const record = project.connectionReviews?.[o.id]
    const changes = record ? reviewChanges(project, analysis, o.id, record) : []
    return {
      title: 'Connection detail · ' + o.name,
      body: table(['Connection', 'Recorded detail'], [
        ['Position X / Y / Z', [o.pos.x, o.pos.y, o.pos.z].map(mm).join(' / ')],
        ['Orientation X / Y / Z', [o.rot.x, o.rot.y, o.rot.z].map((n) => n.toFixed(1) + '°').join(' / ')],
        ['Hardware reference', o.directMount?.reference || (o.kind === 'hoist' ? o.typeId : o.trussMount?.fixing)],
        ['Review', record ? record.reviewer + ' · ' + record.date.slice(0, 10) : 'Review pending'],
        ['Changes', changes.join(', ')],
        ['Notes', record?.notes]
      ]) + routes.slice(0, 4).map((route, i) =>
        '<p><b>Path ' + (i + 1) + '</b> · ' + route.map((node) => escField(node.title)).join(' → ') + '</p>' +
        '<ul>' + route.flatMap((node) => node.detail || node.issue ? [
          '<li>' + escField(node.title + ' · ' + [node.detail, node.issue].filter(Boolean).join(' · ')) + '</li>'
        ] : []).slice(0, 4).join('') + '</ul>').join('') +
      (routes.length > 4 ? '<p>Additional branches are available in the Inspector.</p>' : '') + signoff
    }
  })
  return [...joints, ...paths]
}
