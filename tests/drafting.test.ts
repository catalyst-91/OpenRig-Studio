import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { draftLayout, editEquipment, seatingPositions } from '../src/renderer/src/engine/drafting'
import { compareVisits, type VenuePin } from '../src/renderer/src/engine/venueSurvey'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { parseDxf, dxfUnderlay } from '../src/renderer/src/library/underlay'
import { importModel } from '../src/renderer/src/library/customModels'
import { makeBox, newProject } from '../src/renderer/src/lib/store'

const origin = { x: 0, y: 0, z: 0 }

describe('drafting and venue survey', () => {
  it('repeats a group without modifying the source drawing', () => {
    const p = newProject()
    const box = makeBox('Table', origin, { x: 1, y: 1, z: 1 })
    p.objects.push(box)
    let id = 0
    const result = draftLayout(p, [box.id], { operation: 'grid', axis: 'x', columns: 2, rows: 2, spacing: { x: 2, y: 3, z: 0 } }, () => String(++id))
    expect(result.objects.map((o) => o.pos)).toEqual([origin, { x: 2, y: 0, z: 0 }, { x: 0, y: 3, z: 0 }, { x: 2, y: 3, z: 0 }])
    expect(p.objects).toHaveLength(1)
  })

  it('pastes millimetre coordinates atomically and protects locked objects', () => {
    const p = newProject()
    const a = makeBox('A', origin, { x: 1, y: 1, z: 1 })
    const b = makeBox('B', origin, { x: 1, y: 1, z: 1 })
    p.objects.push(a, b)
    expect(editEquipment(p, [a.id, b.id], 'x', '1200\t-300\n600\t200').objects[0].pos).toEqual({ x: 1.2, y: -.3, z: 0 })
    b.locked = true
    expect(() => editEquipment(p, [a.id, b.id], 'x', '1200\n600')).toThrow('locked')
    expect(a.pos.x).toBe(0)
  })

  it('keeps generated seats on either side of the aisle', () => {
    const seats = seatingPositions({ id: '1', name: 'Audience', kind: 'theatre', width: 7, depth: 4, aisle: 1, rowPitch: 1, columnPitch: .6, seatsPerTable: 1, pos: origin })
    expect(seats).toHaveLength(40)
    expect(seats.every((s) => Math.abs(s.x) >= .75)).toBe(true)
  })

  it('expands custom sheets and escapes user annotations and titles', () => {
    const p = newProject()
    p.drafting = { sheets: [
      { id: 'a', name: 'Rig & Stage', items: [{ id: 'view', kind: 'note', text: '<script>', x: 0, y: 0, w: 200, h: 80 }] },
      { id: 'b', name: 'Second sheet', items: [] }
    ] }
    const html = buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])
    expect(html.match(/class="page(?: side)?"/g)).toHaveLength(2)
    expect(html).toContain('Rig &amp; Stage')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })

  it('compares visits by matching their linked rig point across name changes', () => {
    const first: VenuePin = { id: 'p1', visitId: 'a', name: 'North point', kind: 'Rig point', rigPointId: 'rig-a', pos: origin, area: '', measurement: '', note: '', owner: '', closed: false }
    const second = { ...first, id: 'p2', name: 'USL point', visitId: 'b', pos: { ...origin, z: .15 }, closed: true }
    expect(compareVisits([first, second], 'a', 'b')).toEqual([{ before: first, after: second, distance: .15 }])
  })

  it('preserves Vivien DXF elevations and the corresponding plan layer', () => {
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'Stage', '10', '100', '20', '300', '30', '500', '11', '600', '21', '800', '31', '1000', '0', 'ENDSEC', '0', 'EOF'].join('\n')
    const reference = dxfUnderlay(parseDxf(dxf, true), 'Vivien', ['Stage'], .001, false)
    expect(reference.segments?.Stage).toEqual([.1, .3, .6, .8])
    expect(reference.segments3D?.Stage).toEqual([.1, .3, .5, .6, .8, 1])
  })

  it('converts an OBJ model from Y-up to stage Z-up', async () => {
    const data = new TextEncoder().encode('v 0 0 0\nv 1 0 1\nv 0 2 1\nf 1 2 3\n')
    const asset = await importModel({ name: 'Prop.obj', data }, 'test-model')
    expect(asset.size.x).toBeCloseTo(1)
    expect(asset.size.y).toBeCloseTo(1)
    expect(asset.size.z).toBeCloseTo(2)
  })
})
