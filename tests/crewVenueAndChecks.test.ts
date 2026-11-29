import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { Script } from 'node:vm'
import { analyse } from '../src/renderer/src/engine/analysis'
import { makeArray, makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'
import { addDependency, setTaskDone, waitingFor, type LoadInTask } from '../src/renderer/src/engine/loadIn'
import { comparePatch, parsePatchCsv, readPatchFile } from '../src/renderer/src/engine/consoleCompare'
import { applyVenue, captureVenue } from '../src/renderer/src/engine/venueTemplates'
import { caseLabels, labelSheets } from '../src/renderer/src/export/productionReports'
import { exportCrewView } from '../src/renderer/src/export/crewView'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { attachmentPages } from '../src/renderer/src/lib/paperwork'
import { blockedFixture } from '../src/renderer/src/engine/fixtureClearance'
import { defaultAudio, elementsWorld, splGrid } from '../src/renderer/src/engine/acoustics'
import { defaultPower, planPower } from '../src/renderer/src/engine/power'
import { ledCanvas } from '../src/renderer/src/engine/ledCanvas'
import { ledBuild } from '../src/renderer/src/engine/led'
import { SPEAKER_TYPES } from '../src/renderer/src/library/builtin'

describe('crew, venue and working checks', () => {
  it('blocks circular work dependencies and reopens dependent checks', () => {
    const a: LoadInTask = { id: 'a', title: 'Rig motors', department: 'Rigging', after: [] }
    const b: LoadInTask = { id: 'b', title: 'Install wall', department: 'Video', after: [] }
    const tasks = [a, b]
    expect(addDependency(tasks, b, a.id)).toBe(true)
    expect(addDependency(tasks, a, b.id)).toBe(false)
    expect(waitingFor(tasks, b)).toEqual(['a'])
    expect(setTaskDone(tasks, 'b', true)).toBe(false)
    setTaskDone(tasks, 'a', true)
    expect(setTaskDone(tasks, 'b', true)).toBe(true)
    setTaskDone(tasks, 'a', false)
    expect(b.done).toBe(false)
  })

  it('adds independent venue geometry and installs house circuits only when requested', () => {
    const original = newProject()
    original.objects.push(makeBox('Venue stage', { x: 0, y: 0, z: 1 }, { x: 7, y: 5, z: 2 }))
    original.power = { houseOn: true, house: [{ name: 'House LX', amps: 16, phase: 'L1' }] }
    const template = captureVenue(original, { name: 'Town Hall', id: 'template', access: 'Dock 3', reviewed: '2026-11-29' })
    const next = newProject()
    expect(applyVenue(next, template, () => 'new-id', false)).toBe(true)
    expect(next.venueReference).toMatchObject({ access: 'Dock 3', reviewed: '2026-11-29' })
    expect(next.power?.house?.some((h) => h.name === 'House LX')).not.toBe(true)
    expect(next.objects[0].id).toBe('new-id')
    expect(applyVenue(next, template, () => 'new-id', true)).toBe(false)
    const withHouse = newProject()
    applyVenue(withHouse, template, () => 'new-id', true)
    expect(withHouse.power?.house?.[0].name).toBe('House LX')
  })

  it('compares console CSV and MVR without requiring embedded fixture profiles', async () => {
    const p = newProject()
    const typeId = Object.keys(p.fixtureTypes)[0]
    p.objects.push(makeFixture(p, typeId, { x: 1, y: 0, z: 2 }, { fid: 11, universe: 1, address: 1 }))
    const csv = parsePatchCsv('Previous Fixture ID,Fixture ID,Position,Universe,Address,X_mm,Y_mm,Z_mm\r\n11,12,"LX, A",2,100,1000,2000,3000')
    expect(comparePatch(p, csv)[0].changes.map((x) => x.key)).toEqual(['fid', 'position', 'patch', 'pos'])
    const zip = new JSZip()
    zip.file('GeneralSceneDescription.xml', '<GeneralSceneDescription><Scene><Layers><Layer><ChildList><Fixture><FixtureID>11</FixtureID><Addresses><Address break="0">513</Address></Addresses></Fixture></ChildList></Layer></Layers></Scene></GeneralSceneDescription>')
    const rows = await readPatchFile('desk.mvr', await zip.generateAsync({ type: 'uint8array' }))
    expect(comparePatch(p, rows)[0].changes[0]).toMatchObject({ key: 'patch', incoming: '2.001' })
  })

  it('builds QR labels and a self-contained crew document with shared codes', () => {
    const p = newProject()
    p.name = 'Show </script>'
    const fixture = makeFixture(p, Object.keys(p.fixtureTypes)[0], { x: 0, y: 0, z: 0 }, { fid: 42, address: 12 })
    p.objects.push(fixture)
    const labels = caseLabels(p, [], [fixture.id], false)
    expect(labelSheets(p, labels, 'compact', true)).toContain('<svg')
    const view = exportCrewView(p, [])
    expect(view).toContain(labels[0].code)
    expect(view).toContain('\\u003c/script>')
    const code = view.split('</script><script>')[1].split('</script>')[0]
    expect(() => new Script(code)).not.toThrow()
  })

  it('adds the source filename and sheet count to imported paperwork', () => {
    const p = newProject()
    const pages = attachmentPages([{ id: 'pdf', name: 'Dock <plan>.pdf', pages: ['data:image/png;base64,AA==', 'data:image/png;base64,AQ=='] }])
    const out = buildPdfHtml(p, analyse(p, []), ['schedule'], {}, [], [pages[1]])
    expect(out).toContain('Dock &lt;plan&gt;.pdf')
    expect(out).toContain('source page 2 of 2')
    expect(out).toContain('2 of 2')
    expect(out).toContain('data:image/png;base64,AQ==')
  })

  it('catches moving-head overlap and a truss without a connected support', () => {
    const p = newProject()
    const type = Object.values(p.fixtureTypes).find((ft) => ft.cls === 'moving')!
    const a = makeFixture(p, type.id, { x: 0, y: 1, z: 4 })
    const b = makeFixture(p, type.id, { x: .1, y: 1, z: 4 })
    const truss = makeTruss('global-f34', { x: -2, y: 0, z: 6 }, 5, 'Unsupported')
    p.objects.push(a, b, truss)
    expect(blockedFixture(p, b)?.id).toBe(a.id)
    const warnings = analyse(p, []).warnings
    expect(warnings.some((w) => w.id === a.id && w.level === 'error' && w.text.includes('no truss or hoist connection'))).toBe(true)
    expect(warnings.some((w) => w.id === truss.id && w.text.includes('no connected motors'))).toBe(true)
  })

  it('balances house circuits across phases when suitable outlets are available', () => {
    const p = newProject()
    p.power = { ...defaultPower(), houseOn: true, distroOn: false, groupBy: 'type', house: [
      { name: 'A', amps: 16, phase: 'L1' }, { name: 'B', amps: 16, phase: 'L1' },
      { name: 'C', amps: 16, phase: 'L2' }, { name: 'D', amps: 16, phase: 'L3' }
    ] }
    for (let i = 0; i < 3; i++) {
      const o = makeBox('Load ' + i, { x: i, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })
      o.powerW = 2000
      p.objects.push(o)
    }
    const totals = planPower(p).totals.phaseA
    expect(totals.L1).toBeCloseTo(totals.L2)
    expect(totals.L3).toBeGreaterThan(0)
  })

  it('applies cardioid rear attenuation without narrowing an omnidirectional sub', () => {
    const p = newProject()
    const sub = SPEAKER_TYPES.find((s) => s.kind === 'sub' && s.maxSpl)!
    const a = makeArray(sub.id, { x: 0, y: 0, z: 0 }, 1, 0, 'Sub')
    a.stack = true
    p.objects.push(a)
    const [source] = elementsWorld(a, [])
    p.settings.audio = { ...defaultAudio(), splFreq: 'sub', listenZ: source.pos.z,
      audience: { x0: source.pos.x, x1: source.pos.x + 10, y0: source.pos.y - 10, y1: source.pos.y + 10 } }
    const omni = splGrid(p, [], 20)
    expect(omni.data[0]).toBeCloseTo(omni.data[2])
    a.subPattern = 'cardioid'
    const cardioid = splGrid(p, [], 20)
    expect(cardioid.data[0] - cardioid.data[2]).toBeGreaterThan(14)
  })

  it('calculates split-wall gaps and respects the number of installed shared processor ports', () => {
    const p = newProject()
    const screen = (name: string, x: number) => makeBox(name, { x, y: 0, z: 1 }, { x: 1, y: .1, z: 1 }, 'screen')
    const left = screen('Left', 0), right = screen('Right', 1.5)
    const dataRuns = [0, 1, 2, 3].map((cell) => ({ id: 'r' + cell, name: 'Run ' + cell, cells: [cell] }))
    left.led = { panelId: 'generic-500', processorId: 'novastar-mctrl600', canvasProcessorCount: 1, dataRuns }
    right.led = { panelId: 'generic-500', canvasLeader: left.id, dataRuns }
    p.objects.push(left, right)
    const plan = ledCanvas(p, right.id)!
    expect(plan.gaps[0].horizontal).toBe(ledBuild(left)!.resW / 2)
    expect(plan.raster.w).toBe(2.5 * ledBuild(left)!.resW)
    expect(plan.ports.outputs).toHaveLength(4)
    expect(plan.warnings.some((w) => w.includes('not connected'))).toBe(true)
  })
})
