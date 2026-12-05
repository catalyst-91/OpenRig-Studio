import { describe, expect, it } from 'vitest'
import { advanceRoomHaze, ROOM_HAZE_DEFAULTS, roomHazeRate, SFX_DEFAULTS, sfxKindOf } from '../src/renderer/src/engine/sfx'
import { makeBox, newProject, useStore } from '../src/renderer/src/lib/store'

describe('atmospheric previz', () => {
  it('initialises catalogue units in old projects without starting them', () => {
    const project = newProject()
    const box = makeBox('Antari Z-350 Fazer', { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })
    box.effectId = 'z350'
    project.objects.push(box)
    useStore.getState().loadProject(project)
    expect(box.sfx).toMatchObject({ kind: 'haze', on: false })
    expect(sfxKindOf('Fog')).toBe('fog')
    expect(sfxKindOf('Low fog')).toBe('low-fog')
  })

  it('scales accumulation by output and room volume and clears by half-life', () => {
    const settings = ROOM_HAZE_DEFAULTS
    const full = roomHazeRate(SFX_DEFAULTS.haze, 5)
    expect(roomHazeRate({ ...SFX_DEFAULTS.haze, output: 25 }, 5)).toBeCloseTo(full / 4)
    const density = advanceRoomHaze(0, 10, full, settings)
    expect(density).toBeGreaterThan(.2)
    expect(advanceRoomHaze(0, 10, full, { ...settings, volumeM3: 6000 })).toBeCloseTo(density / 2)
    expect(advanceRoomHaze(density, settings.halfLifeS, 0, settings)).toBeCloseTo(density / 2)
    expect(advanceRoomHaze(density, 120, full * 10, settings)).toBe(1)
  })

  it('stops CO₂ emission at the selected burst length', () => {
    const co2 = { ...SFX_DEFAULTS.co2, burst: 1 }
    expect(roomHazeRate(co2, .5)).toBeGreaterThan(0)
    expect(roomHazeRate(co2, 1)).toBe(0)
  })
})
