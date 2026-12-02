import { describe, expect, it } from 'vitest'
import { analyse, winchTruss } from '../src/renderer/src/engine/analysis'
import { checkKinetic, footprint, kineticState, newArray, newKey, patchCsv, positionCsv, usableDrop, winches } from '../src/renderer/src/engine/kinetics'
import { planPower } from '../src/renderer/src/engine/power'
import { shapeGeometry } from '../src/renderer/src/views/KineticArrays'
import { SHAPES } from '../src/renderer/src/engine/kinetics'
import { makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

function rig() {
  const p = newProject()
  const t = makeTruss('global-f34', { x: -6, y: 4, z: 9 }, 12, 'Kinetic truss')
  p.objects.push(t, makeHoist('h1000-d8p', { x: -5.5, y: 4, z: 9.3 }, 'K1'), makeHoist('h1000-d8p', { x: 5.5, y: 4, z: 9.3 }, 'K2'))
  const a = newArray(p, { x: 0, y: 4, z: 8.8 })
  a.rows = 1; a.cols = 11; a.universe = 5
  p.kinetics = [a]
  return { p, t, a }
}

describe('kinetic arrays', () => {
  it('lays out and patches winches across universes', () => {
    const { a } = rig()
    a.rows = 20; a.cols = 10; a.pixels = 30; a.colourMode = 'rgb'
    const ws = winches(a)
    expect(footprint(a)).toBe(93)
    expect(ws[0]).toMatchObject({ universe: 5, address: 1 })
    expect(ws[5]).toMatchObject({ universe: 6, address: 1 }) // 5 × 93 fit in a universe
    expect(patchCsv(a).split('\n')).toHaveLength(201)
  })
  it('formations stay inside the travel and fade from one to the next', () => {
    const { a } = rig()
    a.keys = [{ ...newKey(0, 'flat'), level: 0 }, { ...newKey(10, 'flat'), level: 1, fade: 4 }]
    const u = usableDrop(a)
    expect(kineticState(a, 5)[0].drop).toBeCloseTo(0)
    expect(kineticState(a, 12)[0].drop).toBeCloseTo(u / 2)
    expect(kineticState(a, 20)[0].drop).toBeCloseTo(u)
    a.keys = [{ ...newKey(0, 'wave-x'), level: 0.5, amp: 1 }]
    for (const t of [0, 1.3, 7]) for (const s of kineticState(a, t)) { expect(s.drop).toBeGreaterThanOrEqual(0); expect(s.drop).toBeLessThanOrEqual(u + 1e-9) }
    expect(positionCsv(a, 5, 0, 2).split('\n')).toHaveLength(12)
  })
  it('loads the truss, counts power, and flags overload, clashes and speed', () => {
    const { p, t, a } = rig()
    const base = analyse({ ...p, kinetics: [] })
    const with_ = analyse(p)
    expect(with_.trusses[t.id].loads.filter((l) => l.id.includes(':k'))).toHaveLength(11)
    expect(with_.totals.flownKg - base.totals.flownKg).toBeCloseTo(11 * (4 + 1.5), 0)
    expect(planPower(p).loads.some((l) => l.name.startsWith('Kinetic array'))).toBe(true)
    const att = (pos: { x: number; y: number; z: number }) => winchTruss(p.objects.filter((o) => o.kind === 'truss') as never, pos)?.t.id
    expect(checkKinetic(p, a, att).map((c) => c.text)).toEqual([])
    a.elementKg = 9; a.sizeM = 1.2
    a.keys = [{ ...newKey(0, 'checker'), rate: 2, amp: 1 }]
    const texts = checkKinetic(p, a, att).map((c) => c.text).join(' ')
    expect(texts).toMatch(/over the winch/); expect(texts).toMatch(/touch/); expect(texts).toMatch(/m\/s/)
  })
  it('builds every shape hanging from its top', () => {
    for (const s of SHAPES) { const g = shapeGeometry(s.id, 0.5); g.computeBoundingBox(); expect(g.boundingBox!.max.z).toBeCloseTo(0, 5) }
  })
})
