import { describe, expect, it } from 'vitest'
import { applyResizes, followResizes, gapResizes } from '../src/renderer/src/engine/trussResize'
import { breakdown, breakdownText, jointStations } from '../src/renderer/src/engine/trussSections'
import { makeTruss, newProject } from '../src/renderer/src/lib/store'

const T = 'prolyte-h30v'

describe('truss resize', () => {
  it('stretches a header when the upright it touches moves away', () => {
    const p = newProject()
    const header = makeTruss(T, { x: 0, y: 0, z: 5 }, 6, 'Header')
    const cube = makeTruss(T, { x: 6, y: 0, z: 5 }, 0.29, 'Cube'); cube.piece = 'cube'
    cube.pos = { x: 6, y: 0, z: 5 }
    p.objects = [header, cube]
    const prev = structuredClone(p)
    p.objects[1].pos = { x: 6.5, y: 0, z: 5 }
    const rs = followResizes(prev, p, cube.id)
    expect(rs).toHaveLength(1)
    expect(rs[0].to).toBeCloseTo(6.5)
    applyResizes(p, rs)
    expect((p.objects[0] as typeof header).length).toBeCloseTo(6.5)
  })
  it('moving the start end shifts pos and shortens', () => {
    const p = newProject()
    const a = makeTruss(T, { x: 0, y: 0, z: 5 }, 3, 'A')
    const b = makeTruss(T, { x: 3, y: 0, z: 5 }, 3, 'B')
    p.objects = [a, b]
    const prev = structuredClone(p)
    p.objects[0].pos = { x: 0.4, y: 0, z: 5 }
    const rs = followResizes(prev, p, a.id)
    expect(rs[0].to).toBeCloseTo(2.6)
    applyResizes(p, rs)
    expect(p.objects[1].pos.x).toBeCloseTo(3.4)
  })
  it('closes a near-miss inline gap', () => {
    const p = newProject()
    const a = makeTruss(T, { x: 0, y: 0, z: 5 }, 3, 'A')
    const b = makeTruss(T, { x: 3.12, y: 0, z: 5 }, 3, 'B')
    p.objects = [a, b]
    const rs = gapResizes(p, a.id)
    expect(rs).toHaveLength(1)
    expect(rs[0].to).toBeCloseTo(3.12)
  })
  it('ignores sideways moves', () => {
    const p = newProject()
    const a = makeTruss(T, { x: 0, y: 0, z: 5 }, 3, 'A')
    const b = makeTruss(T, { x: 3, y: 0, z: 5 }, 3, 'B')
    p.objects = [a, b]
    const prev = structuredClone(p)
    p.objects[1].pos = { x: 3, y: 1, z: 5 }
    expect(followResizes(prev, p, b.id)).toEqual([])
  })
})

describe('truss sections', () => {
  it('breaks 8.75 m into stock', () => {
    expect(breakdown(8.75).sections).toEqual([4, 4, 0.75])
    expect(breakdownText(6.12)).toBe('1 × 4 m + 1 × 2 m + 120 mm spacer')
    expect(jointStations(7)).toEqual([4])
  })
})
