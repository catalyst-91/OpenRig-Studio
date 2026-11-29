import { describe, expect, it } from 'vitest'
import { analyse, arrayPickPoints } from '../src/renderer/src/engine/analysis'
import { makeArray, makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('standalone hoist suggestions', () => {
  it('offers support for a flown fixture, and counts the fixture against an accepted hoist', () => {
    const p = newProject()
    const pos = { x: 0, y: 0, z: 5 }
    const fixtureType = Object.keys(p.fixtureTypes)[0]
    const flown = makeFixture(p, fixtureType, pos)
    const floor = makeFixture(p, fixtureType, { ...pos, z: 0 })
    p.objects.push(flown, floor)
    const result = analyse(p)
    expect(result.standalonePicks[floor.id]).toBeUndefined()
    const [pick] = result.standalonePicks[flown.id]
    expect(pick.pos).toEqual(pos)
    const hoist = { ...makeHoist('h250-d8p', pick.pos), directLoadId: flown.id }
    p.objects.unshift(hoist)
    const supported = analyse(p)
    expect(supported.standalonePicks[flown.id]).toBeUndefined()
    expect(supported.attached[flown.id]).toBe(hoist.id)
    expect(supported.hoists[hoist.id].loadKg).toBe(pick.kg)
    expect(supported.warnings.some((w) => w.id === hoist.id && w.text.includes('verified roof point'))).toBe(true)
  })

  it('leaves a fixture near a truss to the truss workflow', () => {
    const p = newProject()
    const f = makeFixture(p, Object.keys(p.fixtureTypes)[0], { x: 1, y: 0.7, z: 5 })
    p.objects.push(f, makeTruss('global-f45-five', { x: 0, y: 0, z: 5 }, 3))
    expect(analyse(p).standalonePicks[f.id]).toBeUndefined()
  })

  it('offers the actual dual frame picks for an unsupported array', () => {
    const p = newProject()
    const a = makeArray('la-kara', { x: 2, y: 3, z: 7 }, 6, 30)
    a.pickMode = 'dual'
    a.pickSpacing = 0.7
    a.rot.z = 90
    p.objects.push(a)
    expect(analyse(p).standalonePicks[a.id].map((pick) => pick.pos)).toEqual(arrayPickPoints(a))
    p.objects.push(makeHoist('h500-d8p', arrayPickPoints(a)[0]))
    expect(analyse(p).standalonePicks[a.id]).toBeUndefined()
  })
})
