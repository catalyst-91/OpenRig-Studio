import { describe, expect, it } from 'vitest'
import { evidenceKind, parseVenueEvidence, type EvidenceText } from '../src/renderer/src/engine/venueEvidence'
import { planPower } from '../src/renderer/src/engine/power'
import { inferVenueMarks } from '../src/renderer/src/engine/venueDrawing'
import { newProject } from '../src/renderer/src/lib/store'

const text = (text: string, x: number, y: number, w = .02, h = .009): EvidenceText => ({ text, x, y, w, h })

describe('related venue documents', () => {
  it('classifies elevations, cable drawings and load verification separately', () => {
    expect(evidenceKind('Venue Sht-6-Elevation.pdf')).toBe('elevation')
    expect(evidenceKind('Room 4-DMX Layout.pdf')).toBe('dmx')
    expect(evidenceKind('Venue Load Verification 2019.pdf')).toBe('load-report')
    expect(evidenceKind('E30 G05-Main Auditorium power layout.pdf')).toBe('electrical')
  })

  it('positions screens in the elevation view without treating them as plan locations', () => {
    const picture = { x: 200, y: 74, w: 94, h: 52, fill: '#aaccf0', complexity: 13 }
    const result = inferVenueMarks([picture, picture], [], 842, 595, () => 's', true)
    expect(result.marks).toEqual([{ id: 's', kind: 'screen', label: 'Screen 1', source: 'symbol', x: 247, y: 100, width: 94, height: 52 }])
  })

  it('preserves physical outlet numbers when the rack cycles phase at each outlet', () => {
    const cells = [text('10Amp / 12 way Distro Patch', .2, .02)]
    for (let i = 0; i < 12; i++) {
      const y = .12 + i * .065
      cells.push(text('Outlet ' + (i + 1), .09, y, .01, .035), text('Phase ' + (i % 3 + 1), .13, y, .02, .035))
    }
    const read = parseVenueEvidence('Distro Patch.pdf', cells)
    expect(read.breakerA).toBe(10)
    expect(read.rack).toHaveLength(12)
    const p = newProject()
    p.power = { circuitA: 10, distroWays: 12, distroOutletPhases: read.rack!.map((o) => o.phase),
      extraLoads: [{ id: 'test', name: 'Test', group: 'Test', amps: 6, quantity: 12 }] }
    expect(planPower(p).distros[0].outlets.map((o) => o.outlet)).toEqual([1, 4, 7, 10, 2, 5, 8, 11, 3, 6, 9, 12])
  })

  it('parses complete schedule candidates and preserves incomplete values for review', () => {
    const result = parseVenueEvidence('Fixture Schedule.pdf', [
      text('Unit Number', .1, .06, .07), text('Univcrse', .4, .06, .05), text('DMX', .50, .05), text('Addrcss', .49, .06, .05),
      text('1', .124, .10), text('7', .415, .101), text('21', .505, .10),
      text('2', .124, .13), text('8', .415, .13)
    ], true)
    expect(result.schedule).toEqual([
      expect.objectContaining({ unit: 1, universe: 7, address: 21 }),
      expect.objectContaining({ unit: 2, universe: 8, address: undefined })
    ])
  })

  it('retains printed dimensions for review without treating them as room extents', () => {
    const result = parseVenueEvidence('Auditorium stage.pdf', [
      text('24.5m', .4, .2), text('850 mm', .3, .6), text('24.5m', .4, .8)
    ])
    expect(result.dimensionsM).toEqual([24.5, .85])
  })

  it('extracts counting data without making a cable route', () => {
    const result = parseVenueEvidence('DMX Layout.pdf', [
      text('Allocated', .84, .08), text('Spare', .90, .08), text('Total', .96, .08),
      text('DMX Cable 5 Pin - 3m', .73, .10), text('54', .84, .10), text('2', .90, .10), text('56', .96, .10)
    ])
    expect(result.cableCounts).toEqual([{ sizeM: 3, allocated: 54, spare: 2, total: 56 }])
  })
})
