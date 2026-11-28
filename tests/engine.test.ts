import { describe, it, expect } from 'vitest'
import { solveBeam, allowableForSpan } from '../src/renderer/src/engine/beam'
import { solveBridle, apexFromLegs, legsForApex, modeFactor, steelMakeUp, G } from '../src/renderer/src/engine/rigmath'

const EI = 2e6
describe('beam', () => {
  it('simply supported UDL matches wL/2, wL²/8, 5wL⁴/384EI', () => {
    const r = solveBeam({ length: 10, EI, udlKgPerM: 10, supports: [{ s: 0, id: 'a' }, { s: 10, id: 'b' }], loads: [] })
    expect(r.reactions[0].kg).toBeCloseTo(50, 3)
    expect(r.maxMomentKNm).toBeCloseTo((10 * G * 100) / 8 / 1000, 3)
    expect(r.maxDeflection).toBeCloseTo((5 * 10 * G * 1e4) / (384 * EI), 5)
  })
  it('centre point load gives PL/4 and PL³/48EI', () => {
    const r = solveBeam({ length: 8, EI, udlKgPerM: 0, supports: [{ s: 0, id: 'a' }, { s: 8, id: 'b' }], loads: [{ s: 4, kg: 100, id: 'p' }] })
    expect(r.maxMomentKNm).toBeCloseTo((100 * G * 8) / 4 / 1000, 3)
    expect(r.maxDeflection).toBeCloseTo((100 * G * 512) / (48 * EI), 6)
  })
  it('continuous 2-span UDL: middle reaction 5/4 wL (= 0.625 of total)', () => {
    const r = solveBeam({ length: 12, EI, udlKgPerM: 10, supports: [{ s: 0, id: 'a' }, { s: 6, id: 'b' }, { s: 12, id: 'c' }], loads: [] })
    expect(r.reactions.find((x) => x.id === 'b')!.kg).toBeCloseTo(75, 2)
    expect(r.reactions.find((x) => x.id === 'a')!.kg).toBeCloseTo(22.5, 2)
  })
  it('cantilever: overhang load lifts far support', () => {
    const r = solveBeam({ length: 6, EI, udlKgPerM: 0, supports: [{ s: 0, id: 'a' }, { s: 4, id: 'b' }], loads: [{ s: 6, kg: 100, id: 'p' }] })
    expect(r.reactions.find((x) => x.id === 'a')!.kg).toBeCloseTo(-50, 3)
    expect(r.reactions.find((x) => x.id === 'b')!.kg).toBeCloseTo(150, 3)
  })
  it('one support is unstable', () => {
    expect(solveBeam({ length: 3, EI, udlKgPerM: 5, supports: [{ s: 1, id: 'a' }], loads: [] }).ok).toBe(false)
  })
  it('allowable CPL governed by moment equals 4M/L', () => {
    const r = allowableForSpan(10, 'CPL', 10, 1000, 1e12, 0)
    expect(r.totalKg).toBeCloseTo((4 * 10 * 1000) / 10 / G, 1)
  })
})

describe('bridle', () => {
  it('symmetric 90° bridle: each leg 0.707 W', () => {
    const r = solveBridle([{ x: -5, y: 0, z: 10 }, { x: 5, y: 0, z: 10 }], { x: 0, y: 0, z: 5 }, 1000)
    expect(r.includedAngle).toBeCloseTo(90, 6)
    expect(r.legs[0].tensionKg).toBeCloseTo(707.107, 2)
    expect(r.legs[0].length * 1000).toBeCloseTo(7071.068, 2)
    expect(r.legs[0].horizontalKg).toBeCloseTo(500, 2)
  })
  it('asymmetric bridle balances vertical load', () => {
    const r = solveBridle([{ x: 0, y: 0, z: 12 }, { x: 6, y: 0, z: 12 }], { x: 2, y: 0, z: 9 }, 500)
    expect(r.legs[0].verticalKg + r.legs[1].verticalKg).toBeCloseTo(500, 3)
    expect(r.legs[0].horizontalKg).toBeCloseTo(r.legs[1].horizontalKg, 3)
  })
  it('apexFromLegs inverts legsForApex to the mm', () => {
    const a = { x: 1, y: 2, z: 15 }, b = { x: 9, y: 6, z: 14.2 }, apex = { x: 4.2, y: 3.6, z: 11.35 }
    const [la, lb] = legsForApex([a, b], apex)
    const p = apexFromLegs(a, b, la, lb)!
    expect(Math.abs(p.x - apex.x) * 1000).toBeLessThan(0.5)
    expect(Math.abs(p.z - apex.z) * 1000).toBeLessThan(0.5)
  })
  it('mode factors', () => {
    expect(modeFactor('choke', 'roundsling').factor).toBe(0.8)
    expect(modeFactor('basket', 'roundsling', 0).factor).toBe(2)
    expect(modeFactor('bridle2', 'wirerope', 50).factor).toBe(1)
    expect(modeFactor('bridle2', 'wirerope', 65).factor).toBe(0)
  })
  it('steel make-up leaves < 0.5 m deck chain', () => {
    const m = steelMakeUp(7.937)
    expect(m.deckChain).toBeGreaterThanOrEqual(0)
    expect(m.deckChain).toBeLessThan(0.5)
    expect(m.total + m.deckChain).toBeCloseTo(7.937, 6)
  })
})

import { checkPatch, autoPopulate, previewAddress } from '../src/renderer/src/engine/patchcheck'
import { newProject, makeFixture } from '../src/renderer/src/lib/store'

describe('patch', () => {
  it('auto-populate never splits a fixture across universes and checker is clean', () => {
    const p = newProject()
    for (let i = 0; i < 40; i++) p.objects.push(makeFixture(p, 'generic:spot', { x: i, y: 0, z: 6 }, { fid: 101 + i }))
    autoPopulate(p, null, { universe: 1, address: 1, order: 'fid', newUniversePerType: false, gap: 0, keepExisting: false })
    const fx = p.objects as any[]
    // 32ch: 16 per universe (512/32)
    expect(fx[15].universe).toBe(1)
    expect(fx[16].universe).toBe(2)
    expect(fx[16].address).toBe(1)
    const r = checkPatch(p)
    expect(r.issues.filter((i) => i.level === 'error')).toHaveLength(0)
  })
  it('flags overflow and overlap', () => {
    const p = newProject()
    const a = makeFixture(p, 'generic:spot', { x: 0, y: 0, z: 6 }, { fid: 1, universe: 1, address: 500 })
    p.objects.push(a)
    const b = makeFixture(p, 'generic:par', { x: 0, y: 0, z: 6 }, { fid: 2, universe: 1, address: 505 })
    p.objects.push(b)
    const r = checkPatch(p)
    expect(r.issues.some((i) => /past the end/.test(i.text))).toBe(true)
    expect(r.issues.some((i) => /overlaps/.test(i.text))).toBe(true)
    expect(previewAddress(p, a, 1, 490)).toMatch(/only 23 left/)
  })
})

import { speedOfSound, autoSplay, delayFor } from '../src/renderer/src/engine/acoustics'
import { makeArray } from '../src/renderer/src/lib/store'

describe('acoustics', () => {
  it('speed of sound ~343.2 m/s at 20°C', () => {
    expect(speedOfSound(20)).toBeCloseTo(343.2, 0)
  })
  it('auto-splay stays within limits and aims top box far', () => {
    const a = makeArray('la-k2', { x: 0, y: 0, z: 12 }, 12, 64)
    const r = autoSplay(a, [], 5, 50, 1.6)
    expect(r.splays.every((s) => s >= 0 && s <= 10)).toBe(true)
    expect(r.siteAngle).toBeGreaterThan(0)
    expect(r.splays[r.splays.length - 1]).toBeGreaterThanOrEqual(r.splays[0])
  })
  it('delay matches path difference to the measuring point', () => {
    const p = newProject()
    const main = makeArray('la-k2', { x: 0, y: 0, z: 10 }, 1, 0); main.splays = []; main.siteAngle = 0
    const del = makeArray('la-k2', { x: 0, y: -20, z: 10 }, 1, 0); del.splays = []; del.siteAngle = 0
    del.delayRefId = main.id
    p.objects.push(main, del)
    const r = delayFor(p, del, [])!
    expect(r.ms).toBeCloseTo(((r.dRef - r.dSelf) / speedOfSound(20)) * 1000, 6)
    expect(r.dRef - r.dSelf).toBeGreaterThan(17)
    expect(r.dRef - r.dSelf).toBeLessThan(20)
  })
})
