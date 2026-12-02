import { describe, expect, it } from 'vitest'
import { cableDrop, GEN_SIZES_KVA, planGenerator } from '../src/renderer/src/engine/generator'
import { makeFixture, makeHoist, newProject } from '../src/renderer/src/lib/store'

function rig(n: number, w = 600) {
  const p = newProject()
  const type = Object.keys(p.fixtureTypes)[0]
  p.fixtureTypes[type] = { ...p.fixtureTypes[type], powerW: w }
  for (let i = 0; i < n; i++) p.objects.push(makeFixture(p, type, { x: -6 + (12 * i) / Math.max(1, n - 1), y: 4, z: 7 }, { fid: 100 + i }))
  return p
}

describe('generator sizing', () => {
  it('sizes from the patched load and picks a standard set', () => {
    const p = rig(40)
    const r = planGenerator(p)
    expect(r.showKW).toBeCloseTo(24, 0)
    expect(r.requiredKVA).toBeGreaterThanOrEqual(r.showKVA / 0.8)
    expect(GEN_SIZES_KVA).toContain(r.sizeKVA)
    expect(r.sizeKVA).toBeGreaterThanOrEqual(r.requiredKVA)
    expect(r.fuelDayL).toBeGreaterThan(0)
    expect(r.feeders.length).toBeGreaterThan(0)
    expect(r.feeders.every((f) => f.lengthM > 15)).toBe(true)
  })
  it('chain hoists at load-in can drive the size up', () => {
    const p = rig(4, 300)
    for (let i = 0; i < 8; i++) p.objects.push(makeHoist('h1000-d8p', { x: i, y: 0, z: 8 }, 'M' + i))
    const r = planGenerator(p)
    expect(r.motorStartKVA).toBeGreaterThan(50)
    expect(r.sizeKVA).toBeGreaterThanOrEqual(r.motorStartKVA / 2)
  })
  it('redundancy doubles the sets and volt drop scales with length', () => {
    const p = rig(20)
    p.generator = { redundancy: 'dual' }
    expect(planGenerator(p).count).toBe(2)
    expect(cableDrop(16, 50, 100, 230, true)).toBeCloseTo(2 * cableDrop(16, 50, 50, 230, true), 6)
    // 63 A over 50 m of 16 mm²: 2.4 mV/A/m × 63 × 50 / 400 V ≈ 1.9 %
    expect(cableDrop(16, 63, 50, 230, true)).toBeCloseTo((2.4 * 63 * 50) / 1000 / (230 * Math.sqrt(3)) * 100, 6)
  })
})
