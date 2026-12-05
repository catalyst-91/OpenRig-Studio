import { describe, expect, it } from 'vitest'
import { autoEffectOn, autoFixtureLook, AUTO_VIZ_DEFAULTS } from '../src/renderer/src/engine/autoViz'
import { SFX_DEFAULTS } from '../src/renderer/src/engine/sfx'
import { makeFixture, newProject } from '../src/renderer/src/lib/store'
import { previewEffectOn, stopAutoViz, useAutoViz } from '../src/renderer/src/lib/autoViz'

const object = makeFixture(newProject(), 'test', { x: 0, y: 0, z: 4 }, { beamColor: '#ffffff', tilt: 12 })
const fixture = { object, cls: 'moving' as const, pan: true, tilt: true, colour: true, strobe: true, pixels: 4, index: 0 }

describe('auto previz', () => {
  it('uses separate pixel looks and respects fixture capabilities and movement controls', () => {
    const look = autoFixtureLook(fixture, 1, AUTO_VIZ_DEFAULTS)
    expect(look.tilt).not.toBe(object.tilt)
    expect(look.pixels).toHaveLength(4)
    expect(autoFixtureLook({ ...fixture, pan: false }, 1, AUTO_VIZ_DEFAULTS).pan).toBe(object.pan)
    expect(look.pixels?.[0]?.color).not.toBe(look.pixels?.[1]?.color)
    expect(autoFixtureLook(fixture, 1, { ...AUTO_VIZ_DEFAULTS, beams: false }).tilt).toBe(object.tilt)
    expect(autoFixtureLook({ ...fixture, colour: false, pan: false, tilt: false }, 1, AUTO_VIZ_DEFAULTS))
      .toMatchObject({ color: object.beamColor, tilt: object.tilt, pan: object.pan })
  })

  it('makes flashes opt-in and limits automatic CO₂ to short bursts', () => {
    const strobe = { ...fixture, cls: 'strobe' as const }
    expect(autoFixtureLook(strobe, 6.667, AUTO_VIZ_DEFAULTS).intensity).toBe(0)
    expect(autoFixtureLook(strobe, 6.667, { ...AUTO_VIZ_DEFAULTS, strobes: true }).intensity).toBeGreaterThan(0)
    const options = { ...AUTO_VIZ_DEFAULTS, bpm: 60 }
    expect(autoEffectOn(SFX_DEFAULTS.co2, 23, options, 0)).toBe(false)
    expect(autoEffectOn(SFX_DEFAULTS.co2, 24, options, 0)).toBe(true)
    expect(autoEffectOn(SFX_DEFAULTS.co2, 26, options, 0)).toBe(false)
    expect(autoEffectOn(SFX_DEFAULTS.haze, 0, options, 0)).toBe(true)
    expect(autoEffectOn(SFX_DEFAULTS.flame, 24, options, 0)).toBe(false)
  })

  it('restores manual FX state when auto preview is stopped', () => {
    const effect = { ...SFX_DEFAULTS.haze, on: true }
    useAutoViz.setState({ running: true, effects: new Map([['hazer', false]]) })
    expect(previewEffectOn('hazer', effect, null)).toBe(false)
    stopAutoViz()
    expect(previewEffectOn('hazer', effect, null)).toBe(true)
  })
})
