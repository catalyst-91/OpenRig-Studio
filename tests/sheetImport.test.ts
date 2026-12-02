import { describe, expect, it } from 'vitest'
import { noteHeight, pointNotes, readSheetNotes } from '../src/renderer/src/engine/sheetNotes'
import { findLegend, inBox, legendKind, legendSymbols } from '../src/renderer/src/engine/sheetLegend'
import { dxfBlockKind, dxfLayerRole, looksLikeVenuePlan } from '../src/renderer/src/library/dxfVenue'
import { parseDxf, plainDxfText } from '../src/renderer/src/library/underlay'

describe('printed sheet notes', () => {
  it('reads ceiling, grid, stage and screen heights in metres or millimetres', () => {
    const n = readSheetNotes([
      { text: 'CEILING HEIGHT 7.2m', x: 0, y: 0 },
      { text: 'U/S GRID +9500', x: 0, y: 0 },
      { text: 'STAGE HEIGHT 1000mm', x: 0, y: 0 },
      { text: 'Bottom of screen 2.4 m', x: 0, y: 0 },
      { text: 'LX trim 9m', x: 0, y: 0 },
      { text: 'Room 24m x 18m', x: 0, y: 0 }
    ])
    expect(noteHeight(n, 'ceiling')).toBe(7.2)
    expect(noteHeight(n, 'grid')).toBe(9.5)
    expect(noteHeight(n, 'stage')).toBe(1)
    expect(noteHeight(n, 'screen-bottom')).toBe(2.4)
    expect(noteHeight(n, 'screen-top')).toBeUndefined()
    expect(n.heights).toHaveLength(4) // a lighting bar trim and room size are not room heights
  })

  it('reads SWL / WLL loads, a typical note, and matches loads to the nearest point', () => {
    const n = readSheetNotes([
      { text: 'SWL 500kg', x: 10, y: 0 },
      { text: '1t WLL', x: 20, y: 0 },
      { text: 'All points rated 250 kg unless noted', x: 0, y: 50 },
      { text: '+12.5m', x: 10.4, y: 0.3 }
    ])
    expect(n.loads.map((l) => l.kg)).toEqual([500, 1000, 250])
    expect(n.defaultKg).toBe(250)
    const pts = pointNotes([{ x: 10, y: 0.5 }, { x: 20.5, y: 0 }, { x: 40, y: 0 }], n, 2)
    expect(pts).toEqual([{ maxKg: 500, heightM: 12.5 }, { maxKg: 1000, heightM: undefined }, { maxKg: 250, heightM: undefined }])
  })
})

describe('sheet legend', () => {
  it('finds the legend column and the kind of each entry (y down)', () => {
    const texts = [
      { text: 'LEGEND', x: 100, y: 100, h: 4 },
      { text: 'Rigging point (SWL 500kg)', x: 110, y: 108, h: 3 },
      { text: 'Chair', x: 110, y: 114, h: 3 },
      { text: 'Power outlet', x: 110, y: 120, h: 3 },
      { text: 'STAGE', x: 400, y: 300, h: 6 }
    ]
    const legend = findLegend(texts, true)!
    expect(legend.entries.map((e) => e.kind)).toEqual(['rig-point', 'chair', 'ignore'])
    expect(inBox(legend.box, { x: 104, y: 114 })).toBe(true)
    expect(inBox(legend.box, { x: 400, y: 300 })).toBe(false)
    legendSymbols(legend, [{ x: 104, y: 114, key: 'CHAIR-A' }, { x: 104, y: 108, key: 'RP' }, { x: 300, y: 114, key: 'far' }], (e) => e.x)
    expect(legend.entries.map((e) => e.symbol)).toEqual(['RP', 'CHAIR-A', undefined])
  })

  it('names kinds from descriptions', () => {
    expect(legendKind('Hanging point')).toBe('rig-point')
    expect(legendKind('Single door')).toBe('door')
    expect(legendKind('Round table 1.8m')).toBe('table')
    expect(legendKind('GPO 10A')).toBe('ignore')
  })
})

describe('DXF venue layers', () => {
  it('recognises layer and block names', () => {
    expect(dxfLayerRole('A-WALL')).toBe('wall')
    expect(dxfLayerRole('A-DOOR')).toBe('door')
    expect(dxfLayerRole('SEATING')).toBe('seat')
    expect(dxfLayerRole('Stage outline')).toBe('stage')
    expect(dxfLayerRole('DIMENSIONS')).toBeUndefined()
    expect(dxfBlockKind('DOOR_900')).toBe('door')
    expect(dxfBlockKind('CHAIR-STD')).toBe('chair')
  })

  it('collects text, block references, arcs and closed outlines', () => {
    const dxf = [
      '0', 'SECTION', '2', 'BLOCKS',
      '0', 'BLOCK', '2', 'DOOR_900', '8', '0', '10', '0', '20', '0',
      '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '0', '21', '900',
      '0', 'ARC', '8', '0', '10', '0', '20', '0', '40', '900', '50', '0', '51', '90',
      '0', 'ENDBLK',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'A-WALL', '90', '4', '70', '1', '10', '0', '20', '0', '10', '20000', '20', '0', '10', '20000', '20', '15000', '10', '0', '20', '15000',
      '0', 'INSERT', '8', 'A-DOOR', '2', 'DOOR_900', '10', '5000', '20', '0', '50', '0',
      '0', 'TEXT', '8', 'NOTES', '10', '1000', '20', '1000', '40', '250', '1', 'CEILING HEIGHT 8.0m',
      '0', 'ENDSEC', '0', 'EOF'
    ].join('\n')
    const info = parseDxf(dxf)
    expect(info.texts?.[0]).toMatchObject({ text: 'CEILING HEIGHT 8.0m', x: 1000, y: 1000, h: 250 })
    expect(info.inserts?.[0]).toMatchObject({ name: 'DOOR_900', layer: 'A-DOOR', x: 5000, y: 0 })
    expect(info.inserts?.[0].size).toBeCloseTo(900)
    expect(info.arcs?.[0]).toMatchObject({ layer: 'A-DOOR', block: 'DOOR_900' })
    expect(info.closed?.[0].layer).toBe('A-WALL')
    expect(looksLikeVenuePlan(info, info.layers.map((l) => l.name))).toBe(true)
  })

  it('strips MTEXT formatting', () => {
    expect(plainDxfText('{\\fArial|b1;SWL}\\P500 kg')).toBe('SWL 500 kg')
  })
})
