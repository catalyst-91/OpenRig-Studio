import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { beatLock } from '../src/renderer/src/engine/beatTempo'
import { analyse } from '../src/renderer/src/engine/analysis'
import { effectProfile, syncEffectFixtures } from '../src/renderer/src/engine/effectPatch'
import { planPower } from '../src/renderer/src/engine/power'
import { resizeRigSpan, rigConnections } from '../src/renderer/src/engine/rigLayout'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { exportCSV, placeholderGdtf } from '../src/renderer/src/export/console'
import { makeBox, makeFixture, makeFocus, makeTruss, newProject, useStore } from '../src/renderer/src/lib/store'

describe('audio tempo', () => {
  it('locks to consistent beats and expires when the signal stops', () => {
    const times = [0, .5, 1.01, 1.49, 2, 2.51, 3]
    expect(beatLock(times, 3.1)?.bpm).toBeCloseTo(120)
    expect(beatLock(times, 5.1)).toBeUndefined()
    expect(beatLock([0, .26, .81, 1.56, 1.98], 2)).toBeUndefined()
  })
})

describe('truss resizing', () => {
  const projectWithRuns = () => {
    const p = newProject()
    const a = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 5 }, 4, 'Main')
    const b = makeTruss('prolyte-h30v', { x: 4, y: 0, z: 5 }, 3, 'Extension')
    p.objects = [a, b]
    return { p, a, b }
  }

  it('can resize a span while leaving its connected truss in place', () => {
    const { p, a, b } = projectWithRuns()
    const graph = rigConnections(p, {})
    expect(resizeRigSpan(p, a, graph, 5, false).objects.find((o) => o.id === b.id)?.pos.x).toBe(4)
    expect(resizeRigSpan(p, a, graph, 5, true).objects.find((o) => o.id === b.id)?.pos.x).toBe(5)
  })

  it('automatically adjusts the joined neighbour without resizing both runs', () => {
    const { p, a, b } = projectWithRuns()
    const store = useStore.getState()
    store.loadProject(p)
    store.setUi({ trussResize: 'auto' })
    store.updateObj(a.id, { pos: { ...a.pos, x: -.12 } })
    store.checkResize(a.id)
    const [moved, resized] = useStore.getState().project.objects
    expect(moved).toMatchObject({ length: 4 })
    expect(resized).toMatchObject({ length: 3.12, pos: { x: 3.88 } })
    expect(useStore.getState().resizePrompt).toBeNull()
  })
})

describe('FX patch and paperwork', () => {
  it('keeps one physical load and exports the linked DMX fixture and custom channels', async () => {
    const p = newProject()
    const box = makeBox('Hazer Test', { x: 2, y: 0, z: .2 }, { x: .4, y: .3, z: .4 }, 'set')
    box.weightKg = 10
    box.powerW = 720
    box.circuit = 'House 2'
    const profile = effectProfile(box)
    profile.modes[0] = { name: 'Full', footprint: 2, channels: ['Fog Output', 'Fan Speed'] }
    p.fixtureTypes[profile.id] = profile
    const patch = makeFixture(p, profile.id, { x: 0, y: 0, z: 0 }, { effectFixtureFor: box.id, fid: 401, address: 19 })
    p.objects = [box, patch]
    syncEffectFixtures(p)
    expect(patch.pos).toEqual(box.pos)
    expect(planPower(p).totals.watts).toBe(720)
    expect(analyse(p).totals.groundKg).toBe(10)
    const csv = exportCSV(p)
    expect(csv).toContain('1: Fog Output; 2: Fan Speed,720,House 2')
    const gdtf = await JSZip.loadAsync(await placeholderGdtf(profile))
    expect(await gdtf.file('description.xml')?.async('string')).toContain('Pretty="Fog Output"')
    p.objects = [patch]
    syncEffectFixtures(p)
    expect(p.objects).toEqual([])
  })

  it('omits hidden objects from PDF output while preserving installed power and export focus', () => {
    const p = newProject()
    const box = makeBox('Excluded Test Fogger', { x: 0, y: 0, z: .2 }, { x: .5, y: .5, z: .4 }, 'set')
    box.hideFromPaperwork = true
    box.powerW = 900
    const focus = makeFocus({ x: 1, y: 1, z: 0 }, 'Visible Export Focus')
    p.objects = [box, focus]
    const html = buildPdfHtml(p, analyse(p), ['lighting', 'data-sources', 'power'], {}, [])
    expect(html).not.toContain(box.name)
    expect(html).toContain(focus.name)
    expect(html).toContain('0.90 kW')
    expect(p.objects).toHaveLength(2)
  })
})
