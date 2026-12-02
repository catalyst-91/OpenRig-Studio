// Room and stage outlines from a raster of a venue drawing.
// Works on a binary ink mask (1 = drawn line). Door openings are bridged by closing the
// free space with a radius, the enclosed region around a seed is flood-filled (holes such as
// seat blocks are filled in), grown back by the same radius, traced and simplified.
import type { DrawingPoint } from './venueDrawing'

export interface InkMask { w: number; h: number; data: Uint8Array }
export interface OutlineResult {
  outline: DrawingPoint[] // mask pixels, closed polygon (no repeated first point)
  areaPx: number
  /** flooded free space before holes were filled (to skip seeds that land in the same region) */
  core?: Uint8Array
  /** the filled region bitmap */
  fill?: Uint8Array
  seed: DrawingPoint
  bbox: { x0: number; y0: number; x1: number; y1: number }
}

/** Dark, non-watermark pixels of an RGBA image as ink. */
export function inkMask(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, threshold = 180): InkMask {
  const data = new Uint8Array(w * h)
  for (let i = 0, j = 0; j < data.length; i += 4, j++) {
    const a = rgba[i + 3] / 255
    const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a)
    // strongly coloured fills (seating zones, carpet runners) are floor, not walls
    const sat = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2])
    data[j] = lum < threshold && !(sat > 110 && lum > 60) ? 1 : 0
  }
  return { w, h, data }
}

/** Approximate Euclidean distance (px) from every pixel to the nearest set pixel of `src` (two-pass chamfer). */
export function distanceTo(src: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9, D = Math.SQRT2
  const d = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = src[i] ? 0 : INF
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    let v = d[i]
    if (v === 0) continue
    if (x > 0) v = Math.min(v, d[i - 1] + 1)
    if (y > 0) {
      v = Math.min(v, d[i - w] + 1)
      if (x > 0) v = Math.min(v, d[i - w - 1] + D)
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + D)
    }
    d[i] = v
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x
    let v = d[i]
    if (v === 0) continue
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1)
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 1)
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + D)
      if (x > 0) v = Math.min(v, d[i + w - 1] + D)
    }
    d[i] = v
  }
  return d
}

/** Flood the free space (pixels further than `closePx` from ink) from `seed`; returns null when it leaks off the page. */
function flood(free: (i: number) => boolean, w: number, h: number, seed: number, maxFrac: number) {
  const region = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let head = 0, tail = 0, area = 0
  let x0 = w, y0 = h, x1 = 0, y1 = 0
  region[seed] = 1; queue[tail++] = seed
  while (head < tail) {
    const i = queue[head++]
    area++
    const x = i % w, y = (i - x) / w
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return null
    // already too big: stop early
    if (x1 - x0 > w * maxFrac || y1 - y0 > h * maxFrac) return null
    const n = [i - 1, i + 1, i - w, i + w]
    for (const j of n) if (!region[j] && free(j)) { region[j] = 1; queue[tail++] = j }
  }
  if (x1 - x0 > w * maxFrac || y1 - y0 > h * maxFrac || area > w * h * maxFrac * 0.8) return null
  return { region, area, bbox: { x0, y0, x1, y1 } }
}

/** Fill every hole in a region (pixels not reachable from the page edge). */
function fillHoles(region: Uint8Array, w: number, h: number) {
  const outside = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let tail = 0
  const push = (i: number) => { if (!region[i] && !outside[i]) { outside[i] = 1; queue[tail++] = i } }
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w
    if (x > 0) push(i - 1)
    if (x < w - 1) push(i + 1)
    if (i >= w) push(i - w)
    if (i < w * (h - 1)) push(i + w)
  }
  for (let i = 0; i < region.length; i++) region[i] = outside[i] ? 0 : 1
}

/** Outer boundary of a single filled region (Moore-neighbour tracing), in pixel corners. */
export function traceBoundary(region: Uint8Array, w: number, h: number): DrawingPoint[] {
  let start = -1
  for (let i = 0; i < region.length; i++) if (region[i]) { start = i; break }
  if (start < 0) return []
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && region[y * w + x] === 1
  // clockwise neighbours starting west
  const dx = [-1, -1, 0, 1, 1, 1, 0, -1], dy = [0, -1, -1, -1, 0, 1, 1, 1]
  const sx = start % w, sy = (start - sx) / w
  const out: DrawingPoint[] = [{ x: sx, y: sy }]
  let cx = sx, cy = sy, dir = 0 // came from the west (start is top-left most)
  for (let guard = 0; guard < w * h * 2; guard++) {
    let found = false
    for (let k = 0; k < 8; k++) {
      const d = (dir + k) % 8
      const nx = cx + dx[d], ny = cy + dy[d]
      if (at(nx, ny)) {
        cx = nx; cy = ny
        dir = (d + 6) % 8 // back-track: start the next search two steps anticlockwise
        found = true
        break
      }
    }
    if (!found) break
    if (cx === sx && cy === sy) break
    out.push({ x: cx, y: cy })
  }
  return out
}

/** Douglas–Peucker for a closed polygon. */
export function simplifyClosed(points: DrawingPoint[], tolerance: number): DrawingPoint[] {
  if (points.length < 4) return points
  // split at the two most distant vertices
  let a = 0, b = 0, best = -1
  for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 64))) {
    for (let j = 0; j < points.length; j++) {
      const d = (points[i].x - points[j].x) ** 2 + (points[i].y - points[j].y) ** 2
      if (d > best) { best = d; a = i; b = j }
    }
  }
  if (a > b) [a, b] = [b, a]
  const first = points.slice(a, b + 1), second = [...points.slice(b), ...points.slice(0, a + 1)]
  const dp = (pts: DrawingPoint[]): DrawingPoint[] => {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
    const stack: [number, number][] = [[0, pts.length - 1]]
    while (stack.length) {
      const [i, j] = stack.pop()!
      const p = pts[i], q = pts[j]
      const L = Math.hypot(q.x - p.x, q.y - p.y) || 1e-9
      let far = -1, idx = -1
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((q.y - p.y) * pts[k].x - (q.x - p.x) * pts[k].y + q.x * p.y - q.y * p.x) / L
        if (d > far) { far = d; idx = k }
      }
      if (far > tolerance) { keep[idx] = 1; stack.push([i, idx], [idx, j]) }
    }
    return pts.filter((_, k) => keep[k])
  }
  const s1 = dp(first), s2 = dp(second)
  return [...s1.slice(0, -1), ...s2.slice(0, -1)]
}

export const polygonArea = (pts: DrawingPoint[]) => {
  let s = 0
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y }
  return s / 2
}
export function pointInPolygon(p: DrawingPoint, poly: DrawingPoint[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export interface RegionOptions {
  /** gaps up to about twice this radius (door openings) are bridged */
  closePx: number
  /** reject regions whose bounding box is wider or taller than this fraction of the page (the sheet border) */
  maxFrac?: number
  /** simplification tolerance in px */
  tolerancePx?: number
  /** smallest area a room may have, px² */
  minAreaPx?: number
}

/** The enclosed region around one seed, or null when the seed is in ink or the region leaks off the page. */
export function regionAround(mask: InkMask, seed: DrawingPoint, opts: RegionOptions, dist = distanceTo(mask.data, mask.w, mask.h)): OutlineResult | null {
  const { w, h } = mask
  const r = Math.max(0.5, opts.closePx)
  const free = (i: number) => dist[i] > r
  // nearest free pixel to the seed (a seed can land on a line or inside a seat block)
  let s = -1
  const sx = Math.round(seed.x), sy = Math.round(seed.y)
  const reach = Math.ceil(r * 4 + 6)
  for (let rad = 0; rad <= reach && s < 0; rad++) {
    for (let oy = -rad; oy <= rad && s < 0; oy++) for (let ox = -rad; ox <= rad; ox++) {
      if (Math.max(Math.abs(ox), Math.abs(oy)) !== rad) continue
      const x = sx + ox, y = sy + oy
      if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1) continue
      if (free(y * w + x)) { s = y * w + x; break }
    }
  }
  if (s < 0) return null
  const filled = flood(free, w, h, s, opts.maxFrac ?? 0.9)
  if (!filled) return null
  const { region } = filled
  const core = region.slice()
  fillHoles(region, w, h)
  // grow back to the wall face
  const grown = distanceTo(region, w, h)
  for (let i = 0; i < region.length; i++) region[i] = grown[i] <= r + 0.5 ? 1 : 0
  fillHoles(region, w, h)
  let area = 0
  for (let i = 0; i < region.length; i++) area += region[i]
  const boundary = traceBoundary(region, w, h)
  if (boundary.length < 8) return null
  let tol = opts.tolerancePx ?? Math.max(1, r * 0.35)
  let outline = simplifyClosed(boundary, tol)
  while (outline.length > 160) { tol *= 1.5; outline = simplifyClosed(boundary, tol) }
  if (outline.length < 3) return null
  let x0 = w, y0 = h, x1 = 0, y1 = 0
  for (const p of outline) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  return { outline, areaPx: area, core, fill: region, seed: { x: s % w, y: Math.floor(s / w) }, bbox: { x0, y0, x1, y1 } }
}

/**
 * Find the room: try each seed and keep enclosed regions. With audience points (chairs, tables,
 * control positions) the smallest region holding the most of them wins, which rejects both the
 * space outside the building (it holds the room as a hole) and pockets between seat blocks.
 * Without them, the largest region that does not wrap another sizeable region wins.
 */
export function detectRoom(mask: InkMask, seeds: DrawingPoint[], audience: DrawingPoint[], opts: RegionOptions, found: OutlineResult[] = []): OutlineResult | null {
  const dist = distanceTo(mask.data, mask.w, mask.h)
  for (const seed of seeds) {
    const i = Math.round(seed.y) * mask.w + Math.round(seed.x)
    if (found.some((t) => t.core?.[i])) continue
    // widen the door bridge if the first try leaks through an opening
    let r: OutlineResult | null = null
    for (const k of [1, 1.6, 2.4]) {
      r = regionAround(mask, seed, { ...opts, closePx: opts.closePx * k }, dist)
      if (r) break
    }
    if (r) found.push(r)
  }
  if (!found.length) return null
  // the margin between the building and the sheet frame spans nearly the whole page: never the room
  // (it only wraps the room as a hole). A room that fills most of the sheet still counts when its open floor
  // itself holds the audience: the margin's flooded space never reaches the seats.
  const coreHolds = (r: OutlineResult) => audience.filter((p) => { const x = Math.round(p.x), y = Math.round(p.y); return x >= 0 && y >= 0 && x < mask.w && y < mask.h && !!r.core?.[y * mask.w + x] }).length
  const framed = found.filter((r) => (r.bbox.x1 - r.bbox.x0 < mask.w * 0.8 && r.bbox.y1 - r.bbox.y0 < mask.h * 0.8) ||
    (audience.length >= 10 && r.bbox.x1 - r.bbox.x0 < mask.w * 0.97 && r.bbox.y1 - r.bbox.y0 < mask.h * 0.97 && coreHolds(r) >= audience.length * 0.5))
  const roomSized = framed.filter((r) => !opts.minAreaPx || r.areaPx >= opts.minAreaPx)
  const cands = roomSized.length ? roomSized : framed.length ? framed : found
  const holding = (r: OutlineResult) => audience.filter((p) => pointInPolygon(p, r.outline)).length
  if (audience.length) {
    const most = Math.max(...cands.map(holding))
    if (most > 0) return cands.filter((r) => holding(r) >= most * 0.9).sort((a, b) => a.areaPx - b.areaPx)[0]
  }
  const wraps = (a: OutlineResult) => cands.some((b) => b !== a && b.areaPx > a.areaPx * 0.2 && b.areaPx < a.areaPx * 0.95 && pointInPolygon(b.seed, a.outline))
  const pool = cands.filter((r) => !wraps(r))
  return (pool.length ? pool : cands).sort((a, b) => b.areaPx - a.areaPx)[0]
}

/** A copy of the mask with discs cleared (furniture symbols, so seating reads as open floor). */
export function eraseDiscs(mask: InkMask, centres: DrawingPoint[], radiusPx: number, keepRunPx = 0): InkMask {
  const data = mask.data.slice(), { w, h } = mask, r = Math.max(1, radiusPx), r2 = r * r
  // a wall is a long straight line: keep any pixel on a level or upright run of ink at least keepRunPx long
  const keep = keepRunPx > 0 ? longRuns(mask, keepRunPx) : null
  for (const c of centres) {
    const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(w - 1, Math.ceil(c.x + r))
    const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(h - 1, Math.ceil(c.y + r))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((x - c.x) ** 2 + (y - c.y) ** 2 <= r2 && !keep?.[y * w + x]) data[y * w + x] = 0
  }
  return { w, h, data }
}

/** Pixels on a horizontal or vertical run of ink at least `minPx` long. */
export function longRuns(mask: InkMask, minPx: number): Uint8Array {
  const { w, h, data } = mask, out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) {
    if (!data[y * w + x]) { x++; continue }
    let e = x
    while (e < w && data[y * w + e]) e++
    if (e - x >= minPx) out.fill(1, y * w + x, y * w + e)
    x = e
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h;) {
    if (!data[y * w + x]) { y++; continue }
    let e = y
    while (e < h && data[e * w + x]) e++
    if (e - y >= minPx) for (let k = y; k < e; k++) out[k * w + x] = 1
    y = e
  }
  return out
}

/** A copy of the mask without small ink islands (lettering, symbols, furniture), keeping wall linework. */
export function dropSmallInk(mask: InkMask, minDimPx: number): InkMask {
  const { w, h } = mask, data = mask.data.slice(), seen = new Uint8Array(w * h), queue = new Int32Array(w * h)
  for (let i = 0; i < data.length; i++) {
    if (!data[i] || seen[i]) continue
    let tail = 0, x0 = w, y0 = h, x1 = 0, y1 = 0
    seen[i] = 1; queue[tail++] = i
    for (let head = 0; head < tail; head++) {
      const j = queue[head], x = j % w, y = (j - x) / w
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const k = ny * w + nx
        if (data[k] && !seen[k]) { seen[k] = 1; queue[tail++] = k }
      }
    }
    if (Math.max(x1 - x0, y1 - y0) < minDimPx) for (let t = 0; t < tail; t++) data[queue[t]] = 0
  }
  return { w, h, data }
}

/** Length (px) of boundary two filled regions share across a thin line of up to `gapPx`. */
export function sharedEdge(a: OutlineResult, b: OutlineResult, w: number, h: number, gapPx: number) {
  if (!a.fill || !b.fill) return 0
  const db = distanceTo(b.fill, w, h)
  let n = 0
  for (let i = 0; i < a.fill.length; i++) if (a.fill[i] && !b.fill[i] && db[i] <= gapPx) n++
  return n / Math.max(1, gapPx)
}

/** One outline around two regions that meet across a thin line (a room and its stage). */
export function mergeRegions(a: OutlineResult, b: OutlineResult, w: number, h: number, gapPx: number, tolerancePx: number): OutlineResult | null {
  if (!a.fill || !b.fill) return null
  const da = distanceTo(a.fill, w, h), db = distanceTo(b.fill, w, h)
  const fill = new Uint8Array(w * h)
  for (let i = 0; i < fill.length; i++) fill[i] = a.fill[i] || b.fill[i] || (da[i] <= gapPx && db[i] <= gapPx) ? 1 : 0
  fillHoles(fill, w, h)
  const boundary = traceBoundary(fill, w, h)
  if (boundary.length < 8) return null
  let tol = tolerancePx, outline = simplifyClosed(boundary, tol)
  while (outline.length > 160) { tol *= 1.5; outline = simplifyClosed(boundary, tol) }
  let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0
  for (let i = 0; i < fill.length; i++) area += fill[i]
  for (const p of outline) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  return { outline, areaPx: area, fill, seed: a.seed, bbox: { x0, y0, x1, y1 } }
}

/** The region grown to take in whole polygons (control positions drawn against a wall). */
export function includePolygons(r: OutlineResult, polys: DrawingPoint[][], w: number, h: number, tolerancePx: number): OutlineResult {
  if (!r.fill || !polys.length) return r
  const fill = r.fill.slice()
  for (const poly of polys) {
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y)
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)))
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (pointInPolygon({ x: x + 0.5, y: y + 0.5 }, poly)) fill[y * w + x] = 1
  }
  fillHoles(fill, w, h)
  const boundary = traceBoundary(fill, w, h)
  if (boundary.length < 8) return r
  let tol = tolerancePx, outline = simplifyClosed(boundary, tol)
  while (outline.length > 160) { tol *= 1.5; outline = simplifyClosed(boundary, tol) }
  let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0
  for (let i = 0; i < fill.length; i++) area += fill[i]
  for (const p of outline) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  return { ...r, outline, areaPx: area, fill, bbox: { x0, y0, x1, y1 } }
}

/**
 * Spaces around the room inside the building envelope: corridors and foyers that open onto each
 * other (so they never close on their own). The outside is flooded from far margins with a wide
 * door bridge (`outsidePx`); free floor that the outside cannot reach, and that is not the room
 * or stage, splits into spaces with a narrow bridge (`insidePx`).
 */
export function surroundingSpaces(mask: InkMask, taken: Uint8Array[], box: { x0: number; y0: number; x1: number; y1: number }, opts: { outsidePx: number; insidePx: number; marginPx: number; minAreaPx: number; tolerancePx: number }): OutlineResult[] {
  const { w, h } = mask, N = w * h
  const dist = distanceTo(mask.data, w, h)
  const X0 = Math.max(1, Math.floor(box.x0 - opts.marginPx)), X1 = Math.min(w - 2, Math.ceil(box.x1 + opts.marginPx))
  const Y0 = Math.max(1, Math.floor(box.y0 - opts.marginPx)), Y1 = Math.min(h - 2, Math.ceil(box.y1 + opts.marginPx))
  const inBox = (x: number, y: number) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1
  // the outside: seeded from the edge of the search box
  const out = new Uint8Array(N), queue = new Int32Array(N)
  let tail = 0
  const push = (i: number) => { if (!out[i] && dist[i] > opts.outsidePx) { out[i] = 1; queue[tail++] = i } }
  for (let x = X0; x <= X1; x++) { push(Y0 * w + x); push(Y1 * w + x) }
  for (let y = Y0; y <= Y1; y++) { push(y * w + X0); push(y * w + X1) }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w, y = (i - x) / w
    if (x > X0) push(i - 1); if (x < X1) push(i + 1); if (y > Y0) push(i - w); if (y < Y1) push(i + w)
  }
  const outGrown = distanceTo(out, w, h)
  const used = new Uint8Array(N)
  for (const t of taken) { const d = distanceTo(t, w, h); for (let i = 0; i < N; i++) if (d[i] <= opts.insidePx + 1) used[i] = 1 }
  const free = (i: number) => dist[i] > opts.insidePx && outGrown[i] > opts.outsidePx + 1 && !used[i]
  const seen = new Uint8Array(N), result: OutlineResult[] = []
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
    const s = y * w + x
    if (seen[s] || !free(s)) continue
    const region = new Uint8Array(N)
    tail = 0; queue[tail++] = s; seen[s] = 1; region[s] = 1
    let n = 0
    for (let head = 0; head < tail; head++) {
      const i = queue[head], cx = i % w, cy = (i - cx) / w
      n++
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        const jx = j % w, jy = (j - jx) / w
        if (Math.abs(jx - cx) > 1 || !inBox(jx, jy) || seen[j] || !free(j)) continue
        seen[j] = 1; region[j] = 1; queue[tail++] = j
      }
    }
    if (n < opts.minAreaPx * 0.5) continue
    const core = region.slice()
    const grown = distanceTo(region, w, h)
    for (let i = 0; i < N; i++) region[i] = grown[i] <= opts.insidePx + 0.5 && !used[i] && outGrown[i] > opts.outsidePx ? 1 : 0
    fillHoles(region, w, h)
    let area = 0
    for (let i = 0; i < N; i++) area += region[i]
    if (area < opts.minAreaPx) continue
    const boundary = traceBoundary(region, w, h)
    if (boundary.length < 8) continue
    let tol = opts.tolerancePx, outline = simplifyClosed(boundary, tol)
    while (outline.length > 160) { tol *= 1.5; outline = simplifyClosed(boundary, tol) }
    let bx0 = w, by0 = h, bx1 = 0, by1 = 0
    for (const p of outline) { bx0 = Math.min(bx0, p.x); by0 = Math.min(by0, p.y); bx1 = Math.max(bx1, p.x); by1 = Math.max(by1, p.y) }
    result.push({ outline, areaPx: area, core, fill: region, seed: { x, y }, bbox: { x0: bx0, y0: by0, x1: bx1, y1: by1 } })
  }
  return result
}
