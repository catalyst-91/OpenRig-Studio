import { describe, expect, it } from 'vitest'
import { cameraChecks, fov } from '../src/renderer/src/engine/cameras'
import { performerAt, presetPath, trackingCoverage, type Performer } from '../src/renderer/src/engine/tracking'
import { makeBox, makeFixture, newProject } from '../src/renderer/src/lib/store'

function stage() {
  const p = newProject()
  const type = Object.keys(p.fixtureTypes)[0]
  const a = makeFixture(p, type, { x: -4, y: 6, z: 8 }, { fid: 1 })
  const b = makeFixture(p, type, { x: 4, y: 6, z: 8 }, { fid: 2 })
  const pf: Performer = { id: 'pf1', name: 'Singer', color: '#f00', heightM: 1.75, path: [{ t: 0, x: -5, y: 3 }, { t: 10, x: 5, y: 3 }] }
  a.follow = pf.id; b.follow = pf.id
  p.objects.push(a, b)
  p.performers = [pf]
  return { p, a, b, pf }
}

describe('tracking', () => {
  it('interpolates the path and holds at the ends', () => {
    const { pf } = stage()
    expect(performerAt(pf, 5)).toEqual({ x: 0, y: 3, z: 0 })
    expect(performerAt(pf, -2).x).toBe(-5); expect(performerAt(pf, 99).x).toBe(5)
    expect(presetPath('circle', 10, 8, 30)).toHaveLength(13)
  })
  it('two fixtures cover an open stage; a solid wall makes a dead spot', () => {
    const { p } = stage()
    const open = trackingCoverage(p, { need: 2 })
    expect(open.performers[0].coveredPct).toBe(100)
    expect(open.fixtures.every((f) => f.maxPanSpeed > 0)).toBe(true)
    // a tall set piece between SL fixture and the SR end of the path
    const wall = makeBox('Flat', { x: -3, y: 4.5, z: 3 }, { x: 3, y: 0.2, z: 6 }, 'set', '#888', 'Set')
    p.objects.push(wall)
    const blocked = trackingCoverage(p, { need: 2 })
    expect(blocked.performers[0].coveredPct).toBeLessThan(100)
    expect(blocked.gaps[0].why).toMatch(/blocked by Flat/)
  })
})

describe('cameras', () => {
  it('field of view from sensor and lens', () => {
    const f = fov('ff', 36)
    expect(f.h).toBeCloseTo(53.13, 1)
  })
  it('flags mains flicker, LED banding and moiré', () => {
    const p = newProject()
    p.power = { voltage: 230 }
    const wall = makeBox('LED', { x: 0, y: 6, z: 3 }, { x: 6, y: 0.1, z: 3.5 }, 'screen', '#000', 'Video')
    wall.led = { panelId: '' }
    p.objects.push(wall)
    const cam = { id: 'c', name: 'FOH', pos: { x: 0, y: -20, z: 3 }, target: { x: 0, y: 6, z: 3 }, sensor: 'b4' as const, focalMm: 60, fps: 60, shutterDeg: 180, zoomMm: [8.5, 300] as [number, number] }
    const r = cameraChecks(p, cam, { ledRefreshHz: 960 })
    expect(r.inFrame.some((x) => x.name === 'LED')).toBe(true)
    // 1/120 s at 50 Hz mains = 0.83 pulses: flicker
    expect(r.issues.some((i) => /mains-driven sources may flicker/.test(i.text))).toBe(true)
    expect(r.issues.some((i) => /rolling bands/.test(i.text))).toBe(true)
    const ok = cameraChecks(p, { ...cam, fps: 50, shutterDeg: 180 }, { ledRefreshHz: 3840 })
    expect(ok.issues.some((i) => /flicker/.test(i.text))).toBe(false)
    expect(ok.personPctTight!).toBeGreaterThan(ok.personPct)
  })
})
