import type { Project } from '../lib/types'
import type { SignalLink } from './showPreview'

export const SHEET = { width: 1000, height: 570, nodeW: 152, nodeH: 48 } as const
export interface SchematicNode { id: string; objectId: string; x: number; y: number; rack?: string }
export interface SchematicPage { id: string; title: string; kind: string; nodes: SchematicNode[] }
export interface DrawnLink {
  link: SignalLink
  from?: SchematicNode
  to?: SchematicNode
  other?: string
  x: number
  y: number
}

export function schematicLinks(project: Project, page: SchematicPage): DrawnLink[] {
  const nodes = new Map(page.nodes.map((node) => [node.objectId, node]))
  const links = (project.preview?.signals ?? []).filter((link) => !page.kind || link.kind === page.kind)
  const found = links.flatMap((link): DrawnLink[] => {
    const from = nodes.get(link.from), to = nodes.get(link.to)
    if (!from && !to) return []
    const otherId = from ? link.to : link.from
    const other = project.preview?.schematics?.find((sheet) => sheet.id !== page.id &&
      (!sheet.kind || sheet.kind === link.kind) && sheet.nodes.some((node) => node.objectId === otherId))
    const node = from ?? to!
    return [{ link, from, to, other: other?.title, x: from ? SHEET.width - 117 : 117, y: node.y + SHEET.nodeH / 2 }]
  })
  for (const side of ['left', 'right'] as const) {
    const items = found.filter((row) => side === 'left' ? !row.from : !row.to).sort((a, b) => a.y - b.y)
    const step = Math.min(26, (SHEET.height - 40) / Math.max(1, items.length))
    let end = 16 - step
    for (const [i, item] of items.entries()) {
      item.y = Math.min(SHEET.height - 18 - step * (items.length - 1 - i), Math.max(end + step, item.y))
      end = item.y
    }
  }
  return found
}

export function sheetRacks(nodes: SchematicNode[]) {
  const groups = new Map<string, { x: number; y: number; endX: number; endY: number }>()
  for (const node of nodes) {
    if (!node.rack?.trim()) continue
    const name = node.rack.trim()
    const group = groups.get(name)
    groups.set(name, {
      x: Math.min(group?.x ?? Infinity, node.x - 10), y: Math.min(group?.y ?? Infinity, node.y - 23),
      endX: Math.max(group?.endX ?? -Infinity, node.x + SHEET.nodeW + 10),
      endY: Math.max(group?.endY ?? -Infinity, node.y + SHEET.nodeH + 10)
    })
  }
  return [...groups].map(([name, rect]) => ({ name, ...rect }))
}
