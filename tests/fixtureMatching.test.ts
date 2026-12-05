import { describe, expect, it } from 'vitest'
import { fixtureReplacementMode, sameFixtureModel } from '../src/renderer/src/engine/fixtureMatching'
import type { FixtureType } from '../src/renderer/src/lib/types'
import { ledBuild } from '../src/renderer/src/engine/led'
import { makeBox, makeFixture, newProject } from '../src/renderer/src/lib/store'

const profile: FixtureType = {
  id: 'beam', source: 'database', manufacturer: 'Robe', name: 'Mega Pointe', cls: 'moving',
  weightKg: 20, dims: { w: .3, d: .3, h: .4 }, modes: [{ name: 'Standard', footprint: 39 }],
}

describe('matching imported fixtures', () => {
  it('normalises the maker and model while keeping model variants distinct', () => {
    expect(sameFixtureModel(profile, { ...profile, manufacturer: 'Robe Lighting', name: 'Robin MegaPointe' })).toBe(true)
    expect(sameFixtureModel(profile, { ...profile, name: 'MegaPointe 2' })).toBe(false)
    expect(sameFixtureModel(profile, { ...profile, manufacturer: 'Another maker' })).toBe(false)
  })

  it('preserves the footprint of patched fixtures and skips ambiguous modes', () => {
    const project = newProject()
    project.fixtureTypes[profile.id] = profile
    const fixture = { ...makeFixture(project, profile.id, { x: 0, y: 0, z: 0 }), mode: 'Standard', address: 101 }
    const compatible = { name: 'Standard 16 bit', footprint: 39 }
    expect(fixtureReplacementMode(fixture, profile, { ...profile, modes: [compatible] })).toEqual(compatible)
    expect(fixtureReplacementMode(fixture, profile, { ...profile, modes: [{ name: 'Standard', footprint: 40 }] })).toBeUndefined()
    expect(fixtureReplacementMode(fixture, profile, { ...profile, modes: [compatible, { ...compatible, name: 'Extended' }] })).toBeUndefined()
  })
})

it('calculates the configured pixel count for a one metre video strip', () => {
  const strip = makeBox('Strip', { x: 0, y: 0, z: 0 }, { x: 1, y: .025, z: .025 }, 'screen')
  strip.led = { panelId: 'generic-pixel-strip', mount: 'floor', stripPixels: 96 }
  const result = ledBuild(strip)!
  expect([result.resW, result.resH]).toEqual([96, 1])
  expect(result.warnings).toContain('Strip: enter the measured maximum watts and strip weight before using the power or load totals.')
})
