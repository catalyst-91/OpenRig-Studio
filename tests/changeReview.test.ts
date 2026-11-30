import { describe, expect, it } from 'vitest'
import { compareRevision, revisionOutputs, takeRevision } from '../src/renderer/src/engine/revisions'
import { applyDrawingPoint, drawingPointChanges } from '../src/renderer/src/engine/venueDiscrepancies'
import { reviewedHousePoint } from '../src/renderer/src/engine/houseRigging'
import { substituteEquipment } from '../src/renderer/src/engine/issueTools'
import { DEFAULT_PROJECTION } from '../src/renderer/src/engine/projection'
import { exportCrewView } from '../src/renderer/src/export/crewView'
import { clientPreview } from '../src/renderer/src/export/clientPreview'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { Underlay } from '../src/renderer/src/lib/types'

describe('show change review', () => {
  it('shows LED run changes against the issued design and identifies the output to reissue', () => {
    const p = newProject()
    const wall = makeBox('LED', { x: 0, y: 0, z: 2 }, { x: 2, y: .1, z: 1 }, 'screen')
    wall.led = { panelId: 'roe-bp2v2' }
    p.objects.push(wall)
    const issued = takeRevision(p, 'R01', 'R01')
    wall.led.dataRuns = [{ id: 'd1', name: 'Data', cells: [0, 1] }]
    const [change] = compareRevision(issued, p)
    expect(change.changes).toContain('LED cabinet, cabling or processor settings changed')
    expect(revisionOutputs(change)).toContain('LED power, data and processor maps')
  })

  it('updates the confirmed original point in its registered coordinates and excludes its duplicate', () => {
    const p = newProject()
    const original: Underlay = { id: 'original', name: 'Original', kind: 'dxf', offset: { x: 2, y: 3 }, rotation: 90, z: 0,
      opacity: 1, visible: true, color: '#fff', rigPoints: [{ id: 'a', label: 'RP 01', x: 1, y: 0, source: 'label', selected: true, heightM: 5, maxKg: 200 }] }
    const revised: Underlay = { ...original, id: 'revised', offset: { x: 0, y: 0 }, rotation: 0,
      rigPoints: [{ ...original.rigPoints![0], id: 'b', label: 'RP-01', x: 2, y: 5, maxKg: 150, selected: false }] }
    p.underlays.push(original, revised)
    expect(drawingPointChanges(original, revised).rows[0]).toMatchObject({ status: 'Changed', movement: 1 })
    expect(() => applyDrawingPoint(p, original.id, revised.id, 'a')).toThrow('Confirm')
    revised.rigPoints![0].selected = true
    applyDrawingPoint(p, original.id, revised.id, 'a')
    expect(original.rigPoints![0]).toMatchObject({ id: 'a', x: 2, maxKg: 150 })
    expect(reviewedHousePoint(revised.rigPoints![0])).toBe(false)
    expect(drawingPointChanges(original, revised).rows[0].status).toBe('Unchanged')
  })

  it('compares projector optics and physical specs without mutating the show', () => {
    const p = newProject()
    const screen = makeBox('Screen', { x: 0, y: 5, z: 1.5 }, { x: 5, y: .1, z: 3 }, 'screen')
    screen.projection = { ...DEFAULT_PROJECTION }
    const unit = makeBox('Projector', { x: 0, y: -6, z: .1 }, { x: .5, y: .6, z: .2 }, 'load')
    unit.projectorSource = { id: screen.id, index: 0 }
    unit.weightKg = 20; unit.powerW = 500
    p.objects.push(screen, unit)
    const draft = substituteEquipment(p, screen.id, 'eb-pu2216b', 'ELPLM15', [], { weightKg: 25, powerW: 800, size: { x: .6 } })
    expect(draft.errors).toEqual([])
    expect(draft.next.objects[1]).toMatchObject({ weightKg: 25, powerW: 800, size: { x: .6, y: .6, z: .2 } })
    expect(unit.weightKg).toBe(20)
    expect(substituteEquipment(p, screen.id, 'eb-pu2216b', 'ELPLU03S', []).errors.join()).toContain('throw distance')
  })

  it('embeds escaped, object-linked issue snapshots in both offline viewers', () => {
    const p = newProject()
    p.problemSnapshots = [{ id: 's', objectIds: ['a"b'], labels: ['Screen & truss'], title: '<Issue>', note: '<check>', image: 'data:image/png;base64,AA==' }]
    for (const html of [exportCrewView(p, [], { markupOnly: true }), clientPreview(p)]) {
      expect(html).toContain('&lt;Issue&gt;')
      expect(html).toContain('data-snapshot-object="a&quot;b"')
      expect(html).toContain('data:image/png;base64,AA==')
    }
  })
})
