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
  const clean = dropSmallInk(eraseDiscs(mask, furniture.map(M), 0.55 * ppm), 1.2 * ppm)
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
  let walls = roomR
  if (stageR) {
    const merged = sharedEdge(stageR, roomR, mask.w, mask.h, Math.max(2, 0.3 * ppm)) > 2 * ppm ? mergeRegions(roomR, stageR, mask.w, mask.h, Math.max(2, 0.3 * ppm), tol) : null
    if (merged) walls = merged
  }
  // operator positions (AV control) belong inside the room, even when drawn against the back wall
  walls = includePolygons(walls, inside.map((poly) => poly.map(M)), mask.w, mask.h, tol)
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

/** The enclosed outline around a clicked point: a stage (tight, small gaps only) or the whole room (bridges doors). */
export function outlineAt(mask: InkMask, sheet: Sheet, at: DrawingPoint, kind: 'room' | 'stage'): DrawingOutline | undefined {
  if (kind === 'stage') return stageAt(mask, sheet, at)
  const ppm = pxPerM(mask, sheet)
  const r = detectRoom(mask, [toMask(mask, sheet)(at)], [], { closePx: clamp(0.9 * ppm, 2, 40) })
  return r ? { outline: r.outline.map(toLocal(mask, sheet)), source: 'clicked' } : undefined
}

function stageAt(mask: InkMask, sheet: Sheet, at: DrawingPoint): DrawingOutline | undefined {
  const ppm = pxPerM(mask, sheet)
  for (const k of [0.15, 0.4]) {
    const r = regionAround(mask, toMask(mask, sheet)(at), { closePx: clamp(k * ppm, 1, 12), maxFrac: 0.6, tolerancePx: Math.max(1, 0.08 * ppm) })
    const area = r && Math.abs(polygonArea(r.outline)) / (ppm * ppm)
    if (r && area! >= 2 && area! < 2500) return { outline: r.outline.map(toLocal(mask, sheet)), source: 'clicked' }
  }
  return undefined
}

/** The sheet border: the ink line met first from the left at mid-height, when it spans most of the page. */
function frameInk(mask: InkMask): { dist: Float32Array } | null {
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
