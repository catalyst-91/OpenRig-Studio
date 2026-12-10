// Sheet viewports: what part of the model a view shows, at what printed scale, and the marks tied to objects in it.
import { positionHeight } from '../export/positionSheet'
import { analyse } from './analysis'
import { insertionPoint, symbolPoint } from './symbols'
import { sheetContext, worksheetProblem } from './worksheets'
import { Euler, Vector3 } from 'three'
import type { Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'
import { bounds, referenceBounds, type PlotKind } from '../export/plot'
import { arrayGeometry } from './analysis'
import { classVisible, type ClassId } from './classes'
import { SHEET_SIZE, type DrawingSheet, type SheetItem } from './drawingSheets'
import { trussEnds3 } from './joints'
import { previewSolid } from './showPreview'

export type Plane = 'plan' | 'front' | 'side'
export type Axis = 'x' | 'y' | 'z'
/** A named part of the drawing, in the view's own axes (metres). */
export interface DrawingArea { id: string; name: string; plane: Plane; x0: number; y0: number; x1: number; y1: number }
/** A named cut: the view looks away from the plane and shows what is within `depth` beyond it. */
export interface SectionCut { id: string; name: string; axis: Axis; at: number; depth?: number; flip?: boolean }
/** A point on the model. Without an object it is the stage datum (centre line, downstage edge, floor). */
export interface Anchor { objectId?: string; at: string }
export interface ViewMark {
  id: string; kind: 'dimension' | 'callout' | 'tag'; from: Anchor; to?: Anchor
  axis?: 'aligned' | 'horizontal' | 'vertical'
  /** sheet units: dimension line distance, or where the callout text sits */
  offset: number; dx?: number; dy?: number
  text?: string
  fields?: string[]
}
export type Paper = 'A3' | 'A4'

export const VIEW_HEAD = 18
export const SCALES = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500]
export const planeOf = (kind: PlotKind): Plane => kind === 'front' || kind === 'side' ? kind : 'plan'
const mm = (m: number) => Math.round(m * 1000)

/** Height the title block takes along the bottom of a page. */
export const titleHeight = (p: Project) => p.titleBlock.template === 'custom' ? 13 * p.titleBlock.custom.rows : p.titleBlock.template === 'strip' ? 24 : 57
export const titleAtSide = (p: Project) => p.titleBlock.template === 'sidebar' || (p.titleBlock.template === 'custom' && p.titleBlock.custom.placement === 'right')
export const sheetPaper = (p: Project): Paper => p.drafting?.paper ?? 'A3'

/** Printed millimetres per sheet unit. The sheet keeps its shape, so a taller title block makes it smaller. */
export function sheetUnitMm(p: Project) {
  const [w, h] = sheetPaper(p) === 'A3' ? [404, 277] : [281, 190]
  const side = titleAtSide(p)
  const width = w - 9 - (side ? p.titleBlock.template === 'sidebar' ? 62 : 70 : 0), height = h - 9 - (side ? 0 : titleHeight(p))
  return Math.max(.05, Math.floor(Math.min(width / SHEET_SIZE.w, height / SHEET_SIZE.h) * 1000) / 1000)
}

function solid(o: SceneObj, speakers: SpeakerType[]) {
  if (o.kind === 'hoist') {
    const top = Math.max(o.hookHeight ?? o.pos.z, o.pos.z + .05)
    return [[-.1, .1].flatMap((x) => [-.1, .1].flatMap((y) => [o.pos.z, top].map((z) => new Vector3(o.pos.x + x, o.pos.y + y, z))))]
  }
  if (o.kind === 'speaker') {
    const depth = arrayGeometry(o, speakers).bottomZ, end = o.pos.z + (o.stack ? -depth : depth)
    return [[-.3, .3].flatMap((x) => [-.3, .3].flatMap((y) => [o.pos.z, end].map((z) => new Vector3(o.pos.x + x, o.pos.y + y, z))))]
  }
  return previewSolid(o)
}

/** The slab a cut shows. Plans look down, fronts look upstage, sides look from stage left towards stage right. */
export function sectionRange(s: SectionCut): [number, number] {
  const depth = s.depth && s.depth > 0 ? s.depth : Infinity
  const up = s.axis === 'y' ? !s.flip : s.axis === 'x' ? !!s.flip : false
  return up ? [s.at, s.at + depth] : [s.at - depth, s.at]
}

export function inSection(o: SceneObj, s: SectionCut, speakers: SpeakerType[] = []) {
  const [lo, hi] = sectionRange(s)
  const values = solid(o, speakers).flat().map((q) => q[s.axis])
  return Math.max(...values) >= lo - 1e-6 && Math.min(...values) <= hi + 1e-6
}

function hull(points: [number, number][]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const q of list) { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 1e-9) out.pop(); out.push(q) }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/** Outline of each solid where the plane passes through it, in view axes. */
export function cutOutlines(o: SceneObj, s: SectionCut, speakers: SpeakerType[] = []) {
  if (o.kind !== 'box' && o.kind !== 'truss') return []
  return solid(o, speakers).flatMap((points) => {
    const hits: [number, number][] = []
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j], da = a[s.axis] - s.at, db = b[s.axis] - s.at
      if (da * db >= 0 || Math.abs(da - db) < 1e-9) continue
      const q = a.clone().lerp(b, da / (da - db))
      hits.push(s.axis === 'x' ? [q.y, q.z] : s.axis === 'y' ? [q.x, q.z] : [q.x, q.y])
    }
    const outline = hits.length > 2 ? hull(hits) : []
    return outline.length > 2 ? [outline] : []
  })
}

export const ANCHOR_LABELS: Record<string, string> = { insertion: 'Insertion point', point: 'Insertion point', centre: 'Centre', start: 'Start', end: 'End', hook: 'Upper hook', '-x': 'Left face', '+x': 'Right face', '-y': 'Front face', '+y': 'Back face', '-z': 'Underside', '+z': 'Top' }
export const anchorsOf = (o: SceneObj) => o.kind === 'truss' ? o.piece === 'ring' ? ['centre'] : ['start', 'centre', 'end']
  : o.kind === 'box' ? [...(o.symbol ? ['insertion', ...o.symbol.points.map((x) => 'a:' + x.name)] : []), 'centre', '-x', '+x', '-y', '+y', '-z', '+z'] : o.kind === 'hoist' ? ['point', 'hook'] : ['point']

export function anchorPosition(p: Project, a?: Anchor): Vec3 | undefined {
  if (!a) return undefined
  if (!a.objectId) return { x: 0, y: 0, z: 0 }
  const o = p.objects.find((x) => x.id === a.objectId)
  if (!o || !anchorsOf(o).includes(a.at)) return undefined
  if (o.kind === 'truss' && o.piece !== 'ring') {
    const [s, e] = trussEnds3(o)
    return a.at === 'start' ? s : a.at === 'end' ? e : { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2, z: (s.z + e.z) / 2 }
  }
  if (o.kind === 'box' && a.at === 'insertion') return insertionPoint(o)
  if (a.at.startsWith('a:')) return symbolPoint(o, a.at.slice(2))
  if (o.kind === 'box' && a.at !== 'centre') {
    const axis = a.at[1] as Axis, v = new Vector3()
    v[axis] = (a.at[0] === '-' ? -1 : 1) * o.size[axis] / 2
    v.applyEuler(new Euler(o.rot.x * Math.PI / 180, o.rot.y * Math.PI / 180, o.rot.z * Math.PI / 180))
    return { x: o.pos.x + v.x, y: o.pos.y + v.y, z: o.pos.z + v.z }
  }
  if (o.kind === 'hoist' && a.at === 'hook') return { ...o.pos, z: o.hookHeight ?? o.pos.z }
  return o.pos
}

const projectTo = (plane: Plane, q: Vec3): [number, number] => plane === 'front' ? [q.x, q.z] : plane === 'side' ? [q.y, q.z] : [q.x, q.y]

/** Everything needed to draw one view: the objects it shows and the model-to-sheet transform. */
export function viewFrame(p: Project, item: SheetItem, speakers: SpeakerType[] = []) {
  const data = p.drafting
  const section = item.sectionId ? data?.sections?.find((s) => s.id === item.sectionId) : undefined
  const kind: PlotKind = section?.axis === 'y' ? 'front' : section?.axis === 'x' ? 'side' : section && planeOf(item.plot ?? 'rigging') !== 'plan' ? 'rigging' : item.plot ?? 'rigging'
  const plane = planeOf(kind)
  const flip = plane !== 'plan' && !!(section ? section.flip : item.flip)
  const found = item.areaId ? data?.areas?.find((a) => a.id === item.areaId) : undefined
  const area = found?.plane === plane ? found : undefined
  const own = !!item.ownVisibility
  const layers = own ? p.layers.map((l) => ({ ...l, visible: !item.hideLayers?.includes(l.name) })) : p.layers
  const classes = own ? Object.fromEntries((item.hideClasses ?? []).map((id: ClassId) => [id, { visible: false }])) : p.classes
  const shown = new Set(layers.filter((l) => l.visible).map((l) => l.name)), known = new Set(layers.map((l) => l.name))
  const visible = { ...p, layers, classes }
  const project: Project = { ...visible, underlays: item.references ? p.underlays.map((u) => ({ ...u, visible: item.referenceIds ? item.referenceIds.includes(u.id) : u.visible })) : [],
    objects: p.objects.filter((o) => (!item.detail?.length || item.detail.includes(o.id)) && (shown.has(o.layer) || !known.has(o.layer)) && classVisible(visible, o) && (!section || inSection(o, section, speakers))) }
  const w = Math.max(30, item.w), h = Math.max(1, Math.max(24, item.h) - VIEW_HEAD - 1)
  const legend = item.legend && w >= 250 ? 210 : 0
  const b = area ? { minX: area.x0, maxX: area.x1, minY: area.y0, maxY: area.y1 } : bounds(project, kind)
  if (!area && item.references && plane === 'plan') referenceBounds(b, project.underlays.filter((u) => u.visible))
  // at a fixed scale the view centres on what is drawn, without the empty margin a fitted view gets
  const points = !area && item.scale ? project.objects.flatMap((o) => solid(o, speakers).flat()).map((q) => projectTo(plane, q)) : []
  if (points.length) {
    const xs = points.map((q) => q[0]), ys = points.map((q) => q[1]), range = (v: number[]) => v.reduce(([lo, hi], n) => [Math.min(lo, n), Math.max(hi, n)], [Infinity, -Infinity])
    const [x0, x1] = range(xs), [y0, y1] = range(ys)
    Object.assign(b, { minX: x0, maxX: x1, minY: plane === 'plan' ? y0 : Math.min(0, y0), maxY: y1 })
    if (item.references && plane === 'plan') referenceBounds(b, project.underlays.filter((u) => u.visible))
  }
  const areaW = Math.max(.01, b.maxX - b.minX), areaH = Math.max(.01, b.maxY - b.minY)
  const scale = item.scale ? 1000 / item.scale / sheetUnitMm(p) : Math.min((w - legend) / areaW, h / areaH)
  // a named area smaller than its frame is centred in it, so nothing outside the area is drawn
  const plotW = area ? Math.min(w - legend, areaW * scale) : w - legend, plotH = area ? Math.min(h, areaH * scale) : h
  const left = (w - legend - plotW) / 2, top = VIEW_HEAD + (h - plotH) / 2
  const cx = !area && item.centre ? item.centre.x : (b.minX + b.maxX) / 2, cy = !area && item.centre ? item.centre.y : (b.minY + b.maxY) / 2
  const dir = flip ? -1 : 1
  return {
    project, kind, plane, flip, section, area, scale, cx, cy, left, top, plotW, plotH, legend,
    clipped: !!item.scale && !(item.centre && !area) && (areaW * scale > w - legend + .5 || areaH * scale > h + .5),
    need: { w: Math.ceil(areaW * scale + legend), h: Math.ceil(areaH * scale + VIEW_HEAD + 1) },
    toView: (q: Vec3) => projectTo(plane, q),
    /** model point to a position inside the item */
    toSheet: (q: Vec3): [number, number] => { const [x, y] = projectTo(plane, q); return [left + plotW / 2 + dir * (x - cx) * scale, top + plotH / 2 - (y - cy) * scale] },
    viewToSheet: ([x, y]: [number, number]): [number, number] => [left + plotW / 2 + dir * (x - cx) * scale, top + plotH / 2 - (y - cy) * scale],
    fromSheet: (x: number, y: number): [number, number] => [cx + dir * (x - left - plotW / 2) / scale, cy - (y - top - plotH / 2) / scale]
  }
}
export type ViewFrame = ReturnType<typeof viewFrame>

/** The closest object point to a click inside a view. */
export function nearestAnchor(p: Project, item: SheetItem, x: number, y: number, speakers: SpeakerType[] = [], reach = 14): Anchor | undefined {
  const frame = viewFrame(p, item, speakers)
  let best: Anchor | undefined, distance = reach
  const test = (a: Anchor) => {
    const q = anchorPosition(p, a)
    if (!q) return
    const [sx, sy] = frame.toSheet(q), gap = Math.hypot(sx - x, sy - y)
    if (gap < distance - 1e-6) { distance = gap; best = a }
  }
  for (const o of frame.project.objects) for (const at of anchorsOf(o)) test({ objectId: o.id, at })
  test({ at: 'point' })
  return best
}

/** Measured in the view's plane, like a dimension on paper. */
export function dimensionValue(p: Project, mark: ViewMark, plane: Plane) {
  const a = anchorPosition(p, mark.from), b = anchorPosition(p, mark.to)
  if (!a || !b) return undefined
  const [ax, ay] = projectTo(plane, a), [bx, by] = projectTo(plane, b)
  return mm(mark.axis === 'horizontal' ? Math.abs(bx - ax) : mark.axis === 'vertical' ? Math.abs(by - ay) : Math.hypot(bx - ax, by - ay))
}

export const scaleText = (p: Project, item: SheetItem) => item.scale ? '1:' + item.scale + ' @ ' + sheetPaper(p) : 'Not to scale'
export function sheetScaleText(p: Project, sheet: DrawingSheet) {
  const scales = [...new Set(sheet.items.filter((i) => i.kind === 'view' || i.kind === 'position').map((i) => i.scale ?? 0))]
  return !scales.length ? undefined : scales.length > 1 ? 'As shown @ ' + sheetPaper(p) : scales[0] ? '1:' + scales[0] + ' @ ' + sheetPaper(p) : 'Not to scale'
}

export interface SheetProblem { sheetId: string; itemId: string; text: string }
export function sheetProblems(p: Project, speakers: SpeakerType[] = []): SheetProblem[] {
  return (p.drafting?.sheets ?? []).flatMap((sheet) => sheet.items.flatMap((item) => {
    const add = (text: string) => ({ sheetId: sheet.id, itemId: item.id, text: sheet.name + ' · ' + (item.title || item.kind) + ': ' + text })
    const out: SheetProblem[] = []
    if (item.kind === 'dimension' && (item.from || item.to) && [item.from, item.to].some((id) => !p.objects.some((o) => o.id === id))) out.push(add('a dimension has lost its object.'))
    if (item.kind === 'worksheet') { const text = worksheetProblem(p, item, speakers); if (text) out.push(add(text)) }
    if (item.kind === 'position' && !p.objects.some((o) => o.kind === 'truss' && o.id === item.trussId)) out.push(add('its truss was removed.'))
    else if (item.kind === 'position') {
      const need = positionHeight(sheetContext(p, analyse(p, speakers), speakers), item)
      if (need && need.full > item.h) out.push(add(need.drawing > item.h ? 'the drawing is taller than its frame.' : 'the station list does not fit its frame.'))
    }
    if (item.kind !== 'view') return out
    if (item.legendIds?.some((id) => !p.drafting?.legends?.some((l) => l.id === id))) out.push(add('a label legend was removed, so standard labels are shown.'))
    if (item.sectionId && !p.drafting?.sections?.some((s) => s.id === item.sectionId)) out.push(add('its section cut was removed.'))
    const frame = viewFrame(p, item, speakers)
    if (item.areaId && !frame.area) out.push(add('its named area was removed or belongs to another view direction.'))
    if (frame.clipped) out.push(add('the drawing is larger than its frame at 1:' + item.scale + '.'))
    const lost = (item.marks ?? []).filter((m) => !anchorPosition(p, m.from) || (m.kind === 'dimension' && !anchorPosition(p, m.to))).length
    if (lost) out.push(add(lost === 1 ? 'a dimension or label has lost its object.' : lost + ' dimensions or labels have lost their objects.'))
    return out
  }))
}

/** Spread one area over as many sheets as a scale needs. Neighbouring sheets share an overlap strip. */
export function splitSheets(p: Project, area: Omit<DrawingArea, 'id'>, scale: number, plot: PlotKind, id: () => string, overlapM = 1) {
  const item = { x: 10, y: 10, w: SHEET_SIZE.w - 20, h: SHEET_SIZE.h - 20 }
  const perM = 1000 / scale / sheetUnitMm(p)
  const w = item.w / perM, h = (item.h - VIEW_HEAD - 1) / perM
  const spanX = area.x1 - area.x0, spanY = area.y1 - area.y0
  if (!(spanX > 0 && spanY > 0 && scale > 0)) throw new Error('Choose an area with a width and height.')
  const count = (span: number, size: number) => span <= size + 1e-6 ? 1 : size <= overlapM ? Infinity : Math.ceil((span - overlapM) / (size - overlapM) - 1e-6)
  const cols = count(spanX, w), rows = count(spanY, h), total = cols * rows
  if (!(total <= 24)) throw new Error('That needs more than 24 sheets. Choose a smaller scale, such as 1:' + (SCALES.find((s) => s > scale) ?? scale * 2) + '.')
  const areas: DrawingArea[] = [], sheets: DrawingSheet[] = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const x0 = area.x0 + col * (w - overlapM), y1 = area.y1 - row * (h - overlapM), n = areas.length + 1
    const name = area.name + (total > 1 ? ' ' + n + ' of ' + total : '')
    const part = { id: id(), name, plane: area.plane, x0, x1: Math.min(area.x1, x0 + w), y0: Math.max(area.y0, y1 - h), y1 }
    areas.push(part)
    sheets.push({ id: id(), name, items: [{ ...item, id: id(), kind: 'view', plot, title: name, labels: true, areaId: part.id, scale }] })
  }
  return { areas, sheets }
}
