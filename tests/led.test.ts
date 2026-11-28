import { describe, it, expect } from 'vitest'
import { newProject, makeBox, makeArray, makeHoist, makeTruss } from '../src/renderer/src/lib/store'
import { ledBuild, snakePath } from '../src/renderer/src/engine/led'
import { analyse } from '../src/renderer/src/engine/analysis'
import { planPower } from '../src/renderer/src/engine/power'
import { SPEAKER_TYPES, findSpeaker, bumpersFor } from '../src/renderer/src/library/builtin'
import { DB_FIXTURES } from '../src/renderer/src/library/db/fixtures'
import { LED_DB, LED_RIG } from '../src/renderer/src/library/db/led'
import type { BoxObj } from '../src/renderer/src/lib/types'

const wall = (panelId: string, w: number, h: number, z = 4) => {
  const b = makeBox('Wall', { x: 0, y: 3, z }, { x: w, y: 0.1, z: h }, 'screen') as BoxObj
  b.led = { panelId }
  return b
}

describe('LED data limits', () => {
  it('pixels per port set the panels per data run and fall with bit depth', () => {
    const b = wall('roe-bp2v2', 6, 3)
    const r8 = ledBuild(b)!
    expect(r8.pxPerPanel).toBe(176 * 176)
    expect(r8.dataLimit).toBe(Math.floor(525000 / (176 * 176)))
    b.led!.bitDepth = 10
    const r10 = ledBuild(b)!
    expect(r10.dataLimit).toBe(Math.floor((525000 * 0.75) / (176 * 176)))
    expect(r10.dataRuns.length).toBeGreaterThanOrEqual(r8.dataRuns.length)
    b.led!.fps = 120
    expect(ledBuild(b)!.dataLimit).toBeLessThan(r10.dataLimit)
  })
  it('auto runs keep whole columns and cover every panel exactly once', () => {
    const r = ledBuild(wall('roe-bp2v2', 6, 3))! // 12 × 6
    const all = r.dataRuns.flatMap((x) => x.run.cells)
    expect(new Set(all).size).toBe(r.n)
    expect(all.length).toBe(r.n)
    expect(r.dataRuns[0].count % r.rows).toBe(0)
    expect(r.dataRuns.every((x) => !x.over && x.jumps === 0)).toBe(true)
  })
  it('flags a hand-drawn run that is too long, and skipped panels', () => {
    const b = wall('roe-bp2v2', 6, 3)
    const path = snakePath(12, 6, new Set(Array.from({ length: 72 }, (_, i) => i)))
    b.led!.dataRuns = [{ id: 'D1', name: 'D1', cells: path.slice(0, 40) }]
    const r = ledBuild(b)!
    expect(r.dataRuns[0].over).toBe(true)
    expect(r.unassignedData.length).toBe(32)
    expect(r.warnings.some((w) => w.includes('D1'))).toBe(true)
  })
})

describe('LED power and weight', () => {
  it('power runs obey the manufacturer link-through limit and feed the power plan', () => {
    const p = newProject()
    const b = wall('roe-bp2v2', 6, 3)
    p.objects.push(b)
    const r = ledBuild(b)!
    expect(r.powerLimit).toBe(12) // 16 A would allow 14; ROE limit is 12 at 230 V
    expect(r.powerRuns.length).toBe(Math.ceil(72 / 12))
    const plan = planPower(p)
    expect(plan.totals.watts).toBeCloseTo(72 * 190, 6)
    expect(r.ampsPerPhase).toBeCloseTo(r.ampsMax / 3, 6)
  })
  it('flown walls hang from bars onto hoists, with panels + bars + cable', () => {
    const p = newProject()
    p.objects.push(makeTruss('prolyte-h30v', { x: -4, y: 3, z: 6 }, 8, 'Video'))
    p.objects.push(makeHoist('h1000-d8p', { x: -3.5, y: 3, z: 6.145 }, 'V1', 10), makeHoist('h1000-d8p', { x: 3.5, y: 3, z: 6.145 }, 'V2', 10))
    const b = wall('roe-bp2v2', 6, 3, 4.35) // top at 5.85
    b.led!.rigId = 'roe-hang-2'
    p.objects.push(b)
    const r = ledBuild(b)!
    expect(r.mount).toBe('flown')
    expect(r.bars.length).toBe(6)
    expect(r.hang.reduce((s, h) => s + h.kg, 0)).toBeCloseTo(r.panelKg + r.cableKg + r.rigKg, 3)
    const a = analyse(p)
    expect(a.attached[b.id]).toBeTruthy()
    expect(a.warnings.some((w) => w.text.includes('no hoist or truss above'))).toBe(false)
  })
  it('warns when a ground stack is too tall', () => {
    const b = wall('roe-bp2v2', 3, 6, 3)
    b.led!.mount = 'ground'
    expect(ledBuild(b)!.warnings.some((w) => w.includes('ground-stacked'))).toBe(true)
  })
})

describe('databases', () => {
  it('speaker database merges with frames and limits', () => {
    expect(SPEAKER_TYPES.length).toBeGreaterThan(120)
    const j8 = findSpeaker('db-j8')
    expect(bumpersFor(j8)[0].rig?.maxBoxes).toBe(24)
    const a = makeArray('db-q1', { x: 0, y: 0, z: 8 }, 18, 11)
    a.splays = Array(17).fill(2)
    const p = newProject()
    p.objects.push(a)
    expect(analyse(p).warnings.some((w) => w.text.includes('exceeds the Q flying frame limit of 16'))).toBe(true)
  })
  it('fixture, LED and rigging tables are consistent', () => {
    expect(DB_FIXTURES.length).toBeGreaterThan(120)
    expect(DB_FIXTURES.filter((f) => f.gdtfGuid).length).toBeGreaterThan(100)
    expect(new Set(DB_FIXTURES.map((f) => f.id)).size).toBe(DB_FIXTURES.length)
    expect(new Set(LED_DB.map((f) => f.id)).size).toBe(LED_DB.length)
    const rigIds = new Set(LED_RIG.map((r) => r.id))
    for (const p of LED_DB) for (const r of p.rig ?? []) expect(rigIds.has(r)).toBe(true)
    const sp = new Set(SPEAKER_TYPES.map((s) => s.id))
    expect(sp.size).toBe(SPEAKER_TYPES.length)
    for (const s of SPEAKER_TYPES) for (const b of s.bumperIds ?? []) expect(sp.has(b)).toBe(true)
  })
})

describe('LED PDF pages', () => {
  it('renders data, power and build pages', async () => {
    const { buildPdfHtml } = await import('../src/renderer/src/export/pdf')
    const p = newProject()
    p.objects.push(wall('roe-bp2v2', 6, 3))
    const html = buildPdfHtml(p, analyse(p), ['led-build', 'led-data', 'led-power'], {}, [])
    expect(html).toContain('LED Data Cabling')
    expect(html).toContain('LED Power Cabling')
    expect(html).toContain('px per port')
    expect(html).toContain('<polyline')
  })
})
