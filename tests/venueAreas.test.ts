import { describe, expect, it } from 'vitest'
import { areaMarks } from '../src/renderer/src/engine/venueAreas'
import type { SheetText } from '../src/renderer/src/engine/sheetScale'

const PT = 0.0254 / 72, m = PT * 100 // 1:100
const text = (t: string, cx: number, cy: number, extra: Partial<SheetText> = {}): SheetText => ({ text: t, cx, cy, w: t.length * 5, h: 8, dir: 'h', source: 'pdf', ...extra })
let n = 0
const uid = () => 'id' + n++

describe('labelled venue areas', () => {
  it('reads bars, buffets, dance floors, photo booths and screens with their drawn boxes', () => {
    const texts = [text('Main Bar', 100, 100), text('BUFFET', 300, 100), text('Dance Floor', 500, 300), text('Photo Booth', 700, 100), text('LED Screen', 500, 40), text('Barcode', 50, 500)]
    const shapes = [
      { x: 40, y: 85, w: 120, h: 30, fill: '#ccc', complexity: 13 }, // bar 120 pt = 4.23 m
      { x: 200, y: 90, w: 200, h: 20, stroke: '#000', complexity: 13 }, // buffet, outlined only
      { x: 400, y: 200, w: 200, h: 200, stroke: '#000', complexity: 13 }, // dance floor 7 m square
      { x: 380, y: 30, w: 240, h: 20, fill: '#222', complexity: 13 } // screen
    ]
    const marks = areaMarks(texts, shapes, m, uid)
    const by = Object.fromEntries(marks.map((k) => [k.kind, k]))
    expect(Object.keys(by).sort()).toEqual(['bar', 'buffet', 'dance-floor', 'photo-booth', 'screen'])
    expect(by.bar.width! * m).toBeCloseTo(120 * m, 5)
    expect(by.bar.boxed).toBe(true)
    expect(by.buffet.width! * m).toBeCloseTo(200 * m, 5)
    expect(by['dance-floor'].width! * m).toBeCloseTo(200 * m, 5)
    expect(by['dance-floor'].height! * m).toBeCloseTo(200 * m, 5)
    expect(by['photo-booth'].boxed).toBe(false) // no box: default 2.4 m footprint
    expect(by['photo-booth'].width! * m).toBeCloseTo(2.4, 5)
    expect(by.screen.width! * m).toBeCloseTo(240 * m, 5)
  })

  it('sizes a rotated area from its bounding box', () => {
    const a = 30 * Math.PI / 180, w = 150, d = 40
    const bw = w * Math.cos(a) + d * Math.sin(a), bh = w * Math.sin(a) + d * Math.cos(a)
    const marks = areaMarks([text('Cocktail Bar', 200, 200, { angle: -30 })], [{ x: 200 - bw / 2, y: 200 - bh / 2, w: bw, h: bh, fill: '#ddd', complexity: 13 }], m, uid)
    expect(marks[0].width).toBeCloseTo(w, 3)
    expect(marks[0].height).toBeCloseTo(d, 3)
    expect(marks[0].angle).toBe(30)
  })
})
