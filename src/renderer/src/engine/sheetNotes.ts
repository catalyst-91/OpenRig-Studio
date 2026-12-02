// Printed notes on venue drawings: ceiling, roof and grid heights, stage height, screen trim and
// rigging point loads (SWL / WLL), read from the sheet text. Positions stay in the caller's units.

export type HeightKind = 'ceiling' | 'roof' | 'grid' | 'clear' | 'stage' | 'screen-top' | 'screen-bottom' | 'point'
export interface SheetText { text: string; x: number; y: number }
export interface SheetHeight { kind: HeightKind; m: number; text: string; x: number; y: number }
export interface SheetLoad { kg: number; text: string; x: number; y: number; typical: boolean; bare?: boolean }
export interface SheetNotes { heights: SheetHeight[]; loads: SheetLoad[]; defaultKg?: number }

export const HEIGHT_LABEL: Record<HeightKind, string> = {
  ceiling: 'Ceiling height', roof: 'Roof height', grid: 'Grid / beam height', clear: 'Clear height',
  stage: 'Stage height', 'screen-top': 'Top of screen (trim)', 'screen-bottom': 'Bottom of screen', point: 'Point height'
}

const KINDS: [HeightKind, RegExp, [number, number]][] = [
  ['screen-bottom', /bottom of screen|\bb\.?o\.?s\b|u\/?s(?:ide)?\.?\s+(?:of\s+)?screen|screen\s+(?:bottom|base)|screen\s+(?:to\s+)?(?:low|lower)\s+edge/i, [0.2, 25]],
  ['screen-top', /top of screen|\bt\.?o\.?s\b|\bscreen\b.*\b(?:top|trim|head)\b|\b(?:top|trim)\b.*\bscreen\b/i, [0.5, 30]],
  ['stage', /\bstage\b|\bssl\b|\bplatform\b|\brostr(?:a|um)\b|\bdeck\s+(?:height|level)/i, [0.1, 3]],
  ['grid', /\bgrid\b|catwalk|fly\s*(?:floor|gallery)|rigging\s+(?:beam|steel)|\bbeams?\b|\btruss\b|\bpurlins?\b/i, [2.5, 60]],
  ['roof', /\broof\b|\bapex\b|\bridge\b|\bhaunch\b|\beaves\b/i, [2.5, 60]],
  ['ceiling', /\bceiling\b|\bclg\b|\bsoffit\b|u\/?s(?:ide)?\.?\s+(?:of\s+)?(?:slab|ceiling)/i, [2, 40]],
  ['clear', /\bclear(?:ance)?\b|\bheadroom\b|\bc\.?h\.?\b|\bclr\b/i, [2, 40]]
]

const num = (s: string) => Number(s.replace(',', '.'))
/** A height value in metres: "12.5m", "12500mm", "+12.500", "RL 12.5". */
function heightValue(t: string): number | undefined {
  const m = t.match(/([+-]?\d+(?:[.,]\d+)?)\s*(mm|m)\b/i)
  if (m) return m[2].toLowerCase() === 'mm' ? num(m[1]) / 1000 : num(m[1])
  const rl = t.match(/(?:^|[\s=:@])\+?(\d{1,2}[.,]\d{1,3})(?![\d.,])/)
  if (rl) return num(rl[1])
  const mm = t.match(/(?:^|[\s=:@])\+?(\d{3,5})(?![\d.,])/)
  if (mm && /\b(?:height|ht|h|level|lvl|rl|trim|ffl|ssl|clear|ceiling|roof|grid|stage)\b|\+/i.test(t)) return num(mm[1]) / 1000
  return undefined
}

const LOAD = /(?:\bS\.?W\.?L\b|allowable\s+(?:weight|load)|\bW\.?L\.?L\b|safe\s+working\s+load|working\s+load(?:\s+limit)?|max(?:imum)?\.?\s*(?:point\s+)?(?:load|capacity)?|\brated(?:\s+at)?\b|\bcapacity\b|\bcap\.?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(kg|kgs|t|tonnes?|kn|lbs?)\b/i
const LOAD_AFTER = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|t|tonnes?|kn|lbs?)\s*(?:S\.?W\.?L|W\.?L\.?L|max(?:imum)?|per\s+point|point\s+load|capacity|rated)\b/i
const BARE_LOAD = /^\s*(?:@\s*)?(\d+(?:[.,]\d+)?)\s*(kg|kgs|t|kn)\s*$/i
const TYPICAL = /\b(?:all|each|every|typical|typ\.?|per\s+point|u\.?n\.?o\.?|unless\s+(?:otherwise\s+)?noted)\b/i
const toKg = (v: number, unit: string) => { const u = unit.toLowerCase(); return u.startsWith('t') ? v * 1000 : u === 'kn' ? v * 101.97 : u.startsWith('lb') ? v * 0.4536 : v }

/** Reads heights and point loads from the sheet text. Values outside plausible ranges are ignored. */
export function readSheetNotes(texts: SheetText[]): SheetNotes {
  const heights: SheetHeight[] = [], loads: SheetLoad[] = []
  for (const t of texts) {
    const text = t.text.replace(/\s+/g, ' ').trim()
    if (!text || text.length > 140) continue
    const load = text.match(LOAD) ?? text.match(LOAD_AFTER)
    const bare = !load ? text.match(BARE_LOAD) : null
    const lm = load ?? bare
    if (lm) {
      const kg = Math.round(toKg(num(lm[1]), lm[2]))
      if (kg >= 25 && kg <= 20000) loads.push({ kg, text, x: t.x, y: t.y, typical: !!load && TYPICAL.test(text), bare: !!bare || undefined })
      if (load) continue
    }
    if (bare) continue
    let kind: HeightKind | undefined, range: [number, number] = [0, 0]
    for (const [k, re, r] of KINDS) if (re.test(text)) { kind = k; range = r; break }
    const short = /^(?:h(?:t|eight)?\s*[=:]?\s*|\+\s*|el\.?\s*|rl\s*|@\s*)\d+(?:[.,]\d+)?\s*(?:m|mm)?$/i.test(text)
    if (!kind && short) { kind = 'point'; range = [1.5, 60] }
    if (!kind) continue
    const m = heightValue(text)
    if (m == null || !(m >= range[0] && m <= range[1])) continue
    heights.push({ kind, m: Math.round(m * 1000) / 1000, text, x: t.x, y: t.y })
  }
  const typical = loads.filter((l) => l.typical)
  return { heights, loads, defaultKg: typical.length ? Math.min(...typical.map((l) => l.kg)) : undefined }
}

/** Highest-confidence value of one kind (the most common, then the lowest, for safety). */
export function noteHeight(notes: SheetNotes | undefined, ...kinds: HeightKind[]): number | undefined {
  for (const k of kinds) {
    const v = (notes?.heights ?? []).filter((h) => h.kind === k).map((h) => h.m)
    if (!v.length) continue
    const counts = new Map<number, number>()
    v.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1))
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
  }
  return undefined
}

/** Load and height for each point: the nearest printed load / point height within `radius`, else the typical note. */
export function pointNotes<P extends { x: number; y: number }>(points: P[], notes: SheetNotes, radius: number): { maxKg?: number; heightM?: number }[] {
  const near = <T extends { x: number; y: number }>(p: P, list: T[]) => {
    let best: T | undefined, d = radius
    for (const q of list) { const e = Math.hypot(q.x - p.x, q.y - p.y); if (e <= d) { d = e; best = q } }
    return best
  }
  const own = notes.loads.filter((l) => !l.typical)
  const heights = notes.heights.filter((h) => h.kind === 'point' || h.kind === 'grid')
  return points.map((p) => ({ maxKg: near(p, own)?.kg ?? notes.defaultKg, heightM: near(p, heights)?.m }))
}
