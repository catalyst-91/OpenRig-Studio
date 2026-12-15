import { describe, expect, it } from 'vitest'
import { blockedFixture } from '../src/renderer/src/engine/fixtureClearance'
import { makeFixture, newProject } from '../src/renderer/src/lib/store'
import { fixtureControls } from '../src/renderer/src/library/fixtureControls'
import type { FixtureType } from '../src/renderer/src/lib/types'

const bar: FixtureType = {
  id: 'tilt-bar', source: 'gdtf-file', manufacturer: 'Example', name: 'Tilt bar',
  cls: 'bar', weightKg: 10, dims: { w: 1.08, d: .13, h: .39 },
  modes: [
    { name: 'Wash', footprint: 5, channels: ['Tilt', 'Tilt fine', 'Dimmer', 'Pixel 1 ColorAdd_R', 'Zoom'] },
    { name: 'Fixed', footprint: 2, channels: ['Dimmer', 'Shutter1Strobe'] },
  ],
}

describe('fixture controls', () => {
  it('uses the selected mode to show tilt, zoom and colour without unrelated optics', () => {
    expect(fixtureControls(bar, 'Wash')).toMatchObject({
      pan: false, tilt: true, zoom: true, rgb: true, gobo: false, iris: false, focus: false, shutters: false,
    })
    expect(fixtureControls(bar, 'Fixed')).toMatchObject({ tilt: false, zoom: false, rgb: false, shutters: false })
  })

  it('allows stacked tilt bars with vertical clearance while flagging neighbours in the same row', () => {
    const project = newProject()
    project.fixtureTypes[bar.id] = bar
    const first = makeFixture(project, bar.id, { x: 0, y: 0, z: 4.18 })
    const second = makeFixture(project, bar.id, { x: 0, y: 0, z: 3.35 })
    project.objects.push(first)
    expect(blockedFixture(project, second)).toBeUndefined()
    second.pos = { x: .7, y: 0, z: 4.18 }
    expect(blockedFixture(project, second)?.id).toBe(first.id)
  })
})
