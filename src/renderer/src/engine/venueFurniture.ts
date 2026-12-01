import type { DrawingPoint, PdfPlanShape } from './venueDrawing'

export function inferFurniture(shapes: PdfPlanShape[], pageWidth: number, pageHeight: number) {
  const main = (s: PdfPlanShape) => s.x > pageWidth * .18 && s.x + s.w < pageWidth * .84 &&
    s.y > pageHeight * .13 && s.y + s.h < pageHeight * .79
  // The banquet template draws each table setting as a repeated stroked outline.
  // Ignore pale filled watermark circles and round structural symbols.
  const settings = shapes.filter((s) => main(s) && !s.fill && !!s.stroke && s.complexity >= 126 && s.complexity <= 138 &&
    s.w >= 10 && s.w <= 13 && s.h >= 12 && s.h <= 14.5)
  if (settings.length >= 5) return settings.map((s) => ({ kind: 'table' as const, x: s.x + s.w / 2, y: s.y + s.h / 2,
    width: Math.min(s.w, s.h) * .73 }))

  // Theatre chairs in CAD plots can be drawn as dozens of short, connected strokes.
  const parents = new Map<string, string>()
  function root(key: string) {
    let cursor = key
    while (parents.has(cursor)) cursor = parents.get(cursor)!
    while (parents.has(key) && key !== cursor) {
      const next = parents.get(key)!
      parents.set(key, cursor)
      key = next
    }
    return cursor
  }
  const lines = shapes.flatMap((s) => {
    if (!s.endpoints || !s.stroke || !main(s) || s.dashed) return []
    const length = Math.hypot(s.w, s.h)
    if (length < .08 || length > 6) return []
    const keys = s.endpoints.map((p) => `${Math.round(p.x * 20)}:${Math.round(p.y * 20)}:${s.stroke}`)
    const a = root(keys[0]), b = root(keys[1])
    if (a !== b) parents.set(a, b)
    return [{ key: keys[0], shape: s }]
  })
  const clusters = new Map<string, { count: number; left: number; right: number; top: number; bottom: number }>()
  for (const { key, shape } of lines) {
    const id = root(key)
    const bounds = clusters.get(id) ?? { count: 0, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
    bounds.count++
    bounds.left = Math.min(bounds.left, shape.x)
    bounds.right = Math.max(bounds.right, shape.x + shape.w)
    bounds.top = Math.min(bounds.top, shape.y)
    bounds.bottom = Math.max(bounds.bottom, shape.y + shape.h)
    clusters.set(id, bounds)
  }
  const seats = [...clusters.values()].flatMap(({ count, left, right, top, bottom }) => {
    const w = right - left, h = bottom - top
    return count >= 17 && count <= 60 && w >= 3.4 && w <= 5.8 && h >= 4.4 && h <= 6.3
      ? [{ kind: 'chair' as const, x: (left + right) / 2, y: (top + bottom) / 2 }] : []
  })
  return seats.length >= 12 ? seats : []
}

/** A closed perimeter in sheet coordinates. An oval uses short straight wall segments. */
export function wallOutline(corners: DrawingPoint[], shape: 'rectangle' | 'oval' | 'trace'): DrawingPoint[] {
  if (shape === 'trace') return corners.length >= 3 ? corners : []
  if (corners.length !== 2) return []
  const [a, b] = corners
  const dx = (b.x - a.x) / 2, dy = (b.y - a.y) / 2
  if (Math.abs(dx) < .05 || Math.abs(dy) < .05) return []
  if (shape === 'rectangle') return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]
  return Array.from({ length: 48 }, (_, i) => {
    const angle = i * Math.PI * 2 / 48
    return { x: a.x + dx + Math.cos(angle) * dx, y: a.y + dy + Math.sin(angle) * dy }
  })
}
