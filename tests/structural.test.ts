import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { bridleChecks, continuousChains, solveChains } from '../src/renderer/src/engine/structural'
import { makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('structural checks', () => {
  it('solves a straight run of joined truss as one beam: middle motors take more', () => {
    const p = newProject()
    const pieces = [0, 3, 6].map((x, i) => makeTruss('global-f34', { x, y: 0, z: 6 }, 3, 'T' + (i + 1)))
    const hoists = [0, 3, 6, 9].map((x, i) => makeHoist('h500', { x, y: 0, z: 6.2 }, 'M' + (i + 1)))
    p.objects.push(...pieces, ...hoists)
    expect(continuousChains(p)).toHaveLength(1)
    const a = analyse(p)
    const [run] = solveChains(p, a)
    expect(run.share).toHaveLength(4)
    const [m1, m2, m3, m4] = run.share.map((s) => s.continuousKg)
    expect(m2 / m1).toBeCloseTo(1.1 / 0.4, 1) // three equal spans under even load: 0.4 / 1.1 / 1.1 / 0.4 wL
    expect(m3).toBeCloseTo(m2, 3); expect(m4).toBeCloseTo(m1, 3)
    const total = run.share.reduce((s, x) => s + x.continuousKg, 0)
    expect(Math.abs(total - run.beam.totalKg)).toBeLessThan(0.5)
    // piece by piece, a motor on a joint carries both pieces' ends: 0.5 / 1.0 / 1.0 / 0.5 wL
    const simple = run.share.map((s) => s.simpleKg)
    expect(Math.abs(simple.reduce((a, b) => a + b, 0) - total)).toBeLessThan(0.5)
    expect(m2).toBeGreaterThan(simple[1] * 1.05)
    expect(run.notes.join(' ')).toMatch(/M2 carries \d+% more/)
  })

  it('flags a wide bridle', () => {
    const p = newProject()
    const h = makeHoist('h500', { x: 0, y: 0, z: 6 }, 'B1')
    h.suspension = 'bridle2'
    h.legs = [{ anchor: { x: -4, y: 0, z: 7 }, material: 'steel', wllKg: 2000 }, { anchor: { x: 4, y: 0, z: 7 }, material: 'steel', wllKg: 2000 }] as typeof h.legs
    h.apexZ = 6.8
    p.objects.push(h, makeTruss('global-f34', { x: -1, y: 0, z: 5.8 }, 2, 'T'))
    const checks = bridleChecks(p, analyse(p))
    expect(checks).toHaveLength(1)
    expect(checks[0].issues.some((i) => i.level === 'error')).toBe(true)
  })
})
