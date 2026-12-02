// Seating and tables read from a rasterised plan: every small enclosed white space is measured
// (area, centre, principal axes) in metres. Chair outlines enclose a seat-sized square, round tables a
// disc and trestle or long tables an oblong, however the CAD line-work was exploded or joined.

export type HoleKind = 'chair' | 'table' | 'long-table'
export interface Hole { kind: HoleKind; x: number; y: number; length: number; width: number; angle: number; area: number }

/**
 * `ink` is 1 for drawn pixels. Coordinates in the result are pixels (x right, y down); sizes in metres.
 * `ppm` is pixels per metre. Spaces touching the image border are outside and ignored.
 */
/** One enclosed white space, measured in pixels. */
export interface Space { x: number; y: number; L: number; W: number; area: number; angle: number; bw: number; bh: number; round: boolean; rect: number; ea: number; eb: number; efill: number }

/** Every enclosed white space between minArea and maxArea pixels, with its moments (scale-free). */
export function measureSpaces(ink: Uint8Array, w: number, h: number, minArea: number, maxArea: number): Space[] {
  const label = new Int32Array(w * h).fill(-1)
  const out: Space[] = []
  const stack = new Int32Array(w * h)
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
    const L = Math.sqrt(12 * l1), W = Math.sqrt(12 * l2)
    const angle = (Math.atan2(2 * vxy, vxx - vyy) / 2) * 180 / Math.PI // of the long axis, y down
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1
    const da = 2 * Math.sqrt(n / Math.PI)
    // a disc fills π/4 of its bounding box, a square seat all of it
    const boxFill = n / (bw * bh)
    const round = l1 / l2 < 1.15 && Math.abs(bw - da) < da * 0.12 && Math.abs(bh - da) < da * 0.12 && boxFill > 0.7 && boxFill < 0.86
    // an ellipse with semi-axes a, b has variances a²/4 and b²/4 and area πab: round and oval tables
    const ea = 2 * Math.sqrt(l1), eb = 2 * Math.sqrt(l2)
    out.push({ x: cx, y: cy, L, W, area: n, angle, bw, bh, round, rect: n / (L * W), ea, eb, efill: n / (Math.PI * ea * eb) })
  }
  return out
}

/**
 * `ink` is 1 for drawn pixels. Coordinates in the result are pixels (x right, y down); sizes in metres.
 * `ppm` is pixels per metre. Spaces touching the image border are outside and ignored.
 */
export function classifyHoles(ink: Uint8Array, w: number, h: number, ppm: number): Hole[] {
  const out: Hole[] = []
  for (const s of measureSpaces(ink, w, h, 0.035 * ppm * ppm, 40 * ppm * ppm)) {
    const L = s.L / ppm, W = s.W / ppm, area = s.area / (ppm * ppm), rect = s.rect, angle = s.angle
    const d = (s.bw + s.bh) / 2 / ppm // table numbers printed inside take area, not extent
    const ea = s.ea / ppm, eb = s.eb / ppm
    // slightly oval rounds (drafted squashed, or with a table number inside) count as tables too
    // a rectangle has nearly the same moments as an ellipse: an upright one fills its bounding box (an ellipse ~π/4)
    const boxFill = s.area / (s.bw * s.bh), upright = Math.abs(((s.angle % 90) + 90) % 90 - 45) > 40
    const oval = !s.round && s.efill > 0.9 && s.efill < 1.08 && ea / eb < 1.7 && 2 * ea >= 1.2 && 2 * ea <= 3.6 && !(upright && boxFill > 0.88)
    let kind: HoleKind | undefined
    if (oval) { out.push({ kind: 'table', x: s.x, y: s.y, length: 2 * ea, width: 2 * eb, angle, area }); continue }
    if (s.round && d >= 0.45 && d <= 3.2) kind = 'table'
    // some templates draw only the seat pad inside the chair outline (about 0.25 m)
    else if (L >= 0.22 && L <= 0.75 && W >= 0.18 && W <= 0.7 && area >= 0.04 && area <= 0.45 && rect > 0.72) kind = 'chair'
    else if (W >= 0.45 && W <= 1.25 && L >= 1.1 && L <= 30 && rect > 0.93 && L / W >= 1.6) kind = 'long-table'
    if (!kind) continue
    out.push({ kind, x: s.x, y: s.y, length: kind === 'table' ? d : L, width: kind === 'table' ? d : W, angle: kind === 'table' ? 0 : angle, area })
  }
  // tables have chairs and a gangway between them; spaces packed edge to edge (stage deck panels, a riser grid,
  // carpet tiles) are not tables
  const tables = out.filter((o) => o.kind === 'table')
  const packed = new Set(tables.filter((o) => tables.some((q) => q !== o && Math.hypot(q.x - o.x, q.y - o.y) / ppm < 1.15 * Math.max(o.length, o.width, q.length, q.width))))
  const kept = out.filter((o) => !packed.has(o))
  // a lone small round is a column or a symbol; cocktail layouts repeat them
  const small = kept.filter((o) => o.kind === 'table' && o.length < 0.9)
  return small.length >= 4 ? kept : kept.filter((o) => !small.includes(o))
}

export interface FurnitureScale { mPerUnit: number; tables: number; seatsPerTable?: number; tableUnits?: number; chairs: number; chairUnits?: number; strong: boolean; label: string }

/**
 * Estimate the drawing scale from repeated furniture when nothing is printed: banquet rounds with a ring of
 * chairs (10 seats on a 1.8 m round, 8 on 1.5 m, 12 on 2.1 m) and rows of seat-sized squares (about 0.45 m inside).
 * Spaces are in any unit (pixels or points); the result is metres per that unit.
 */
export function furnitureScale(spaces: Space[]): FurnitureScale | undefined {
  // the most common size among a set of measurements (a cluster within ±7 %)
  const mode = <T,>(items: T[], size: (t: T) => number, tol = 0.07) => {
    let best: T[] = []
    for (const a of items) {
      const g = items.filter((b) => Math.abs(size(b) / size(a) - 1) < tol)
      if (g.length > best.length) best = g
    }
    return best
  }
  const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
  const squares = spaces.filter((s) => !s.round && s.rect > 0.8 && s.L / s.W < 1.35)
  const chairs = mode(squares, (s) => Math.sqrt(s.area))
  const chairSide = chairs.length >= 12 ? median(chairs.map((c) => Math.sqrt(c.area))) : undefined
  // rounds (and slightly oval rounds with a table number inside), clearly bigger than a seat
  const dOf = (s: Space) => (s.bw + s.bh) / 2
  const roundish = spaces.filter((s) => (s.round || (s.efill > 0.9 && s.efill < 1.08 && s.ea / s.eb < 1.3)) && (!chairSide || dOf(s) > chairSide * 2.2))
  const rounds = mode(roundish, dOf)
  if (rounds.length >= 3 && chairs.length >= 12) {
    const d = median(rounds.map(dOf))
    // seats around each round: the spacing between neighbours gives the full ring, even for cabaret crescents
    const ring = rounds.map((r) => {
      const a = chairs.filter((c) => { const k = Math.hypot(c.x - r.x, c.y - r.y) / d; return k > 0.5 && k < 1.0 })
        .map((c) => Math.atan2(c.y - r.y, c.x - r.x)).sort((x, y) => x - y)
      if (a.length < 3) return 0
      const gaps = a.map((v, i) => (i ? v - a[i - 1] : v + 2 * Math.PI - a[a.length - 1]))
      return Math.round(2 * Math.PI / median(gaps))
    }).filter((n) => n > 0)
    const SIZE: Record<number, number> = { 6: 1.2, 7: 1.35, 8: 1.5, 9: 1.65, 10: 1.8, 11: 1.95, 12: 2.1 }
    const seats = ring.length ? median(ring) : 0
    const same = ring.filter((n) => n === seats).length / Math.max(1, ring.length)
    if (SIZE[seats]) {
      const m = SIZE[seats] / d
      const viaChairs = chairSide ? 0.45 / chairSide : undefined
      const agree = viaChairs ? Math.abs(viaChairs / m - 1) < 0.2 : false
      // many rounds with the same seat count is good evidence on its own; drafted seat symbols vary in size
      const strong = agree || (rounds.length >= 6 && same >= 0.6)
      return { mPerUnit: m, tables: rounds.length, seatsPerTable: seats, tableUnits: d, chairs: chairs.length, chairUnits: chairSide, strong,
        label: `${rounds.length} rounds set for ${seats} (${SIZE[seats].toFixed(2).replace(/0$/, '')} m)${agree ? ', chair sizes agree' : ''}` }
    }
  }
  if (chairSide) return { mPerUnit: 0.45 / chairSide, tables: rounds.length, chairs: chairs.length, chairUnits: chairSide, strong: chairs.length >= 40, label: `${chairs.length} chairs (0.45 m seats)` }
  return undefined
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
