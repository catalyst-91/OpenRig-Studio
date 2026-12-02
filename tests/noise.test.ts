import { describe, expect, it } from 'vitest'
import { A_WEIGHT, bearingOf, fromBearing, noiseCsv, noiseSettings, predictNoise, spectrumAt, noiseSources, weighted } from '../src/renderer/src/engine/noise'
import { makeArray, newProject } from '../src/renderer/src/lib/store'
import type { Project } from '../src/renderer/src/lib/types'

function festival(): Project {
  const p = newProject()
  p.objects.push(makeArray('la-k2', { x: -8, y: 1, z: 10 }, 12, 0, 'PA L'), makeArray('la-k2', { x: 8, y: 1, z: 10 }, 12, 0, 'PA R'))
  p.settings.audio = { listenZ: 1.6, temperatureC: 20, haasMs: 0, audience: { x0: -30, x1: 30, y0: -60, y1: -3 }, showSpl: false, splFreq: 'broadband' }
  return p
}

describe('off-site noise', () => {
  it('converts bearings both ways', () => {
    for (const b of [0, 45, 135, 270]) {
      const q = fromBearing(b, 500, 200)
      expect(bearingOf(q.x, q.y, 200)).toBeCloseTo(b, 6)
    }
    // the audience direction
    expect(fromBearing(200, 100, 200).y).toBeCloseTo(-100)
    // stage left (+X) is 90° anticlockwise of the audience
    expect(bearingOf(100, 0, 180)).toBeCloseTo(90)
  })

  it('ties the model to the mix level and falls away with distance, louder in front than behind', () => {
    const p = festival()
    p.noise = { fohA: 100, receivers: [
      { id: 'f', name: 'Front farm', x: 0, y: -400, z: 1.5, limitA: 65 },
      { id: 'b', name: 'Behind', x: 0, y: 400, z: 1.5, limitA: 65 },
      { id: 'far', name: 'Village', x: 0, y: -1500, z: 1.5, limitA: 55, limitC: 70 }
    ] }
    const s = noiseSettings(p)
    const src = noiseSources(p, [])
    expect(weighted(spectrumAt(src, s.foh, s.ground), A_WEIGHT) + predictNoise(p).offsetA).toBeCloseTo(100, 6)
    const r = predictNoise(p)
    const [f, b, far] = r.receivers
    expect(f.A).toBeGreaterThan(b.A + 6)
    expect(far.A).toBeLessThan(f.A - 10)
    expect(f.A).toBeGreaterThan(55)
    expect(f.A).toBeLessThan(85)
    expect(far.C - far.A).toBeGreaterThan(5) // low frequency carries
    expect(f.dominant).toBeTruthy()
    expect(noiseCsv(r).split('\n')[0]).toMatch(/^Receiver,Distance m/)
  })

  it('suggests a lower mix level, and a PA turn for a receiver off to one side', () => {
    const p = festival()
    p.noise = { fohA: 103, receivers: [{ id: 'h', name: 'House', x: -260, y: -260, z: 1.5, limitA: 60 }] }
    const r = predictNoise(p)
    expect(r.receivers[0].status).toBe('over')
    expect(r.fohMaxA!).toBeLessThan(103)
    expect(r.suggestions.some((x) => x.text.startsWith('Or hold the mix position'))).toBe(true)
    const turn = r.suggestions.find((x) => x.yaw)
    if (turn) expect(turn.audienceDb!).toBeLessThan(1.5)
  })

  it('reports no sources without a PA', () => {
    expect(predictNoise(newProject()).noSources).toBe(true)
  })
})
