import { describe, expect, it } from 'vitest'
import { readTitleBlock, titlePaper, titlePax, titleScale, type TitleText } from '../src/renderer/src/engine/titleBlock'
import { parseImperialScale, parseRatio, dimensionCandidates, detectScale, type SheetText } from '../src/renderer/src/engine/sheetScale'
import { parseOffset, readPointSchedule } from '../src/renderer/src/engine/pointSchedule'
import { furnitureScale, type Space } from '../src/renderer/src/engine/seatDetect'
import type { PdfPlanShape } from '../src/renderer/src/engine/venueDrawing'

const t = (text: string, cx: number, cy: number, w = text.length * 4, h = 8): TitleText & SheetText => ({ text, cx, cy, w, h, dir: 'h', source: 'pdf' })

describe('title block', () => {
  // Encore layout template: label above value
  const sheet = [
    t('CLIENT:', 150, 493), t('Internal', 150, 505), t('EVENT TITLE:', 348, 493), t('Max Capacity Plans', 360, 505),
    t('VENUE:', 149, 522), t('Sunshine Coast Convention Centre', 190, 534), t('ROOM:', 339, 522), t('Minyama Room', 352, 534),
    t('SEATING:', 540, 522), t('Banquet', 540, 534), t('PAX:', 620, 522), t('1200', 618, 534), t('1800', 400, 200)
  ]
  it('reads fields and keeps the PAX out of the scale evidence', () => {
    const tb = readTitleBlock(sheet)!
    expect(tb.fields).toMatchObject({ client: 'Internal', venue: 'Sunshine Coast Convention Centre', room: 'Minyama Room', seating: 'Banquet', pax: '1200' })
    expect(titlePax(tb)).toBe(1200)
    expect(tb.members.has(sheet[11])).toBe(true)
    expect(tb.members.has(sheet[12])).toBe(false) // a figure on the plan itself
  })
  it('reads GCCEC and Upstaging wording', () => {
    const tb = readTitleBlock([t('CLIENT NAME', 1550, 138), t('GOLDOC', 1650, 160), t('EVENT NAME', 1550, 193), t('Commonwealth Games', 1640, 217),
      t('DWG No #', 1550, 705), t('Sht-1', 1650, 728), t('SCALE@ A3', 1550, 760), t('1:200', 1670, 784)])!
    expect(tb.fields).toMatchObject({ client: 'GOLDOC', event: 'Commonwealth Games', sheet: 'Sht-1' })
    expect(titleScale(tb)).toEqual({ n: 200, paper: 'A3' })
  })
  it('handles "Do Not Scale" and ARCH paper', () => {
    const tb = readTitleBlock([t('Designer', 1830, 930), t('LeRoy Bennett', 1890, 942), t('Page Size', 1830, 1196), t('ARCH D (24"x36")', 1850, 1206),
      t('Scale', 1830, 1216), t('Do Not Scale', 1850, 1226), t('Crew Chief', 1830, 975), t('Jeff Hubbell', 1890, 987)])!
    expect(tb.fields.designer).toBe('LeRoy Bennett')
    expect(tb.fields.production).toBe('Jeff Hubbell')
    expect(titleScale(tb)).toBeUndefined()
    expect(titlePaper(tb)).toBe('ARCH D')
  })
})

describe('imperial scales', () => {
  it('reads architectural and engineering scales', () => {
    expect(parseImperialScale(`0'-1/4"=1'-0"`)?.n).toBe(48)
    expect(parseImperialScale(`0'-3/8"=1'-0"`)?.n).toBe(32)
    expect(parseImperialScale(`1 1/2" = 1'-0"`)?.n).toBe(8)
    expect(parseImperialScale(`1" = 20'`)?.n).toBe(240)
    expect(parseRatio('Scale: 1:200')?.n).toBe(200)
  })
})

describe('dimension arrowheads', () => {
  it('stops a dimension at its arrowheads instead of chaining along a row of bars', () => {
    // one long line 0..300 pt; arrowheads at 100 and 200 around the label "10000"
    const line: PdfPlanShape = { x: 0, y: 100, w: 300, h: 0, endpoints: [{ x: 0, y: 100 }, { x: 300, y: 100 }], stroke: '#000000', complexity: 1 } as PdfPlanShape
    const head = (x: number): PdfPlanShape => ({ x, y: 98, w: 4, h: 4, fill: '#ff0000', complexity: 3 } as PdfPlanShape)
    const c = dimensionCandidates([line, head(100), head(196)], [t('10000', 150, 95, 20, 6)])
    expect(c.length).toBeGreaterThan(0)
    const span = Math.hypot(c[0].to!.x - c[0].from!.x, c[0].to!.y - c[0].from!.y)
    expect(span).toBeCloseTo(100, 0)
  })
})

describe('furniture scale', () => {
  const space = (x: number, y: number, side: number, round = false): Space => {
    const area = round ? Math.PI * side * side / 4 : side * side
    const L = round ? Math.sqrt(3) * side / 2 : side
    return { x, y, L, W: L, area, angle: 0, bw: side, bh: side, round, rect: area / (L * L), ea: side / 2, eb: side / 2, efill: round ? 1 : 1.27 }
  }
  it('reads 1.8 m rounds from a ring of 10 seats', () => {
    // 1:100 in points: 1.8 m = 51 pt, seat pad 0.45 m = 12.8 pt
    const pt = 0.0254 / 72 * 100, d = 1.8 / pt, seat = 0.45 / pt
    const spaces: Space[] = []
    for (let i = 0; i < 8; i++) {
      const cx = 200 + (i % 4) * 160, cy = 200 + Math.floor(i / 4) * 160
      spaces.push(space(cx, cy, d, true))
      for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; spaces.push(space(cx + Math.cos(a) * (d / 2 + seat * 0.8), cy + Math.sin(a) * (d / 2 + seat * 0.8), seat)) }
    }
    const f = furnitureScale(spaces)!
    expect(f.seatsPerTable).toBe(10)
    expect(f.strong).toBe(true)
    expect(f.mPerUnit / pt).toBeCloseTo(1, 1)
  })
  it('lets furniture win over a lone misread dimension in detectScale', () => {
    const r = detectScale([], [], 842, 595, { extra: [{ method: 'furniture', label: 'rounds', mPerPt: 0.077, weight: 0.8 }] })
    expect(r.confidence).toBe('medium')
  })
})

describe('point schedule', () => {
  it('reads offsets in feet and loads in pounds', () => {
    expect(parseOffset(`-7'0"`)).toBeCloseTo(-2.1336, 3)
    expect(parseOffset(`166'-6"`)).toBeCloseTo(50.749, 2)
    const rows = [['CIRCLE 12', 'Tait Supplied Vario', `-7'0"`, `-166'0"`, '650'], ['TRACK-7', '1 Ton-Down', `8'0"`, `-163'0"`, '450'], ['S25', '2 Ton-Down', `-32'0"`, `-64'0"`, '1,625']]
    const texts = [t('POINT NAME', 90, 28), t('MOTOR TYPE', 175, 28), t('X DIM', 248, 28), t('Y DIM', 285, 28), t('LOAD (#)', 330, 28),
      ...rows.flatMap((r, i) => [t(r[0], 90, 40 + i * 8, 30, 6), t(r[1], 175, 40 + i * 8, 40, 6), t(r[2], 248, 40 + i * 8, 16, 6), t(r[3], 285, 40 + i * 8, 20, 6), t(r[4], 330, 40 + i * 8, 14, 6)])]
    const s = readPointSchedule(texts)!
    expect(s.points).toHaveLength(3)
    expect(s.unit).toBe('lb')
    expect(s.points[2]).toMatchObject({ name: 'S25', motor: '2 Ton-Down' })
    expect(s.points[2].loadKg).toBeCloseTo(737.1, 0)
    expect(s.points[0].y).toBeCloseTo(-50.6, 1)
  })
})
