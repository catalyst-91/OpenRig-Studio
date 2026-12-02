// Seating and tables read from a rasterised plan: every small enclosed white space is measured
// (area, centre, principal axes) in metres. Chair outlines enclose a seat-sized square, round tables a
// disc and trestle or long tables an oblong, however the CAD line-work was exploded or joined.

export type HoleKind = 'chair' | 'table' | 'long-table'
export interface Hole { kind: HoleKind; x: number; y: number; length: number; width: number; angle: number; area: number }

/**
 * `ink` is 1 for drawn pixels. Coordinates in the result are pixels (x right, y down); sizes in metres.
 * `ppm` is pixels per metre. Spaces touching the image border are outside and ignored.
 */
export function classifyHoles(ink: Uint8Array, w: number, h: number, ppm: number): Hole[] {
  const label = new Int32Array(w * h).fill(-1)
  const out: Hole[] = []
  const stack = new Int32Array(w * h)
  const maxArea = 40 * ppm * ppm // anything bigger is floor, not furniture
  const minArea = 0.035 * ppm * ppm
  const rowMin = new Int32Array(h).fill(w), rowMax = new Int32Array(h).fill(-1)
  let id = 0
  for (let start = 0; start < w * h; start++) {
    if (ink[start] || label[start] >= 0) continue
    // flood one white component, gathering moments
    let sp = 0, n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, border = false
    let x0 = w, y0 = h, x1 = 0, y1 = 0
    stack[sp++] = start; label[start] = id
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w
      n++
      if (x < rowMin[y]) rowMin[y] = x
      if (x > rowMax[y]) rowMax[y] = x
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true
      if (x > 0) { const j = i - 1; if (!ink[j] && label[j] < 0) { label[j] = id; stack[sp++] = j } }
      if (x < w - 1) { const j = i + 1; if (!ink[j] && label[j] < 0) { label[j] = id; stack[sp++] = j } }
      if (y > 0) { const j = i - w; if (!ink[j] && label[j] < 0) { label[j] = id; stack[sp++] = j } }
      if (y < h - 1) { const j = i + w; if (!ink[j] && label[j] < 0) { label[j] = id; stack[sp++] = j } }
    }
    id++
    const ok = !border && n >= minArea && n <= maxArea
    // moments of the space with its row spans filled: text and symbols printed inside do not count against it
    let fn = 0
    for (let y = y0; y <= y1; y++) {
      const a = rowMin[y], b2 = rowMax[y]
      rowMin[y] = w; rowMax[y] = -1
      if (!ok || b2 < a) continue
      const c = b2 - a + 1, sumX = c * (a + b2) / 2, sumXX = (b2 * (b2 + 1) * (2 * b2 + 1) - (a - 1) * a * (2 * a - 1)) / 6
      fn += c; sx += sumX; sy += c * y; sxx += sumXX; syy += c * y * y; sxy += y * sumX
    }
    if (!ok) continue
    n = fn
    const cx = sx / n, cy = sy / n
    const vxx = sxx / n - cx * cx, vyy = syy / n - cy * cy, vxy = sxy / n - cx * cy
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det))
    const l1 = tr / 2 + disc, l2 = Math.max(1e-9, tr / 2 - disc)
    // equivalent rectangle from the second moments (a rectangle L × W has variance L²/12 along its length)
    const L = Math.sqrt(12 * l1) / ppm, W = Math.sqrt(12 * l2) / ppm
    const area = n / (ppm * ppm)
    const rect = area / (L * W)
    const angle = (Math.atan2(2 * vxy, vxx - vyy) / 2) * 180 / Math.PI // of the long axis, y down
    const bw = (x1 - x0 + 1) / ppm, bh = (y1 - y0 + 1) / ppm
    const da = 2 * Math.sqrt(area / Math.PI)
    // a disc fills π/4 of its bounding box, a square seat all of it
    const boxFill = area / (bw * bh)
    const round = l1 / l2 < 1.15 && Math.abs(bw - da) < da * 0.12 && Math.abs(bh - da) < da * 0.12 && boxFill > 0.7 && boxFill < 0.86
    const d = (bw + bh) / 2 // table numbers printed inside take area, not extent
    // an ellipse with semi-axes a, b has variances a²/4 and b²/4 and area πab: round and oval tables
    const ea = 2 * Math.sqrt(l1) / ppm, eb = 2 * Math.sqrt(l2) / ppm, efill = area / (Math.PI * ea * eb)
    const oval = !round && efill > 0.9 && efill < 1.08 && ea / eb < 1.7 && ea / eb >= 1.2 && 2 * ea >= 1.2 && 2 * ea <= 3.6
    let kind: HoleKind | undefined
    if (oval) { out.push({ kind: 'table', x: cx, y: cy, length: 2 * ea, width: 2 * eb, angle, area }); continue }
    if (round && d >= 0.45 && d <= 3.2) kind = 'table'
    else if (L >= 0.28 && L <= 0.75 && W >= 0.2 && W <= 0.7 && area >= 0.05 && area <= 0.45 && rect > 0.72) kind = 'chair'
    else if (W >= 0.45 && W <= 1.25 && L >= 1.1 && L <= 30 && rect > 0.93 && L / W >= 1.6) kind = 'long-table'
    if (!kind) continue
    out.push({ kind, x: cx, y: cy, length: kind === 'table' ? d : L, width: kind === 'table' ? d : W, angle: kind === 'table' ? 0 : angle, area })
  }
  // a lone small round is a column or a symbol; cocktail layouts repeat them
  const small = out.filter((o) => o.kind === 'table' && o.length < 0.9)
  return small.length >= 4 ? out : out.filter((o) => !small.includes(o))
}

/** Ink mask from RGBA: dark strokes only, so pale watermarks and tinted zones stay open floor. */
export function darkInk(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, threshold = 170): Uint8Array {
  const ink = new Uint8Array(w * h)
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2]
    // dark strokes; strongly coloured fills (seating zones, carpet runners) are open floor
    const lum = 0.299 * r + 0.587 * g + 0.114 * b
    ink[i] = lum < threshold && !(Math.max(r, g, b) - Math.min(r, g, b) > 110 && lum > 60) ? 1 : 0
  }
  return ink
}

/** Which way each chair faces: towards the table it sits at, or towards the stage / a focus point. */
export function chairFacing(chairs: { x: number; y: number }[], tables: { x: number; y: number; r: number }[], focus?: { x: number; y: number }): number[] {
  return chairs.map((c) => {
    let best: { x: number; y: number } | undefined, d = Infinity
    for (const t of tables) { const e = Math.hypot(t.x - c.x, t.y - c.y) - t.r; if (e < 0.9 && e < d) { d = e; best = t } }
    const target = best ?? focus
    return target ? Math.atan2(target.y - c.y, target.x - c.x) * 180 / Math.PI : 90
  })
}
