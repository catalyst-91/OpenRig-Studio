import { describe, expect, it } from 'vitest'
import { detectScale, parseLength, parseRatio, ocrToSheetText, type SheetText } from '../src/renderer/src/engine/sheetScale'
import type { PdfPlanShape } from '../src/renderer/src/engine/venueDrawing'

const PT = 0.0254 / 72
const line = (x0: number, y0: number, x1: number, y1: number): PdfPlanShape => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), endpoints: [{ x: x0, y: y0 }, { x: x1, y: y1 }], stroke: '#000', complexity: 6 })
const txt = (text: string, cx: number, cy: number, w: number, h = 6, dir: 'h' | 'v' = 'h', source: 'pdf' | 'ocr' = 'pdf'): SheetText => ({ text, cx, cy, w, h, dir, source })

describe('length and ratio parsing', () => {
  it('reads metres, millimetres and OCR slips', () => {
    expect(parseLength('36.7m')).toBeCloseTo(36.7)
    expect(parseLength('24 500')).toBeCloseTo(24.5)
    expect(parseLength('12,000 mm')).toBeCloseTo(12)
    expect(parseLength('9,8 m')).toBeCloseTo(9.8)
    expect(parseLength('1177 Pax')).toBeNull()
    expect(parseLength('7')).toBeNull()
    expect(parseRatio('SCALE 1:200 @ A1')).toEqual({ n: 200, paper: 'A1' })
  })
})

describe('scale detection', () => {
  // a 1:350 plan: 36.7 m = 36.7 / (350 * PT) points
  const k = 350 * PT
  const L = 36.7 / k, V = 25.3 / k
  const shapes = [line(100, 500, 300 - 20, 500), line(300 + 20, 500, 100 + L, 500), line(600, 100, 600, 100 + V / 2 - 12), line(600, 100 + V / 2 + 12, 600, 100 + V)]
  it('measures a split dimension line around its label and agrees across directions', () => {
    const r = detectScale(shapes, [txt('36.7m', 300, 500, 30), txt('25.3m', 600, 100 + V / 2, 24, 6, 'v', 'ocr')], 842, 595)
    expect(r.best?.method).toBe('dimension')
    expect(r.best!.mPerPt / PT).toBeCloseTo(350, -1)
    expect(r.agreeing.length).toBe(2)
    expect(r.confidence).toBe('high')
  })
  it('reads a dimension label sitting above a continuous line', () => {
    const r = detectScale([line(100, 300, 100 + L, 300)], [txt('36 700', 100 + L / 2, 293, 32)], 842, 595)
    expect(r.best!.mPerPt / PT).toBeCloseTo(350, -1)
  })
  it('uses a numbered scale bar, including merged OCR runs', () => {
    const p = 1 / k // points per metre
    const bar = [txt('0', 50, 700, 4), txt('1', 50 + p, 700, 4), txt('2', 50 + 2 * p, 700, 4), txt('5', 50 + 5 * p, 700, 4), txt('10', 50 + 10 * p, 700, 8), txt('SCALE IN METRES', 80, 712, 60)]
    const r = detectScale([], bar, 842, 595)
    expect(r.best?.method).toBe('scale-bar')
    expect(r.best!.mPerPt / PT).toBeCloseTo(350, -1)
  })
  it('prefers agreeing evidence over a stray reading', () => {
    const r = detectScale(shapes, [txt('36.7m', 300, 500, 30), txt('25.3m', 600, 100 + V / 2, 24, 6, 'v'), txt('SCALE 1:100', 700, 560, 50)], 842, 595)
    expect(r.best!.mPerPt / PT).toBeCloseTo(350, -1)
    expect(r.candidates.some((c) => c.method === 'ratio' && !r.agreeing.includes(c))).toBe(true)
  })
  it('maps rotated OCR boxes back onto the page', () => {
    const [t] = ocrToSheetText([{ text: '25.3m', x: 0.45, y: 0.78, w: 0.03, h: 0.005 }], 842, 595, true)
    expect(t.dir).toBe('v')
    expect(t.cx).toBeCloseTo(0.7825 * 842, 0)
    expect(t.cy).toBeCloseTo((1 - 0.465) * 595, 0)
  })
})
