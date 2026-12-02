// Automatic drawing-scale detection for imported PDF sheets.
// Evidence: labelled dimension lines ("36.7m" between arrows), numbered scale bars ("0 1 2 5 10 m") and printed ratios ("1:200 @ A3").
// Several independent readings that agree make a confident result; the user still confirms it.
import type { DrawingPoint, PdfPlanShape } from './venueDrawing'

/** Text on the sheet in page points (y down). dir: reading direction, h = horizontal, v = vertical. */
export interface SheetText { text: string; cx: number; cy: number; w: number; h: number; dir: 'h' | 'v'; source: 'pdf' | 'ocr'; /** set when the text is not axis-aligned (degrees, y down) */ angle?: number }
export type ScaleMethod = 'dimension' | 'scale-bar' | 'ratio' | 'furniture'
export interface ScaleCandidate {
  method: ScaleMethod
  label: string
  /** metres per page point */
  mPerPt: number
  /** measured span on the sheet (page points); present for dimension and scale-bar evidence */
  from?: DrawingPoint
  to?: DrawingPoint
  lengthM?: number
  weight: number
}
export interface ScaleResult { best?: ScaleCandidate; agreeing: ScaleCandidate[]; candidates: ScaleCandidate[]; confidence: 'high' | 'medium' | 'low' | 'none' }

const PT = 0.0254 / 72

/** Read a printed length: "36.7m", "24 500", "12,000 mm", "9.8 m", "30'". Plain numbers ≥ 100 are millimetres. */
export function parseLength(raw: string): number | null {
  const t = raw.trim().replace(/[  ]/g, ' ').replace(/(\d)[Oo](?=\d|\s*m)/g, '$10').replace(/^[~≈±]/, '')
  const m = /^(\d{1,3}(?:[ ,]\d{3})+|\d+(?:[.,]\d+)?)\s*(mm|cm|m|metres|meters|ft|'|k?m?)?\s*$/i.exec(t)
  if (!m) return null
  let num = m[1]
  if (/^\d{1,3}([ ,]\d{3})+$/.test(num)) num = num.replace(/[ ,]/g, '')
  else num = num.replace(',', '.')
  const v = parseFloat(num)
  if (!Number.isFinite(v) || v <= 0) return null
  const unit = (m[2] ?? '').toLowerCase()
  if (unit === 'mm') return v / 1000
  if (unit === 'cm') return v / 100
  if (unit === 'm' || unit === 'metres' || unit === 'meters') return v
  if (unit === 'ft' || unit === "'") return v * 0.3048
  if (unit === '' && v >= 100 && Number.isInteger(v)) return v / 1000
  return null
}

export const PAPER_MM: Record<string, number> = { A0: 1189, A1: 841, A2: 594, A3: 420, A4: 297, 'ARCH A': 305, 'ARCH B': 457, 'ARCH C': 610, 'ARCH D': 914, 'ARCH E': 1219, ANSI_B: 432, ANSI_D: 864 } // long edge, mm
/** "1:200", "SCALE 1 : 100 @ A1" → ratio and optional paper size. */
export function parseRatio(raw: string): { n: number; paper?: string } | null {
  const m = /\b1\s*:\s*(\d{1,5})\b(?:\s*@\s*(A[0-4]))?/i.exec(raw)
  if (m) {
    const n = parseInt(m[1], 10)
    return n >= 1 && n <= 5000 ? { n, paper: m[2]?.toUpperCase() } : null
  }
  return parseImperialScale(raw)
}

/**
 * US architectural and engineering scales: 1/4" = 1'-0" (1:48), 0'-3/8"=1'-0" (1:32), 1 1/2" = 1'-0" (1:8),
 * 1" = 20' (1:240). Curly and doubled quotes from OCR are accepted.
 */
export function parseImperialScale(raw: string): { n: number; paper?: string } | null {
  const t = raw.replace(/[″“”]/g, '"').replace(/[′‘’`]/g, "'").replace(/''/g, '"')
  const m = /(?:0\s*'\s*-?\s*)?(?:(\d+)\s*[- ]\s*)?(\d+)(?:\s*\/\s*(\d+))?\s*"\s*=\s*(\d+)\s*'\s*(?:-?\s*0\s*"?)?/.exec(t)
  if (!m) return null
  const whole = m[1] ? parseInt(m[1], 10) : 0
  const inches = m[3] ? whole + parseInt(m[2], 10) / parseInt(m[3], 10) : whole + parseInt(m[2], 10)
  const feet = parseInt(m[4], 10)
  if (!(inches > 0) || !(feet > 0)) return null
  const n = Math.round((feet * 12 / inches) * 100) / 100
  return n >= 1 && n <= 5000 ? { n } : null
}

interface Seg { u0: number; u1: number; v: number }
/** Axis-aligned straight strokes, as segments along the given direction. */
function segments(shapes: PdfPlanShape[], dir: 'h' | 'v'): Seg[] {
  const out: Seg[] = []
  for (const s of shapes) {
    if (!s.stroke && !s.fill) continue
    if (s.endpoints) {
      const [a, b] = s.endpoints
      const du = dir === 'h' ? b.x - a.x : b.y - a.y, dv = dir === 'h' ? b.y - a.y : b.x - a.x
      if (Math.abs(du) < 2 || Math.abs(dv) > Math.abs(du) * 0.02 + 0.3) continue
      const v = dir === 'h' ? (a.y + b.y) / 2 : (a.x + b.x) / 2
      const p = dir === 'h' ? [a.x, b.x] : [a.y, b.y]
      out.push({ u0: Math.min(...p), u1: Math.max(...p), v })
      continue
    }
    const long = dir === 'h' ? s.w : s.h, thin = dir === 'h' ? s.h : s.w
    if (long >= 2 && thin <= 0.6) out.push(dir === 'h' ? { u0: s.x, u1: s.x + s.w, v: s.y + s.h / 2 } : { u0: s.y, u1: s.y + s.h, v: s.x + s.w / 2 })
  }
  return out
}

/** Grow [lo, hi] through collinear segments separated by small gaps (dimension lines are often split by arrows or ticks). */
function chain(segs: Seg[], v: number, lo: number, hi: number, gap: number) {
  const line = segs.filter((s) => Math.abs(s.v - v) < 0.8)
  let grew = true
  while (grew) {
    grew = false
    for (const s of line) {
      if (s.u1 >= lo - gap && s.u0 < lo) { lo = s.u0; grew = true }
      if (s.u0 <= hi + gap && s.u1 > hi) { hi = s.u1; grew = true }
    }
  }
  return [lo, hi] as const
}

/** Dimension lines: a printed length sitting in a gap of, or just beside, a straight line along its reading direction. */
export function dimensionCandidates(shapes: PdfPlanShape[], texts: SheetText[], exclude?: Set<SheetText>): ScaleCandidate[] {
  const out: ScaleCandidate[] = []
  const byDir = { h: segments(shapes, 'h'), v: segments(shapes, 'v') }
  const marks = shapes.filter((s) => s.fill && !/^#?f{6}$/i.test(s.fill.replace('#', '').padStart(6, 'f')) && s.fill.toLowerCase() !== '#ffffff' && !s.endpoints && s.w > 0.8 && s.h > 0.8 && s.w < 14 && s.h < 14)
  const heads = {
    h: marks.map((m) => ({ u0: m.x, u1: m.x + m.w, v: m.y + m.h / 2, size: Math.max(m.w, m.h) })),
    v: marks.map((m) => ({ u0: m.y, u1: m.y + m.h, v: m.x + m.w / 2, size: Math.max(m.w, m.h) }))
  }
  for (const t of texts) {
    if (t.angle !== undefined || exclude?.has(t)) continue
    const lengthM = parseLength(t.text)
    if (!lengthM || lengthM < 0.2 || lengthM > 2000) continue
    const segs = byDir[t.dir]
    const u = t.dir === 'h' ? t.cx : t.cy, v = t.dir === 'h' ? t.cy : t.cx
    const half = t.w / 2, h = Math.max(1.5, t.h)
    const gap = Math.max(3, h * 1.2)
    let span: readonly [number, number] | undefined, at = v
    // 1) the text sits in a break in the line: pieces end just left and right of it, on the same line
    const band = segs.filter((s) => Math.abs(s.v - v) <= Math.max(1.5, h * 0.9))
    // a break in one line whose middle is near the label and whose width suits the label (OCR boxes can sit a little off)
    let bestPair: [Seg, Seg] | undefined, bestScore = Infinity
    for (const l of band) for (const r of band) {
      if (l === r || Math.abs(l.v - r.v) > 0.8 || r.u0 < l.u1) continue
      const gapW = r.u0 - l.u1, mid = (l.u1 + r.u0) / 2
      if (gapW < t.w * 0.5 || gapW > t.w * 2 + h * 4 || Math.abs(mid - u) > Math.max(half * 1.1, h * 2)) continue
      const score = Math.abs(mid - u) + Math.abs(l.v - v) * 2
      if (score < bestScore) { bestScore = score; bestPair = [l, r] }
    }
    if (bestPair) {
      const [lo] = chain(segs, bestPair[0].v, bestPair[0].u0, bestPair[0].u1, gap)
      const [, hi] = chain(segs, bestPair[1].v, bestPair[1].u0, bestPair[1].u1, gap)
      span = [lo, hi]; at = (bestPair[0].v + bestPair[1].v) / 2
    } else {
      // 2) the text sits just above/below a continuous line that runs past both ends of it
      const through = segs.filter((s) => s.u0 <= u - half - h * 0.2 && s.u1 >= u + half + h * 0.2 && Math.abs(s.v - v) >= h * 0.35 && Math.abs(s.v - v) <= h * 2)
        .sort((a, b) => Math.abs(a.v - v) - Math.abs(b.v - v))[0]
      if (through) { span = chain(segs, through.v, through.u0, through.u1, gap); at = through.v }
    }
    if (!span) continue
    // arrowheads (small filled marks on the line) end a dimension: a row of bars dimensioned one by one
    // must not chain into one long line
    const arrows = heads[t.dir].filter((a) => Math.abs(a.v - at) <= Math.max(1.2, a.size * 0.7) && a.u1 >= span![0] - 1 && a.u0 <= span![1] + 1)
    const leftA = arrows.filter((a) => a.u1 <= u - half * 0.5).sort((a, b) => b.u1 - a.u1)[0]
    const rightA = arrows.filter((a) => a.u0 >= u + half * 0.5).sort((a, b) => a.u0 - b.u0)[0]
    if (leftA && rightA) span = [leftA.u0, rightA.u1]
    const len = span[1] - span[0]
    if (len < Math.max(20, t.w * 1.6)) continue
    const mPerPt = lengthM / len
    const ratio = mPerPt / PT
    if (ratio < 1 || ratio > 5000) continue
    const from = t.dir === 'h' ? { x: span[0], y: at } : { x: at, y: span[0] }
    const to = t.dir === 'h' ? { x: span[1], y: at } : { x: at, y: span[1] }
    out.push({ method: 'dimension', label: t.text.trim(), mPerPt, from, to, lengthM, weight: t.source === 'pdf' ? 1 : 0.85 })
  }
  return out
}

const NUM_FIX: Record<string, string> = { S: '5', s: '5', O: '0', o: '0', l: '1', I: '1', '|': '1', Z: '2', B: '8' }
/** Numbered scale bars: tick labels in a row whose positions fit a straight line against their values. */
export function scaleBarCandidates(texts: SheetText[], exclude?: Set<SheetText>): ScaleCandidate[] {
  // explode merged OCR runs ("0 1 2 3 4 S") into evenly spaced tokens
  const tokens: { v: number; x: number; y: number; h: number; src: SheetText }[] = []
  for (const t of texts) {
    if (t.dir !== 'h' || t.angle !== undefined || exclude?.has(t)) continue
    const parts = t.text.trim().split(/\s+/)
    if (!parts.length || parts.length > 14) continue
    const vals = parts.map((p) => { const f = p.split('').map((c) => NUM_FIX[c] ?? c).join(''); return /^\d+(\.\d+)?$/.test(f) ? parseFloat(f) : NaN })
    if (vals.some((n) => !Number.isFinite(n))) continue
    const chars = parts.join(' ').length
    let offset = 0
    parts.forEach((p, i) => {
      const x = t.cx - t.w / 2 + ((offset + p.length / 2) / chars) * t.w
      offset += p.length + 1
      tokens.push({ v: vals[i], x, y: t.cy, h: t.h, src: t })
    })
  }
  const out: ScaleCandidate[] = []
  const used = new Set<number>()
  tokens.forEach((seed, si) => {
    if (used.has(si)) return
    const row = tokens.map((t, i) => ({ t, i })).filter(({ t }) => Math.abs(t.y - seed.y) < Math.max(1.5, seed.h * 0.6) && Math.abs(t.x - seed.x) < 400)
    row.sort((a, b) => a.t.x - b.t.x)
    // values must rise left to right
    const pts = row.filter(({ t }, k) => k === 0 || t.v > row[k - 1].t.v)
    if (pts.length < 3) return
    pts.forEach(({ i }) => used.add(i))
    const n = pts.length, xs = pts.map(({ t }) => t.x), vs = pts.map(({ t }) => t.v)
    const mx = xs.reduce((a, b) => a + b) / n, mv = vs.reduce((a, b) => a + b) / n
    let sxv = 0, svv = 0, sxx = 0
    for (let k = 0; k < n; k++) { sxv += (xs[k] - mx) * (vs[k] - mv); svv += (vs[k] - mv) ** 2; sxx += (xs[k] - mx) ** 2 }
    if (svv <= 0 || sxx <= 0) return
    const slope = sxv / svv // points per unit
    const r2 = (sxv * sxv) / (svv * sxx)
    if (slope <= 0 || r2 < 0.99) return
    // unit from nearby words; metres by default for a "scale" caption
    const near = texts.filter((t) => Math.abs(t.cy - seed.y) < 40 && Math.abs(t.cx - mx) < 250).map((t) => t.text.toLowerCase()).join(' ')
    const unit = /\bmm\b|millimet/.test(near) ? 0.001 : /\bft\b|feet/.test(near) ? 0.3048 : /met(re|er)s?|\bm\b|scale|etres/.test(near) ? 1 : 0
    if (!unit) return
    const mPerPt = unit / slope
    if (mPerPt / PT < 1 || mPerPt / PT > 5000) return
    const v0 = vs[0], v1 = vs[n - 1]
    const merged = pts.some(({ t }) => t.src.source === 'ocr' && t.src.text.trim().includes(' '))
    out.push({ method: 'scale-bar', label: `scale bar ${v0}–${v1}${unit === 1 ? ' m' : unit === 0.001 ? ' mm' : ' ft'}`, mPerPt,
      from: { x: mx + (v0 - mv) * slope, y: seed.y }, to: { x: mx + (v1 - mv) * slope, y: seed.y }, lengthM: (v1 - v0) * unit,
      weight: merged ? 0.45 : r2 > 0.999 ? 0.9 : 0.7 })
  })
  return out
}

/** Printed ratio, adjusted when the sheet was drawn for a different paper size than the PDF page. */
/** The scale printed in a title block as a bare number ("SCALE: 100 @ ISO A3"): weak evidence on its own. */
export function titleScaleCandidate(n: number, paper: string | undefined, label: string, pageWpt: number, pageHpt: number): ScaleCandidate {
  const pageLongMM = Math.max(pageWpt, pageHpt) * 25.4 / 72
  const k = paper && PAPER_MM[paper] ? PAPER_MM[paper] / pageLongMM : 1
  return { method: 'ratio', label, mPerPt: PT * n * k, weight: 0.5 }
}

export function ratioCandidates(texts: SheetText[], pageWpt: number, pageHpt: number): ScaleCandidate[] {
  const out: ScaleCandidate[] = []
  for (const t of texts) {
    const r = parseRatio(t.text)
    if (!r) continue
    const pageLongMM = (Math.max(pageWpt, pageHpt) * 25.4) / 72
    const k = r.paper ? PAPER_MM[r.paper] / pageLongMM : 1
    out.push({ method: 'ratio', label: `1:${r.n}${r.paper ? ' @ ' + r.paper : ''}`, mPerPt: PT * r.n * k, weight: r.paper ? 0.8 : 0.6 })
  }
  return out
}

/** Combine all evidence; candidates within 3 % of each other support one another. */
export function detectScale(shapes: PdfPlanShape[], texts: SheetText[], pageWpt: number, pageHpt: number, opts: { exclude?: Set<SheetText>; extra?: ScaleCandidate[] } = {}): ScaleResult {
  const candidates = [...dimensionCandidates(shapes, texts, opts.exclude), ...scaleBarCandidates(texts, opts.exclude), ...ratioCandidates(texts, pageWpt, pageHpt), ...(opts.extra ?? [])]
  if (!candidates.length) return { candidates, agreeing: [], confidence: 'none' }
  // furniture sizes vary by a few per cent from the drafted sizes; printed evidence must agree closely
  const tol = (a: ScaleCandidate, b: ScaleCandidate) => (a.method === 'furniture' || b.method === 'furniture' ? 0.12 : 0.03)
  let best: { group: ScaleCandidate[]; score: number } | undefined
  for (const c of candidates) {
    const group = candidates.filter((o) => Math.abs(o.mPerPt / c.mPerPt - 1) < tol(o, c))
    const score = group.reduce((s, o) => s + o.weight, 0)
    if (!best || score > best.score + 1e-9) best = { group, score }
  }
  const group = best!.group
  // the most precise reading in the group: a dimension over the longest span, then a scale bar, then a ratio
  const rep = [...group].sort((a, b) => rank(b) - rank(a))[0]
  const methods = new Set(group.map((g) => g.method)).size
  const confidence = group.length >= 3 || (group.length >= 2 && methods >= 2) ? 'high' : best!.score >= 0.85 && group.length >= 2 ? 'high' : best!.score >= 0.8 ? 'medium' : 'low'
  return { best: rep, agreeing: group, candidates, confidence }
}
const rank = (c: ScaleCandidate) => (c.method === 'dimension' ? 2 : c.method === 'scale-bar' ? 1 : c.method === 'furniture' ? -1 : 0) * 1e6 + (c.from && c.to ? Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y) : 0) + c.weight

/** Convert normalised OCR boxes (0..1 of the rendered page, y down) into sheet text. rotated = read from a copy turned 90° clockwise. */
export function ocrToSheetText(rows: { text: string; x: number; y: number; w: number; h: number }[], pageWpt: number, pageHpt: number, rotated = false): SheetText[] {
  return rows.filter((r) => r.text?.trim()).map((r) => {
    if (!rotated) return { text: r.text, cx: (r.x + r.w / 2) * pageWpt, cy: (r.y + r.h / 2) * pageHpt, w: r.w * pageWpt, h: r.h * pageHpt, dir: 'h' as const, source: 'ocr' as const }
    // rotated image: x' = 1 − y, y' = x  →  x = y', y = 1 − x'
    const x0 = r.y, x1 = r.y + r.h, y0 = 1 - r.x - r.w, y1 = 1 - r.x
    return { text: r.text, cx: ((x0 + x1) / 2) * pageWpt, cy: ((y0 + y1) / 2) * pageHpt, w: r.w * pageHpt, h: r.h * pageWpt, dir: 'v' as const, source: 'ocr' as const }
  })
}
