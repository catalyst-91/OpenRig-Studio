import { describe, it, expect } from 'vitest'
import { newProject, makeTruss, makeHoist, makeFixture, makeArray, makeBox, uid } from '../src/renderer/src/lib/store'
import { findJoints, applyJoint, trussAxis, trussEnds3, isVertical } from '../src/renderer/src/engine/joints'
import { analyse, arrayGeometry, arrayPickPoints, balancedPickOffset, suggestFramePicks } from '../src/renderer/src/engine/analysis'
import { rigStack, defaultRig } from '../src/renderer/src/library/hardware'
import { planPower } from '../src/renderer/src/engine/power'
import type { BoxObj, TrussObj } from '../src/renderer/src/lib/types'

describe('truss joints', () => {
  it('upright axis points up', () => {
    const t = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 6)
    t.rot = { x: 0, y: -90, z: 0 }
    const a = trussAxis(t)
    expect(a.z).toBeCloseTo(1, 6)
    expect(isVertical(t)).toBe(true)
  })
  it('finds a tower/horizontal corner and joins it with a cube, keeping lengths', () => {
    const p = newProject()
    const up = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 6, 'Up')
    up.rot = { x: 0, y: -90, z: 0 }
    const run = makeTruss('prolyte-h30v', { x: 0.4, y: 0.1, z: 6.3 }, 8, 'Run')
    p.objects.push(up, run)
    const j = findJoints(p, run.id)
    expect(j.length).toBe(1)
    expect(j[0].kind).toBe('tower')
    const cube = applyJoint(p, j[0], [], uid)!
    expect(cube.piece).toBe('cube')
    const r = p.objects.find((o) => o.id === run.id) as TrussObj
    expect(r.length).toBe(8)
    // run's start now butts the cube face: cube centre at tower top + d/2, run end at centre + d/2 along X
    const d = 0.287
    const top = trussEnds3(up)[1]
    expect(r.pos.z).toBeCloseTo(top.z + d / 2, 3)
    expect(r.pos.x).toBeCloseTo(top.x + d / 2, 3)
    expect(r.pos.y).toBeCloseTo(top.y, 3)
    expect(findJoints(p)).toHaveLength(0) // cube now present – no more prompt
  })
  it('a hoist over a corner cube supports both joined trusses', () => {
    const p = newProject()
    const a = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 7 }, 6, 'A')
    const b = makeTruss('prolyte-h30v', { x: 6.145, y: 0.145, z: 7 }, 6, 'B')
    b.rot = { x: 0, y: 0, z: 90 }
    p.objects.push(a, b)
    const j = findJoints(p)
    expect(j.length).toBe(1)
    applyJoint(p, j[0], [], uid)
    const corner = trussEnds3(a)[1]
    p.objects.push(makeHoist('h1000-d8p', { x: corner.x + 0.145, y: corner.y, z: 7.145 }, 'HC'))
    p.objects.push(makeHoist('h1000-d8p', { x: 0, y: 0, z: 7.145 }, 'HA'))
    const bb = p.objects.find((o) => o.name === 'B') as TrussObj
    const bEnd = trussEnds3(bb)[1]
    p.objects.push(makeHoist('h1000-d8p', { x: bEnd.x, y: bEnd.y, z: 7.145 }, 'HB'))
    const an = analyse(p)
    expect(an.trusses[a.id].beam.ok).toBe(true)
    expect(an.trusses[bb.id].beam.ok).toBe(true)
    const hc = Object.values(an.hoists).find((h) => p.objects.find((o) => o.id === h.id)?.name === 'HC')!
    expect(hc.sources.length).toBeGreaterThanOrEqual(3) // A, B and the cube
  })
})

describe('PA pick balance', () => {
  it('balanced offset puts equal load on front and rear picks', () => {
    const a = makeArray('la-k2', { x: 0, y: 0, z: 10 }, 12, 60)
    a.siteAngle = -2
    a.splays = Array(11).fill(4)
    a.pickOffset = balancedPickOffset(a)
    const g = arrayGeometry(a)
    expect(g.front).toBeGreaterThan(0)
    expect(g.rear).toBeGreaterThan(0)
    expect(Math.abs(g.front - g.rear)).toBeLessThan(g.totalKg * 0.03)
  })
})

describe('rig stack', () => {
  it('chain out = steel − roof drop − motor height − truss drop − truss top', () => {
    const h = makeHoist('h1000-d8p', { x: 0, y: 0, z: 7.145 }, 'H1', 10)
    h.rig = { steelZ: 12, roofItem: 'rs-basket-1', roofDrop: 0.45, trussItem: 'rs-choke-1', trussDrop: 0.35, lift: 20, mode: 'hook-up' }
    const st = rigStack(h)!
    expect(st.chainOut).toBeCloseTo(12 - 0.45 - 0.62 - 0.35 - 7.145, 6)
    expect(st.chainSpare).toBeCloseTo(20 - st.chainOut, 6)
    expect(st.warnings).toHaveLength(0)
  })
  it('warns when the chain is too short or the stack too long', () => {
    const h = makeHoist('h500-d8p', { x: 0, y: 0, z: 7 }, 'H1', 9)
    h.rig = { ...defaultRig(h), steelZ: 30, lift: 18 }
    expect(rigStack(h)!.warnings.some((w) => w.includes('only 18 m'))).toBe(true)
    h.rig = { ...defaultRig(h), steelZ: 7.5 }
    expect(rigStack(h)!.chainOut).toBeLessThan(0)
  })
})

describe('power plan', () => {
  const build = (n: number, w: number) => {
    const p = newProject()
    p.objects.push(makeTruss('prolyte-h30v', { x: -6, y: 0, z: 7 }, 12, 'LX1'))
    for (let i = 0; i < n; i++) {
      const f = makeFixture(p, 'generic:spot', { x: -5 + i * 0.3, y: 0, z: 6.85 }, { position: 'LX1' })
      f.powerW = w
      p.objects.push(f)
    }
    return p
  }
  it('packs fixtures into 16 A circuits at 80 % and balances phases', () => {
    const p = build(24, 650) // 650 W ≈ 2.98 A each @230 V pf .95 → 4 per 12.8 A circuit
    const plan = planPower(p)
    const d = plan.distros[0]
    expect(d.circuits).toHaveLength(6)
    expect(d.circuits.every((c) => c.amps <= 16 * 0.8 + 1e-9)).toBe(true)
    const v = Object.values(d.phaseA)
    expect(Math.max(...v) - Math.min(...v)).toBeLessThan(0.01)
  })
  it('adds a second distro when the first is full', () => {
    const p = build(80, 650)
    p.power = { distroA: 32, distroWays: 12 }
    const plan = planPower(p)
    expect(plan.distros.length).toBeGreaterThan(1)
    expect(plan.distros[1].name).toBe('Distro 2')
    expect(plan.unassigned).toHaveLength(0)
  })
  it('fills house circuits first, then the distro', () => {
    const p = build(8, 650)
    p.power = { houseOn: true, distroOn: true, house: [{ name: 'Wall A', amps: 16, phase: 'L1' }] }
    const plan = planPower(p)
    expect(plan.house[0].loads).toHaveLength(4)
    expect(plan.distros[0].circuits.reduce((a, c) => a + c.loads.length, 0)).toBe(4)
  })
  it('splits an LED wall into panel chains per circuit', () => {
    const p = newProject()
    const b = makeBox('Wall', { x: 0, y: 3, z: 3 }, { x: 6, y: 0.1, z: 3.5 }, 'screen') as BoxObj
    b.led = { panelId: 'generic-500' }
    p.objects.push(b)
    const plan = planPower(p)
    const panels = 12 * 7
    expect(plan.loads.length).toBe(Math.ceil(panels / Math.floor((16 * 0.8 * 230 * 0.95) / 180)))
    expect(plan.totals.watts).toBe(panels * 180)
  })
})

describe('PDF set', () => {
  it('renders every page, including power plan and rig hardware, without errors', async () => {
    const { buildPdfHtml, PAGES } = await import('../src/renderer/src/export/pdf')
    const p = newProject()
    p.objects.push(makeTruss('prolyte-h30v', { x: -5, y: 2, z: 7 }, 10, 'LX1'))
    const h1 = makeHoist('h500-d8p', { x: -4.5, y: 2, z: 7.145 }, 'H1', 10)
    const h2 = makeHoist('h500-d8p', { x: 4.5, y: 2, z: 7.145 }, 'H2', 10)
    h1.rig = defaultRig(h1)
    p.objects.push(h1, h2)
    for (let i = 0; i < 6; i++) { const f = makeFixture(p, 'generic:spot', { x: -4 + i * 1.5, y: 2, z: 6.85 }, { position: 'LX1' }); f.powerW = 600; p.objects.push(f) }
    const wall = makeBox('Wall', { x: 0, y: 5, z: 3 }, { x: 4, y: 0.1, z: 2.5 }, 'screen') as BoxObj
    wall.led = { panelId: 'roe-bp2v2' }
    p.objects.push(wall)
    const html = buildPdfHtml(p, analyse(p), PAGES.map((x) => x.id).filter((id) => !id.startsWith('3d')), {}, [])
    expect(html).toContain('Power Plan')
    expect(html).toContain('Motors, Chain &amp; Attachments'.replace('&amp;', '&'))
    expect(html).toContain('Distro')
    expect(html).toContain('Round sling 1 m basket')
  })
})

describe('speaker frame picks', () => {
  it('suggests the closest permitted single hole and a dual pair bracketing balance', () => {
    const holes = [0.25, 0, -0.25]
    expect(suggestFramePicks(holes, 0.2, 'single')).toEqual([0.25])
    expect(suggestFramePicks(holes, 0.2, 'front-rear')).toEqual([-0.25, 0.25])
    expect(suggestFramePicks(holes, 0.4, 'front-rear')).toEqual([])
  })

  it('honours the single motor offset for a rotated array', () => {
    const array = makeArray('jbl-srx906la', { x: 2, y: 3, z: 5 }, 2, 0)
    array.rot.z = 90
    array.pickMode = 'single'
    array.pickOffset = -0.25
    expect(arrayPickPoints(array)[0]).toEqual({ x: 2.25, y: 3, z: 5 })
  })
})

describe('round truss', () => {
  it('excludes rings from straight-span results and flags them for separate analysis', () => {
    const project = newProject()
    const ring = makeTruss('global-f34', { x: 0, y: 0, z: 6 }, 4 * Math.PI, 'Circular LX')
    ring.piece = 'ring'
    ring.ringDiameter = 4
    project.objects.push(ring)
    const results = analyse(project)
    expect(results.trusses[ring.id]).toBeUndefined()
    expect(results.warnings.some((warning) => warning.id === ring.id && warning.level === 'error')).toBe(true)
  })
})
