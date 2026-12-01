import { describe, expect, it } from 'vitest'
import { detectConflicts, segmentDistance } from '../src/renderer/src/engine/conflicts'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

const T = 'prolyte-h30v'
const fresh = () => { const p = newProject(); p.objects = []; return p }

describe('geometric conflicts', () => {
  it('segment distance of crossing segments is the vertical offset', () => {
    const r = segmentDistance({ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, { x: 2, y: -2, z: 0.5 }, { x: 2, y: 2, z: 0.5 })
    expect(r.dist).toBeCloseTo(0.5)
    expect(r.s).toBeCloseTo(0.5)
  })
  it('flags trusses crossing mid-span', () => {
    const p = fresh()
    const a = makeTruss(T, { x: 0, y: 0, z: 6 }, 6, 'A')
    const b = makeTruss(T, { x: 3, y: -3, z: 6 }, 6, 'B'); b.rot.z = 90
    p.objects.push(a, b)
    expect(detectConflicts(p).some((c) => c.kind === 'intersect' && /crosses/.test(c.text))).toBe(true)
  })
  it('flags an unjoined inline gap and an overlap', () => {
    const p = fresh()
    p.objects.push(makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A'), makeTruss(T, { x: 3.1, y: 0, z: 6 }, 3, 'B'))
    expect(detectConflicts(p).some((c) => c.kind === 'join')).toBe(true)
    const q = fresh()
    q.objects.push(makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A'), makeTruss(T, { x: 2.5, y: 0, z: 6 }, 3, 'B'))
    expect(detectConflicts(q).some((c) => /overlaps/.test(c.text))).toBe(true)
  })
  it('flat joined trusses raise nothing', () => {
    const p = fresh()
    p.objects.push(makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A'), makeTruss(T, { x: 3, y: 0, z: 6 }, 3, 'B'))
    expect(detectConflicts(p)).toEqual([])
  })
  it('flags low headroom over a deck and truss through a deck', () => {
    const p = fresh()
    p.objects.push(makeBox('Deck', { x: 0, y: 0, z: 0.5 }, { x: 10, y: 8, z: 1 }))
    p.objects.push(makeTruss(T, { x: -3, y: 0, z: 2.8 }, 6, 'Low'))
    p.objects.push(makeTruss(T, { x: -3, y: 2, z: 0.5 }, 6, 'Buried'))
    const c = detectConflicts(p)
    expect(c.some((x) => x.kind === 'clearance' && x.text.startsWith('Low'))).toBe(true)
    expect(c.some((x) => x.kind === 'intersect' && x.text.startsWith('Buried'))).toBe(true)
  })
  it('flags a hoist hung upside down and broken references', () => {
    const p = fresh()
    const h = makeHoist('h500-d8p', { x: 0, y: 0, z: 8 }, 'H1', 6)
    h.supportTrussId = 'gone'
    p.objects.push(h)
    const c = detectConflicts(p)
    expect(c.some((x) => /upside down/.test(x.text))).toBe(true)
    expect(c.some((x) => x.kind === 'connection')).toBe(true)
  })
  it('flags exact duplicates', () => {
    const p = fresh()
    p.objects.push(makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A'), makeTruss(T, { x: 0, y: 0, z: 6 }, 3, 'A copy'))
    expect(detectConflicts(p).some((c) => c.kind === 'duplicate')).toBe(true)
  })
})
