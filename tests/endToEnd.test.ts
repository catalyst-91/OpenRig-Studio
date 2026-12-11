// One show from venue import to drawing sheets, power paperwork and console export, then a revised venue drawing.
import { writeFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { circuitNames, planPower } from '../src/renderer/src/engine/power'
import { applyReference, dxfLink, planUpdate } from '../src/renderer/src/engine/references'
import { syncChordMounts } from '../src/renderer/src/engine/trussChords'
import { sheetProblems } from '../src/renderer/src/engine/viewports'
import { buildWorksheet, sheetContext, type Worksheet } from '../src/renderer/src/engine/worksheets'
import { exportCSV, exportMVR, importMVR } from '../src/renderer/src/export/console'
import { drawingSheetSvg } from '../src/renderer/src/export/drawingSheet'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { powerPlanReport } from '../src/renderer/src/export/reports'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { FixtureObj, FixtureType, HoistObj } from '../src/renderer/src/lib/types'
import { dxfUnderlay, parseDxf } from '../src/renderer/src/library/underlay'

// the app runs in a browser; the placeholder GDTF model in the MVR is written with FileReader
class TestFileReader { result: ArrayBuffer | string | null = null; onload?: () => void; onloadend?: () => void
  readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onload?.(); this.onloadend?.() }) }
  readAsDataURL(b: Blob) { void b.arrayBuffer().then((r) => { this.result = 'data:' + b.type + ';base64,' + Buffer.from(r).toString('base64'); this.onload?.(); this.onloadend?.() }) } }
globalThis.FileReader ??= TestFileReader as unknown as typeof FileReader

type Line = [string, number, number, number, number]
const ROOM: Line[] = [['WALLS', 0, 0, 20000, 0], ['WALLS', 20000, 0, 20000, 12000], ['WALLS', 20000, 12000, 0, 12000], ['WALLS', 0, 12000, 0, 0], ['COLUMNS', 2000, 6000, 2400, 6000], ['COLUMNS', 2400, 6000, 2400, 6400]]
const dxf = (lines: Line[], points: [string, number, number][]) => parseDxf(['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', 4, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
  ...lines.flatMap(([l, a, b, c, d]) => ['0', 'LINE', '8', l, '10', a, '20', b, '11', c, '21', d]),
  ...points.flatMap(([t, x, y]) => ['0', 'TEXT', '8', 'RIG POINTS', '10', x, '20', y, '40', 200, '1', t]), '0', 'ENDSEC', '0', 'EOF'].join('\n'))
const POINTS: [string, number, number][] = [['RP 1', 6000, 2000], ['RP 2', 14000, 2000]]
const LAYERS = ['WALLS', 'COLUMNS', 'RIG POINTS'], ORIGIN = { x: 10000, y: 0 }
const read = (info: ReturnType<typeof dxf>, layers: string[], scale: number, origin: { x: number; y: number }) => dxfUnderlay(info, 'Venue.dxf', layers, scale, origin)
const fixtureLines = async (data: Uint8Array) => {
  const xml = await (await JSZip.loadAsync(data)).file('GeneralSceneDescription.xml')!.async('string')
  return [...xml.matchAll(/<Fixture [^>]*uuid="([^"]+)"[\s\S]*?<FixtureID>(\d+)<\/FixtureID>[\s\S]*?<Address[^>]*>(\d+)<\/Address>/g)].map((m) => m.slice(1).join(' '))
}

function buildShow() {
  const p = newProject()
  p.name = 'End-to-end show'
  // 1. venue import: the DXF stays linked to its file
  const info = dxf(ROOM, POINTS), venue = read(info, LAYERS, info.unitScale, ORIGIN)
  venue.link = { path: '/shows/Venue.dxf', name: 'Venue.dxf', hash: 'v1', readAt: '2026-12-11T09:00:00Z', dxf: dxfLink(info, venue.rigPoints!, LAYERS, ORIGIN, info.unitScale, false) }
  // the venue's height and safe load for each point are entered by the person who confirmed them; stand-in values here
  for (const point of venue.rigPoints!) Object.assign(point, { selected: true, heightM: 9, maxKg: 1000 })
  p.underlays.push(venue)
  // 2. rig: two motors on the house points, a truss and four spots on its bottom chord
  p.fixtureTypes = { spot: { id: 'spot', manufacturer: 'Acme', name: 'Spot', cls: 'spot', weightKg: 20, powerW: 800, dims: { w: .4, h: .6, d: .4 }, modes: [{ name: 'Std', footprint: 24 }] } as FixtureType }
  const truss = makeTruss('prolyte-h30v', { x: -5, y: 2, z: 6 }, 10, 'LX1')
  const motors = venue.rigPoints!.map((point, i): HoistObj => Object.assign(makeHoist('h500', { x: point.x, y: point.y, z: 6.3 }, 'M' + (i + 1), 9), { suspension: 'direct' as const, housePointId: point.id, pointName: point.label }))
  const spots = [1.5, 4, 6, 8.5].map((station, i): FixtureObj => Object.assign(makeFixture(p, 'spot', { x: 0, y: 2, z: 5.8 }, { trussMount: { trussId: truss.id, chord: 'bottom-near', station } }),
    { name: 'Spot ' + (i + 1), fid: 101 + i, unit: i + 1, universe: 1, address: 1 + i * 24, mode: 'Std', position: 'LX1' }))
  p.objects.push(truss, ...motors, ...spots)
  syncChordMounts(p)
  // 3. drawings: a 1:100 plan with the patch worksheet, and the LX1 shop drawing on its own sheet
  const worksheet: Worksheet = { id: 'patch', name: 'Patch', source: 'fixtures', columns: ['fid', 'name', 'patchRange', 'circuit', 'watts'], editable: [] }
  p.drafting = { paper: 'A3', worksheets: [worksheet], sheets: [{ id: 's1', name: 'LX plot', items: [
    { id: 'plan', kind: 'view', plot: 'lighting', x: 10, y: 10, w: 980, h: 440, title: 'Lighting plan', scale: 100, labels: true, references: true },
    { id: 'table', kind: 'worksheet', worksheetId: 'patch', x: 10, y: 460, w: 980, h: 140, title: 'Patch' }] },
  { id: 's2', name: 'LX1 shop drawing', items: [{ id: 'lx1', kind: 'position', trussId: truss.id, x: 10, y: 10, w: 980, h: 590, title: 'LX1', schedule: true }] }] }
  return { p, venue, truss, motors, spots, worksheet }
}

describe('one show end to end', () => {
  it('goes from venue drawing to sheets, power paperwork and console export, and survives a revised venue', async () => {
    const { p, motors, spots, worksheet } = buildShow()
    const a = analyse(p), mine = (id: string) => a.warnings.filter((w) => w.id === id && w.level === 'error').map((w) => w.text)
    // the motors hang on reviewed house points within their limits
    for (const m of motors) expect(mine(m.id).filter((t) => /house point|aligned|limit/.test(t)), m.name).toEqual([])
    expect(motors.every((m) => a.hoists[m.id].loadKg > 0)).toBe(true)

    // power: every spot is on a named circuit, and the worksheet and paperwork agree with the plan
    const plan = planPower(p), names = circuitNames(plan)
    expect(plan.unknown).toEqual([]); expect(spots.every((s) => names[s.id])).toBe(true)
    const rows = buildWorksheet(sheetContext(p, a), worksheet).groups[0].rows
    expect(rows.map((r) => String(r.values[3]))).toEqual(spots.map((s) => names[s.id]))
    const paperwork = buildPdfHtml(p, a, ['custom-drawings', 'patch', 'power', 'hoists'], {}, [])
    for (const s of spots) expect(paperwork).toContain(names[s.id])
    const report = powerPlanReport(p)
    for (const sp of spots) expect(report).toContain(sp.name)
    expect(report).not.toContain('Not powered')

    // drawing sheets: nothing broken, and the plan, table and shop drawing are all there
    expect(sheetProblems(p).map((x) => x.text)).toEqual([])
    const svg = p.drafting!.sheets!.map((sheet) => drawingSheetSvg(p, a, sheet, [])).join('')
    for (const text of ['Lighting plan', 'Patch', 'LX1', '1.001–024', 'Spot 4']) expect(svg).toContain(text)

    // console: the MVR comes back with the same IDs and patch, and the CSV agrees
    const mvr = await exportMVR(p, [], 'ma3'), before = await fixtureLines(mvr.data)
    expect(before).toHaveLength(4)
    const back = await importMVR(mvr.data, newProject())
    expect(back.objects.filter((o): o is FixtureObj => o.kind === 'fixture').map((f) => [f.fid, f.universe, f.address])).toEqual(spots.map((s) => [s.fid, 1, s.address]))
    expect(exportCSV(p).split('\r\n')).toHaveLength(5)

    // a revised venue drawing: a new wall, RP 2 moved 400 mm, and the whole file shifted 1 m
    const rig = JSON.stringify(p.objects), shift = 1000
    const revised = dxf([...ROOM, ['WALLS', 0, 9000, 20000, 9000]].map(([l, x1, y1, x2, y2]): Line => [l, x1 + shift, y1, x2 + shift, y2]), [['RP 1', 6000 + shift, 2000], ['RP 2', 14000 + shift, 2400]])
    const update = planUpdate(p, p.underlays[0], revised, read)
    expect(update.shift?.x).toBeCloseTo(1); expect(update.added.length / 4).toBe(1); expect(update.removed).toEqual([])
    expect(update.changes.map((c) => [c.label, c.status, c.motors])).toEqual([['RP 2', 'moved', ['M2']]])
    applyReference(p, update.next)
    expect(JSON.stringify(p.objects)).toBe(rig)
    expect(await fixtureLines((await exportMVR(p, [], 'ma3')).data)).toEqual(before)
    // M2 is flagged until someone confirms the moved point and moves the motor
    const after = analyse(p)
    expect(after.warnings.some((w) => w.id === motors[1].id && w.level === 'error' && /house point/.test(w.text))).toBe(true)
    expect(after.warnings.some((w) => w.id === motors[0].id && w.level === 'error' && /house point/.test(w.text))).toBe(false)

    if (process.env.OPENRIG_E2E_OUT) writeFileSync(process.env.OPENRIG_E2E_OUT, JSON.stringify(buildShow().p))
  })
})
