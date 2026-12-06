import { readLedHardware, writeLedHardware } from '../src/renderer/src/library/ledHardware'
import { describe, it, expect } from 'vitest'
import { newProject, makeBox, makeArray, makeHoist, makeTruss } from '../src/renderer/src/lib/store'
import { copyLedCabling, ledBend, ledBuild, ledOutlineMask, snakePath } from '../src/renderer/src/engine/led'
import { analyse, arrayGeometry } from '../src/renderer/src/engine/analysis'
import { planPower } from '../src/renderer/src/engine/power'
import { SPEAKER_TYPES, findSpeaker, bumpersFor, findTruss } from '../src/renderer/src/library/builtin'
import { DB_FIXTURES } from '../src/renderer/src/library/db/fixtures'
import { LED_DB, LED_RIG } from '../src/renderer/src/library/db/led'
import { speakerReport } from '../src/renderer/src/export/reports'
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
    const left = wall('roe-bp2v2', 6, 3)
    left.name = 'Wall left'
    const right = wall('generic-500', 1, 0.5)
    right.name = 'Wall right'
    right.led = { ...right.led!, portMode: 'manual', redundant: true }
    p.objects.push(left, right)
    const html = buildPdfHtml(p, analyse(p), ['led-build', 'led-data', 'led-power'], {}, [])
    expect(html).toContain('LED Data Cabling')
    expect(html).toContain('LED Power Cabling')
    expect(html).toContain('px per port')
    expect(html).toContain('Wall left')
    expect(html).toContain('Wall right')
    expect(html).toContain('Primary output')
    expect(html).toContain('Secondary output')
    expect(html).toContain('Wall right data D1: secondary port is not connected.')
    expect(html).toContain('<polyline')
  })
})

describe('expanded equipment catalogue', () => {
  it('preserves distinct DMX modes and an exact GDTF identity for the Outcast wash', () => {
    const fixture = DB_FIXTURES.find((f) => f.name === 'Rogue Outcast 2X Wash')
    expect(fixture?.gdtfGuid).toBe('BC2F6B96-7E0D-40D4-8677-C463CA6E3E1D')
    expect(fixture?.modes.filter((mode) => mode.footprint === 33).map((mode) => mode.name)).toEqual(['33ch', '33CH MS'])
  })

  it('calculates resolution, power and panel weight from the Graphite entry', () => {
    const build = ledBuild(wall('roe-gp26-4in1', 1, 2))
    expect(build).toMatchObject({ n: 4, resW: 384, resH: 768, maxW: 1000, avgW: 500, panelKg: 34.4 })
  })

  it('shows front and side fill roles in the speaker report', () => {
    const project = newProject()
    const front = makeArray('yamaha-dxr8mkii', { x: 0, y: 0, z: 0 }, 1, 0, 'Fill 1')
    const side = makeArray('yamaha-dzr10', { x: 5, y: 0, z: 0 }, 1, 0, 'Fill 2')
    project.objects = [{ ...front, role: 'front-fill', stack: true }, { ...side, role: 'side-fill', stack: true }]
    const html = speakerReport(project, [])
    expect(html).toContain('Front fill')
    expect(html).toContain('Side fill')
    expect(html).toContain('Yamaha DXR8mkII')
  })

  it('includes catalogue member mass while requiring unverified structural capacity', () => {
    const project = newProject()
    const truss = makeTruss('eurotruss-fd32', { x: 0, y: 0, z: 6 }, 4)
    project.objects = [truss]
    const result = analyse(project)
    expect(findTruss(truss.typeId)).toMatchObject({ shape: 'ladder', weightPerM: 3, layoutOnly: true })
    expect(result.trusses[truss.id].selfKg).toBeGreaterThan(0)
    expect(result.warnings.some((warning) => warning.id === truss.id && warning.text.includes('applicable structural ratings'))).toBe(true)
  })
})

describe('LED wall cable reuse and extender outputs', () => {
  it('reflects the grid and both cable paths without reversing link order', () => {
    const source = wall('generic-500', 1.5, 1)
    source.led!.hidden = [2]
    source.led!.dataRuns = [{ id: 'D1', name: 'D1', cells: [0, 3, 4] }]
    source.led!.powerRuns = [{ id: 'P1', name: 'P1', cells: [1, 4, 5] }]
    const build = ledBuild(source)!
    const target = ledBuild(wall('generic-500', 1.5, 1))!
    expect(copyLedCabling(build, target, true)).toMatchObject({
      hidden: [0],
      dataRuns: [{ cells: [2, 5, 4] }],
      powerRuns: [{ cells: [1, 4, 3] }]
    })
    expect(copyLedCabling(build, ledBuild(wall('generic-500', 1, 1))!, false)).toBeNull()
  })

  it('assigns primaries before secondary ports and reports missing routes', () => {
    const screen = wall('generic-500', 4.5, 0.5)
    screen.led = {
      panelId: 'generic-500', processorId: 'novastar-mctrl4k', dataLimit: 1, redundant: true,
      extenders: [{ id: '1', modelId: 'novastar-cvt10', quantity: 1 }]
    }
    const plan = ledBuild(screen)!.portPlan
    expect(plan.outputs).toHaveLength(8)
    expect(Object.values(plan.routes).filter((route) => route.primary)).toHaveLength(8)
    expect(Object.values(plan.routes).filter((route) => route.secondary)).toHaveLength(0)
    expect(plan.warnings).toContain('Wall data D9: primary port is not connected.')
  })

  it('splits backup routes across extenders and reports conflicts in manual mode', () => {
    const screen = wall('generic-500', 1, 0.5)
    screen.led = {
      panelId: 'generic-500', processorId: 'novastar-mx40', dataLimit: 1, redundant: true,
      extenders: [{ id: '1', modelId: 'novastar-cvt10-pro', quantity: 2 }]
    }
    const plan = ledBuild(screen)!.portPlan
    expect(plan.routes.D1).toEqual({ primary: '1:1:1', secondary: '1:2:1' })
    expect(plan.warnings).toEqual([])
    screen.led.portMode = 'manual'
    screen.led.portRoutes = { D1: { primary: '1:1:1', secondary: '1:1:1' } }
    const manual = ledBuild(screen)!.portPlan
    expect(manual.warnings.some((warning) => warning.includes('already assigned'))).toBe(true)
    expect(manual.warnings).toContain('Wall data D2: primary port is not connected.')
  })

  it('round-trips custom hardware and includes it in the wall weight and load checks', () => {
    const item = { id: 'custom:test', name: 'Custom beam', kind: 'hang-bar' as const, wide: 1, kg: 10, wllKg: 15, picks: 2 as const }
    const imported = readLedHardware(writeLedHardware(item))
    expect(imported).toEqual(item)
    const screen = wall('generic-500', 0.5, 1)
    screen.led = { ...screen.led!, customRig: imported, rigId: item.id }
    const build = ledBuild(screen)!
    expect(build.rig?.name).toBe(item.name)
    expect(build.rigKg).toBe(10.5)
    expect(build.hang).toHaveLength(2)
    expect(build.warnings.some((warning) => warning.includes('over the Custom beam WLL'))).toBe(true)
    expect(() => readLedHardware(writeLedHardware({ ...item, wide: 0 }))).toThrow()
  })
})

describe('expanded LED and VRX libraries', () => {
  it('uses published cabinet sizes and watts for Absen and Event Pixels', () => {
    const half = ledBuild(wall('absen-pl29-pro-half', 1, 1))!
    const full = ledBuild(wall('absen-pl29-pro-full', 1, 1))!
    const tuna = ledBuild(wall('eventpixels-tuna29-500x500', 1, 1))!
    expect([half.n, half.maxW, half.panelKg, half.resH]).toEqual([4, 610, 32, 336])
    expect([full.n, full.maxW, full.panelKg, full.resH]).toEqual([2, 610, 26, 336])
    expect([tuna.n, tuna.maxW, tuna.panelKg]).toEqual([4, 480, 30.4])
  })

  it('excludes unused cabinets from shaped-wall power and runs', () => {
    const b = wall('absen-pl29-pro-half', 2.5, 2.5)
    b.led!.hidden = ledOutlineMask(5, 5, 'circle')
    const circle = ledBuild(b)!
    expect(circle.n).toBe(21)
    expect(circle.dataRuns.flatMap((run) => run.run.cells).sort((a, b) => a - b)).toEqual(circle.cells)
    expect(circle.maxW).toBe(21 * 152.5)
    expect(ledOutlineMask(5, 5, 'triangle')).toHaveLength(12)
  })

  it('bends flexible walls and requires verified hardware before assigning picks', () => {
    const b = wall('absen-fl29', 2, 1)
    b.led!.bendDeg = 30
    expect(ledBend(b)).toBe(30)
    expect(ledBuild(b)!.hang).toHaveLength(0)
    const id = 'custom:verified'
    b.led!.customRig = { id, name: 'Verified flex mount', kind: 'hang-bar', kg: 2, wllKg: 90, wide: 1 }
    b.led!.rigId = id
    const curved = ledBuild(b)!
    expect(curved.hang).toHaveLength(4)
    expect(curved.hang[0].world.y).toBeLessThan(curved.hang[1].world.y)
    expect(curved.maxW).toBe(8 * 124.5)
    b.led!.bendDeg = 90
    expect(ledBend(b)).toBe(45)
  })

  it('models the VRX as fixed curvature and flags excess powered elements', () => {
    const p = newProject()
    const a = makeArray('jbl-vrx932lap', { x: 0, y: 2, z: 5 }, 6, 5)
    p.objects.push(a)
    expect(a.pickMode).toBe('single')
    expect(arrayGeometry(a).els.map((element) => element.angle)).toEqual([0, 15, 30, 45, 60, 75])
    expect(analyse(p).warnings.some((warning) => warning.text.includes('limit of 5'))).toBe(true)
  })
})
