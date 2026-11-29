import { schematicLinks, SHEET, sheetRacks, type SchematicPage } from '../engine/schematic'
import type { Project } from '../lib/types'
import { escField as e, table } from './fieldReports'

export function schematicSvg(project: Project, page: SchematicPage) {
  const names = new Map(project.objects.map((o) => [o.id, o.name]))
  const short = (name: string, max = 24) => e(name.length > max ? name.slice(0, max - 1) + '…' : name)
  const nodes = page.nodes.map((node) => {
    const name = names.get(node.objectId) ?? 'Missing object'
    return `<g data-node="${e(node.id)}" style="cursor:move"><title>${e(name)}</title><rect x="${node.x}" y="${node.y}" width="${SHEET.nodeW}" height="${SHEET.nodeH}" rx="5" fill="#dce8f2" stroke="#325a76"/>
      <text x="${node.x + 8}" y="${node.y + 28}" fill="#142737">${short(name)}</text></g>`
  })
  const racks = sheetRacks(page.nodes).map(({ name, x, y, endX, endY }) =>
    `<g><rect x="${x}" y="${y}" width="${endX - x}" height="${endY - y}" rx="8" fill="#eaf1f8" stroke="#91adbf" stroke-dasharray="4 3"/><text x="${x + 9}" y="${y + 16}" fill="#325a76">${short(name, 32)}</text></g>`)
  const links = schematicLinks(project, page)
  const wires = links.map(({ link, from, to, other, x, y }) => {
    const x1 = from ? from.x + SHEET.nodeW : x, y1 = from ? from.y + SHEET.nodeH / 2 : y
    const x2 = to?.x ?? x, y2 = to ? to.y + SHEET.nodeH / 2 : y
    const mid = (x1 + x2) / 2
    const color = link.backup ? '#7f5794' : '#255d81'
    const linkLabel = link.output + ' → ' + link.input
    const remote = names.get((from ? link.to : link.from)) ?? 'Unassigned'
    return `<g><title>${e(link.kind + ' · ' + linkLabel + (other ? ' · ' + other : ''))}</title>
      <path d="M${x1} ${y1}H${mid}V${y2}H${x2}m-6 -4l6 4 -6 4" fill="none" stroke="${color}" ${link.backup ? 'stroke-dasharray="5 3"' : ''}/>
      <text x="${mid}" y="${(y1 + y2) / 2 - 5}" text-anchor="middle" fill="${color}" stroke="white" stroke-width="3" paint-order="stroke">${short(linkLabel, 34)}</text>
      ${from && to ? '' : `<circle cx="${x}" cy="${y}" r="4" fill="${color}"/><text x="${x + (from ? 8 : -8)}" y="${y + 4}" text-anchor="${from ? 'start' : 'end'}" fill="${color}">${short(other ?? remote, 15)}</text>`}</g>`
  })
  return `<svg viewBox="0 0 ${SHEET.width} ${SHEET.height}" role="img" aria-label="${e(page.title)}" font-family="system-ui,sans-serif" font-size="12" style="display:block;width:100%;background:white;touch-action:none">
    <rect width="${SHEET.width}" height="${SHEET.height}" fill="white"/>
    ${racks.join('')}${wires.join('')}${nodes.join('')}</svg>`
}

export function editedSchematicReport(project: Project, page: SchematicPage) {
  const names = new Map(project.objects.map((o) => [o.id, o.name]))
  const rows = schematicLinks(project, page).map(({ link, other }) => [
    link.kind, names.get(link.from), link.output, names.get(link.to), link.input, other, link.backup ? 'Backup' : 'Primary'
  ])
  return schematicSvg(project, page) + table(['Signal', 'Source', 'Output', 'Destination', 'Input', 'Continues on', 'Path'], rows)
}
