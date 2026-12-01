import { inferFurniture, wallOutline } from '../src/renderer/src/engine/venueFurniture'
import { describe, expect, it } from 'vitest'
import { calibrateVenueSheet, inferVenueMarks, nearbyReviewedPoint, type PdfPlanShape } from '../src/renderer/src/engine/venueDrawing'
import { identifyNativeDrawing } from '../src/renderer/src/library/nativeDrawing'
import { newProject } from '../src/renderer/src/lib/store'
import type { Underlay } from '../src/renderer/src/lib/types'

const shape = (x: number, y: number, w: number, h: number, style: Partial<PdfPlanShape>) => ({ x, y, w, h, complexity: 13, ...style })
const scan = (paths: PdfPlanShape[], labels: Parameters<typeof inferVenueMarks>[1] = []) => {
  let id = 0
  return inferVenueMarks(paths, labels, 842, 595, () => 'mark-' + ++id)
}
const sheet = (id: string): Underlay => ({
  id, name: id, kind: 'pdf', widthM: 30, heightM: 20, rotation: 0, offset: { x: 0, y: 0 }, z: 0, opacity: 1, visible: true, color: '#fff',
  venueDrawing: { marks: [{ id: 'point', kind: 'rig-point', x: 2, y: 1, label: 'Rig point 1', source: 'symbol' }],
    bar: { from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, divisions: 8 } }
})

describe('venue drawing review', () => {
  it('recognises a barred CAD symbol cluster without interpreting partitions or the legend sample as equipment', () => {
    const blue = '#0000ff', orange = '#ffaa00', black = '#000000'
    const paths = [
      shape(200, 100, .9, 43, { stroke: blue }), shape(200, 152, .9, 43, { stroke: blue }),
      shape(415, 100, .9, 43, { stroke: blue, dashed: true }), shape(415, 151, .9, 43, { stroke: blue, dashed: true }),
      shape(195, 113, 11, 11, { stroke: blue, complexity: 28 }),
      shape(195, 157, 10, 10, { fill: '#ffd5ab' }),
      shape(197.5, 92.5, 5, 5, { fill: orange }),
      shape(195, 95, 10, 0, { stroke: black, complexity: 6 }), shape(200, 90, 0, 10, { stroke: black, complexity: 6 }),
      shape(45, 458, 5, 5, { fill: orange }),
      shape(42, 460.5, 11, 0, { stroke: black }), shape(47.5, 455, 0, 11, { stroke: black }),
      ...Array.from({ length: 8 }, (_, i) => shape(30 + i * 16, 400 + (i % 2) * 8, 16, 8, { fill: black }))
    ]
    const result = scan(paths, [{ text: 'Projection screen', x: 310, y: 220 }])
    expect(result.bar).toEqual({ from: { x: 30, y: 408 }, to: { x: 158, y: 408 }, divisions: 8 })
    expect(result.marks.map((m) => m.kind).sort()).toEqual(['lighting-bar', 'pa', 'projector', 'rig-point', 'screen'])
    expect(result.marks.find((m) => m.kind === 'lighting-bar')).toMatchObject({ x: 200.45, y: 147.5, width: 95, angle: 90 })
    expect(result.marks.find((m) => m.kind === 'screen')).toMatchObject({ source: 'label', x: 310, y: 220 })
  })

  it('scales positions and reference geometry without permitting scale edits after approval', () => {
    const source = sheet('drawing'), bar = source.venueDrawing!.bar!
    calibrateVenueSheet(source, bar.from, bar.to, 8)
    expect(source.widthM).toBe(60)
    expect(source.venueDrawing!.marks[0]).toMatchObject({ x: 4, y: 2 })
    expect(source.venueDrawing!.bar?.to.x).toBe(8)
    expect(source.venueDrawing!.scaleConfirmed).toBe(true)
    source.venueDrawing!.marks[0].imported = true
    expect(() => calibrateVenueSheet(source, bar.from, bar.to, 8)).toThrow('before accepting')
  })

  it('finds overlapping house symbols across registered drawings', () => {
    const project = newProject()
    const original = sheet('original'), next = sheet('next')
    original.rigPoints = [{ id: 'hp1', label: 'HP 1', source: 'symbol', x: 2, y: 1, maxKg: 100, heightM: 6, selected: true }]
    next.offset.x = .05
    project.underlays.push(original, next)
    expect(nearbyReviewedPoint(project, next, next.venueDrawing!.marks[0])?.point.id).toBe('hp1')
    next.offset.x = 1
    expect(nearbyReviewedPoint(project, next, next.venueDrawing!.marks[0])).toBeUndefined()
  })

  it('identifies native header families and rejects renamed drawings', () => {
    const bytes = (text: string) => new TextEncoder().encode(text)
    expect(identifyNativeDrawing('hall.VWX', bytes('\0VectorWorks 203\0'))).toBe('vwx')
    expect(identifyNativeDrawing('hall.VVN', bytes('\0CAST Common Header\0WygR35_Vivien2025\0'))).toBe('vvn')
    expect(identifyNativeDrawing('hall.VVN', bytes('CAST Common Header Wysiwyg file'))).toBeUndefined()
    expect(identifyNativeDrawing('hall.vwx', bytes('%PDF-1.7'))).toBeUndefined()
  })
})

describe('venue furniture and walls', () => {
  it('keeps curved and traced wall outlines within their picked bounds', () => {
    const a = { x: -15, y: -10 }, b = { x: 15, y: 10 }
    const oval = wallOutline([a, b], 'oval')
    expect(oval).toHaveLength(48)
    expect(Math.min(...oval.map((p) => p.x))).toBe(-15)
    expect(Math.max(...oval.map((p) => p.y))).toBe(10)
    expect(wallOutline([a, b], 'trace')).toEqual([])
    expect(wallOutline([a, b], 'rectangle')).toHaveLength(4)
  })

  it('ignores a lone round decoration but keeps repeated banquet outlines', () => {
    const shape = { x: 240, y: 220, w: 11.5, h: 13.2, complexity: 132, stroke: '#000000' }
    expect(inferFurniture([shape], 842, 595)).toEqual([])
    const furniture = inferFurniture(Array.from({ length: 5 }, (_, i) => ({ ...shape, x: shape.x + i * 24 })), 842, 595)
    expect(furniture.map((f) => f.kind)).toEqual(Array(5).fill('table'))
  })
})
