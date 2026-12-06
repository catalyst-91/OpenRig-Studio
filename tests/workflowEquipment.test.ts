import { describe, expect, it } from 'vitest'
import { artworkAspect, artworkMapping } from '../src/renderer/src/engine/artworkMapping'
import { fixtureMountRotation, mountingChords, nearestBottomChord, chordPosition } from '../src/renderer/src/engine/trussChords'
import { snapTrussAngle } from '../src/renderer/src/engine/rigLayout'
import { mergeMissingFixtureSpecs } from '../src/renderer/src/lib/fixtureAutoSpecs'
import { makeBox, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('video and truss workflow', () => {
  it('spans one video across both surfaces and includes the gap', () => {
    const first = makeBox('LED A', { x: -2, y: 0, z: 3 }, { x: 2, y: .15, z: 2 }, 'screen')
    first.media = { kind: 'video', brightness: 1, path: '/show/video.webm' }
    const second = makeBox('LED B', { x: 2, y: 0, z: 3 }, first.size, 'screen')
    second.artworkSourceId = first.id
    const a = artworkMapping(first, [first, second])
    const b = artworkMapping(second, [first, second])
    expect(a.size).toEqual([6, 2])
    expect(b.media).toBe(first.media)
    expect(a.centre).toEqual([-2, 0])
    expect(b.centre).toEqual([2, 0])
    expect(artworkAspect({ videoWidth: 1920, videoHeight: 1080 })).toBeCloseTo(16 / 9)
  })

  it('selects the nearest world-bottom chord and follows heading with rolled truss', () => {
    const t = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 5 }, 4)
    expect(nearestBottomChord(t, 2, { x: 2, y: 1, z: 5 })?.id).toBe('bottom-far')
    t.rot = { x: 180, y: 0, z: 0 }
    const chord = mountingChords(t, 'under')[0]
    expect(chord.z).toBeGreaterThan(0)
    const mount = { trussId: t.id, chord: chord.id, station: 2, followAngle: true }
    expect(chordPosition(t, mount)?.z).toBeLessThan(5 - chord.z)
    expect(fixtureMountRotation(t, mount).x).toBeCloseTo(0)
    expect(snapTrussAngle(44, 15)).toBe(45)
    expect(snapTrussAngle(-43, 90)).toBe(-0)
  })

  it('fills missing specs while preserving known figures and rejects estimated weights', () => {
    const source = Object.values(newProject().fixtureTypes)[0]
    const fixture = { ...source, weightKg: 4, weightEstimated: true, powerW: 700 }
    expect(mergeMissingFixtureSpecs(fixture, { ...source, weightKg: 20, weightEstimated: true, powerW: 900 }, 'Test GDTF')).toBe(false)
    expect(mergeMissingFixtureSpecs(fixture, { ...source, weightKg: 20, weightEstimated: false, powerW: 900 }, 'Test GDTF')).toBe(true)
    expect(fixture).toMatchObject({ weightKg: 20, powerW: 700, autoWeightSource: 'Test GDTF' })
  })
})
