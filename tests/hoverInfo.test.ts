import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { hoverInfo, powerIndex } from '../src/renderer/src/engine/hoverInfo'
import { newArray } from '../src/renderer/src/engine/kinetics'
import { planPower } from '../src/renderer/src/engine/power'
import { SPEAKER_TYPES } from '../src/renderer/src/library/builtin'
import { makeArray, makeBox, makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('hover readouts', () => {
  it('reports patch, power, weight and capacity for each kind', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { x: -6, y: 4, z: 8 }, 12, 'LX1')
    p.objects.push(t, makeHoist('h1000-d8p', { x: -5.5, y: 4, z: 8.3 }, 'M1'), makeHoist('h1000-d8p', { x: 5.5, y: 4, z: 8.3 }, 'M2'))
    const type = Object.keys(p.fixtureTypes)[0]
    for (let i = 0; i < 4; i++) p.objects.push(makeFixture(p, type, { x: -4 + i * 2, y: 4, z: 7.8 }, { fid: 101 + i, universe: 1 + (i % 2), address: 1 + i * 20 }))
    const spk = makeArray(SPEAKER_TYPES.find((s) => s.kind === 'line-array')!.id, { x: -9, y: 0, z: 9 }, 8, 50)
    const wall = makeBox('Centre LED', { x: 0, y: 7, z: 3 }, { x: 4, y: 0.1, z: 2.5 }, 'screen')
    wall.led = { panelId: 'generic-500' } as never
    p.objects.push(spk, wall)
    p.kinetics = [newArray(p, { x: 0, y: 4, z: 7.8 })]
    const a = analyse(p), pw = powerIndex(planPower(p))
    const row = (id: string, k: string) => hoverInfo(p, a, pw, id)?.rows.find((r) => r[0] === k)?.[1]
    expect(row(t.id, 'Universes')).toBe('1, 2')
    expect(row(t.id, 'Motors')).toBe('M1, M2')
    expect(row(t.id, 'Left')).toMatch(/kg more/)
    expect(row(t.id, 'On it')).toMatch(/^4 fixtures/)
    expect(row(p.objects[1].id, 'Hook load')).toMatch(/%/)
    expect(row(p.objects[3].id, 'DMX')).toMatch(/^1\.1 /)
    expect(row(spk.id, 'Weight')).toMatch(/kg/)
    expect(row(spk.id, 'Amps') ?? row(spk.id, 'Power')).toBeTruthy()
    expect(row(wall.id, 'Panels')).toMatch(/× /)
    expect(row(wall.id, 'Resolution')).toMatch(/px/)
    expect(row(`kin:${p.kinetics[0].id}:0`, 'DMX')).toMatch(/\d+\.1 · \d+ ch/)
    expect(row(`kin:${p.kinetics[0].id}:0`, 'Power')).toMatch(/W/)
  })
})
