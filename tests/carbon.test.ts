import { describe, expect, it } from 'vitest'
import { carbonCsv, carbonReport, carbonSettings } from '../src/renderer/src/engine/carbon'
import { makeArray, makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { Project } from '../src/renderer/src/lib/types'

function show(): Project {
  const p = newProject()
  p.objects.push(makeTruss('global-f34', { x: -6, y: 2, z: 8 }, 12, 'LX1'), makeHoist('h1000-d8p', { x: -5.5, y: 2, z: 8.3 }, 'M1'), makeHoist('h1000-d8p', { x: 5.5, y: 2, z: 8.3 }, 'M2'))
  const ft = Object.keys(p.fixtureTypes)[0]
  for (let i = 0; i < 10; i++) p.objects.push(makeFixture(p, ft, { x: -5 + i, y: 2, z: 7.8 }, { fid: 101 + i, universe: 1, address: 1 + i * 30 }))
  p.objects.push(makeArray('la-k2', { x: -9, y: 0, z: 9 }, 10, 0, 'PA L'))
  return p
}

describe('carbon report', () => {
  it('adds up power, haulage, crew and hotels, and per guest', () => {
    const p = show()
    p.carbon = { crew: 10, crewKm: 100, carShare: 2, hotelNights: 2, guests: 500, haulKm: 200, vans: 0, extra: [{ id: 'x', name: 'Printed signage', qty: 20, unit: 'm²', kgPerUnit: 3 }] }
    const r = carbonReport(p)
    const by = (c: string) => r.rows.filter((x) => x.category === c).reduce((t, x) => t + x.kg, 0)
    expect(by('Power')).toBeCloseTo(r.energy.fuelL * 2.66, 6)
    expect(by('Haulage')).toBeCloseTo(r.trucks * 400 * 0.95, 6)
    expect(by('Crew travel')).toBeCloseTo(5 * 200 * 0.17, 6)
    expect(by('Hotels')).toBe(10 * 2 * 14)
    expect(by('Other')).toBe(60)
    expect(r.totalKg).toBeCloseTo(r.rows.reduce((t, x) => t + x.kg, 0), 6)
    expect(r.perGuestKg).toBeCloseTo(r.totalKg / 500, 6)
    expect(r.trucks).toBeGreaterThanOrEqual(1)
    expect(r.departments.find((d) => d.name === 'Lighting')!.kw).toBeGreaterThan(0)
    expect(carbonCsv(r)).toMatch(/^Category,Item,Quantity,kg CO2e/)
  })

  it('suggests HVO and grid over diesel, and HVO is lower', () => {
    const p = show()
    const diesel = carbonReport(p)
    expect(diesel.savings.some((x) => x.text.includes('HVO'))).toBe(true)
    p.carbon = { source: 'hvo' }
    const hvo = carbonReport(p)
    expect(hvo.rows[0].kg).toBeLessThan(diesel.rows[0].kg / 5)
    expect(carbonSettings(p).factors.dieselL).toBe(2.66)
  })
})
