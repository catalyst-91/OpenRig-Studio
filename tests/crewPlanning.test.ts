import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { audienceSightlines, cableOrder, changeoverRows, commissioningRows, dependencyOrder, fitThrough, rebookVenue, setoutRows, workDesign } from '../src/renderer/src/engine/crewPlanning'
import { makeLayeredPdf } from '../src/renderer/src/export/layeredPdf'
import { makeBox, makeFixture, makeHoist, newProject } from '../src/renderer/src/lib/store'
import type { VenueTemplate } from '../src/renderer/src/engine/venueTemplates'

const zero = { x: 0, y: 0, z: 0 }

describe('crew planning', () => {
  it('calculates baseline offsets, diagonals and measured tolerance', () => {
    const target = makeHoist('h500', { x: -3, y: 4, z: 5 }, 'Pick')
    const [row] = setoutRows({ origin: zero, baseline: { x: 0, y: 5, z: 0 }, tolerance: .01,
      readings: { [target.id]: { pos: { x: -3, y: 4.02, z: 5 } } } }, [target])
    expect(row).toMatchObject({ along: 4, left: 3, height: 5, fromA: 5, outside: true })
    expect(row.fromB).toBeCloseTo(Math.sqrt(10))
  })

  it('detects a moved object and orders dependencies without accepting a loop', () => {
    const box = makeBox('Deck', zero, { x: 1, y: 1, z: .3 })
    const moved = { ...box, pos: { ...zero, x: 2 } }
    expect(changeoverRows([box], [moved])[0].action).toBe('Move')
    expect(dependencyOrder(['video', 'rigging'], { video: ['rigging'] })).toEqual(['rigging', 'video'])
    expect(() => dependencyOrder(['video', 'rigging'], { video: ['rigging'], rigging: ['video'] })).toThrow('loop')
  })

  it('changes the commissioning fingerprint when the patch changes', () => {
    const p = newProject()
    const fixture = makeFixture(p, 'generic:spot', zero, { address: 25 })
    p.objects.push(fixture)
    const before = commissioningRows(p)[0]
    fixture.address = 26
    expect(commissioningRows(p)[0].fingerprint).not.toEqual(before.fingerprint)
  })

  it('takes off cable stock and connectors from linked 3D points', () => {
    const p = newProject()
    p.production = { routes: [{ id: 'run', name: 'Drop', type: 'dmx', spec: '5-pin', from: '', to: '', slackM: 1,
      quantity: 2, points: [{ pos: zero }, { pos: { x: 0, y: 0, z: 3 } }] }] }
    p.crewCableEnds = { run: { from: 'XLR-M', to: 'XLR-F', adapters: '5 to 3' } }
    const result = cableOrder(p)
    expect(result.routes[0]).toMatchObject({ verticalM: 3, requiredM: 4, stockM: 5 })
    expect(result.stock).toContainEqual({ name: 'Adapter · 5 to 3', quantity: 2 })
  })

  it('checks the rotation envelope and lift depth independently', () => {
    const shape = { x: 1, y: 2, z: 1 }
    const door = { id: 'door', name: 'Door', width: 1.3, height: 2, pitch: 0, yaw: 0, turn: false }
    const results = fitThrough(shape, .05, [door, { ...door, turn: true }, { ...door, depth: 1.9 }])
    expect(results.map((point) => point.fits)).toEqual([true, false, false])
  })

  it('identifies the closest blocker between audience samples and the target', () => {
    const p = newProject()
    p.fieldWork = { zones: [{ id: 'a', name: 'Stalls', kind: 'audience', pos: { x: 0, y: -2, z: .5 }, size: { x: 1, y: 1, z: 1 } }] }
    p.objects.push(makeBox('Backdrop', { x: 0, y: 0, z: 1 }, { x: 4, y: .25, z: 2.5 }, 'set'))
    const rows = audienceSightlines(p, { x: 0, y: 3, z: 1.5 }, undefined, 1.15)
    expect(rows).toHaveLength(9)
    expect(rows.every((row) => row.blocker === 'Backdrop')).toBe(true)
  })

  it('rebooks a copy and clears inherited venue approval', () => {
    const p = newProject()
    p.venue = 'From'
    const hoist = makeHoist('h500', { x: 2, y: 0, z: 3 })
    hoist.housePointId = 'old'
    p.objects.push(hoist)
    const venue: VenueTemplate = { id: 'v', format: 'openrig-venue', name: 'To', reviewed: '', access: '', layers: [], underlays: [], stage: [], house: [], houseOn: false }
    const result = rebookVenue(p, venue, zero, { x: 2, y: 3, z: 0 }, 90, () => 'next', false, false)
    expect(result.venue).toBe('To')
    expect(result.objects[0].pos.y).toBeCloseTo(5)
    expect(result.objects[0]).toMatchObject({ housePointId: undefined })
    expect(p.objects[0]).toMatchObject({ housePointId: 'old' })
  })

  it('isolates temporary object overrides from the master', () => {
    const p = newProject()
    const box = makeBox('Set', zero, { x: 2, y: 1, z: 2 }, 'set')
    p.objects.push(box)
    const result = workDesign(p, { id: 's', name: 'Setup', instructions: '', overrides: { [box.id]: { ...box, pos: { ...zero, z: 3 } } }, omitted: [] })
    expect(result.objects[0].pos.z).toBe(3)
    expect(p.objects[0].pos.z).toBe(0)
  })

  it('writes valid PDF optional-content groups with real layer names', async () => {
    const rgb = deflateSync(new Uint8Array([255, 0, 0])), alpha = deflateSync(new Uint8Array([255]))
    const data = makeLayeredPdf('Review', ['Grid', 'Lighting', 'Rigging'].map((name) => ({ name, w: 1, h: 1, rgb, alpha })))
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const loading = pdfjs.getDocument({ data, useSystemFonts: true })
    const pdf = await loading.promise
    const layers = await pdf.getOptionalContentConfig()
    expect(pdf.numPages).toBe(1)
    expect(layers.getOrder()?.map((id) => layers.getGroup(id)?.name)).toEqual(['Lighting', 'Rigging'])
    const page = await pdf.getPage(1)
    const ops = await page.getOperatorList()
    expect(ops.fnArray.filter((op) => op === pdfjs.OPS.paintImageXObject)).toHaveLength(3)
    await loading.destroy()
  }, 20_000)
})
