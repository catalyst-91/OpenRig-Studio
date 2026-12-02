import { describe, expect, it } from 'vitest'
import { shareSheetScale, siblingSheets } from '../src/renderer/src/engine/venueDrawing'
import type { Underlay } from '../src/renderer/src/lib/types'

const sheet = (name: string, ratio: number, confidence: 'high' | 'low', w = 1190, applied: 'detected' | 'entered' = confidence === 'high' ? 'detected' : 'entered'): Underlay => ({
  id: name, name, kind: 'pdf', widthM: w * 0.0254 / 72 * ratio, heightM: 842 * 0.0254 / 72 * ratio, offset: { x: 0, y: 0 }, rotation: 0, z: 0, opacity: 1, visible: true, color: '#fff',
  pdfSet: { file: 'set.pdf', page: 1, widthPt: w, heightPt: 842 }, venueEvidence: { kind: 'plan' } as Underlay['venueEvidence'],
  venueDrawing: { marks: [{ id: 'm', kind: 'chair', label: 'c', source: 'symbol', x: 1, y: 1 }], scale: { confidence, ratio, applied, entered: 100, candidates: [] } }
})

describe('sharing a scale across a PDF set', () => {
  it('rescales a low-confidence sheet to the confirmed ratio and leaves other page sizes alone', () => {
    const a = sheet('Floor', 200, 'high'); a.venueDrawing!.scaleConfirmed = true
    const b = sheet('Roof', 100, 'low'), c = sheet('Detail', 100, 'low', 842)
    expect(siblingSheets([a, b, c], a).map((u) => u.id)).toEqual(['Roof'])
    expect(shareSheetScale(a, b)).toBe('applied')
    expect(b.venueDrawing!.scale!.ratio).toBeCloseTo(200, 6)
    expect(b.widthM).toBeCloseTo(a.widthM!, 6)
    expect(b.venueDrawing!.marks[0].x).toBeCloseTo(2, 6)
    expect(b.venueDrawing!.scale!.fromSheet).toBe('Floor')
  })
  it('keeps a sheet whose own reliable reading is a different scale', () => {
    const a = sheet('Floor', 200, 'high'), d = sheet('Stage detail', 50, 'high')
    expect(shareSheetScale(a, d)).toBe('differs')
    expect(d.venueDrawing!.scale!.ratio).toBe(50)
  })
})
