import type { Project } from '../lib/types'
import { signalChecks } from '../engine/showPreview'
import { escField, table } from './fieldReports'

export function signalReport(project: Project, kind?: string) {
  const links = (project.preview?.signals ?? []).filter((link) => !kind || link.kind === kind)
  const names = new Map(project.objects.map((o) => [o.id, o.name]))
  const label = (id: string) => names.get(id) ?? 'Unassigned'
  const e = escField
  const schematic = (links.length ? links : []).map((link, index) => {
    const y = 25 + index * 45
    return `<g><rect x="8" y="${y - 15}" width="210" height="31" rx="4" fill="#e8eff6" stroke="#607b93"/>
      <rect x="542" y="${y - 15}" width="210" height="31" rx="4" fill="#e8eff6" stroke="#607b93"/>
      <path d="M218 ${y}H538m-7 -4l7 4 -7 4" fill="none" stroke="${link.backup ? '#8a5da6' : '#336b9e'}" ${link.backup ? 'stroke-dasharray="5 3"' : ''}/>
      <text x="18" y="${y + 4}">${e(label(link.from).slice(0, 31))}</text>
      <text x="552" y="${y + 4}">${e(label(link.to).slice(0, 31))}</text>
      <text x="380" y="${y - 4}" text-anchor="middle">${e(link.kind)} · ${link.backup ? 'Backup' : 'Primary'}</text>
      <text x="380" y="${y + 14}" text-anchor="middle">${e((link.output + ' → ' + link.input).slice(0, 65))}</text></g>`
  })
  const diagrams: string[] = []
  for (let i = 0; i < schematic.length; i += 12) {
    const group = schematic.slice(i, i + 12)
    diagrams.push(`<svg viewBox="0 ${i * 45} 760 ${group.length * 45 + 5}" width="760" font-family="system-ui,sans-serif" font-size="11" role="img" aria-label="Signal connections">${group.join('')}</svg>`)
  }
  const warnings = signalChecks(project)
  return diagrams.join('') + table(['Signal', 'Source', 'Output', 'Destination', 'Input', 'Path'], links.map((link) =>
    [link.kind, label(link.from), link.output, label(link.to), link.input, link.backup ? 'Backup' : 'Primary'])) +
    (warnings.length ? '<h3>Checks</h3><ul>' + warnings.map((warning) => '<li>' + e(warning) + '</li>').join('') + '</ul>' : '')
}
