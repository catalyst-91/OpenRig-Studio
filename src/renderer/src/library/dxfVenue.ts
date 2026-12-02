// DXF venue plans: named layers (walls, doors, seats, stage), door and chair blocks, the printed
// legend and notes become a reviewable venue drawing, the same as an imported PDF sheet.
import { doorMarks } from '../engine/venueDoors'
import { findLegend, inBox, legendSymbols, type SheetLegend } from '../engine/sheetLegend'
import { pointNotes, readSheetNotes } from '../engine/sheetNotes'
import { polygonArea } from '../engine/roomOutline'
import type { DrawingOutline, DrawingPoint, PdfPlanShape, VenueDrawingMark, VenueMarkKind } from '../engine/venueDrawing'
import type { Underlay } from '../lib/types'
import { uid } from '../lib/store'
import { findOutlines, maskFromSource } from './roomDetect'
import type { DxfInfo } from './underlay'

export type DxfLayerRole = 'wall' | 'door' | 'seat' | 'table' | 'stage'
const LAYER_ROLES: [DxfLayerRole, RegExp][] = [
  ['door', /door|\bdr\b|opening|\bt[üu]r\b|porte/i],
  ['stage', /stage|platform|podium|rostr/i],
  ['table', /table/i],
  ['seat', /seat|chair|audience|furn|f-?seat/i],
  ['wall', /wall|partition|\bptn\b|structur|column|\bcols?\b|masonry|glaz|window|cladding|\bwand\b|\bmur\b|core|a-?wall|s-?cols/i]
]
/** What a layer name says it holds (A-WALL, DOORS, SEATING, Stage …). */
export const dxfLayerRole = (name: string): DxfLayerRole | undefined => LAYER_ROLES.find(([, re]) => re.test(name))?.[0]
const BLOCK_KINDS: [VenueMarkKind, RegExp][] = [
  ['door', /door|^dr[-_ ]?\d|^d\d{1,3}$/i],
  ['chair', /chair|seat/i],
  ['table', /table|round|banquet/i]
]
export const dxfBlockKind = (name: string): VenueMarkKind | undefined => BLOCK_KINDS.find(([, re]) => re.test(name))?.[0]

/** True when the file looks like a venue plan worth reviewing (named layers, blocks, a legend or notes). */
export function looksLikeVenuePlan(info: DxfInfo, layers: string[]) {
  return layers.some((l) => dxfLayerRole(l)) || (info.inserts ?? []).some((i) => dxfBlockKind(i.name)) || !!findLegend((info.texts ?? []).map((t) => ({ ...t, h: t.h || 1 })), false)
}

/**
 * Adds a venue drawing (room, stage, corridors, doors, chairs, legend and notes) to a DXF underlay.
 * The underlay is re-centred on the picked layers so the review sheet image sits on its origin;
 * its offset moves the other way, so nothing shifts in the scene.
 */
export function dxfVenueDrawing(u: Underlay, info: DxfInfo, layers: string[], unitScale: number, centre: { x: number; y: number }): Underlay {
  const on = new Set(layers)
  const L = (x: number, y: number) => ({ x: (x - centre.x) * unitScale, y: (y - centre.y) * unitScale })
  // bounds of what was picked, in local metres
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const l of layers) { const s = u.segments?.[l] ?? []; for (let i = 0; i < s.length; i += 2) { x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]) } }
  if (!Number.isFinite(x0) || x1 - x0 < 2 || y1 - y0 < 2) return u
  const pad = Math.max(1, (x1 - x0) * 0.02)
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad
  const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, widthM = x1 - x0, heightM = y1 - y0
  const R = (q: DrawingPoint) => ({ x: q.x - mid.x, y: q.y - mid.y })
  const local = (x: number, y: number) => R(L(x, y))

  // ----- legend: which block means what -----
  const texts = (info.texts ?? []).filter((t) => on.has(t.layer) || !dxfLayerRole(t.layer)).map((t) => ({ text: t.text, ...local(t.x, t.y), h: (t.h || 0.25 / unitScale) * unitScale }))
  const inserts = (info.inserts ?? []).map((i) => ({ ...i, ...local(i.x, i.y), size: i.size * unitScale }))
  let legend: SheetLegend | undefined = findLegend(texts, false)
  if (legend) legend = legendSymbols(legend, inserts.map((i) => ({ x: i.x, y: i.y, key: i.name })), (e) => e.x)
  const byLegend = new Map<string, VenueMarkKind | 'ignore'>()
  for (const e of legend?.entries ?? []) if (e.symbol) byLegend.set(e.symbol, e.kind)
  const outsideLegend = (p: DrawingPoint) => !legend || !inBox(legend.box, p)

  // ----- chairs, tables and blocks the legend names -----
  const marks: VenueDrawingMark[] = []
  const counts: Record<string, number> = {}
  const put = (kind: VenueMarkKind, at: DrawingPoint, extra: Partial<VenueDrawingMark> = {}) => {
    counts[kind] = (counts[kind] ?? 0) + 1
    marks.push({ id: uid(), kind, label: (kind === 'chair' ? 'Chair ' : kind === 'table' ? 'Table ' : kind === 'door' ? 'Door ' : kind === 'rig-point' ? 'Point ' : kind + ' ') + counts[kind], source: 'symbol', x: at.x, y: at.y, ...extra })
  }
  const doorInserts: typeof inserts = []
  for (const i of inserts) {
    if (!outsideLegend(i)) continue
    const role = dxfLayerRole(i.layer)
    const kind = byLegend.get(i.name) ?? dxfBlockKind(i.name) ?? (role === 'seat' ? 'chair' : role === 'table' ? 'table' : role === 'door' ? 'door' : undefined)
    if (!kind || kind === 'ignore') continue
    if (kind === 'door') { doorInserts.push(i); continue }
    if (kind === 'rig-point') continue // house points come from the rig-point reader below
    put(kind, i, { angle: i.rot, width: kind === 'table' && i.size > 0.6 && i.size < 3.5 ? i.size : undefined })
  }

  // ----- doors: swing arcs on door layers or inside door blocks (y flipped into page order) -----
  const doorBlock = (name?: string) => !!name && (byLegend.get(name) === 'door' || dxfBlockKind(name) === 'door')
  const flip = (q: DrawingPoint) => ({ x: q.x, y: -q.y })
  const shapes: PdfPlanShape[] = []
  for (const a of info.arcs ?? []) {
    if (!(on.has(a.layer) && dxfLayerRole(a.layer) === 'door') && !doorBlock(a.block)) continue
    const pts: DrawingPoint[] = []
    for (let k = 0; k < a.points.length; k += 2) pts.push(flip(local(a.points[k], a.points[k + 1])))
    if (!outsideLegend(flip(pts[0]))) continue
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y)
    shapes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), points: pts, curved: true, stroke: '#000', complexity: pts.length })
  }
  if (shapes.length) {
    for (const l of layers) {
      const role = dxfLayerRole(l)
      if (role !== 'door' && role !== 'wall') continue
      const s = u.segments?.[l] ?? []
      for (let k = 0; k < s.length; k += 4) {
        const a = flip(R({ x: s[k], y: s[k + 1] })), b = flip(R({ x: s[k + 2], y: s[k + 3] }))
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.3) continue
        shapes.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), endpoints: [a, b], stroke: '#000', complexity: 2 })
      }
    }
  }
  const doors = doorMarks(shapes, 1, uid).map((d) => ({ ...d, y: -d.y }))
  marks.push(...doors)
  // door blocks without a readable swing: the block's insertion point and size
  for (const i of doorInserts) if (!doors.some((d) => Math.hypot(d.x - i.x, d.y - i.y) < Math.max(1.2, i.size))) {
    const w = i.size > 0.5 && i.size < 2.6 ? i.size : 0.9, r = i.rot * Math.PI / 180
    put('door', { x: i.x + Math.cos(r) * w / 2, y: i.y + Math.sin(r) * w / 2 }, { width: w, angle: i.rot, leaves: w > 1.4 ? 2 : 1, swing: 1 })
  }

  // ----- house points: re-centre, add legend-named point blocks, attach printed loads and heights -----
  const rigPoints = (u.rigPoints ?? []).map((q) => ({ ...q, ...R(q) }))
  for (const i of inserts) if (byLegend.get(i.name) === 'rig-point' && outsideLegend(i) && !rigPoints.some((q) => Math.hypot(q.x - i.x, q.y - i.y) < 0.35))
    rigPoints.push({ id: uid(), label: `Point ${rigPoints.length + 1}`, x: i.x, y: i.y, layer: i.layer, source: 'symbol' })
  const notes = readSheetNotes(texts.filter((t) => outsideLegend(t)))
  pointNotes(rigPoints, notes, 2).forEach((n, k) => { rigPoints[k].maxKg ??= n.maxKg; rigPoints[k].heightM ??= n.heightM })

  // ----- raster: the picked layers for the review sheet, the walls alone for room tracing -----
  const ppm = Math.min(30, 4096 / Math.max(widthM, heightM))
  const W = Math.max(64, Math.round(widthM * ppm)), H = Math.max(64, Math.round(heightM * ppm))
  const draw = (only: (l: string) => boolean, lineM: number, colour = '#111') => {
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
    g.strokeStyle = colour; g.lineWidth = Math.max(1, lineM * ppm); g.lineCap = 'round'
    g.beginPath()
    for (const l of layers) {
      if (!only(l)) continue
      const s = u.segments?.[l] ?? []
      for (let k = 0; k < s.length; k += 4) {
        g.moveTo((s[k] - x0) * ppm, (y1 - s[k + 1]) * ppm)
        g.lineTo((s[k + 2] - x0) * ppm, (y1 - s[k + 3]) * ppm)
      }
    }
    g.stroke()
    return { c, g }
  }
  const { c: sheet } = draw(() => true, 0.03, '#2b3038')
  const image = sheet.toDataURL('image/jpeg', 0.9)
  const walls = layers.filter((l) => dxfLayerRole(l) === 'wall')
  // with wall layers, trace only those (doors are gaps the tracer bridges); otherwise everything but furniture
  const traceLayer = walls.length ? (l: string) => walls.includes(l) : (l: string) => { const r = dxfLayerRole(l); return r !== 'seat' && r !== 'table' }
  let outlines: ReturnType<typeof findOutlines> | undefined
  try {
    const { c: wallCanvas, g } = draw(traceLayer, 0.12)
    // close each door opening so the traced room follows the wall face, not into the gap
    g.lineWidth = Math.max(2, 0.3 * ppm); g.strokeStyle = '#111'; g.beginPath()
    for (const d of marks) if (d.kind === 'door' && d.width) {
      const r = (d.angle ?? 0) * Math.PI / 180, hx = Math.cos(r) * d.width * 0.55, hy = Math.sin(r) * d.width * 0.55
      const P = (x: number, y: number) => [(x + mid.x - x0) * ppm, (y1 - (y + mid.y)) * ppm] as const
      g.moveTo(...P(d.x - hx, d.y - hy)); g.lineTo(...P(d.x + hx, d.y + hy))
    }
    g.stroke()
    const mask = maskFromSource(wallCanvas, W, H)
    wallCanvas.width = wallCanvas.height = 0
    const furniture = marks.filter((m) => m.kind === 'chair' || m.kind === 'table')
    outlines = findOutlines(mask, { widthM, heightM }, furniture, texts, furniture)
  } catch { /* outlines are optional */ }
  sheet.width = sheet.height = 0

  // a closed outline on a stage layer beats a traced one
  let stage: DrawingOutline | undefined = outlines?.stage
  const stagePolys = (info.closed ?? []).filter((c) => on.has(c.layer) && dxfLayerRole(c.layer) === 'stage').map((c) => {
    const pts: DrawingPoint[] = []
    for (let k = 0; k < c.points.length; k += 2) pts.push(local(c.points[k], c.points[k + 1]))
    return { pts, layer: c.layer }
  }).filter((p) => Math.abs(polygonArea(p.pts)) > 4).sort((a, b) => Math.abs(polygonArea(b.pts)) - Math.abs(polygonArea(a.pts)))
  if (stagePolys.length) stage = { outline: stagePolys[0].pts, source: 'detected', label: `${stagePolys[0].layer} (layer)` }

  // ----- re-centre the line work -----
  const segments = Object.fromEntries(Object.entries(u.segments ?? {}).map(([l, s]) => [l, s.map((v, k) => v - (k % 2 === 0 ? mid.x : mid.y))]))
  const segments3D = u.segments3D && Object.fromEntries(Object.entries(u.segments3D).map(([l, s]) => [l, s.map((v, k) => k % 3 === 0 ? v - mid.x : k % 3 === 1 ? v - mid.y : v)]))
  const a = u.rotation * Math.PI / 180
  return {
    ...u,
    segments, segments3D, rigPoints,
    offset: { x: u.offset.x + mid.x * Math.cos(a) - mid.y * Math.sin(a), y: u.offset.y + mid.x * Math.sin(a) + mid.y * Math.cos(a) },
    image, widthM, heightM,
    venueDrawing: {
      source: 'dxf', marks, scaleConfirmed: true,
      room: outlines?.room, stage, secondary: outlines?.secondary?.length ? outlines.secondary : undefined,
      notes: notes.heights.length || notes.loads.length ? notes : undefined,
      legend
    }
  }
}
