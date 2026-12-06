import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { motorFailure, outOfLevel, solveFrame } from '../src/renderer/src/engine/frame3d'
import { solveChains } from '../src/renderer/src/engine/structural'
import { makeBox, makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

function run(spans: number, motors: number[]) {
  const p = newProject()
  p.objects.push(...Array.from({ length: spans }, (_, i) => makeTruss('global-f34', { x: i * 3, y: 0, z: 6 }, 3, 'T' + (i + 1))))
  p.objects.push(...motors.map((x, i) => makeHoist('h500', { x, y: 0, z: 6.2 }, 'M' + (i + 1))))
  return p
}

describe('3D frame solver', () => {
  it('carries FD32 fixture and member weight to FD33 uprights through defined swivel transfers', () => {
    const p = newProject()
    const lane = makeTruss('eurotruss-fd32', { x: 0, y: 0, z: 4 }, 3, 'Rear')
    lane.extraKg = 0
    const uprights = [0, 3].map((x) => {
      const tower = makeTruss('eurotruss-fd33', { x, y: .11, z: 0 }, 4.5, 'Upright ' + x)
      tower.rot.y = -90
      tower.extraKg = 0
      tower.basePlate = { width: 1, depth: 1, thickness: .01, weightKg: 20 }
      return tower
    })
    // The fixture load is between the nodes rather than at either clamp.
    const fixture = makeFixture(p, Object.keys(p.fixtureTypes)[0], lane.pos)
    fixture.trussMount = { trussId: lane.id, chord: 'bottom', station: 1.5 }
    p.objects = [lane, ...uprights, fixture]
    p.trussCouplers = uprights.map((tower, i) => ({
      id: 'clamp-' + i, kind: 'swivel', centresMm: 110,
      a: { trussId: lane.id, chord: 'bottom', station: i * 3 },
      b: { trussId: tower.id, chord: 'bottom-near', station: 3.88 },
      verticalTransfer: { stiffnessKNm: 10000, limitKg: 100, reference: 'Test fixture' }
    }))
    // Match the selected FD33 chord offsets so the joint centres are transverse to both tube axes.
    const u = uprights[0]
    const shift = .12 * .577
    uprights.forEach((tower, i) => { tower.pos.x = i * 3 - shift; tower.pos.y = .23 })
    const a = analyse(p)
    expect(a.trusses[lane.id].loads.some((load) => load.id === fixture.id)).toBe(true)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    expect(f.transfers).toHaveLength(2)
    expect(f.transfers!.every((transfer) => transfer.peakKg > 4.5)).toBe(true)
    const expected = a.trusses[lane.id].selfKg + a.trusses[lane.id].loads[0].kg + 2 * a.towers[u.id].selfKg
    expect(f.reactions.reduce((sum, reaction) => sum + reaction.byCase.GQ.fz, 0)).toBeCloseTo(expected, 0)
    expect(f.ok).toBe(false) // capacity absent, even though the gravity solution is accounted for
    p.trussCouplers[0].verticalTransfer!.limitKg = 1
    const overloaded = solveFrame(p, analyse(p))
    expect(overloaded.warnings.some((warning) => warning.text.includes('coupler vertical demand'))).toBe(true)
  })

  it('models a ring after ring-specific data and explicit motor assignments are entered', () => {
    const p = newProject()
    const ring = makeTruss('global-f34', { x: 0, y: 0, z: 5 }, 4 * Math.PI, 'Ring')
    ring.piece = 'ring'
    ring.ringDiameter = 4
    ring.structural = { reference: 'Analytical test', momentKNm: 10, shearKN: 10, strongEIkNm2: 1200, weakEIkNm2: 1200 }
    const motors = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, y]) => ({
      ...makeHoist('h500', { x, y, z: 5.2 }), supportTrussId: ring.id
    }))
    const fixture = makeFixture(p, Object.keys(p.fixtureTypes)[0], ring.pos)
    fixture.trussMount = { trussId: ring.id, chord: 'bottom-near', station: 2 }
    p.objects = [ring, ...motors, fixture]
    const a = analyse(p)
    expect(a.ringLoads?.[ring.id].loads).toHaveLength(1)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    expect(f.members).toHaveLength(1)
    expect(f.reactions).toHaveLength(4)
    expect(f.reactions.reduce((sum, support) => sum + support.byCase.GQ.fz, 0))
      .toBeCloseTo(7 * 4 * Math.PI + a.ringLoads![ring.id].loads[0].kg, 0)
  })

  it('matches the continuous-beam solution for a straight run', () => {
    const p = run(3, [0, 3, 6, 9])
    const a = analyse(p)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    const chain = solveChains(p, a)[0].share.map((s) => s.continuousKg)
    const hoists = f.reactions.filter((r) => r.kind === 'hoist').sort((x, y) => x.name.localeCompare(y.name)).map((r) => r.byCase.GQ.fz)
    // springy chains let the reactions even out a little; within 10 % of the rigid-support answer
    hoists.forEach((kg, i) => expect(Math.abs(kg - chain[i]) / chain[i]).toBeLessThan(0.1))
    expect(hoists[1] / hoists[0]).toBeGreaterThan(2)
    const total = hoists.reduce((s, x) => s + x, 0)
    expect(Math.abs(total - a.trusses[p.objects[0].id].selfKg * 3)).toBeLessThan(2)
  })

  it('reports a deflected shape and member utilisation', () => {
    const p = run(1, [0, 3])
    const f = solveFrame(p, analyse(p))
    expect(f.members).toHaveLength(1)
    const mid = f.shape.members[0].points.reduce((m, q) => Math.min(m, q.d.z), 0)
    expect(mid).toBeLessThan(0)
    expect(f.members[0].util).toBeGreaterThan(0)
    expect(f.members[0].util).toBeLessThan(0.2)
  })

  it('one motor failure: the load finds the neighbours, or the span drops', () => {
    const p = run(3, [0, 3, 6, 9])
    const r = motorFailure(p, analyse(p))
    expect(r).toHaveLength(4)
    const inner = r.find((x) => x.name === 'M2')!
    expect(inner.collapses).toBe(false) // joined truss cantilevers or spans 6 m over the gap
    expect(inner.worstHoist!.kg).toBeGreaterThan(0)
    const single = motorFailure(run(1, [0, 3]), analyse(run(1, [0, 3])))
    expect(single.every((x) => x.collapses)).toBe(true)
  })

  it('a free-standing upright under wind gets head sway, a base moment and a buckling check', () => {
    const p = newProject()
    const up = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 6, 'Mast')
    up.rot = { x: 0, y: -90, z: 0 }
    p.objects.push(up)
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 15, gustMs: 20, windFrom: 0 } as typeof p.weather
    const f = solveFrame(p, analyse(p))
    expect(f.error).toBeUndefined()
    const m = f.members.find((x) => x.id === up.id)!
    expect(m.role).toBe('upright')
    expect(m.allowAxialKN).toBeGreaterThan(0)
    const base = f.reactions.find((r) => r.kind === 'base')!
    expect(base.byCase.GW0.m).toBeGreaterThan(0)
    expect(m.caseId).not.toBe('GQ')
  })

  it('a ground-support roof carries its loads down the towers and sways under wind', () => {
    const p = newProject()
    const d = 0.29, trim = 7
    const xs = [-5, 5], ys = [0, 6]
    for (const y of ys) for (const x of xs) {
      const t = makeTruss('prolyte-h30v', { x, y, z: 0 }, trim - d / 2, `Tower ${x},${y}`)
      t.rot = { x: 0, y: -90, z: 0 }
      p.objects.push(t, makeTruss('prolyte-h30v', { x: x - d / 2, y, z: trim }, d, 'Block'))
      p.objects[p.objects.length - 1].piece = 'cube'
    }
    for (const y of ys) p.objects.push(makeTruss('prolyte-h30v', { x: xs[0] + d / 2, y, z: trim }, 10 - d, `Beam ${y}`))
    for (const x of xs) { const t = makeTruss('prolyte-h30v', { x, y: d / 2, z: trim }, 6 - d, `Side ${x}`); t.rot = { x: 0, y: 0, z: 90 }; p.objects.push(t) }
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 12, gustMs: 15, windFrom: 0 } as typeof p.weather
    const a = analyse(p)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    const bases = f.reactions.filter((r) => r.kind === 'base')
    expect(bases).toHaveLength(4)
    const down = bases.reduce((s, b) => s + b.byCase.GQ.fz, 0)
    const self = p.objects.filter((o) => o.kind === 'truss').reduce((s, o) => s + ((a.trusses[o.id]?.selfKg ?? a.towers[o.id]?.selfKg) ?? 0), 0)
    expect(down).toBeGreaterThan(self * 0.9)
    // wind from upstage pushes the roof downstage: the bases resist with a horizontal force towards +Y
    expect(bases.reduce((s, b) => s + b.byCase.GW0.fy, 0)).toBeGreaterThan(0)
    expect(f.members.filter((m) => m.role === 'upright')).toHaveLength(4)
  })

  it('line loads go onto the span and the motors', () => {
    const p = run(1, [0, 3])
    const t = p.objects[0] as import('../src/renderer/src/lib/types').TrussObj
    t.lineLoads = [{ from: 0, to: 2, kgPerM: 10, label: 'Loom' }]
    const a = analyse(p)
    expect(a.trusses[t.id].loads.reduce((s, l) => s + l.kg, 0)).toBeCloseTo(20, 5)
    const f = solveFrame(p, a)
    const [m1, m2] = f.reactions.sort((x, y) => x.name.localeCompare(y.name)).map((r) => r.byCase.GQ.fz)
    expect(m1).toBeGreaterThan(m2) // the loom sits nearer M1
  })

  function mastInWind(guys: boolean) {
    const p = newProject()
    const up = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 6, 'Mast')
    up.rot = { x: 0, y: -90, z: 0 }
    if (guys) up.guys = [{ x: 0, y: 5 }, { x: 0, y: -5 }, { x: 5, y: 0 }, { x: -5, y: 0 }].map((a) => ({ anchor: { ...a, z: 0 }, wllKg: 500 }))
    const screen = makeBox('Banner', { x: 0, y: 0, z: 4 }, { x: 0.05, y: 0.05, z: 0.05 }, 'set', '#888', 'Set')
    p.objects.push(up, screen)
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 15, gustMs: 20, windFrom: 0 } as typeof p.weather
    return { p, up }
  }
  it('guy wires are tension-only, cut the head sway and the base moment', () => {
    const free = mastInWind(false), guyed = mastInWind(true)
    const ff = solveFrame(free.p, analyse(free.p)), fg = solveFrame(guyed.p, analyse(guyed.p))
    expect(fg.guys).toHaveLength(4)
    // wind from upstage (+Y) pushes downstage: the upstage guy (anchor at +Y) pulls, the downstage one goes slack
    const up = fg.guys.find((gy) => gy.anchor.y > 0)!, down = fg.guys.find((gy) => gy.anchor.y < 0)!
    expect(up.byCase.GW0).toBeGreaterThan(1)
    expect(down.byCase.GW0).toBeLessThan(1)
    expect(up.anchorKg).toBeGreaterThan(0)
    const mf = ff.reactions.find((r) => r.kind === 'base')!.byCase.GW0.m!, mg = fg.reactions.find((r) => r.kind === 'base')!.byCase.GW0.m!
    expect(mg).toBeLessThan(mf * 0.5)
    const allowF = ff.members[0].allowAxialKN!, allowG = fg.members[0].allowAxialKN!
    expect(allowG).toBeGreaterThan(allowF) // pinned at the head: shorter buckling length
  })

  it('design codes: EN adds factored cases, ANSI the 0.6 D + W uplift case', () => {
    const { p } = mastInWind(false)
    p.settings.designCode = 'en13814'
    const en = solveFrame(p, analyse(p))
    expect(en.cases.some((c) => c.id === 'U1' && c.ult)).toBe(true)
    p.settings.designCode = 'ansi-e121'
    const ansi = solveFrame(p, analyse(p))
    expect(ansi.cases.find((c) => c.id === 'GW0')!.g).toBe(0.6)
  })

  it('a canopy lifts a ground-support roof in wind', () => {
    const p = newProject()
    const d = 0.29, trim = 6
    for (const x of [-4, 4]) for (const y of [0, 6]) {
      const t = makeTruss('prolyte-h30v', { x, y, z: 0 }, trim, 'T'); t.rot = { x: 0, y: -90, z: 0 }; p.objects.push(t)
    }
    for (const y of [0, 6]) p.objects.push(makeTruss('prolyte-h30v', { x: -4, y, z: trim }, 8, 'Beam'))
    for (const x of [-4, 4]) { const t = makeTruss('prolyte-h30v', { x, y: 0, z: trim }, 6, 'Side'); t.rot = { x: 0, y: 0, z: 90 }; p.objects.push(t) }
    const roof = makeBox('Roof', { x: 0, y: 3, z: trim + d / 2 + 0.1 }, { x: 9, y: 7, z: 0.04 }, 'set', '#222', 'Set')
    roof.weightKg = 38; roof.canopy = true
    p.objects.push(roof)
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 18, gustMs: 25, windFrom: 0 } as typeof p.weather
    const f = solveFrame(p, analyse(p))
    expect(f.error).toBeUndefined()
    const bases = f.reactions.filter((r) => r.kind === 'base')
    const gq = bases.reduce((s, b) => s + b.byCase.GQ.fz, 0), gw = bases.reduce((s, b) => s + b.byCase.GW0.fz, 0)
    expect(gw).toBeLessThan(gq) // suction under the canopy takes load off the bases
    expect(bases.some((b) => b.uplift)).toBe(true) // 25 m/s over 63 m² lifts a light roof
  })

  it('a motor trimmed high picks up load from its neighbours', () => {
    const p = run(3, [0, 3, 6, 9])
    const r = outOfLevel(p, analyse(p), 0.05)
    expect(r).toHaveLength(4)
    const m2 = r.find((x) => x.name === 'M2')!
    expect(m2.raisedKg).toBeGreaterThan(m2.baseKg)
  })

  it('hoist and load overviews list every motor and every load', async () => {
    const { hoistOverviewPages, loadOverviewPages } = await import('../src/renderer/src/export/overviews')
    const p = run(2, [0, 3, 6])
    ;(p.objects[0] as import('../src/renderer/src/lib/types').TrussObj).lineLoads = [{ from: 0, to: 3, kgPerM: 4, label: 'Drape' }]
    const a = analyse(p)
    const h = hoistOverviewPages(p, a)[1].body
    for (const n of ['M1', 'M2', 'M3']) expect(h).toContain(n)
    const l = loadOverviewPages(p, a)[1].body
    expect(l).toContain('Drape'); expect(l).toContain('4 kg/m')
  })
})
