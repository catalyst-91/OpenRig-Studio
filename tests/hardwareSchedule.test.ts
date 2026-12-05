import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { hardwareSchedule } from '../src/renderer/src/engine/hardwareSchedule'
import { defaultChord } from '../src/renderer/src/engine/trussChords'
import { hardwareScheduleSheetCount } from '../src/renderer/src/export/hardwareSchedule'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { defaultRig } from '../src/renderer/src/library/hardware'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('rigging hardware schedule', () => {
  it('lists drawn hardware and keeps part and load questions visible', () => {
    const p = newProject()
    const truss = makeTruss('global-f34', { x: 0, y: 0, z: 6 }, 2)
    const corner = { ...makeTruss(truss.typeId, truss.pos, .29, 'Corner'), piece: 'cube' as const }
    const lamp = makeFixture(p, Object.keys(p.fixtureTypes)[0], truss.pos)
    lamp.clampType = 'half-coupler'
    lamp.trussMount = { trussId: truss.id, chord: defaultChord(truss)!.id, station: 1 }
    const motor = makeHoist('h500', { x: 1, y: 0, z: 6 })
    motor.rig = defaultRig(motor)
    p.objects.push(truss, corner, lamp, motor)
    p.trussCouplers = [{ id: 'eye', kind: 'eye', a: lamp.trussMount }]
    p.riggingHardware = { shackles: [{
      id: 'shackle', location: 'House beam', part: '1019472', demandKg: 500, angle: 30, holeMm: 0, plateMm: 0,
    }] }
    const rows = hardwareSchedule(p, analyse(p))
    expect(rows.map((row) => row.kind)).toEqual(['Attachment', 'Attachment', 'Clamp', 'Corner', 'Coupler', 'Shackle'])
    expect(rows.find((row) => row.kind === 'Clamp')?.location).toContain('Fixture ' + lamp.fid)
    expect(rows.find((row) => row.kind === 'Shackle')).toMatchObject({ status: 'Document reference needed', canVerify: false })
  })

  it('requires a part and source, and reopens a review after a hardware change', () => {
    const p = newProject()
    const t = { ...makeTruss('global-f34', { x: 0, y: 0, z: 4 }, .29), piece: 'cube' as const }
    p.objects.push(t)
    const get = () => hardwareSchedule(p, analyse(p))[0]
    const key = get().key
    const review = { part: 'Part-1', reference: 'Manual rev 2', checkedAgainst: '' }
    p.riggingHardware = { reviews: { [key]: review } }
    expect(get()).toMatchObject({ status: 'Review required', canVerify: true })
    review.checkedAgainst = get().signature
    expect(get().status).toBe('Review recorded')
    t.length = .32
    expect(get().status).toBe('Changed · review again')
  })

  it('paginates the selected PDF sheet and escapes drawing labels', () => {
    const p = newProject()
    p.objects.push(...Array.from({ length: 10 }, () => ({
      ...makeTruss('global-f34', { x: 0, y: 0, z: 0 }, .29, '<script>corner</script>'), piece: 'cube' as const,
    })))
    const analysis = analyse(p)
    expect(hardwareScheduleSheetCount(hardwareSchedule(p, analysis))).toBe(2)
    const html = buildPdfHtml(p, analysis, ['hardware-schedule'], {}, [])
    expect(html).toContain('Rigging Hardware Schedule · 2')
    expect(html).toContain('2 of 2')
    expect(html).toContain('&lt;script&gt;corner&lt;/script&gt;')
    expect(html).not.toContain('<script>corner</script>')
  })
})
