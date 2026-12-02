import { parseImperialScale } from './sheetScale'
// The title block of a venue sheet: client, event, venue, room, seating style, PAX, who drew it,
// dates, sheet number and printed scale. Labels are found by wording ("VENUE:", "Room Name",
// "Expo/Event:"), values are the text beside or under each label. The block's area is also used
// to keep its numbers (PAX, job numbers, dates) out of the scale detection.
export interface TitleText { text: string; cx: number; cy: number; w: number; h: number; dir?: 'h' | 'v'; source?: 'pdf' | 'ocr' }
export type TitleField = 'client' | 'event' | 'venue' | 'room' | 'seating' | 'pax' | 'drawnBy' | 'designer' | 'production' | 'drawnDate' | 'eventDate' | 'sheet' | 'title' | 'scale' | 'paper' | 'version' | 'job'
export interface TitleBlock {
  fields: Partial<Record<TitleField, string>>
  /** page-point box around the labels and their values */
  box: { x0: number; y0: number; x1: number; y1: number }
  /** texts that belong to the block (labels and values) */
  members: Set<TitleText>
}

const LABELS: [TitleField, RegExp][] = [
  ['eventDate', /^event\s+date\b/i],
  ['drawnDate', /^(?:drawing|drawn|dwg)\s+date\b|^date\s+drawn\b/i],
  ['designer', /^(?:lighting\s+|production\s+)?designer\b|^designed\s+by\b/i],
  ['production', /^prod(?:uction|\.)?\s*(?:manager|mgr\.?)\b|^crew\s+chief\b|^technical\s+event\s+(?:manager|mgr\.?)\b/i],
  ['drawnBy', /^(?:drawn|drafted)\s+by\b|^design\b|^drawn\b(?!\s+date)/i],
  ['title', /^(?:dwg|drawing)\s+(?:name|title)\b|^drawing\s+view\b|^sheet\s+title\b/i],
  ['job', /^job\s*(?:no\.?|number|#)|^order\s+number\b|^event\s+id\b/i],
  ['event', /^event(?:\s+(?:title|name))?\b(?!\s+(?:date|manager|mgr|id))|^expo\s*\/\s*event\b|^project(?:\s+name)?\b|^show(?:\s+name)?\b/i],
  ['client', /^client(?:\s+name)?\b|^organi[sz]ation\b|^customer\b/i],
  ['venue', /^venue(?:\s+name)?\b(?!\s+(?:contact|details))/i],
  ['room', /^room(?:\s+name)?\b|^space\b|^hall\b/i],
  ['seating', /^seating\b|^layout\b|^set[\s-]?up\s+style\b|^style\b/i],
  ['pax', /^pax\b|^capacity\b|^guests?\b|^covers\b|^attendees\b/i],
  ['sheet', /^sheet\s+(?:number|no\.?)|^(?:dwg|drawing)\s*(?:number|no\.?)\s*#?/i],
  ['paper', /^page\s+size\b|^paper(?:\s+size)?\b|^sheet\s+size\b/i],
  // "SCALE", "SCALE@ A3", "Scale @ A1"
  ['scale', /^scale(?:\s*@\s*A[0-4])?/i],
  ['version', /^version(?:\s+no\.?)?\b|^revision(?:\s+no\.?)?\b(?!\s+date)|^rev\.?\b/i]
]
const PLACEHOLDER = /^[.…\-–_\s]*$|^tbc$|^n\/?a$/i

function labelOf(text: string): { field: TitleField; rest: string } | undefined {
  const t = text.trim()
  for (const [field, re] of LABELS) {
    const m = re.exec(t)
    if (!m) continue
    const after = t.slice(m[0].length)
    // a label ends at a colon or is the whole text; "Venue Contact" or prose is not a label
    if (after.trim() === '' || /^\s*[:#]/.test(after)) return { field, rest: after.replace(/^\s*[:#]+\s*/, '').trim() }
  }
  return undefined
}

export function readTitleBlock(texts: TitleText[]): TitleBlock | undefined {
  const horiz = texts.filter((t) => t.dir !== 'v')
  const labels = horiz.map((t) => ({ t, l: labelOf(t.text) })).filter((x): x is { t: TitleText; l: NonNullable<ReturnType<typeof labelOf>> } => !!x.l)
  if (labels.length < 3) return
  // the block is the tightest cluster of labels: keep labels near the median label
  const ys = labels.map((x) => x.t.cy).sort((a, b) => a - b), mid = ys[Math.floor(ys.length / 2)]
  const h = labels.map((x) => x.t.h).sort((a, b) => a - b)[Math.floor(labels.length / 2)] || 8
  // a strip along the bottom of the sheet, or a column down its right side (GCCEC, Upstaging)
  const lefts = labels.map((x) => x.t.cx - x.t.w / 2).sort((a, b) => a - b), midX = lefts[Math.floor(lefts.length / 2)]
  const strip = labels.filter((x) => Math.abs(x.t.cy - mid) < h * 14)
  const column = labels.filter((x) => Math.abs(x.t.cx - x.t.w / 2 - midX) < h * 4)
  const near = column.length > strip.length ? column : strip
  if (near.length < 3) return
  const labelSet = new Set(near.map((x) => x.t))
  const fields: TitleBlock['fields'] = {}
  const members = new Set<TitleText>(labelSet)
  for (const { t, l } of near) {
    if (fields[l.field]) continue
    let value = l.rest
    if (!value) {
      const left = t.cx - t.w / 2
      // the value sits under the label (left edges roughly aligned) or to its right on the same line
      // values are left-aligned under the label, or indented / centred in a column block
      const dx = (o: TitleText) => o.cx - o.w / 2 - left
      const below = horiz.filter((o) => !labelSet.has(o) && o.cy > t.cy + t.h * 0.3 && o.cy - t.cy < Math.max(t.h, o.h) * 3.2 && dx(o) > -t.h * 6 && dx(o) < t.h * 20)
        .sort((a, b) => (a.cy - t.cy + Math.abs(dx(a)) * 0.3) - (b.cy - t.cy + Math.abs(dx(b)) * 0.3))[0]
      const right = horiz.filter((o) => !labelSet.has(o) && Math.abs(o.cy - t.cy) < t.h * 0.6 && o.cx > t.cx && o.cx - o.w / 2 - (t.cx + t.w / 2) < t.h * 12)
        .sort((a, b) => a.cx - b.cx)[0]
      let pick = below ?? right
      // the PDF text layer beats an OCR reading of the same spot ("01/01/26" over "01101126")
      if (pick?.source === 'ocr') pick = horiz.find((o) => o.source !== 'ocr' && Math.abs(o.cy - pick!.cy) < pick!.h * 0.6 && Math.abs(o.cx - pick!.cx) < Math.max(pick!.w, o.w) * 0.6) ?? pick
      if (pick) {
        value = pick.text.trim()
        members.add(pick)
        // a value can wrap onto a second line ("Sunshine Coast" / "Convention Centre", "100" / "@ ISO A3")
        const p = pick
        const next = horiz.find((o) => o !== p && o.text.trim() !== p.text.trim() && !labelSet.has(o) && o.cy > p.cy + p.h * 0.5 && o.cy - p.cy < p.h * 1.8 && Math.abs(o.cx - o.w / 2 - (p.cx - p.w / 2)) < p.h * 1.5 && !labelOf(o.text))
        if (next && !PLACEHOLDER.test(next.text) && (['venue', 'event', 'client'].includes(l.field) || (l.field === 'scale' && /@|iso|\bA[0-4]\b/i.test(next.text)))) { value += ' ' + next.text.trim(); members.add(next) }
      }
    }
    if (l.field === 'scale') { const a = /@\s*(A[0-4])/i.exec(t.text); if (a && value && !/\bA[0-4]\b/i.test(value)) value += ' @ ' + a[1].toUpperCase() }
    if (value && !PLACEHOLDER.test(value)) fields[l.field] = value.replace(/\s+/g, ' ')
  }
  if (Object.keys(fields).length < 2) return
  const all = [...members]
  const box = { x0: Math.min(...all.map((t) => t.cx - t.w / 2)), y0: Math.min(...all.map((t) => t.cy - t.h)), x1: Math.max(...all.map((t) => t.cx + t.w / 2)), y1: Math.max(...all.map((t) => t.cy + t.h)) }
  const pad = h * 2
  box.x0 -= pad; box.y0 -= pad; box.x1 += pad; box.y1 += pad
  // everything else printed inside the block belongs to it too (logos, copyright, sheet titles)
  for (const t of horiz) if (t.cx >= box.x0 && t.cx <= box.x1 && t.cy >= box.y0 && t.cy <= box.y1) members.add(t)
  return { fields, box, members }
}

/** The PAX figure as a number, if the title block gives one. */
export function titlePax(tb?: TitleBlock): number | undefined {
  const m = tb?.fields.pax && /(\d[\d,\s]*)/.exec(tb.fields.pax)
  const n = m ? parseInt(m[1].replace(/[,\s]/g, ''), 10) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** A scale printed in the title block ("100", "1:100", "100 @ ISO A3", "0'-1/4\"=1'-0\""). "Do not scale" gives none. */
export function titleScale(tb?: TitleBlock): { n: number; paper?: string } | undefined {
  // OCR reads "1:200" as "1'.200" or "1;200"
  const s = tb?.fields.scale?.replace(/\b1\s*['.;,]+\s*(?=\d{2})/, '1:')
  if (!s || /do\s+not\s+scale|n\.?t\.?s\.?|not\s+to\s+scale/i.test(s)) return
  const paper = /\bA([0-4])\b/i.exec(s)?.[1]
  // OCR drops the foot and inch marks: "0-1/4=1-0" is 1/4" = 1'-0"
  const bare = /^\s*0?\s*-?\s*(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)\s*=\s*1\s*-?\s*0\s*$/.exec(s)
  const imp = bare ? { n: Math.round(12 / ((bare[1] ? +bare[1] : 0) + +bare[2] / +bare[3]) * 100) / 100 } : parseImperialScale(s)
  if (imp) return { n: imp.n, paper: paper ? 'A' + paper : undefined }
  const m = /(?:1\s*:\s*)?(\d{1,4})\b/.exec(s)
  if (!m) return
  const n = parseInt(m[1], 10)
  return n >= 1 && n <= 2000 ? { n, paper: paper ? 'A' + paper : undefined } : undefined
}

/** The paper size from the title block ("ISO A3", "ARCH D (24\"x36\")"), as a key for the paper table. */
export function titlePaper(tb?: TitleBlock): string | undefined {
  const s = [tb?.fields.paper, tb?.fields.scale].filter(Boolean).join(' ')
  const arch = /\bARCH\s*([A-E])\b/i.exec(s)
  if (arch) return 'ARCH ' + arch[1].toUpperCase()
  const iso = /\bA([0-4])\b/i.exec(s)
  return iso ? 'A' + iso[1] : undefined
}

/** The title block says this is a seating layout (a seating style or PAX): chair counts can set the scale. */
export function isSeatingLayout(tb?: TitleBlock): boolean {
  return !!(tb?.fields.seating || tb?.fields.pax)
}
