// The legend or symbol key printed on a venue sheet: find the "LEGEND" / "KEY" block, read each entry's
// description, and learn which symbol (a PDF shape signature or a DXF block name) means which kind of mark.
import type { VenueMarkKind } from './venueDrawing'

export interface LegendText { text: string; x: number; y: number; h: number; w?: number }
export interface LegendEntry { text: string; kind: VenueMarkKind | 'ignore'; x: number; y: number; h: number; w?: number; symbol?: string; found?: number }
export interface SheetLegend { heading: string; box: { x0: number; y0: number; x1: number; y1: number }; entries: LegendEntry[] }

const HEADING = /^(?:legend|key|symbol\s+key|key\s+to\s+symbols|symbols?(?:\s+legend)?|drawing\s+key|keys?\s*(?:&|and)\s*legend|legend\s*(?:&|and)\s*notes)\s*:?$/i
const KINDS: [VenueMarkKind | 'ignore', RegExp][] = [
  ['lectern', /\blectern\b|\bpodium\b/i],
  ['long-table', /trestle|long\s+table|banquet\s+table|rectangular\s+table/i],
  ['rig-point', /rigging\s+point|hang(?:ing)?\s+point|rig\s+point|flying\s+point|beam\s+clamp|lifting\s+point|anchor\s+point|motor\s+point|suspension\s+point|eye\s*bolt|\bswl\b/i],
  ['door', /\bdoors?\b|\bexit\b|\bdoorway\b/i],
  ['chair', /\bchairs?\b|\bseats?\b|\bseating\b/i],
  ['table', /\btables?\b|\brounds?\b|\btrestle\b|\bbanquet\b/i],
  ['pa', /\bspeakers?\b|\bpa\b|loudspeaker|line\s+array/i],
  ['projector', /\bprojectors?\b/i],
  ['screen', /\bscreens?\b|\bled\s+wall\b/i],
  ['lighting-bar', /lighting\s+(?:bar|pipe|batten)|\bbattens?\b|\blx\s+bar/i],
  ['control', /\bcontrol\b|\bfoh\b|\bmix(?:ing)?\s+position|\bdesk\b|\bbio\s+box\b/i],
  ['bar', /^bar$|\bbar\s+(?:area|counter)\b|\bdrinks\b/i],
  ['ignore', /\bpower\b|\boutlet\b|\bgpo\b|\bsocket\b|\bdata\b|\bwater\b|\bsprinkler\b|\bsmoke\b|\bdetector\b|\bemergency\b|\bextinguisher\b|\bhose\b|\bcamera\b|\bcctv\b|\bwifi\b|\bdimension\b|\bnorth\b|\bfire\b/i]
]

export const legendKind = (text: string): VenueMarkKind | 'ignore' | undefined => KINDS.find(([, re]) => re.test(text))?.[0]

/**
 * Finds the legend block. `down` is true when y grows down the sheet (PDF points), false for y-up (DXF).
 * Entries are the texts in a column under the heading, read until a large gap.
 */
export function findLegend(texts: LegendText[], down: boolean): SheetLegend | undefined {
  const headings = texts.filter((t) => HEADING.test(t.text.trim()))
  let best: SheetLegend | undefined
  for (const H of headings) {
    const h = H.h || 1
    const below = (t: LegendText) => (down ? t.y - H.y : H.y - t.y)
    const column = texts.filter((t) => t !== H && below(t) > h * 0.3 && below(t) < h * 40 && t.x > H.x - h * 12 && t.x < H.x + h * 60)
      .sort((a, b) => below(a) - below(b))
    const rows: LegendText[] = []
    let last = 0
    for (const t of column) {
      const gap = below(t) - last
      if (rows.length && gap > Math.max(h * 5, 3 * (t.h || h))) break
      rows.push(t); last = below(t)
    }
    const entries: LegendEntry[] = []
    for (const t of rows) {
      const kind = legendKind(t.text)
      if (kind) entries.push({ text: t.text.trim(), kind, x: t.x, y: t.y, h: t.h || h, w: t.w })
    }
    if (!entries.length) continue
    const xs = [H.x, ...rows.map((t) => t.x), ...rows.map((t) => t.x + (t.w ?? 0) / 2)], ys = [H.y, ...rows.map((t) => t.y)]
    const box = { x0: Math.min(...xs) - h * 10, x1: Math.max(...xs) + h * 2, y0: Math.min(...ys) - h * 1.5, y1: Math.max(...ys) + h * 1.5 }
    if (!best || entries.length > best.entries.length) best = { heading: H.text.trim(), box, entries }
  }
  return best
}

export const inBox = (b: SheetLegend['box'], p: { x: number; y: number }) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1

/** Symbol beside each legend entry: the candidate whose centre sits just left of the text on the same row. */
export function legendSymbols<S extends { x: number; y: number; key: string }>(legend: SheetLegend, candidates: S[], textLeft: (e: LegendEntry) => number) {
  for (const e of legend.entries) {
    const left = textLeft(e)
    let best: S | undefined, d = Infinity
    for (const c of candidates) {
      const dx = left - c.x, dy = Math.abs(c.y - e.y)
      if (dx < -e.h * 0.2 || dx > e.h * 10 || dy > e.h * 1.6) continue
      const score = dx + dy * 3
      if (score < d) { d = score; best = c }
    }
    if (best) e.symbol = best.key
  }
  return legend
}
