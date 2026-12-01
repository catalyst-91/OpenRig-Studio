import { describe, expect, it } from 'vitest'
import { align, arrayCopies, distribute, mirror, rotateZ } from '../src/renderer/src/engine/transforms'
import { snapObject, snapPoints } from '../src/renderer/src/engine/snapping'
import { cloneObject, makeBox, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { BoxObj } from '../src/renderer/src/lib/types'

const T = 'prolyte-h30v'
const boxes = () => {
  const p = newProject()
  p.objects = [makeBox('A', { x: 0, y: 0, z: 0.5 }, { x: 1, y: 1, z: 1 }), makeBox('B', { x: 3, y: 1, z: 1 }, { x: 2, y: 1, z: 2 }), makeBox('C', { x: 10, y: -1, z: 0.5 }, { x: 1, y: 1, z: 1 })]
  return p
}
const ids = (p: ReturnType<typeof newProject>) => p.objects.map((o) => o.id)

describe('transforms', () => {
  it('aligns bottoms and left edges', () => {
    const p = boxes()
    align(p, ids(p), 'z', 'min')
    expect(p.objects.map((o) => o.pos.z - (o as BoxObj).size.z / 2)).toEqual([0, 0, 0])
    align(p, ids(p), 'x', 'min')
    expect(p.objects.map((o) => o.pos.x - (o as BoxObj).size.x / 2)).toEqual([-0.5, -0.5, -0.5])
  })
  it('distributes centres evenly', () => {
    const p = boxes()
    distribute(p, ids(p), 'x')
    expect(p.objects.map((o) => o.pos.x).sort((a, b) => a - b)).toEqual([0, 5, 10])
  })
  it('mirrors across X about a line and flips truss direction', () => {
    const p = newProject()
    p.objects = [makeTruss(T, { x: 1, y: 0, z: 6 }, 4, 'T')]
    mirror(p, ids(p), 'x', 0)
    expect(p.objects[0].pos.x).toBeCloseTo(-1)
    expect(Math.abs(p.objects[0].rot.z)).toBeCloseTo(180)
  })
  it('rotates about the selection centre', () => {
    const p = newProject()
    p.objects = [makeBox('A', { x: -1, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }), makeBox('B', { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })]
    rotateZ(p, ids(p), 90)
    expect(p.objects[0].pos.y).toBeCloseTo(-1)
    expect(p.objects[1].pos.y).toBeCloseTo(1)
  })
  it('makes linear and polar arrays', () => {
    const p = newProject()
    p.objects = [makeBox('A', { x: 2, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })]
    const lin = arrayCopies(p, ids(p), { mode: 'linear', count: 4, step: { x: 1, y: 0, z: 0 } }, (o) => cloneObject(o))
    expect(lin.map((o) => o.pos.x)).toEqual([3, 4, 5])
    const pol = arrayCopies(p, ids(p), { mode: 'polar', count: 4, step: { x: 0, y: 0, z: 0 }, centre: { x: 0, y: 0, z: 0 }, angle: 360 }, (o) => cloneObject(o))
    expect(pol).toHaveLength(3)
    expect(pol[0].pos.y).toBeCloseTo(2)
  })
})

describe('snapping', () => {
  it('butts a moved truss onto another truss end', () => {
    const p = newProject()
    const a = makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A')
    const b = makeTruss(T, { x: 3.12, y: 0.05, z: 6 }, 3, 'B')
    p.objects = [a, b]
    const r = snapObject(p, b, b.pos, { grid: true, end: true, centre: true, chord: true, mount: true }, 0.05)
    expect(r.kind).toBe('end')
    expect(r.pos.x).toBeCloseTo(3)
    expect(r.pos.y).toBeCloseTo(0)
  })
  it('offers mounting positions clear of couplers', () => {
    const p = newProject()
    p.objects = [makeTruss(T, { x: 0, y: 0, z: 6 }, 6, 'A')]
    const pts = snapPoints(p, { grid: false, end: false, centre: false, chord: false, mount: true })
    expect(pts.length).toBeGreaterThan(10)
    // coupler at 4 m (4 m + 2 m sections): no clamp within 120 mm
    expect(pts.some((q) => Math.abs(q.pos.x - 4) < 0.1)).toBe(false)
  })
})
