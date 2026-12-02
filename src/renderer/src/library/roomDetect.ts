// Room and stage outlines read from a drawing sheet's raster (browser side).
import { detectRoom, distanceTo, dropSmallInk, surroundingSpaces, includePolygons, eraseDiscs, inkMask, mergeRegions, pointInPolygon, polygonArea, regionAround, sharedEdge, type InkMask, type OutlineResult } from '../engine/roomOutline'
import type { DrawingOutline, DrawingPoint } from '../engine/venueDrawing'

const MAX_W = 1400

/** Ink mask of a canvas or image, reduced to at most 1400 px wide. */
export function maskFromSource(src: CanvasImageSource, w: number, h: number): InkMask {
  const s = Math.min(1, MAX_W / w)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(src, 0, 0, c.width, c.height)
  const mask = inkMask(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
  c.width = c.height = 0
  return mask
}

export async function maskFromDataUrl(url: string): Promise<InkMask> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
  return maskFromSource(img, img.naturalWidth, img.naturalHeight)
}

interface Sheet { widthM: number; heightM: number }
const toLocal = (m: InkMask, s: Sheet) => (p: DrawingPoint) => ({ x: (p.x / m.w - 0.5) * s.widthM, y: (0.5 - p.y / m.h) * s.heightM })
const toMask = (m: InkMask, s: Sheet) => (p: DrawingPoint) => ({ x: (p.x / s.widthM + 0.5) * m.w, y: (0.5 - p.y / s.heightM) * m.h })
const pxPerM = (m: InkMask, s: Sheet) => m.w / s.widthM
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export const STAGE_LABEL = /^(?:main\s+|performance\s+|raised\s+)?stage(?:\s+(?:area|deck|platform|\d+|[A-C]))?$|^(?:B|thrust)[ -]stage$|^stage\s+\d+(?:\.\d+)?\s*m?\s*(?:x|×)/i

/**
 * Room walls and the stage, in sheet-local metres. Seats and lettering are cleared first so the
 * audience floor reads as one open area. The stage comes from a STAGE label, or else the largest
 * empty region that meets the room across a single line (the stage front); it is joined to the room.
 */
export function findOutlines(mask: InkMask, sheet: Sheet, audience: DrawingPoint[], labels: { text: string; x: number; y: number }[], furniture: DrawingPoint[] = audience, inside: DrawingPoint[][] = []) {
  const ppm = pxPerM(mask, sheet), L = toLocal(mask, sheet), M = toMask(mask, sheet)
  const clean = dropSmallInk(eraseDiscs(mask, furniture.map(M), 0.55 * ppm, 2.5 * ppm), 1.2 * ppm)
  const aud = audience.map(M)
  const seeds: DrawingPoint[] = []
  if (aud.length) {
    const xs = aud.map((p) => p.x), ys = aud.map((p) => p.y)
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 1.5 * ppm
    seeds.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, ...aud.filter((_, i) => i % Math.max(1, Math.floor(aud.length / 6)) === 0))
    // a grid over the seating: some seed lands in an aisle, which reaches the whole floor round the seat blocks
    for (let gy = 0; gy <= 6; gy++) for (let gx = 0; gx <= 6; gx++) seeds.push({ x: x0 + (x1 - x0) * gx / 6, y: y0 + (y1 - y0) * gy / 6 })
    for (const [fx, fy] of [[0.5, -1], [0.5, 2], [-1, 0.5], [2, 0.5], [0, -1], [1, -1], [0, 2], [1, 2]]) {
      const x = fx < 0 ? x0 - pad : fx > 1 ? x1 + pad : x0 + (x1 - x0) * fx
      const y = fy < 0 ? y0 - pad : fy > 1 ? y1 + pad : y0 + (y1 - y0) * fy
      seeds.push({ x, y })
    }
  }
  for (const fy of [0.3, 0.45, 0.6]) for (const fx of [0.3, 0.5, 0.7]) seeds.push({ x: mask.w * fx, y: mask.h * fy })
  const regions: OutlineResult[] = []
  const tol = Math.max(1, 0.3 * ppm)
  const roomR0 = detectRoom(clean, seeds.filter((p) => p.x > 1 && p.y > 1 && p.x < mask.w - 1 && p.y < mask.h - 1), aud,
    { closePx: clamp(0.9 * ppm, 2, 40), tolerancePx: tol, minAreaPx: 30 * ppm * ppm }, regions)
  const areaM = (r: OutlineResult) => Math.abs(polygonArea(r.outline)) / (ppm * ppm)
  if (!roomR0 || areaM(roomR0) < 20) return { room: undefined, stage: undefined, secondary: [] as DrawingOutline[] }
  let roomR: OutlineResult = roomR0
  // a floor split by an aisle runner or a seating block line: join neighbours that also hold the audience
  if (aud.length >= 20) for (let pass = 0; pass < 10; pass++) {
    const holds = (r: OutlineResult) => aud.filter((p) => pointInPolygon(p, r.outline)).length
    const inRoom = holds(roomR)
    const next = regions.filter((r) => r !== roomR && !pointInPolygon(r.seed, roomR.outline) && holds(r) >= Math.max(8, aud.length * 0.03) &&
      r.bbox.x1 - r.bbox.x0 < mask.w * 0.8 && r.bbox.y1 - r.bbox.y0 < mask.h * 0.8 && sharedEdge(r, roomR, mask.w, mask.h, Math.max(2, 1.2 * ppm)) > 3 * ppm)
      .sort((a, b) => holds(b) - holds(a))[0]
    if (!next || inRoom >= aud.length * 0.97) break
    const merged = mergeRegions(roomR, next, mask.w, mask.h, Math.max(2, 1.2 * ppm), tol)
    if (!merged) break
    regions.push(merged)
    roomR = merged
  }
  let stageR: OutlineResult | null = null, label: string | undefined, source: DrawingOutline['source'] = 'detected'
  for (const t of labels) {
    if (!STAGE_LABEL.test(t.text.trim()) || !pointInPolygon(M(t), roomR.outline) && !pointInPolygon(M(t), regions.find((r) => r !== roomR && pointInPolygon(M(t), r.outline))?.outline ?? [])) continue
    stageR = regionAround(clean, M(t), { closePx: clamp(0.15 * ppm, 1, 12), maxFrac: 0.6, tolerancePx: Math.max(1, 0.08 * ppm) })
    if (stageR) { label = t.text.trim(); source = 'label'; break }
  }
  if (!stageR) {
    // the largest empty neighbour across a single thin line
    const gap = Math.max(2, 0.3 * ppm)
    const audC = aud.length ? { x: aud.reduce((t, p) => t + p.x, 0) / aud.length, y: aud.reduce((t, p) => t + p.y, 0) / aud.length } : undefined
    const near = regions.filter((r) => r !== roomR && r.areaPx < roomR.areaPx * 0.45 && r.areaPx > roomR.areaPx * 0.03 &&
      aud.filter((p) => pointInPolygon(p, r.outline)).length <= Math.max(3, aud.length * 0.03) && !pointInPolygon(roomR.seed, r.outline) &&
      // a stage sits on one side of the audience; a band wrapping round the seating (a U-shaped floor edge) is not one
      !(audC && audC.x > r.bbox.x0 && audC.x < r.bbox.x1 && audC.y > r.bbox.y0 && audC.y < r.bbox.y1) &&
      r.areaPx / Math.max(1, (r.bbox.x1 - r.bbox.x0) * (r.bbox.y1 - r.bbox.y0)) > 0.4)
      .map((r) => ({ r, edge: sharedEdge(r, roomR, mask.w, mask.h, gap) })).filter((x) => x.edge > 3 * ppm)
      .sort((a, b) => b.r.areaPx - a.r.areaPx)
    stageR = near[0]?.r ?? null
  }
  if (!stageR) stageR = deckStage(mask, ppm, roomR, aud)
  let walls = roomR
  if (stageR) {
    const merged = sharedEdge(stageR, roomR, mask.w, mask.h, Math.max(2, 0.3 * ppm)) > 2 * ppm ? mergeRegions(roomR, stageR, mask.w, mask.h, Math.max(2, 0.3 * ppm), tol) : null
    if (merged) walls = merged
  }
  // operator positions (AV control) belong inside the room, even when drawn against the back wall
  walls = includePolygons(walls, inside.map((poly) => poly.map(M)), mask.w, mask.h, tol)
  walls = squareRoom(mask, walls, ppm)
  const secondary = secondarySpaces(clean, ppm, walls, stageR, regions, labels.map((t) => ({ ...t, ...M(t) })), tol).map((r) => ({ ...r, outline: r.outline.map(L) }))
  return {
    room: { outline: walls.outline.map(L), source: 'detected' } as DrawingOutline,
    stage: stageR ? { outline: stageR.outline.map(L), source, label } as DrawingOutline : undefined,
    secondary
  }
}

const SPACE_LABEL = /\b(corridor|foyer|lobby|vestibule|concourse|passage|walkway|hallway|entry|entrance|reception|ante[- ]?room|gallery|cloak(?:room)?|green\s*room|kitchen|store(?:room)?|office|toilets?|wc|amenities|dressing(?:\s*room)?|bar|lounge|function\s*room|meeting\s*room)\b/i
const SECONDARY_NAME = (label?: string) => label ? label.replace(/\s+/g, ' ').trim().replace(/^\w/, (c) => c.toUpperCase()) : 'Corridor'

/** Corridors, foyers and other spaces inside the building envelope around the main room. */
function secondarySpaces(mask: InkMask, ppm: number, room: OutlineResult, stage: OutlineResult | null, _found: OutlineResult[], labels: { text: string; x: number; y: number }[], tol: number): DrawingOutline[] {
  const taken = [room.fill, stage?.fill].filter((f): f is Uint8Array => !!f)
  const spaces = surroundingSpaces(mask, taken, room.bbox, { outsidePx: clamp(1.1 * ppm, 2, 40), insidePx: clamp(0.3 * ppm, 1, 12),
    marginPx: 18 * ppm, minAreaPx: 5 * ppm * ppm, tolerancePx: tol })
  // thin slivers along a wall (double wall lines, dimension strips) are not spaces: need some width
  const perimeter = (r: OutlineResult) => r.outline.reduce((s, q, i) => s + Math.hypot(r.outline[(i + 1) % r.outline.length].x - q.x, r.outline[(i + 1) % r.outline.length].y - q.y), 0)
  const frame = frameInk(mask)
  const nearFrame = (r: OutlineResult) => {
    if (!frame || !r.fill) return false
    let n = 0
    for (let i = 0; i < r.fill.length; i++) if (r.fill[i] && frame.dist[i] <= 0.6 * ppm) n++
    return n / (0.6 * ppm) > 2 * ppm
  }
  const cands = spaces.filter((r) => 2 * r.areaPx / perimeter(r) > 1.0 * ppm && !nearFrame(r))
  // keep spaces joined to the room through a chain of shared walls (title-block cells and legends are not)
  const { w, h } = mask, gap = Math.max(2, 1.6 * ppm)
  const kept: OutlineResult[] = []
  let frontier: OutlineResult[] = [room, ...(stage ? [stage] : [])]
  for (let step = 0; step < 4 && frontier.length; step++) {
    const dists = frontier.map((f) => distanceTo(f.fill!, w, h))
    const shares = (c: OutlineResult, d: Float32Array, f: OutlineResult) => {
      let n = 0
      for (let i = 0; i < c.fill!.length; i++) if (c.fill![i] && !f.fill![i] && d[i] <= gap) n++
      return n / gap > 1.5 * ppm
    }
    const next = cands.filter((c) => !kept.includes(c) && frontier.some((f, k) => shares(c, dists[k], f)))
    kept.push(...next)
    frontier = next
  }
  return kept.sort((a, b) => b.areaPx - a.areaPx).slice(0, 24).map((r) => {
    const label = labels.find((t) => SPACE_LABEL.test(t.text) && pointInPolygon(t, r.outline))?.text
    return { outline: r.outline, source: 'detected' as const, label: SECONDARY_NAME(label) }
  })
}

/** Furniture to clear before tracing a room: a point per chair, a filled disc for each table with its chairs. */
export interface ClearPoint { x: number; y: number; r?: number }

/**
 * The enclosed outline around a clicked point: a stage (tight, small gaps only) or the whole room (bridges doors).
 * For a room, chairs and tables are cleared first, or the door bridge also closes the gaps between chairs and
 * traps a pocket of floor between two tables.
 */
export function outlineAt(mask: InkMask, sheet: Sheet, at: DrawingPoint, kind: 'room' | 'stage', furniture: ClearPoint[] = []): DrawingOutline | undefined {
  if (kind === 'stage') return stageAt(mask, sheet, at)
  const ppm = pxPerM(mask, sheet), M = toMask(mask, sheet)
  const cleared = (rings: boolean) => {
    const pts: DrawingPoint[] = []
    for (const f of furniture) {
      pts.push(M(f))
      for (let r = 0.5; rings && f.r && r <= f.r; r += 0.5) for (let k = 0, n = Math.ceil(2 * Math.PI * r / 0.5); k < n; k++)
        pts.push(M({ x: f.x + Math.cos(2 * Math.PI * k / n) * r, y: f.y + Math.sin(2 * Math.PI * k / n) * r }))
    }
    return dropSmallInk(eraseDiscs(mask, pts, 0.55 * ppm, 2.5 * ppm), 1.2 * ppm)
  }
  const opts = { closePx: clamp(0.9 * ppm, 2, 40), tolerancePx: Math.max(1, 0.3 * ppm) }
  // clear whole table settings first; if that also erased a wall (a misread table against it) and the floor
  // leaks out, clear just the seats, then try the sheet as drawn. A pocket a few metres across is not the room.
  const tries: (() => InkMask)[] = furniture.length ? [() => cleared(true), () => cleared(false), () => mask] : [() => mask]
  let best: OutlineResult | null = null
  for (const t of tries) {
    const r = detectRoom(t(), [M(at)], [], opts)
    if (r && (!best || r.areaPx > best.areaPx)) best = r
    if (best && best.areaPx / (ppm * ppm) >= 20) break
  }
  if (best) best = squareRoom(mask, best, ppm)
  return best ? { outline: best.outline.map(toLocal(mask, sheet)), source: 'clicked' } : undefined
}

/**
 * Most rooms are rectangles, but the traced floor is ragged: it dips into door swings, steps round a stage and
 * creeps through gaps. Where a long wall line runs along each side of the trace, use the rectangle inside them.
 */
export function squareRoom(mask: InkMask, r: OutlineResult, ppm: number): OutlineResult {
  const { w, h, data } = mask
  if (!r.fill) return r
  const fillAt = r.fill
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!data[y * w + x]
  const { x0, y0, x1, y1 } = r.bbox
  const median = (v: number[]) => { const s = v.slice().sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : NaN }
  // where most of each side of the trace runs: door swings and gaps are a minority of its length
  const rows: number[][] = [[], []], cols: number[][] = [[], []]
  const ty = Math.round((y1 - y0) * 0.08), tx = Math.round((x1 - x0) * 0.08)
  for (let y = Math.round(y0) + ty; y <= Math.round(y1) - ty; y++) {
    let a = -1, b = -1
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(w - 1, Math.ceil(x1)); x++) if (fillAt[y * w + x]) { if (a < 0) a = x; b = x }
    if (a >= 0) { rows[0].push(a); rows[1].push(b) }
  }
  for (let x = Math.round(x0) + tx; x <= Math.round(x1) - tx; x++) {
    let a = -1, b = -1
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) if (fillAt[y * w + x]) { if (a < 0) a = y; b = y }
    if (a >= 0) { cols[0].push(a); cols[1].push(b) }
  }
  // the share of rows (or columns) whose edge sits near the median: a rectangle has nearly all of them there
  const near = (v: number[], m: number) => v.filter((q) => Math.abs(q - m) <= 0.5 * ppm).length / Math.max(1, v.length)
  const ml = median(rows[0]), mr = median(rows[1]), mt = median(cols[0]), mb = median(cols[1])
  if (![ml, mr, mt, mb].every(Number.isFinite) || mr - ml < 3 * ppm || mb - mt < 3 * ppm) return r
  // a side is the outermost wall line that a fair share of the trace's edge reaches (a stage or a door swing
  // pulls part of the edge in or out); the sheet border and title block are not walls
  const frame = frameInk(mask)
  const along = (pos: number, vertical: boolean, a: number, b: number) => {
    let n = 0, t = 0
    for (let q = Math.round(a); q <= Math.round(b); q++, t++) for (let d = -1; d <= 1; d++) if (vertical ? ink(pos + d, q) : ink(q, pos + d)) { n++; break }
    return t ? n / t : 0
  }
  const onFrame = (pos: number, vertical: boolean, a: number, b: number) => {
    if (!frame) return false
    const m = Math.round((a + b) / 2)
    const k = Math.max(2, Math.round(0.3 * ppm))
    for (let d = -k; d <= k; d++) { const i = vertical ? m * w + pos + d : (pos + d) * w + m; if (i >= 0 && i < w * h && frame.dist[i] === 0) return true }
    return false
  }
  const side = (edges: number[], m: number, out: 1 | -1, vertical: boolean, a: number, b: number) => {
    const far = out > 0 ? Math.max(...edges) : Math.min(...edges)
    for (let pos = Math.round(far + out * Math.max(2, 0.6 * ppm)); (pos - m) * out >= -0.2 * ppm; pos -= out) {
      // a wall drawn unbroken along the whole side counts even where a stage or a desk hides most of it from the floor
      const sup = near(edges, pos), run = sup >= 0.04 ? along(pos, vertical, a, b) : 0
      if (!(run >= 0.7 || (run >= 0.5 && sup >= 0.2)) || onFrame(pos, vertical, a, b)) continue
      return pos - out
    }
    return near(edges, m) >= 0.5 ? Math.round(m) : undefined
  }
  const l = side(rows[0], ml, -1, true, mt, mb), rr = side(rows[1], mr, 1, true, mt, mb), t = side(cols[0], mt, -1, false, ml, mr), b = side(cols[1], mb, 1, false, ml, mr)
  if (l === undefined || rr === undefined || t === undefined || b === undefined) return r
  const rect = (rr - l) * (b - t)
  let inside = 0
  for (let y = Math.max(0, t); y <= Math.min(h - 1, b); y++) for (let x = Math.max(0, l); x <= Math.min(w - 1, rr); x++) inside += fillAt[y * w + x]
  // the trace must sit inside the rectangle and fill most of it, or the room is not a rectangle
  if (inside < 0.85 * r.areaPx || inside < 0.7 * rect) return r
  const fill = new Uint8Array(w * h)
  for (let y = Math.max(0, t); y <= Math.min(h - 1, b); y++) fill.fill(1, y * w + Math.max(0, l), y * w + Math.min(w - 1, rr) + 1)
  return { ...r, outline: [{ x: l, y: t }, { x: rr, y: t }, { x: rr, y: b }, { x: l, y: b }], areaPx: rect, fill, bbox: { x0: l, y0: t, x1: rr, y1: b } }
}

function stageAt(mask: InkMask, sheet: Sheet, at: DrawingPoint): DrawingOutline | undefined {
  const ppm = pxPerM(mask, sheet)
  const dist = distanceTo(mask.data, mask.w, mask.h)
  // the click may land on a symbol drawn inside a panel (an operator, a lectern): try the point, then a ring round it
  const c = toMask(mask, sheet)(at)
  const probes = [c]
  for (const rm of [0.3, 0.6]) for (let i = 0; i < 8; i++) probes.push({ x: c.x + Math.cos(i * Math.PI / 4) * rm * ppm, y: c.y + Math.sin(i * Math.PI / 4) * rm * ppm })
  // a panel that is open on one side never closes: start from a neighbouring panel and keep the block if it covers the click
  const near: DrawingPoint[] = []
  for (const dm of [1.2, 2.2]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) near.push({ x: c.x + dx * dm * ppm, y: c.y + dy * dm * ppm })
  for (const k of [0.15, 0.4]) {
    const opts = { closePx: clamp(k * ppm, 1, 12), maxFrac: 0.6, tolerancePx: Math.max(1, 0.08 * ppm) }
    for (const p of [...probes, ...near]) {
      const inside = (o: DrawingPoint[]) => p === c || pointInPolygon(c, o)
      const r = regionAround(mask, p, opts, dist)
      const area = r && Math.abs(polygonArea(r.outline)) / (ppm * ppm)
      if (!r || area! < 1 || area! >= 2500) continue
      const grown = deckGrid(mask, r, ppm, opts, dist)
      if ((Math.abs(polygonArea(grown.outline)) / (ppm * ppm) >= 2 || area! >= 2) && inside(grown.outline)) return { outline: grown.outline.map(toLocal(mask, sheet)), source: 'clicked' }
    }
  }
  return undefined
}

/**
 * A stage with no label drawn as a block of deck panels inside the room's bounds: probe the floor the room trace
 * left out and keep the largest block of panels that squares off, holds no audience and meets the room.
 */
function deckStage(mask: InkMask, ppm: number, room: OutlineResult, aud: DrawingPoint[]): OutlineResult | null {
  if (!room.fill) return null
  const { w, h } = mask, dist = distanceTo(mask.data, w, h)
  // panels are a few square metres: cap each fill small so probes that land in open floor stop early
  const opts = { closePx: clamp(0.15 * ppm, 1, 12), maxFrac: clamp(4 * ppm / Math.min(w, h), 0.02, 0.6), tolerancePx: Math.max(1, 0.08 * ppm) }
  const pad = 8 * ppm, step = Math.max(2, 0.8 * ppm)
  const x0 = Math.max(1, room.bbox.x0 - pad), y0 = Math.max(1, room.bbox.y0 - pad), x1 = Math.min(w - 2, room.bbox.x1 + pad), y1 = Math.min(h - 2, room.bbox.y1 + pad)
  const tried: Uint8Array[] = []
  let best: OutlineResult | null = null
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    const i = Math.round(y) * w + Math.round(x)
    if (room.fill[i] || mask.data[i] || tried.some((f) => f[i])) continue
    const cell = regionAround(mask, { x, y }, opts, dist)
    if (!cell?.fill) continue
    tried.push(cell.fill)
    const deck = deckGrid(mask, cell, ppm, opts, dist)
    if (deck.fill) tried.push(deck.fill)
    const area = Math.abs(polygonArea(deck.outline)) / (ppm * ppm)
    if (deck.outline.length !== 4 || area < 4 || area > 300 || (best && deck.areaPx <= best.areaPx)) continue
    if (aud.filter((p) => pointInPolygon(p, deck.outline)).length > 3) continue
    if (sharedEdge(deck, room, w, h, Math.max(2, 0.6 * ppm)) < 2 * ppm) continue
    best = deck
  }
  if (!best) return null
  // the squared outline is the stage; fill it to match
  const fill = new Uint8Array(w * h), b = best.bbox
  for (let y = Math.max(0, Math.round(b.y0)); y <= Math.min(h - 1, Math.round(b.y1)); y++) fill.fill(1, y * w + Math.max(0, Math.round(b.x0)), y * w + Math.min(w - 1, Math.round(b.x1)) + 1)
  return { ...best, fill }
}

/**
 * A stage drawn as deck panels (2 x 1 m, 8 x 4 ft) is a grid of small closed cells. Starting from the clicked
 * cell, join each neighbour across a single line that is about the same size, until the block is complete.
 */
function deckGrid(mask: InkMask, first: OutlineResult, ppm: number, opts: { closePx: number; maxFrac: number; tolerancePx: number }, dist: Float32Array): OutlineResult {
  const { w, h } = mask
  const size = (r: OutlineResult) => [r.bbox.x1 - r.bbox.x0, r.bbox.y1 - r.bbox.y0]
  const [cw, ch] = size(first)
  // only panel-sized cells (about 0.6 to 3.2 m on a side) are grown; anything bigger is already the stage
  if (Math.max(cw, ch) / ppm > 3.2 || Math.min(cw, ch) / ppm < 0.6) return first
  const similar = (r: OutlineResult) => {
    const [a, b] = size(r)
    const fits = (x: number, y: number) => Math.abs(x / cw - 1) < 0.3 && Math.abs(y / ch - 1) < 0.3
    return (fits(a, b) || fits(b, a)) && r.areaPx / Math.max(1, a * b) > 0.5
  }
  const gap = Math.max(2, 0.25 * ppm)
  let union = first
  const queue = [first]
  const seen: OutlineResult[] = [first]
  for (let n = 0; queue.length && n < 80; n++) {
    const c = queue.shift()!
    const [a, b] = size(c), cx = (c.bbox.x0 + c.bbox.x1) / 2, cy = (c.bbox.y0 + c.bbox.y1) / 2
    for (const [dx, dy] of [[a, 0], [-a, 0], [0, b], [0, -b]]) {
      const p = { x: cx + dx, y: cy + dy }
      const i = Math.round(p.y) * w + Math.round(p.x)
      if (p.x < 1 || p.y < 1 || p.x >= w - 1 || p.y >= h - 1 || union.fill?.[i] || seen.some((s) => s.fill?.[i])) continue
      const r = regionAround(mask, p, opts, dist)
      if (!r || !similar(r) || seen.some((s) => s.fill?.[Math.round(r.seed.y) * w + Math.round(r.seed.x)])) continue
      if (sharedEdge(r, union, w, h, gap) < 0.5 * Math.min(cw, ch)) continue
      const merged = mergeRegions(union, r, w, h, gap, opts.tolerancePx)
      if (!merged) continue
      seen.push(r); queue.push(r); union = merged
    }
  }
  // a block of panels that nearly fills its bounding box is a rectangular stage (a panel with a symbol or
  // lettering drawn over it may not trace on its own): square it off
  const { x0, y0, x1, y1 } = union.bbox
  // count the panel slots the block spans: a panel left open on one side (steps, a symbol over its edge)
  // does not trace, so a block holding most of its slots is still the whole deck
  const slots = Math.max(1, Math.round((x1 - x0) / cw)) * Math.max(1, Math.round((y1 - y0) / ch))
  const slotsAlt = Math.max(1, Math.round((x1 - x0) / ch)) * Math.max(1, Math.round((y1 - y0) / cw))
  if (seen.length >= 2 && (union.areaPx / Math.max(1, (x1 - x0) * (y1 - y0)) > 0.78 || seen.length >= 0.6 * Math.min(slots, slotsAlt)))
    return { ...union, outline: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }
  return union
}

/** The sheet border: the ink line met first from the left at mid-height, when it spans most of the page. */
export function frameInk(mask: InkMask): { dist: Float32Array } | null {
  const { w, h, data } = mask
  const y = Math.floor(h / 2)
  let s = -1
  for (let x = 0; x < w * 0.2; x++) if (data[y * w + x]) { s = y * w + x; break }
  if (s < 0) return null
  const comp = new Uint8Array(w * h), queue = new Int32Array(w * h)
  let tail = 0, x0 = w, x1 = 0, y0 = h, y1 = 0
  comp[s] = 1; queue[tail++] = s
  for (let head = 0; head < tail; head++) {
    const i = queue[head], cx = i % w, cy = (i - cx) / w
    if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (data[j] && !comp[j]) { comp[j] = 1; queue[tail++] = j }
    }
  }
  if (x1 - x0 < w * 0.7 || y1 - y0 < h * 0.6) return null
  return { dist: distanceTo(comp, w, h) }
}
