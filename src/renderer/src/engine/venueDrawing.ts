import { inferFurniture } from './venueFurniture'
import type { Project, Underlay } from '../lib/types'
import { housePointWorld, housePoints, rigPointLabel } from './houseRigging'

export const venueMarkKinds = {
  'rig-point': 'Rigging point', 'lighting-bar': 'Lighting bar', pa: 'PA position', projector: 'Projector', screen: 'Screen', chair: 'Chair', table: 'Round table', 'long-table': 'Trestle table', lectern: 'Lectern',
  control: 'AV control table', door: 'Door', bar: 'Bar', buffet: 'Buffet', 'dance-floor': 'Dance floor', 'photo-booth': 'Photo booth'
} as const
/** Areas read from a label and the box drawn around it. */
export const AREA_KINDS = ['control', 'bar', 'buffet', 'dance-floor', 'photo-booth', 'screen'] as const
export type VenueMarkKind = keyof typeof venueMarkKinds
export interface DrawingPoint { x: number; y: number }
export interface VenueDrawingMark extends DrawingPoint {
  id: string; kind: VenueMarkKind; label: string; source: 'label' | 'symbol' | 'manual';
  width?: number; height?: number; angle?: number; imported?: boolean; boxed?: boolean
  /** doors: number of leaves and the side they open to (+1 = left of the angle direction) */
  leaves?: 1 | 2; swing?: 1 | -1
  /** rigging points: load and height printed beside the point on the sheet */
  maxKg?: number; heightM?: number
}
export interface DrawingScaleBar { from: DrawingPoint; to: DrawingPoint; divisions: number }
/** Scale evidence found on import, in underlay-local metres at the scale that was applied. */
export interface SheetScaleInfo {
  confidence: 'high' | 'medium' | 'low' | 'none'
  /** drawing ratio 1:N applied on import (detected, or the value entered in the import dialog) */
  ratio: number
  applied: 'detected' | 'entered' | 'sheet'
  /** name of the sheet whose confirmed scale was reused */
  fromSheet?: string
  entered: number
  ocr?: boolean
  candidates: { method: 'dimension' | 'scale-bar' | 'ratio' | 'furniture'; label: string; ratio: number; lengthM?: number; from?: DrawingPoint; to?: DrawingPoint; agrees: boolean }[]
}
/** A room or stage outline in underlay-local metres. */
export interface DrawingOutline { outline: DrawingPoint[]; source: 'detected' | 'clicked' | 'label'; label?: string; added?: boolean }
export interface VenueDrawingReview {
  marks: VenueDrawingMark[]
  room?: DrawingOutline
  stage?: DrawingOutline
  /** corridors, foyers and other spaces around the room; their walls go on a separate layer */
  secondary?: DrawingOutline[]
  scale?: SheetScaleInfo
  bar?: DrawingScaleBar
  scaleConfirmed?: boolean
  wallsAdded?: boolean
  /** printed heights and point loads read from the sheet text (sheet-local metres) */
  notes?: import('./sheetNotes').SheetNotes
  /** legend / symbol key found on the sheet */
  legend?: import('./sheetLegend').SheetLegend
  /** drawing source, when not a PDF page */
  source?: 'dxf'
  /** what the sheet's title block says: venue, room, seating style, PAX, who drew it */
  title?: { fields: Partial<Record<import('./titleBlock').TitleField, string>>; pax?: number }
  /** a printed rigging point schedule: names, offsets from the drawing origin (m) and loads */
  schedule?: { points: import('./pointSchedule').SchedulePoint[]; totalKg: number; unit: 'kg' | 'lb' }
}
export interface PdfPlanShape {
  x: number; y: number; w: number; h: number
  endpoints?: [DrawingPoint, DrawingPoint]
  /** on-curve points of a short open stroked path */
  points?: DrawingPoint[]
  curved?: boolean
  diagonal?: -1 | 1; stroke?: string; fill?: string; dashed?: boolean; complexity: number
}
export interface PlanLabel { text: string; x: number; y: number }

const hex = (value?: string) => value?.toLowerCase()
const centre = (shape: PdfPlanShape) => ({ x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 })
const close = (a: DrawingPoint, b: DrawingPoint, units: number) => Math.hypot(a.x - b.x, a.y - b.y) <= units
const labelKinds: [VenueMarkKind, RegExp][] = [
  ['lighting-bar', /^(?:LX|lighting)[ -]+(?:bars?|pipes?)\b/i],
  ['pa', /^(?:(?:\d+\s*[×x]\s*)?(?:[\w-]+\s+){0,2}(?:speakers?|line arrays?)|(?:PA|FOH PA)(?:\s+(?:L|R|left|right|main))?)$/i],
  ['projector', /^(?:video\s+)?projector(?:\s+(?:\d+|[LR]))?$/i],
  ['screen', /^(?:(?:projection|video|LED)\s+)?screen(?:\s+(?:\d+|[LR]))?$|^LED\s+wall(?:\s+\d+)?$/i],
  ['lectern', /^(?:(?:perspex|timber|glass|acrylic|branded)\s+)?(?:lectern|podium)(?:\s+(?:\d+|[LR]|with\s+mic(?:rophone)?))?$/i]
]

export function inferVenueMarks(shapes: PdfPlanShape[], labels: PlanLabel[], pageWidth: number, pageHeight: number, uid: () => string, elevation = false) {
  const marks: VenueDrawingMark[] = []
  const put = (kind: VenueMarkKind, at: DrawingPoint, source: VenueDrawingMark['source'], label?: string, width?: number, angle?: number) => {
    if (marks.some((mark) => mark.kind === kind && close(mark, at, kind === 'lighting-bar' ? 4 : 7))) return
    const count = marks.filter((mark) => mark.kind === kind).length + 1
    marks.push({ id: uid(), kind, label: label || venueMarkKinds[kind] + ' ' + count, source, ...at, width, angle })
  }
  if (elevation) {
    for (const s of shapes) {
      const ratio = s.w / s.h
      if (s.complexity !== 13 || hex(s.fill) !== '#aaccf0' || s.w < pageWidth * .06 || s.w > pageWidth * .30 || ratio < 1.2 || ratio > 2.8) continue
      const location = centre(s)
      if (marks.some((mark) => close(mark, location, 3))) continue
      marks.push({ id: uid(), kind: 'screen', label: 'Screen ' + (marks.length + 1), source: 'symbol', ...location, width: s.w, height: s.h })
    }
    return { marks, bar: undefined }
  }
  // CAD house overlays often use paired narrow, solid blue bar segments and a central ID gap.
  // Dashed lines and room-divider outlines are excluded.
  const blue = shapes.filter((s) => hex(s.stroke) === '#0000ff' && !s.dashed)
  const segments = blue.filter((s) => s.complexity === 13 && Math.min(s.w, s.h) >= .25 && Math.min(s.w, s.h) <= 2.6 &&
    Math.max(s.w, s.h) >= 27 && Math.max(s.w, s.h) < pageWidth / 3)
  const used = new Set<PdfPlanShape>()
  for (const a of segments) {
    if (used.has(a)) continue
    const vertical = a.h > a.w
    const axis = vertical ? 'y' : 'x', cross = vertical ? 'x' : 'y', span = vertical ? 'h' : 'w'
    const b = segments.find((s) => s !== a && !used.has(s) && (s.h > s.w) === vertical &&
      Math.abs(centre(a)[cross] - centre(s)[cross]) < 1.4 && Math.abs(s[span] - a[span]) < 3 &&
      Math.abs(s[axis] - a[axis]) - a[span] > 3 && Math.abs(s[axis] - a[axis]) - a[span] < 14)
    if (!b) continue
    const start = Math.min(a[axis], b[axis]), end = Math.max(a[axis] + a[span], b[axis] + b[span])
    put('lighting-bar', { ...centre(a), [axis]: (start + end) / 2 }, 'symbol', undefined, end - start, vertical ? 90 : 0)
    used.add(a); used.add(b)
  }
  const crossLines = shapes.filter((s) => hex(s.stroke) === '#000000' && !s.dashed &&
    Math.min(s.w, s.h) < .5 && Math.max(s.w, s.h) >= 8 && Math.max(s.w, s.h) <= 15)
  const nearBar = (at: DrawingPoint, radius: number) => marks.some((m) => {
    if (m.kind !== 'lighting-bar') return false
    return m.angle === 90 ? Math.abs(at.x - m.x) < radius && Math.abs(at.y - m.y) <= (m.width ?? 0) / 2 + radius
      : Math.abs(at.y - m.y) < radius && Math.abs(at.x - m.x) <= (m.width ?? 0) / 2 + radius
  })
  for (const s of shapes) {
    const at = centre(s)
    if (s.complexity === 13 && hex(s.fill) === '#ffaa00' && Math.min(s.w, s.h) >= 4 && Math.max(s.w, s.h) <= 7 &&
      crossLines.some((l) => l.w > l.h && close(centre(l), at, 1.2)) &&
      crossLines.some((l) => l.h > l.w && close(centre(l), at, 1.2)) &&
      (nearBar(at, 11) || shapes.some((r) => hex(r.stroke) === '#ff0000' &&
        at.x >= r.x - 5 && at.x <= r.x + r.w + 5 && at.y >= r.y - 5 && at.y <= r.y + r.h + 5))) put('rig-point', at, 'symbol')
    if (s.complexity === 13 && ['#ffd5ab', '#ffd5aa'].includes(hex(s.fill) ?? '') && Math.min(s.w, s.h) > 8 && Math.max(s.w, s.h) < 12 &&
      nearBar(at, 8)) put('projector', at, 'symbol')
  }
  const red = shapes.filter((s) => hex(s.stroke) === '#ff4f4f' && !s.dashed && s.complexity === 6)
  for (const s of red) {
    if (!s.diagonal || s.w < 3 || s.w > 8 || Math.abs(s.w - s.h) > .45 || s.x < pageWidth * .08 || s.y > pageHeight * .81) continue
    const at = centre(s)
    if (!red.some((other) => other.diagonal === -s.diagonal! && close(at, centre(other), .25))) continue
    const horizontal = red.filter((other) => other.h < .2 && Math.abs(other.w - s.w) < .45 && Math.abs(centre(other).x - at.x) < .3 &&
      Math.abs(Math.abs(other.y - at.y) - s.h / 2) < .3)
    const vertical = red.filter((other) => other.w < .2 && Math.abs(other.h - s.h) < .45 && Math.abs(centre(other).y - at.y) < .3 &&
      Math.abs(Math.abs(other.x - at.x) - s.w / 2) < .3)
    if (horizontal.length >= 2 && vertical.length >= 2) put('rig-point', at, 'symbol')
  }
  for (const s of blue) {
    if (s.complexity === 28 && Math.min(s.w, s.h) > 9 && Math.max(s.w, s.h) < 14 && nearBar(centre(s), 7)) put('pa', centre(s), 'symbol')
  }
  for (const item of labels) {
    if (item.y > pageHeight * .91 || item.x < pageWidth * .02 || item.x > pageWidth * .98) continue
    const rig = rigPointLabel(item.text)
    const kind = rig ? 'rig-point' : labelKinds.find(([, pattern]) => pattern.test(item.text.trim()))?.[0]
    if (kind) put(kind, { x: item.x, y: item.y }, 'label', rig ?? item.text.trim())
  }
  for (const f of inferFurniture(shapes, pageWidth, pageHeight)) {
    marks.push({ id: uid(), kind: f.kind, x: f.x, y: f.y, label: venueMarkKinds[f.kind] + ' ' + (marks.length + 1),
      source: 'symbol', width: 'width' in f ? f.width : undefined })
  }
  // Older rigging plans often use a black outlined circle with a centred cross.
  const dark = shapes.filter((s) => hex(s.stroke) === '#000000' && !s.fill && !s.dashed)
  const shortCrosses = dark.filter((s) => s.complexity === 6 && Math.min(s.w, s.h) < .25 && Math.max(s.w, s.h) >= 3.5 && Math.max(s.w, s.h) <= 5.2)
  for (const circle of dark) {
    if (circle.complexity !== 32 || circle.w < 2.3 || circle.w > 3.4 || Math.abs(circle.w - circle.h) > .3) continue
    const at = centre(circle)
    if (shortCrosses.some((s) => s.w > s.h && close(centre(s), at, .4)) &&
      shortCrosses.some((s) => s.h > s.w && close(centre(s), at, .4))) put('rig-point', at, 'symbol')
  }
  const blocks = shapes.filter((s) => s.complexity === 13 && hex(s.fill) === '#000000' &&
    s.w >= 5 && s.w <= 35 && Math.abs(s.w - s.h * 2) < s.w * .06)
  let bar: DrawingScaleBar | undefined
  for (const start of blocks) {
    const stack = [start]
    for (let i = 1; i < 20; i++) {
      const next = blocks.find((s) => Math.abs(s.w - start.w) < .3 && Math.abs(s.h - start.h) < .3 &&
        Math.abs(s.x - (start.x + i * start.w)) < .5 && (i % 2 ? Math.abs(Math.abs(s.y - start.y) - start.h) < .4 && (!stack[1] || Math.abs(s.y - stack[1].y) < .4) : Math.abs(s.y - start.y) < .4))
      if (!next) break
      stack.push(next)
    }
    if (stack.length >= 4 && stack.length > (bar?.divisions ?? 0)) {
      const last = stack.at(-1)!
      const y = Math.max(start.y, stack[1].y)
      bar = { from: { x: start.x, y }, to: { x: last.x + last.w, y }, divisions: stack.length }
    }
  }
  return { marks, bar }
}

export function calibrateVenueSheet(u: Underlay, from: DrawingPoint, to: DrawingPoint, lengthM: number) {
  const previous = Math.hypot(to.x - from.x, to.y - from.y)
  if (!Number.isFinite(lengthM) || lengthM <= 0 || !Number.isFinite(previous) || previous < .001 || !u.widthM || !u.heightM || !u.venueDrawing)
    throw new Error('Choose two distinct marks and enter their known distance.')
  if (u.venueDrawing.wallsAdded || u.venueDrawing.marks.some((m) => m.imported) || u.rigPoints?.some((p) => p.selected))
    throw new Error('Calibrate this sheet before accepting markers or rig points.')
  const factor = lengthM / previous
  const scale = <T extends DrawingPoint>(point: T): T => ({ ...point, x: point.x * factor, y: point.y * factor })
  u.widthM *= factor; u.heightM *= factor
  u.rigPoints = u.rigPoints?.map(scale)
  u.venueDrawing.marks = u.venueDrawing.marks.map((mark) => ({ ...scale(mark), width: mark.width == null ? undefined : mark.width * factor, height: mark.height == null ? undefined : mark.height * factor }))
  const bar = u.venueDrawing.bar
  if (bar) u.venueDrawing.bar = { ...bar, from: scale(bar.from), to: scale(bar.to) }
  const info = u.venueDrawing.scale
  if (info) u.venueDrawing.scale = { ...info, ratio: info.ratio * factor, candidates: info.candidates.map((c) => ({ ...c, from: c.from && scale(c.from), to: c.to && scale(c.to) })) }
  for (const key of ['room', 'stage'] as const) {
    const o = u.venueDrawing[key]
    if (o) u.venueDrawing[key] = { ...o, outline: o.outline.map(scale) }
  }
  if (u.venueDrawing.secondary) u.venueDrawing.secondary = u.venueDrawing.secondary.map((o) => ({ ...o, outline: o.outline.map(scale) }))
  const notes = u.venueDrawing.notes
  if (notes) u.venueDrawing.notes = { ...notes, heights: notes.heights.map(scale), loads: notes.loads.map(scale) }
  u.venueDrawing.scaleConfirmed = true
}

export function nearbyReviewedPoint(p: Project, u: Underlay, mark: VenueDrawingMark) {
  const at = housePointWorld(u, { ...mark, label: mark.label, source: 'label' })
  return housePoints(p).find(({ world }) => close(at, world, .12))
}

/** Other sheets of the same PDF set (same file and page size) that could take this sheet's scale. */
export function siblingSheets(underlays: Underlay[], u: Underlay) {
  const set = u.pdfSet
  if (!set) return []
  return underlays.filter((o) => o !== u && o.pdfSet && o.pdfSet.file === set.file && Math.abs(o.pdfSet.widthPt - set.widthPt) < 2 &&
    Math.abs(o.pdfSet.heightPt - set.heightPt) < 2 && o.venueDrawing && o.venueEvidence?.kind !== 'elevation')
}

/**
 * Give `target` the drawing ratio of `source`. Skipped when the target is confirmed or already has
 * markers added, or when its own high-confidence reading disagrees by more than 3% (a different scale).
 */
export function shareSheetScale(source: Underlay, target: Underlay): 'applied' | 'same' | 'confirmed' | 'differs' {
  const from = source.venueDrawing?.scale, to = target.venueDrawing?.scale
  const v = target.venueDrawing
  if (!from || !v) return 'differs'
  if (v.scaleConfirmed || v.wallsAdded || v.marks.some((m) => m.imported)) return 'confirmed'
  const current = to?.ratio ?? from.ratio
  if (Math.abs(current / from.ratio - 1) < 0.003) { v.scaleConfirmed = true; if (to) to.fromSheet = source.name; return 'same' }
  if (to && to.applied === 'detected' && to.confidence === 'high' && Math.abs(current / from.ratio - 1) > 0.03) return 'differs'
  calibrateVenueSheet(target, { x: 0, y: 0 }, { x: 1, y: 0 }, from.ratio / current)
  if (target.venueDrawing!.scale) Object.assign(target.venueDrawing!.scale, { applied: 'sheet', fromSheet: source.name })
  return 'applied'
}
