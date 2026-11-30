import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { analyse } from '../src/renderer/src/engine/analysis'
import { createLinks, previewLinkedLayout } from '../src/renderer/src/engine/linkedLayout'
import { roofOptions } from '../src/renderer/src/engine/roofOptions'
import { prepareCrewMarkups } from '../src/renderer/src/engine/fieldWork'
import { buildProcessorMap, processorMapZip } from '../src/renderer/src/export/ledProcessorMap'
import { plotSvg } from '../src/renderer/src/export/plot'
import { makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('linked layout and field tools', () => {
  it('centres a linked truss and spreads its mounted fixtures when resizing a stage', () => {
    const p = newProject()
    const stage = makeBox('Stage', { x: 0, y: 2, z: 1 }, { x: 6, y: 4, z: 1 })
    const t = makeTruss('global-f34', { x: -3, y: 2, z: 5 }, 6)
    const lights = [1, 5].map((station, i) => makeFixture(p, Object.keys(p.fixtureTypes)[0], { x: station - 3, y: 2, z: 5 },
      { fid: i + 1, trussMount: { trussId: t.id, chord: 'bottom-far', station } }))
    p.objects.push(stage, t, ...lights)
    p.layoutLinks = createLinks(p, stage.id, [t.id], 'width', () => 'width')
    let linkNumber = 0
    p.layoutLinks = createLinks(p, t.id, lights.map((o) => o.id), 'spread', () => 'spread-' + ++linkNumber)
    expect(() => createLinks(p, t.id, [stage.id], 'offset', () => 'cycle')).toThrow('loop')
    const after = previewLinkedLayout(p, stage.id, { pos: { ...stage.pos, x: 1 }, yaw: 0, width: 8, inset: .4 })
    expect(after.objects[1]).toMatchObject({ length: 8, pos: { x: -3, y: 2, z: 5 } })
    expect(after.objects[2].trussMount?.station).toBeCloseTo(.4)
    expect(after.objects[3].trussMount?.station).toBeCloseTo(7.6)
    expect(t.length).toBe(6)
  })

  it('compares two roof picks, separates incomplete points, and flags insufficient ratings', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { x: -3, y: 2, z: 5 }, 6)
    p.objects.push(t)
    p.underlays.push({ id: 'roof', name: 'Roof', kind: 'dxf', offset: { x: 0, y: 2 }, rotation: 0, z: 0, visible: true, opacity: 1, color: '#fff',
      rigPoints: [-2, 0, 2].map((x, i) => ({ id: 'roof-' + i, label: 'Pick ' + i, source: 'symbol', selected: true, x, y: 0, heightM: 9, maxKg: x === 0 ? undefined : 500 })) })
    const picks = roofOptions(p, t.id, 6, 'h500-d8p', [])
    expect(picks.incomplete).toHaveLength(1)
    expect(picks.options).toHaveLength(1)
    expect(picks.options[0].errors).toEqual([])
    expect(picks.options[0].picks.every((pick) => pick.chain > 0 && pick.reaction > 0 && pick.demand > pick.reaction)).toBe(true)
    p.underlays[0].rigPoints![0].maxKg = 1
    expect(roofOptions(p, t.id, 6, 'h500-d8p', []).options[0].errors.join()).toContain('exceeds the 1 kg limit')
  })

  it('exports shared-raster rotated cabinets, gaps, run order and assigned ports', async () => {
    const p = newProject()
    const left = makeBox('Left', { x: -1, y: 3, z: 2 }, { x: 1, y: .1, z: .5 }, 'screen')
    const right = makeBox('Right', { x: 1, y: 3, z: 2 }, { x: 1, y: .1, z: .5 }, 'screen')
    left.led = { panelId: 'roe-bp2v2', processorId: 'novastar-ku20' }
    right.led = { panelId: 'roe-bp2v2', canvasLeader: left.id, receiverRotation: 90 }
    p.objects.push(left, right)
    const map = buildProcessorMap(p, right)
    expect(map.gaps[0].horizontal).toBe(352)
    expect(map.cabinets[3]).toMatchObject({ id: '2-A2', x: 704, y: 176, rotation: 90 })
    expect(map.cabinets.every((c) => c.primary && c.sequence)).toBe(true)
    const zip = await JSZip.loadAsync(await processorMapZip(map))
    expect(await zip.file('Numbered cabinet pattern.svg')?.async('text')).toContain('2-A2')
    expect(await zip.file('Cabinet map.csv')?.async('text')).toContain('Primary')
  })

  it('includes the route and numbered markers in the drawing', () => {
    const p = newProject()
    const points = [{ x: -30, y: -15, z: 0 }, { x: 20, y: 10, z: 0 }]
    const svg = plotSvg(p, analyse(p, []), { kind: 'rigging', width: 500, height: 400, route: points,
      marks: points.map((pos, i) => ({ id: 'point-' + i, pos, name: 'Waypoint ' + i })) })
    expect(svg).toContain('<polyline')
    expect(svg).toContain('data-mark-id="point-1"')
  })

  it('stages only new matching notes from an issued report and drops unsafe photos', () => {
    const p = newProject()
    const box = makeBox('Stage', { x: 0, y: 0, z: 0 }, { x: 6, y: 4, z: 1 })
    p.objects.push(box)
    const note = { id: 'new', objectId: box.id, note: 'Confirm position', photo: 'data:image/svg+xml;base64,AA==' }
    const report = { sourceShow: p.name, show: p.name + ' · R01', revision: 'R01',
      markups: [note, note, { ...note, id: 'missing', objectId: 'missing' }] }
    const incoming = prepareCrewMarkups(p, report)
    expect(incoming).toMatchObject({ duplicates: 1, missing: 1, rows: [{ id: 'new', revision: 'R01', photo: undefined }] })
    p.fieldWork = { markups: [{ ...incoming.rows[0], reviewed: true }] }
    expect(prepareCrewMarkups(p, report).rows).toEqual([])
    expect(() => prepareCrewMarkups(p, { ...report, sourceShow: 'Wrong show' })).toThrow('this show')
  })
})
