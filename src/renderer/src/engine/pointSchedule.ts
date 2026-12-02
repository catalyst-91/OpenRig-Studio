// Rigging point schedules printed on a sheet: a table headed POINT NAME / MOTOR TYPE / X DIM / Y DIM / LOAD.
// Each row becomes a named point with its offset from the drawing's origin and its load, so a tour's
// rigging plot can be checked against the venue without retyping the schedule.
import { parseLength } from './sheetScale'

export interface ScheduleText { text: string; cx: number; cy: number; w: number; h: number; dir?: 'h' | 'v' }
export interface SchedulePoint { name: string; motor?: string; x?: number; y?: number; loadKg?: number }
export interface PointSchedule { points: SchedulePoint[]; totalKg: number; unit: 'kg' | 'lb'; box: { x0: number; y0: number; x1: number; y1: number } }

type Col = 'name' | 'motor' | 'x' | 'y' | 'load'
const HEADERS: [Col, RegExp][] = [
  ['name', /^(?:point(?:\s+(?:name|id|no\.?))?|name|pick\s*(?:up)?)$/i],
  ['motor', /^(?:motor(?:\s+type)?|hoist(?:\s+type)?|type)$/i],
  ['x', /^x(?:\s*(?:dim|pos|offset|coord))?\.?$/i],
  ['y', /^y(?:\s*(?:dim|pos|offset|coord))?\.?$/i],
  ['load', /^(?:load|weight|point\s+load|load\s*\(.*\)|weight\s*\(.*\))\s*(?:\(?\s*(?:#|lbs?|kg)\s*\)?)?$/i]
]

/** A coordinate as printed: "-7'0\"", "166'-6\"", "-12.5m", "3500". Metres. */
export function parseOffset(raw: string): number | undefined {
  const t = raw.trim().replace(/[″“”]/g, '"').replace(/[′‘’`]/g, "'").replace(/''/g, '"').replace(/^[–—−]/, '-')
  const neg = t.startsWith('-')
  const body = t.replace(/^[-+]\s*/, '')
  const ft = /^(\d+(?:\.\d+)?)\s*'\s*-?\s*(?:(\d+(?:\.\d+)?)\s*"?)?$/.exec(body)
  if (ft) return (neg ? -1 : 1) * (parseFloat(ft[1]) * 0.3048 + (ft[2] ? parseFloat(ft[2]) * 0.0254 : 0))
  if (/^0$/.test(body)) return 0
  const m = parseLength(body)
  return m == null ? undefined : (neg ? -m : m)
}

export function readPointSchedule(texts: ScheduleText[]): PointSchedule | undefined {
  const horiz = texts.filter((t) => t.dir !== 'v' && t.text.trim())
  // a header row has a name column and both X and Y columns
  for (const nameHead of horiz.filter((t) => HEADERS[0][1].test(t.text.trim()))) {
    const row = horiz.filter((t) => Math.abs(t.cy - nameHead.cy) < nameHead.h * 0.7)
    const cols = new Map<Col, ScheduleText>()
    for (const t of row) for (const [c, re] of HEADERS) if (!cols.has(c) && re.test(t.text.trim())) cols.set(c, t)
    if (!cols.has('x') || !cols.has('y')) continue
    const loadHead = cols.get('load')?.text ?? ''
    const unit: 'kg' | 'lb' = /#|lb/i.test(loadHead) || !/kg/i.test(loadHead) && horiz.some((t) => /\blbs?\b|#/.test(t.text) && Math.abs(t.cy - nameHead.cy) < nameHead.h * 3) ? 'lb' : 'kg'
    const heads = [...cols.entries()].sort((a, b) => a[1].cx - b[1].cx)
    // column boundaries halfway between header centres
    const colOf = (t: ScheduleText): Col => {
      let best = heads[0][0], d = Infinity
      for (const [c, h] of heads) { const k = Math.abs(t.cx - h.cx); if (k < d) { d = k; best = c } }
      return best
    }
    const x0 = Math.min(...heads.map(([, h]) => h.cx - h.w)), x1 = Math.max(...heads.map(([, h]) => h.cx + h.w))
    const body = horiz.filter((t) => t.cy > nameHead.cy + nameHead.h * 0.5 && t.cx >= x0 && t.cx <= x1).sort((a, b) => a.cy - b.cy)
    const rows: ScheduleText[][] = []
    let lastY = nameHead.cy
    for (const t of body) {
      const cur = rows[rows.length - 1]
      if (cur && Math.abs(t.cy - cur[0].cy) < t.h * 0.55) { cur.push(t); continue }
      if (t.cy - lastY > nameHead.h * 4) break // the table ended
      rows.push([t]); lastY = t.cy
    }
    const points: SchedulePoint[] = []
    for (const r of rows) {
      const cell: Partial<Record<Col, string>> = {}
      for (const t of r) { const c = colOf(t); cell[c] = cell[c] ? cell[c] + ' ' + t.text.trim() : t.text.trim() }
      if (!cell.name || /total/i.test(cell.name)) continue
      const x = cell.x ? parseOffset(cell.x) : undefined, y = cell.y ? parseOffset(cell.y) : undefined
      if (x === undefined && y === undefined) continue
      // "1,100" and an OCR'd "1.100" are both eleven hundred
      const n = cell.load ? parseFloat(cell.load.replace(/^(\d{1,2})[.,](\d{3})$/, '$1$2').replace(/,/g, '')) : NaN
      points.push({ name: cell.name, motor: cell.motor, x, y, loadKg: Number.isFinite(n) ? Math.round((unit === 'lb' ? n * 0.45359237 : n) * 10) / 10 : undefined })
    }
    if (points.length < 3) continue
    const ys = rows.flat().map((t) => t.cy)
    return { points, unit, totalKg: Math.round(points.reduce((s, p) => s + (p.loadKg ?? 0), 0)), box: { x0, y0: nameHead.cy - nameHead.h, x1, y1: Math.max(...ys) + nameHead.h } }
  }
  return undefined
}
