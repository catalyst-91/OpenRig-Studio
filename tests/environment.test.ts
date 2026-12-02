import { describe, expect, it } from 'vitest'
import { solarPosition, sunAt } from '../src/renderer/src/engine/weather'

describe('sun position', () => {
  it('matches known values', () => {
    // London, summer solstice, solar noon ≈ 13:02 BST: about 62° up, due south
    const a = solarPosition('2026-06-21', 13.03, 51.5, -0.12, 1)
    expect(a.elevation).toBeGreaterThan(61); expect(a.elevation).toBeLessThan(63)
    expect(Math.abs(a.azimuth - 180)).toBeLessThan(3)
    // Sydney, winter solstice noon: about 32° up, due north
    const b = solarPosition('2026-06-21', 11.95, -33.87, 151.21, 10)
    expect(b.elevation).toBeGreaterThan(31); expect(b.elevation).toBeLessThan(34)
    expect(Math.min(b.azimuth, 360 - b.azimuth)).toBeLessThan(4)
    // below the horizon at midnight
    expect(solarPosition('2026-03-20', 0, 51.5, 0, 0).elevation).toBeLessThan(-30)
  })
  it('turns the sun into the stage frame', () => {
    // audience to the south (bearing 180): a noon sun in the south sits towards the audience (−Y)
    const s = sunAt(13.03, { lat: 51.5, lon: -0.12, date: '2026-06-21', utcOffset: 1, audienceBearing: 180 })
    expect(s.y).toBeLessThan(-0.4); expect(Math.abs(s.x)).toBeLessThan(0.05)
    // audience to the north: the same sun is behind the stage (+Y)
    expect(sunAt(13.03, { lat: 51.5, lon: -0.12, date: '2026-06-21', utcOffset: 1, audienceBearing: 0 }).y).toBeGreaterThan(0.4)
  })
})
