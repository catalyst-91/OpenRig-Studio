import { describe, expect, it } from 'vitest'
import { drawingChanges, outlineDeviation } from '../src/renderer/src/engine/rigChanges'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { Underlay } from '../src/renderer/src/lib/types'

const sheet = (id: string, roomW: number, doorX: number, pointX: number, maxKg = 500): Underlay => ({
  id, name: id, kind: 'pdf', offset: { x: 0, y: 0 }, rotation: 0, z: 0, opacity: 1, visible: true, color: '#fff', widthM: 40, heightM: 30,
  rigPoints: [{ id: id + 'p', label: 'RP1', x: pointX, y: 0, source: 'label', maxKg }],
  venueDrawing: {
    room: { outline: [{ x: -roomW / 2, y: -8 }, { x: roomW / 2, y: -8 }, { x: roomW / 2, y: 8 }, { x: -roomW / 2, y: 8 }], source: 'detected' },
    marks: [{ id: id + 'd', kind: 'door', label: 'Door 1', source: 'symbol', x: doorX, y: -8, width: 1.8, angle: 0 }]
  }
})

describe('revised drawing comparison', () => {
  it('measures how far an outline moved', () => {
    const a = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }]
    const b = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 5 }, { x: 0, y: 5 }]
    expect(outlineDeviation(a, b).max).toBeCloseTo(1, 2)
    expect(outlineDeviation(a, a).max).toBe(0)
  })

  it('lists motors on a moved point, rig left outside a narrower room and a deck blocking a moved door', () => {
    const p = newProject()
    const original = sheet('A', 20, 0, 2), revised = sheet('B', 16, 5, 2.6, 400)
    p.underlays.push(original, revised)
    const h = { ...makeHoist('h500', { x: 2, y: 0, z: 8 }, 'M1'), housePointId: 'Ap' }
    const t = makeTruss('global-f34', { x: 6, y: 3, z: 7 }, 3, 'Side truss') // reaches x = 9, outside the 8 m half-width
    const deck = makeBox('Riser', { x: 5, y: -7.2, z: 0.3 }, { x: 2, y: 1, z: 0.6 }, 'deck')
    p.objects.push(h, t, deck)
    const r = drawingChanges(p, original, revised)
    expect(r.points.rows[0].status).toBe('Changed')
    expect(r.affected.find((a) => a.id === h.id)?.reason).toMatch(/moved 600 mm/)
    expect(r.affected.find((a) => a.id === t.id)?.reason).toMatch(/outside the revised room/)
    expect(r.affected.find((a) => a.id === deck.id)?.reason).toMatch(/blocks Door 1/)
    expect(r.outlines[0].max).toBeCloseTo(2, 1)
    expect(r.marks.changes.map((c) => c.status).sort()).toEqual(['added', 'missing']) // a numbered door 5 m away is a different door
  })
})
