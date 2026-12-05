import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { makeBox, makeFixture, makeFocus, makeTruss, newProject } from '../src/renderer/src/lib/store'
import { cableRun, captureDesign, pickList, switchDesign, type CableRoute } from '../src/renderer/src/engine/production'
import { caseLabels, crewSheets, labelSheets, pickListCsv } from '../src/renderer/src/export/productionReports'
import { focusPositionsCsv, ma3FocusCommands } from '../src/renderer/src/export/focusPositions'
import { exportMVR, importMVR } from '../src/renderer/src/export/console'
import { preflight } from '../src/renderer/src/engine/preflight'

describe('production planning', () => {
  it('includes vertical cable drops and slack without selecting stock above the run limit', () => {
    const p = newProject()
    const r: CableRoute = {
      id: 'one', name: 'C1', type: 'dmx', spec: '5-pin', from: 'FOH', to: 'LX1', quantity: 2,
      slackM: 1, limitM: 11,
      points: [{ pos: { x: 0, y: 0, z: 0 } }, { pos: { x: 0, y: 0, z: 4 } }, { pos: { x: 5, y: 0, z: 4 } }]
    }
    p.production = { routes: [r] }
    expect(cableRun(p, r)).toMatchObject({ routeM: 9, requiredM: 10, stockM: 10 })
    r.limitM = 9.9
    expect(cableRun(p, r)).toMatchObject({ overLimit: true, stockM: undefined })
    expect(preflight(p, []).find((f) => f.routeId === r.id)?.level).toBe('error')
  })

  it('tracks object anchors and keeps stock, spares and shortage counts linked to the specified cable', () => {
    const p = newProject()
    const anchor = makeBox('FOH', { x: 3, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })
    p.objects.push(anchor)
    const r: CableRoute = {
      id: 'route', name: 'C1', type: 'network', spec: 'EtherCON', from: 'FOH', to: 'Stage',
      quantity: 2, slackM: 0, points: [{ objectId: anchor.id, pos: { x: 0, y: 0, z: 0 } }, { pos: { x: 9, y: 0, z: 0 } }]
    }
    p.production = { routes: [r], stock: { 'Cables:EtherCON · 10 m': { available: 1, spare: 1, unitCost: 20 } } }
    expect(pickList(p, []).find((o) => o.group === 'Cables')).toMatchObject({ count: 2, total: 3, shortage: 2 })
    expect(pickListCsv(pickList(p, []), true)).toContain('EtherCON')
    anchor.pos.x = 6
    expect(cableRun(p, r).stockM).toBe(3)
    p.objects = []
    expect(cableRun(p, r).lostAnchor).toBe(true)
    expect(pickList(p, []).some((o) => o.group === 'Cables')).toBe(false)
  })

  it('keeps alternate designs editable and preserves shared stock on switch', () => {
    const p = newProject()
    const deck = makeBox('Main deck', { x: 0, y: 0, z: 0 }, { x: 6, y: 4, z: 0.5 })
    p.objects.push(deck)
    p.production = { stock: { cable: { available: 2 } } }
    const full = captureDesign(p)
    deck.size.x = 4
    const small = captureDesign(p)
    p.variants = [{ id: 'full', name: 'Full', design: full }, { id: 'small', name: 'Small', design: small }]
    p.activeVariant = 'small'
    const live = p.objects[0]
    if (live.kind === 'box') live.size.x = 3
    switchDesign(p, 'full')
    expect(p.objects[0]).toMatchObject({ size: { x: 6 } })
    expect(p.production.stock?.cable.available).toBe(2)
    switchDesign(p, 'small')
    expect(p.objects[0]).toMatchObject({ size: { x: 3 } })
  })

  it('renders a crew sheet and case label with fixture position and patch', () => {
    const p = newProject()
    const ft = Object.keys(p.fixtureTypes)[0]
    const truss = makeTruss('t', { x: 0, y: 0, z: 5 }, 4, 'LX 1')
    const fixture = makeFixture(p, ft, { x: 1, y: 0, z: 4.85 }, { fid: 77, address: 5, universe: 2 })
    fixture.position = 'LX 1'
    p.objects.push(truss, fixture)
    p.production = { cases: { [fixture.id]: 'LX Case <A>' } }
    const out = labelSheets(p, caseLabels(p, [], [fixture.id], false), 'compact')
    expect(out).toContain('LX Case &lt;A&gt;')
    expect(out).toContain('Fixture 77')
    expect(out).toContain('LX 1 · DMX 2.005')
    expect(crewSheets(p, [], [truss.id])).toContain('Checked by')
  })

  it('round-trips focus references and lighting positions, and exports position commands', async () => {
    const p = newProject()
    const ft = Object.keys(p.fixtureTypes)[0]
    const focus = { ...makeFocus({ x: 1.234, y: 2, z: 0.75 }, 'Downstage <A>'), id: 'focus-test' }
    const fixture = makeFixture(p, ft, { x: 1, y: 0, z: 4.85 }, { fid: 45, address: 6, universe: 2 })
    fixture.position = 'LX 2'
    fixture.focusId = focus.id
    p.objects.push(fixture, focus)
    const out = await exportMVR(p, [], 'ma3')
    const archive = await JSZip.loadAsync(out.data)
    expect(await archive.file('GeneralSceneDescription.xml')?.async('string')).toContain('<FocusPoint')
    const imported = await importMVR(out.data, newProject())
    const importedFocus = imported.objects.find((o) => o.kind === 'focus')
    expect(importedFocus).toMatchObject({ pos: focus.pos, name: focus.name })
    expect(imported.objects.find((o) => o.kind === 'fixture')).toMatchObject({ focusId: importedFocus?.id, position: 'LX 2' })
    expect(focusPositionsCsv(p)).toContain('"1.234","2","0.75","45"')
    expect(ma3FocusCommands(p, 901).text).toContain('Store Preset 2.901 /Selective')
    expect(ma3FocusCommands(p, 901).text).toContain('Attribute "X" At Absolute Physical 1.234')
    expect((await importMVR((await exportMVR(p, [], 'ma3', false)).data, newProject())).objects.some((o) => o.kind === 'focus')).toBe(false)
  })
})
