import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { circuitNames, planPower } from '../src/renderer/src/engine/power'
import { sheetProblems } from '../src/renderer/src/engine/viewports'
import { buildWorksheet, continuationSheets, editWorksheet, FIELDS, sheetContext, tableCapacity, tableSlice, WORKSHEET_PRESETS, worksheetCsv, worksheetLines, type Worksheet } from '../src/renderer/src/engine/worksheets'
import { exportCSV } from '../src/renderer/src/export/console'
import { drawingSheetSvg } from '../src/renderer/src/export/drawingSheet'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { FixtureObj, FixtureType, Project } from '../src/renderer/src/lib/types'

const type = (over: Partial<FixtureType> = {}): FixtureType => ({ id: 'spot', manufacturer: 'Acme', name: 'Spot', cls: 'spot', weightKg: 20, powerW: 800, dims: { w: .4, h: .6, d: .4 }, modes: [{ name: 'Std', footprint: 24 }], ...over } as FixtureType)
function show(count = 4) {
  const p = newProject()
  p.fixtureTypes = { spot: type() }
  const t = makeTruss('prolyte-h30v', { x: -6, y: 2, z: 6 }, 12, 'LX1')
  const fx = Array.from({ length: count }, (_, i) => Object.assign(makeFixture(p, 'spot', { x: -5 + i, y: 2, z: 5.8 }), { fid: 101 + i, unit: i + 1, universe: 1, address: 1 + i * 24, mode: 'Std', position: i % 2 ? 'LX2' : 'LX1', name: 'Spot ' + (i + 1) }) as FixtureObj)
  p.objects = [t, makeHoist('h500', { x: -5, y: 2, z: 6.3 }, 'H1'), makeHoist('h500', { x: 5, y: 2, z: 6.3 }, 'H2'), ...fx]
  return { p, fx, t }
}
const sheet = (over: Partial<Worksheet> = {}): Worksheet => ({ id: 'w', name: 'Units', source: 'fixtures', columns: ['fid', 'patchRange', 'watts'], editable: [], ...over })
const build = (p: Project, w: Worksheet) => buildWorksheet(sheetContext(p, analyse(p)), w)

describe('worksheets', () => {
  it('agrees with the console export and power plan', () => {
    const { p, fx } = show()
    const w = sheet({ columns: ['fid', 'universe', 'address', 'patchRange', 'x', 'circuit'] }), rows = build(p, w).groups[0].rows
    const [head, ...csv] = exportCSV(p).split('\r\n').map((l) => l.split(',')), at = (name: string) => head.indexOf(name)
    expect(rows.map((r) => r.values.slice(0, 3).map(String))).toEqual(csv.map((r) => [r[at('FixtureID')], r[at('Universe')], r[at('Address')]]))
    expect(rows.map((r) => String(r.values[4]))).toEqual(csv.map((r) => r[at('X_mm')]))
    expect(rows[1].cells[3]).toBe('1.025–048')
    const circuits = circuitNames(planPower(p))
    expect(rows.map((r) => r.values[5])).toEqual(fx.map((f) => circuits[f.id]))
  })
  it('filters, groups, sorts and totals without hiding unknown figures', () => {
    const { p } = show()
    const w = sheet({ columns: ['fid', 'weight'], groupBy: 'position', sort: 'fid', descending: true, totals: true, filters: [{ field: 'fid', op: 'above', value: '101' }] })
    const b = build(p, w)
    expect(b.groups.map((g) => [g.name, g.rows.map((r) => r.values[0])])).toEqual([['Position LX1', [103]], ['Position LX2', [104, 102]]])
    p.fixtureTypes.none = type({ id: 'none', weightKg: 0 })
    ;(p.objects.at(-1) as FixtureObj).typeId = 'none'
    expect(build(p, w).totals[1]).toContain('+ 1 unknown')
  })
  it('only edits fields on its list, and refuses edits that break the patch', () => {
    const { p, fx } = show()
    expect(() => editWorksheet(p, sheet(), fx[0].id, 'purpose', 'Key')).toThrow('cannot be changed')
    const w = sheet({ editable: ['purpose', 'address', 'patchRange', 'unit'] })
    expect((editWorksheet(p, w, fx[0].id, 'purpose', ' Key ').objects.find((o) => o.id === fx[0].id) as FixtureObj).purpose).toBe('Key')
    expect(fx[0].purpose).not.toBe('Key')
    expect(() => editWorksheet(p, w, fx[0].id, 'address', '30')).toThrow('overlaps')
    expect(() => editWorksheet(p, w, fx[0].id, 'unit', '1.5')).toThrow('whole number')
    expect(() => editWorksheet(p, w, fx[0].id, 'patchRange', '9')).toThrow('cannot be changed')
    fx[0].locked = true
    expect(() => editWorksheet(p, w, fx[0].id, 'purpose', 'x')).toThrow('locked')
  })
  it('builds every preset, and edits cables', () => {
    const { p } = show()
    p.production = { routes: [{ id: 'c1', name: 'Feed', type: 'power', spec: '16A', from: p.objects[1].id, to: p.objects[2].id, points: [{ pos: { x: 0, y: 0, z: 0 } }, { pos: { x: 8, y: 0, z: 0 } }], slackM: 1, quantity: 1 }] }
    const built = WORKSHEET_PRESETS.map((w) => build(p, { ...w, id: w.name }))
    expect(built.map((b) => b.count)).toEqual([4, 2, 4, 1])
    expect(built[3].groups[0].rows[0].cells).toEqual(['Feed', '16A', 'H1', 'H2', '9', '10', '1'])
    const cables = { ...WORKSHEET_PRESETS[3], id: 'c' }
    expect(editWorksheet(p, cables, 'c1', 'quantity', '3').production!.routes![0].quantity).toBe(3)
    for (const w of WORKSHEET_PRESETS) for (const id of [...w.columns, ...w.editable]) expect(FIELDS[id].on as string[], w.name + id).toContain(w.source)
  })
  it('keeps spreadsheet formulas out of the CSV', () => {
    const { p, fx } = show(1)
    fx[0].purpose = '=1+1, "x"'; fx[0].pos.x = -5
    expect(worksheetCsv(build(p, sheet({ columns: ['purpose', 'x'] })), false)).toBe('Purpose,X mm\r\n"\'=1+1, ""x""",-5000')
  })
  it('continues a long table over sheets with every row printed once', () => {
    const { p } = show(21)
    const w = sheet({ columns: ['fid'] }), first = { id: 'a', kind: 'worksheet' as const, worksheetId: 'w', title: 'Units', x: 0, y: 0, w: 300, h: 100 }
    p.drafting = { worksheets: [w], sheets: [{ id: 's', name: 'S', items: [first] }] }
    const lines = worksheetLines(build(p, w), w), cap = tableCapacity(first)
    expect(sheetProblems(p)[0].text).toContain(21 - cap + ' rows do not fit')
    expect(drawingSheetSvg(p, analyse(p), p.drafting.sheets![0], [])).toContain('rows are not shown')
    let n = 0
    p.drafting.sheets!.push(...continuationSheets(first, tableSlice(p.drafting.sheets!, first, lines.length).left, 'Units', () => 'n' + ++n))
    expect(sheetProblems(p)).toEqual([])
    const html = buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])
    for (let id = 101; id <= 121; id++) expect(html.split('>' + id + '<').length, String(id)).toBe(2)
    expect(html).toContain('Units, part 2')
  })
  it('prints legends and tags from the model', () => {
    const { p, fx } = show()
    p.drafting = { legends: [{ id: 'l', name: 'L', target: 'fixture', slots: [{ field: 'purpose', place: 'above', shape: 'box' }, { field: 'watts', place: 'below', shape: 'none' }] }],
      sheets: [{ id: 's', name: 'S', items: [{ id: 'v', kind: 'view', plot: 'lighting', x: 0, y: 0, w: 900, h: 500, legendIds: ['l'], marks: [{ id: 'm', kind: 'tag', from: { objectId: fx[0].id, at: 'point' }, offset: 0, fields: ['name', 'patchRange'] }] }] }] }
    fx[0].purpose = 'Key <1>'
    const svg = () => drawingSheetSvg(p, analyse(p), p.drafting!.sheets![0], [])
    expect(svg()).toContain('Key &lt;1&gt;'); expect(svg()).toContain('800 W'); expect(svg()).toContain('Patch range 1.001–024')
    expect(svg()).not.toContain('>101<')
    fx[0].address = 200
    expect(svg()).toContain('Patch range 1.200–223')
    p.drafting.legends = []
    expect(svg()).toContain('>101<'); expect(sheetProblems(p)[0].text).toContain('legend was removed')
  })
  it('leaves hidden equipment out of tables but keeps its circuit numbering', () => {
    const { p, fx } = show()
    const full = circuitNames(planPower(p))
    fx[0].hideFromPaperwork = true
    p.drafting = { worksheets: [sheet({ columns: ['name', 'circuit'] })], sheets: [{ id: 's', name: 'S', items: [{ id: 'a', kind: 'worksheet', worksheetId: 'w', x: 0, y: 0, w: 900, h: 500 }] }] }
    const html = buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])
    expect(html).not.toContain('>Spot 1<'); expect(html).toContain('>Spot 4<'); expect(html).toContain(full[fx[3].id])
  })
})
