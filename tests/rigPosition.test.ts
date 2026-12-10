import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { applyJoint, findJoints } from '../src/renderer/src/engine/joints'
import { flattenPosition, moveStation, numberPosition } from '../src/renderer/src/engine/rigPosition'
import { syncChordMounts } from '../src/renderer/src/engine/trussChords'
import { sheetProblems, sheetUnitMm } from '../src/renderer/src/engine/viewports'
import { buildWorksheet, sheetContext } from '../src/renderer/src/engine/worksheets'
import { exportCSV } from '../src/renderer/src/export/console'
import { drawingSheetSvg } from '../src/renderer/src/export/drawingSheet'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { FixtureType, Project, TrussObj } from '../src/renderer/src/lib/types'

function show() {
  const p = newProject()
  p.fixtureTypes = { spot: { id: 'spot', manufacturer: 'Acme', name: 'Spot', cls: 'spot', weightKg: 20, powerW: 800, dims: { w: .4, h: .6, d: .4 }, modes: [{ name: 'Std', footprint: 24 }] } as FixtureType }
  const t = makeTruss('prolyte-h30v', { x: -5, y: 2, z: 6 }, 10, 'LX1')
  p.objects = [t, makeHoist('h500', { x: -4, y: 2, z: 6.3 }, 'M1'), makeHoist('h500', { x: 4, y: 2, z: 6.3 }, 'M2')]
  const fx = [7, 1.5, 4].map((station, i) => { const f = makeFixture(p, 'spot', { x: 0, y: 2, z: 5.8 }, { fid: 101 + i, trussMount: { trussId: t.id, chord: 'bottom-near', station } }); f.name = 'Spot ' + (i + 1); p.objects.push(f); return f })
  syncChordMounts(p)
  return { p, t, fx }
}
const flat = (p: Project, t: TrussObj, connected = true) => flattenPosition(p, analyse(p), t.id, connected)!

describe('truss shop drawings', () => {
  it('uses the same stations and loads as the rigging checks', () => {
    const { p, t } = show(), pos = flat(p, t), a = analyse(p)
    expect(pos.items.filter((i) => !i.support).map((i) => [i.label, i.station, i.at])).toEqual([['Spot 2', 1.5, 1.5], ['Spot 3', 4, 4], ['Spot 1', 7, 7]])
    for (const i of pos.items.filter((i) => !i.support)) { const l = a.trusses[t.id].loads.find((l) => l.id === i.id)!; expect([i.station, i.kg]).toEqual([l.s, l.kg]) }
    expect(pos.items.filter((i) => i.support).map((i) => [i.label, i.at, i.kg])).toEqual(['M1', 'M2'].map((name, k) => [name, k ? 9 : 1, a.hoists[p.objects[k + 1].id].loadKg]))
    expect(pos.centre).toBeCloseTo(5)
  })
  it('draws a turned truss in plan direction while keeping its own stations', () => {
    const { p, t } = show()
    t.pos.x = 5; t.rot.z = 180; syncChordMounts(p)
    const pos = flat(p, t)
    expect(pos.runs[0].reversed).toBe(true)
    expect(pos.items.filter((i) => !i.support).map((i) => [i.label, i.station, i.at])).toEqual([['Spot 1', 7, 3], ['Spot 3', 4, 6], ['Spot 2', 1.5, 8.5]])
    for (const i of pos.items) expect(i.object!.pos.x, i.label).toBeCloseTo(i.at - 5, 2)
  })
  it('unfolds joined trusses round corners, and opens a closed loop', () => {
    const p = newProject(), a = makeTruss('prolyte-h30v', { x: -3, y: 0, z: 5 }, 6, 'A'), b = makeTruss('prolyte-h30v', { x: 3.2, y: .2, z: 5 }, 4, 'B')
    b.rot.z = 90; p.objects = [a, b]
    let n = 0
    const cube = applyJoint(p, findJoints(p)[0], [], () => 'cube' + ++n)!
    const pos = flat(p, b)
    expect(pos.runs.map((r) => [r.truss.name, r.from])).toEqual([['A', 0], ['B', 6 + cube.length]])
    expect(pos.corners[0].angle).toBe(90); expect(pos.length).toBeCloseTo(10 + cube.length)
    expect(flat(p, b, false).runs).toHaveLength(1)
    const square = newProject(), side = (x: number, y: number, z: number, name: string) => { const t = makeTruss('prolyte-h30v', { x, y, z: 5 }, 4, name); t.rot.z = z; return t }
    square.objects = [side(0, 0, 0, 'S1'), side(4, 0, 90, 'S2'), side(4, 4, 180, 'S3'), side(0, 4, 270, 'S4')]
    const loop = flat(square, square.objects[0] as TrussObj)
    expect([loop.closed, loop.length, loop.runs.map((r) => r.truss.name).join()]).toEqual([true, 16, 'S1,S2,S3,S4'])
    const tee = newProject(); tee.objects = [side(0, 0, 0, 'L'), side(4, 0, 0, 'R'), side(4, 0, 90, 'T')]
    const run = flat(tee, tee.objects[0] as TrussObj)
    expect([run.runs.map((r) => r.truss.name), run.branches]).toEqual([['L', 'R'], ['T']])
  })
  it('renumbers along the truss and every document agrees', () => {
    const { p, t } = show()
    const { draft } = numberPosition(p, flat(p, t), { from: 'left', start: 1, name: 'LX1' })
    p.objects = draft.objects
    const rows = buildWorksheet(sheetContext(p, analyse(p)), { id: 'w', name: 'w', source: 'fixtures', columns: ['unit', 'fid', 'position', 'station'], editable: [], sort: 'unit' }).groups[0].rows.map((r) => r.values)
    expect(rows).toEqual([[1, 102, 'LX1', 1500], [2, 103, 'LX1', 4000], [3, 101, 'LX1', 7000]])
    const [head, ...csv] = exportCSV(p).split('\r\n').map((l) => l.split(','))
    expect(csv.map((r) => [Number(r[head.indexOf('Unit')]), Number(r[head.indexOf('FixtureID')])]).sort((a, b) => a[0] - b[0])).toEqual(rows.map((r) => r.slice(0, 2)))
    const back = numberPosition(p, flat(p, t), { from: 'right', start: 5 }).draft.objects
    expect(back.flatMap((o) => o.kind === 'fixture' ? [[o.fid, o.unit]] : [])).toEqual([[101, 5], [102, 7], [103, 6]])
    p.objects.at(-1)!.locked = true
    expect(() => numberPosition(p, flat(p, t), { from: 'left', start: 1 })).toThrow('locked')
  })
  it('moves the real object when a station is changed', () => {
    const { p, fx } = show()
    const next = moveStation(p, fx[0].id, 8.25)
    expect(next.objects.find((o) => o.id === fx[0].id)!.pos.x).toBeCloseTo(3.25)
    expect(analyse(next).trusses[next.objects[0].id].loads.find((l) => l.id === fx[0].id)!.s).toBe(8.25)
    expect(() => moveStation(p, fx[0].id, 11)).toThrow('10,000 mm long')
    expect(() => moveStation(p, p.objects[1].id, 2)).toThrow('clamped to a tube')
  })
  it('prints stations, spacings, loads and the checks for that truss at scale', () => {
    const { p, t, fx } = show()
    p.drafting = { sheets: [{ id: 's', name: 'LX1', items: [{ id: 'i', kind: 'position', trussId: t.id, title: 'LX1', x: 0, y: 0, w: 980, h: 590, scale: 50 }] }] }
    const svg = drawingSheetSvg(p, analyse(p), p.drafting.sheets![0], [])
    for (const text of ['2,500', '3,000', '10,000', 'Unit ' + fx[0].unit, 'Bottom −Y']) expect(svg, text).toContain(text)
    expect(Number(svg.match(/data-truss="[^"]+" x="[\d.]+" y="[\d.]+" width="([\d.]+)"/)![1]) * sheetUnitMm(p)).toBeCloseTo(200, 1)
    expect(svg).toContain('off-centre chord load')
    expect(sheetProblems(p)).toEqual([])
    p.drafting.sheets![0].items[0].scale = 10
    expect(drawingSheetSvg(p, analyse(p), p.drafting.sheets![0], [])).toContain('Row 1 of')
    fx[0].hideFromPaperwork = true
    const html = buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])
    expect(html).not.toContain('#101'); expect(html).toContain('#102')
    p.objects = p.objects.filter((o) => o.id !== t.id)
    expect(sheetProblems(p)[0].text).toContain('truss was removed')
  })
})
