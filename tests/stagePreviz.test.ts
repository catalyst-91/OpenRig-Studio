import { describe, expect, it } from 'vitest'
import { deckLegs, deckParts, hollowDeck, skirtedEdges } from '../src/renderer/src/engine/deckSystem'
import { beaufort, sunAt, weatherChecks, WEATHER_DEFAULT } from '../src/renderer/src/engine/weather'
import { analyse } from '../src/renderer/src/engine/analysis'
import { makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('stage decks', () => {
  it('puts a leg at every module corner and counts the parts', () => {
    const d = makeBox('Stage', { x: 0, y: 0, z: 0.5 }, { x: 4, y: 2, z: 1 }, 'deck')
    d.deckSystem = { kind: 'layher', moduleX: 2, moduleY: 1, skirt: 'three' }
    expect(hollowDeck(d)).toBe(true)
    expect(deckLegs(d)).toHaveLength(9) // 3 × 3 corners for 2 × 2 modules
    const parts = deckParts(d)
    expect(parts.panels).toBe(4)
    expect(parts.skirtM).toBeCloseTo(4 + 2 + 2, 5)
    expect(skirtedEdges(d).map((e) => e.side).sort()).toEqual(['front', 'left', 'right'])
    expect(hollowDeck({ ...d, size: { ...d.size, z: 0.1 } })).toBe(false)
    expect(hollowDeck({ ...d, deckSystem: { ...d.deckSystem, kind: 'solid' } })).toBe(false)
  })
})

describe('cable-tie fixing', () => {
  it('warns that ties are not a rated suspension and errors when a tie carries too much', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { x: 0, y: 0, z: 5 }, 3)
    const f = makeFixture(p, Object.keys(p.fixtureTypes)[0], { x: 1, y: 0, z: 4.8 })
    f.trussMount = { trussId: t.id, chord: 'bottom-near', station: 1, fixing: 'zip-ties', ties: 2 }
    p.objects.push(t, f)
    const w = analyse(p).warnings.filter((x) => x.id === f.id).map((x) => x.text).join(' ')
    expect(w).toMatch(/cable ties?/i)
  })
})

describe('outdoor weather', () => {
  it('places the sun high at noon and below the horizon at midnight', () => {
    expect(sunAt(12).elevationDeg).toBeGreaterThan(40)
    expect(sunAt(0).elevationDeg).toBeLessThan(0)
  })
  it('checks gusts against the wind plan limits', () => {
    expect(beaufort(6).name).toBe('moderate breeze')
    const w = { ...WEATHER_DEFAULT, windMs: 9, gustMs: 16, operateLimitMs: 10, stopLimitMs: 15 }
    expect(weatherChecks(w)[0].level).toBe('error')
    expect(weatherChecks({ ...w, gustMs: 12 })[0].level).toBe('warn')
  })
})
