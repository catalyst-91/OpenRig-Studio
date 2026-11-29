import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { alignedUnderlay, fitAlignment, issueSignatures, substituteEquipment } from '../src/renderer/src/engine/issueTools'
import { compareFocus, comparePatch, readConsoleFile } from '../src/renderer/src/engine/consoleCompare'
import { analyse } from '../src/renderer/src/engine/analysis'
import { focusUuid, toUuid } from '../src/renderer/src/export/console'
import { printProof } from '../src/renderer/src/export/printProof'
import { makeFixture, makeFocus, newProject } from '../src/renderer/src/lib/store'
import type { Underlay } from '../src/renderer/src/lib/types'

describe('issue and review tools', () => {
  it('detects source changes and ignores updating the issue record itself', async () => {
    const p = newProject()
    const signatures = await issueSignatures(p, [])
    p.titleBlock.values.revision = 'R01'
    p.issues = [{ revision: 'R01', at: '', file: 'show.zip', signatures }]
    expect(await issueSignatures(p, [])).toEqual(signatures)
    p.objects.push(makeFocus({ x: 0, y: 0, z: 0 }))
    const updated = await issueSignatures(p, [])
    expect(updated.Console).not.toBe(signatures.Console)
  })

  it('fits rotation, scale and shift and retains house point ratings', () => {
    const fit = fitAlignment([
      { source: { x: 0, y: 0 }, target: { x: 4, y: 5 } },
      { source: { x: 1, y: 0 }, target: { x: 4, y: 7 } },
      { source: { x: 0, y: 1 }, target: { x: 2, y: 5 } }
    ], true)
    expect(fit.rms).toBeCloseTo(0)
    expect(fit.rotation).toBeCloseTo(90)
    expect(fit.scale).toBeCloseTo(2)
    const underlay: Underlay = { id: 'dxf', name: 'Floor plan', kind: 'dxf', offset: { x: 0, y: 0 }, rotation: 0, z: 0,
      opacity: 1, visible: true, color: '#fff', segments: { venue: [1, 0, 0, 1] },
      rigPoints: [{ id: 'rp1', x: 1, y: 2, label: 'RP1', source: 'label', maxKg: 500 }] }
    const aligned = alignedUnderlay(underlay, fit)
    expect(aligned.rigPoints?.[0]).toMatchObject({ x: 2, y: 4, maxKg: 500 })
    expect(aligned.segments?.venue).toEqual([2, 0, 0, 2])
  })

  it('previews a fixture replacement while detecting universe overflow', () => {
    const p = newProject()
    const fixture = makeFixture(p, 'generic:spot', { x: 0, y: 0, z: 2 }, { address: 510 })
    const short = { ...p.fixtureTypes[fixture.typeId], modes: [{ name: 'Short', footprint: 2 }] }
    p.fixtureTypes[fixture.typeId] = short
    p.fixtureTypes.long = { ...short, id: 'long', modes: [{ name: 'Long', footprint: 20 }] }
    fixture.mode = 'Short'
    p.objects.push(fixture)
    const preview = substituteEquipment(p, fixture.id, 'long', 'Long', [])
    expect(preview.after[0]).toBe('20 DMX slots')
    expect(preview.errors.length).toBeGreaterThan(0)
    expect(p.objects[0]).toMatchObject({ mode: 'Short' })
  })

  it('compares nested MVR focus coordinates and fixture assignments', async () => {
    const p = newProject()
    const focus = makeFocus({ x: 0, y: 0, z: 0 }, 'Old name')
    const fixture = makeFixture(p, 'generic:spot', { x: 0, y: 0, z: 0 }, { fid: 12 })
    p.objects.push(fixture, focus)
    const matrix = '{1,0,0}{0,1,0}{0,0,1}{1000,0,0}'
    const zip = new JSZip()
    zip.file('GeneralSceneDescription.xml', `<GeneralSceneDescription><Scene><Layers><Layer><Matrix>${matrix}</Matrix><ChildList>
      <Fixture uuid="${toUuid(fixture.id)}"><FixtureID>12</FixtureID><Focus>${focusUuid(focus)}</Focus></Fixture>
      <FocusPoint uuid="${focusUuid(focus)}" name="New name"><Matrix>${matrix}</Matrix></FocusPoint>
      </ChildList></Layer></Layers></Scene></GeneralSceneDescription>`)
    const incoming = await readConsoleFile('returned.mvr', await zip.generateAsync({ type: 'uint8array' }))
    expect(compareFocus(p, incoming.focuses)[0].changes).toEqual({ name: 'New name', pos: { x: 2, y: 0, z: 0 } })
    expect(comparePatch(p, incoming.rows)[0].changes).toContainEqual(expect.objectContaining({ key: 'focusId', change: { focusId: focus.id } }))
  })

  it('blocks scales that cannot fit and gives a physical 100 mm calibration line', () => {
    const p = newProject()
    const a = analyse(p)
    expect(printProof(p, a, [], 'rigging', 'A4', 20).html).toBeUndefined()
    const proof = printProof(p, a, [], 'rigging', 'A4', 150)
    expect(proof.html).toContain('@page{size:A4 landscape')
    expect(proof.html).toContain('M2 0v5m0-2.5h100')
  })
})
