import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { solveFrame } from '../src/renderer/src/engine/frame3d'
import { chartUtil, spanDemand } from '../src/renderer/src/engine/loadChart'
import { inspectCoupler } from '../src/renderer/src/engine/rigHardwareSelection'
import { diffCatalogues, duplicateSkus, factConflicts, lookalikes, validateCatalogue } from '../src/renderer/src/engine/structuralCatalogue'
import { cataloguePart, publishedModeFactor, publishedWll, spanChart, spanCharts, STRUCTURAL_CATALOGUE, stockLengths, trussRecord } from '../src/renderer/src/library/structuralDb'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { TrussObj } from '../src/renderer/src/lib/types'
import { findTruss, HOIST_TYPES, TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { hardwareSchedule } from '../src/renderer/src/engine/hardwareSchedule'
import { factValue } from '../src/renderer/src/engine/structuralCatalogue'

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const G = 9.80665

describe('structural catalogue', () => {
  it('is valid, sourced and never holds a solver input', () => {
    expect(validateCatalogue(STRUCTURAL_CATALOGUE)).toEqual([])
    for (const item of STRUCTURAL_CATALOGUE.items) for (const fact of item.facts) expect(fact.source.url).toMatch(/^https:/)
    expect(JSON.stringify(STRUCTURAL_CATALOGUE)).not.toMatch(/openrig_seed|allowMoment|stiffnessKNm/)
    for (const id of ['eurotruss:FD32', 'eurotruss:FD33', 'eurotruss:FD/HD32 L90/H', 'eurotruss:FD/HD33-L90', 'eurotruss:PLB-SQ-800', 'doughty:T57102', 'doughty:IP57100']) expect(cataloguePart(id), id).toBeTruthy()
  })
  it('rejects malformed, unsourced and implausible records', () => {
    const bad = (edit: (c: any) => void) => { const c: any = copy(STRUCTURAL_CATALOGUE); edit(c.items.find((i: any) => i.id === 'eurotruss:FD32')); return validateCatalogue(c).join('\n') }
    expect(bad((i) => { i.facts[0].source.url = 'http://example.com' })).toMatch('no https source')
    expect(bad((i) => { i.loadCases[0].rows[3].centreKg = 3800 })).toMatch('rises with span')
    expect(bad((i) => { i.loadCases[0].rows.reverse() })).toMatch('out of order')
    expect(bad((i) => { i.facts[0].value = -1 })).toMatch('out of range')
    expect(bad((i) => { i.kind = 'magic' })).toMatch('unknown kind')
    for (const junk of [null, {}, [], { format: 'openrig-structural-catalogue', version: 1, date: '2026-12-10', items: [null, 1, {}] }]) expect(validateCatalogue(junk).length).toBeGreaterThan(0)
  })
  it('flags duplicate SKUs, disagreeing sources and lookalikes', () => {
    expect(duplicateSkus(STRUCTURAL_CATALOGUE.items).map((d) => d.sku)).toEqual(expect.arrayContaining(['Event Lighting EP8121', 'Event Lighting EP8122']))
    expect(factConflicts(cataloguePart('eurotruss:FD33')!).map((c) => c.field)).toEqual(['massKgPerM'])
    expect(lookalikes(cataloguePart('eurotruss:FD34')!, STRUCTURAL_CATALOGUE.items).map((i) => i.id)).toContain('eurotruss:HD34-series')
  })
  it('reports revision changes by field but ignores a new retrieval date', () => {
    const next = copy(STRUCTURAL_CATALOGUE.items), fd32 = next.find((i) => i.id === 'eurotruss:FD32')!
    fd32.facts[0].source.retrieved = '2027-01-01'
    expect(diffCatalogues(STRUCTURAL_CATALOGUE.items, next)).toEqual([])
    fd32.facts.find((f) => f.field === 'massKgPerM')!.value = 3.2
    const gone = next.pop()!
    const diff = diffCatalogues(STRUCTURAL_CATALOGUE.items, next)
    expect(diff.find((d) => d.id === 'eurotruss:FD32')!.details).toEqual(['Mass per metre: 3 kg/m → 3.2 kg/m'])
    expect(diff.find((d) => d.id === gone.id)!.change).toBe('removed')
  })
  it('keeps lifting and static ratings apart and leaves slip unknown', () => {
    const part = cataloguePart('doughty:T57102')!
    expect(publishedWll(part)).toMatchObject({ liftingKg: 375, staticKg: 750, direction: 'straight-pull' })
    expect(part.unknown).toContain('alongTubeCapacity')
    expect(stockLengths('eurotruss-fd32')).toEqual([4, 3.5, 3, 2.5, 2, 1.5, 1, .75, .5])
    expect(stockLengths('global-f34')).toEqual([4, 3, 2.5, 2, 1.5, 1])
    expect(stockLengths('milos-m290-trio')).toBeUndefined()
  })
})

describe('manufacturer load table', () => {
  it('gives textbook bending and shear', () => {
    const d = spanDemand(6, 10, [{ s: 3, kg: 100 }])
    expect(Math.max(...d.map((p) => p.m))).toBeCloseTo(100 * 6 / 4 + 10 * 36 / 8, 6)
    expect(d[0].v).toBeCloseTo(80, 6)
  })
  it('returns every published load at its limit, and 2% more over it', () => {
    for (const type of TRUSS_TYPES.map((t) => t.id)) for (const chart of spanCharts(type)) {
      const self = Math.min(...trussRecord(type)!.facts.filter((f) => f.field === 'massKgPerM').map((f) => Number(f.value)))
      for (const row of chart.rows) for (const [key, n] of [['udlKgM', 0], ['centreKg', 1], ['thirdKg', 2], ['quarterKg', 3], ['fifthKg', 4]] as const) {
        if (row[key] === undefined) continue
        const at = (k: number) => chartUtil(chart, self, row.spanM, n ? self : self + row[key]! * k, n ? Array.from({ length: n }, (_, i) => ({ s: row.spanM * (i + 1) / (n + 1), kg: row[key]! * k })) : [])!.util
        expect(at(1), type + ' ' + row.spanM + ' ' + key).toBeLessThanOrEqual(1.0001)
        // F22 to F24 print small whole-kilogram loads, so their own cases differ by up to 3%
        const round = /^global-f2/.test(type) ? .03 : .01
        expect(at(1), type + ' ' + row.spanM + ' ' + key).toBeGreaterThan(1 - round)
        expect(at(1.01 + round), type + ' ' + row.spanM + ' ' + key).toBeGreaterThan(1)
      }
      expect(chartUtil(chart, self, chart.rows[0].spanM - .1, self, [])).toBeUndefined()
      expect(chartUtil(chart, self, chart.rows.at(-1)!.spanM + .1, self, [])).toBeUndefined()
    }
  })

  it('covers many small loads close to the spread-load limit without passing more than it', () => {
    const chart = spanChart('eurotruss-fd32')!, lumps = (kg: number) => Array.from({ length: 24 }, (_, i) => ({ s: .125 + i * .25, kg: kg * .25 }))
    const at = chartUtil(chart, 3, 6, 3, lumps(127))!.util
    expect(at).toBeGreaterThan(.99); expect(at).toBeLessThan(1.1)
    // between rows the result is never better than the shorter or the longer published span
    expect(chartUtil(chart, 3, 7, 3 + 70, [])!.util).toBeLessThan(1)
    expect(chartUtil(chart, 3, 7, 3 + 127, [])!.util).toBeGreaterThan(1)
  })

  const hung = (type = 'eurotruss-fd32') => {
    const p = newProject(), t = makeTruss(type, { x: 0, y: 0, z: 5 }, 6, 'Span')
    t.extraKg = 0
    t.lineLoads = [{ from: 0, to: 6, kgPerM: 40, label: 'Load' }]
    p.objects = [t, makeHoist('h500', { x: 0, y: 0, z: 5.2 }, 'A'), makeHoist('h500', { x: 6, y: 0, z: 5.2 }, 'B')]
    const confirm = () => { const c = analyse(p).trusses[t.id].chart!; t.chart = { ...t.chart!, confirmed: { at: '', signature: c.signature, chart: c.current, selfKgM: c.currentSelfKgM } } }
    return { p, t, confirm }
  }
  it('rates a span only after the published conditions are met and confirmed', () => {
    const { p, t, confirm } = hung()
    let a = analyse(p)
    expect(a.trusses[t.id]).toMatchObject({ basis: 'none', chart: { usable: false } })
    expect(a.warnings.some((w) => w.id === t.id && w.level === 'error' && /structural ratings/.test(w.text))).toBe(true)
    t.chart = { reference: 'Rigger check', restraintM: 2 }; confirm()
    expect(analyse(p).trusses[t.id].chart!.usable).toBe(false) // 2 m between restraints is too far
    t.chart = { reference: 'Rigger check', restraintM: 1.2 }; confirm()
    a = analyse(p)
    expect(a.trusses[t.id].basis).toBe('chart')
    expect(a.trusses[t.id].chart!.util).toBeGreaterThan(.3); expect(a.trusses[t.id].chart!.util).toBeLessThan(.4) // 43 of 130 kg/m
    const f = solveFrame(p, a)
    expect(f.members[0]).toMatchObject({ basis: 'chart', caseId: 'GQ' })
    expect(f.ok).toBe(true); expect(f.unresolved).toEqual([])
    t.lineLoads![0].kgPerM = 140
    a = analyse(p)
    expect(a.trusses[t.id].chart!.util).toBeGreaterThan(1)
    expect(solveFrame(p, a).ok).toBe(false)
  })
  it('withdraws the rating when geometry, orientation, support or wind leaves the table', () => {
    const cases: ((x: ReturnType<typeof hung>) => void)[] = [
      ({ t }) => { t.rot.x = 90 }, ({ t }) => { t.rot.y = 10 }, ({ p }) => { p.objects.splice(2, 1) },
      ({ p }) => { p.objects.push(makeHoist('h500', { x: 3, y: 0, z: 5.2 }, 'C')) }, ({ p }) => { p.objects[2].pos.x = 5 },
      ({ p }) => { p.weather = { on: true, windMs: 10 } as never }, ({ t }) => { t.chart!.reference = 'Someone else' }, ({ t }) => { t.chart!.restraintM = 1 }
    ]
    for (const [i, change] of cases.entries()) {
      const x = hung()
      x.t.chart = { reference: 'Rigger check', restraintM: 1.2 }; x.confirm()
      expect(analyse(x.p).trusses[x.t.id].chart!.usable).toBe(true)
      change(x)
      expect(analyse(x.p).trusses[x.t.id].chart!.usable, 'case ' + i).toBe(false)
    }
  })
  it('applies the published ANSI factor and leaves project ratings in charge', () => {
    const { p, t, confirm } = hung()
    t.chart = { reference: 'Rigger check', restraintM: 1.2 }; confirm()
    const before = analyse(p).trusses[t.id].chart!.util!
    p.settings.designCode = 'ansi-e121'
    expect(analyse(p).trusses[t.id].chart!.util!).toBeGreaterThan(before * 1.1)
    t.structural = { reference: 'Engineer 12', momentKNm: 5, shearKN: 5 }
    expect(analyse(p).trusses[t.id].basis).toBe('project')
  })
  it('is never offered for an upright', () => {
    const p = newProject(), t = makeTruss('eurotruss-fd33', { x: 0, y: 0, z: 0 }, 4, 'Leg')
    t.rot.y = -90; p.objects = [t]
    expect(analyse(p).trusses[t.id]?.chart).toBeUndefined()
  })
})

describe('Prolyte, Global Truss, motors, slings and towers', () => {
  it('draws each sourced profile at its published size and weight', () => {
    for (const t of TRUSS_TYPES.filter((x) => /^(prolyte|global)-/.test(x.id) && trussRecord(x.id))) {
      const r = trussRecord(t.id)!, at = (field: string) => Number(factValue(r, field)) / 1000
      expect(t.depth, t.id).toBeCloseTo(at('heightMm'), 3); expect(t.chordSpacing, t.id).toBeCloseTo(at('centresMm'), 3)
      expect(t.chordD, t.id).toBeCloseTo(at('mainTubeMm'), 3); expect(t.chordT, t.id).toBeCloseTo(at('mainTubeWallMm'), 4)
      expect(t.weightPerM, t.id).toBeGreaterThanOrEqual(Number(factValue(r, 'massKgPerM'))) // never lighter than published
      // an indicative limit may not promise more bending than the maker's own long spans
      if (t.indicative) for (const row of spanCharts(t.id)[0].rows.filter((x) => x.spanM >= 8 && x.spanM <= 12))
        expect(t.allowMoment, t.id).toBeLessThanOrEqual((row.udlKgM! + Number(factValue(r, 'massKgPerM'))) * row.spanM ** 2 / 8 * G / 1000 + .05)
    }
  })
  it('picks the ladder table for how the top tube is held', () => {
    const id = (span?: number, held?: number) => spanChart('prolyte-x30l', span, held)!.id.split(':').pop()
    expect([id(5), id(5, 1), id(5, 1.5), id(5, 2), id(5, 3)]).toEqual(['simple-span', 'held-1m', 'held-2m', 'held-2m', 'simple-span'])
    expect(id(3, 1)).toBe('simple-span') // the held tables start at 4 m
    expect(id(8)).toBe('held-2m') // nothing is published without support at 8 m, so it asks for the spacing
    expect(spanCharts('global-f32').map((c) => c.conditions.maxUnrestrainedM)).toEqual([1]) // the contradictory 1.5 m table is for reading only
    expect(spanChart('global-f22', 2.5)!.conditions.maxUnrestrainedM).toBeUndefined()
  })
  it('drops a ladder confirmation when its sideways support calls for another table', () => {
    const p = newProject(), t = makeTruss('prolyte-x30l', { x: 0, y: 0, z: 5 }, 5, 'Ladder')
    t.extraKg = 0; t.lineLoads = [{ from: 0, to: 5, kgPerM: 100, label: 'Load' }]
    p.objects = [t, makeHoist('h500', { x: 0, y: 0, z: 5.2 }, 'A'), makeHoist('h500', { x: 5, y: 0, z: 5.2 }, 'B')]
    const check = () => analyse(p).trusses[t.id].chart!
    const confirm = () => { const c = check(); t.chart = { ...t.chart!, confirmed: { at: '', signature: c.signature, chart: c.current, selfKgM: c.currentSelfKgM } } }
    expect(check().util).toBeGreaterThan(3) // 100 against 27 kg/m
    expect(check().conditions.filter((c) => c.id.startsWith('published') && c.state === 'confirm')).toHaveLength(2)
    t.chart = { reference: 'Rigger', restraintM: 1 }; confirm()
    expect(check()).toMatchObject({ usable: true, asksRestraint: true }); expect(check().util).toBeLessThan(.7) // against 176.3, as point loads
    expect(check().conditions.every((c) => c.state === 'met')).toBe(true)
    t.chart.restraintM = 2
    expect(check()).toMatchObject({ usable: false, stale: true }); expect(check().util).toBeGreaterThan(1.8) // against 53.3
  })
  it('keeps motor figures equal to their record and leaves the unknown out', () => {
    const sourced = HOIST_TYPES.filter((h) => h.partId)
    expect(sourced).toHaveLength(8)
    for (const h of sourced) {
      const r = cataloguePart(h.partId)!
      expect(publishedWll(r)!.liftingKg).toBe(h.capacityKg)
      expect(h.bodyKg).toBe(Math.max(...r.facts.filter((f) => f.field === 'massKg').map((f) => Number(f.value))))
      expect(h.chainKgPerM).toBeCloseTo(Number(factValue(r, 'chainKgPerM')) * Number(factValue(r, 'falls')), 5)
    }
    expect(cataloguePart('cm:lodestar-d8p-L')!.unknown).toContain('massKg')
    expect(new Set(HOIST_TYPES.map((h) => h.id)).size).toBe(HOIST_TYPES.length)
  })
  it('uses published sling factors and never counts more than two legs', () => {
    const sling = cataloguePart('spanset:RCB20')!, f = (style: Parameters<typeof publishedModeFactor>[1], angle = 0) => publishedModeFactor(sling, style, angle)!.factor
    expect([f('straight'), f('choke'), f('basket'), f('basket', 5), f('bridle2', 30), f('bridle2', 45), f('bridle2', 60), f('bridle2', 61), f('bridle4', 20)]).toEqual([1, .8, 2, 1.7, 1.7, 1.4, 1, 0, 1.7])
    expect(publishedModeFactor(cataloguePart('spanset:WRSS'), 'choke', 0)).toBeUndefined()
  })
  it('lists bridle legs with their sling on the hardware schedule', () => {
    const p = newProject(), h = makeHoist('h500', { x: 0, y: 0, z: 5 }, 'H1')
    h.suspension = 'bridle2'; h.apexZ = 8
    h.legs = [-2, 2].map((x) => ({ anchor: { x, y: 0, z: 11 }, material: 'roundsling' as const, wllKg: 2000, partId: 'spanset:RCB20' }))
    p.objects = [h]
    expect(hardwareSchedule(p, analyse(p)).filter((r) => r.kind === 'Bridle leg').map((r) => r.part)).toEqual(['SpanSet RCB20', 'SpanSet RCB20'])
  })
  it('never lets a tower maximum act as a rating', () => {
    const towers = STRUCTURAL_CATALOGUE.items.filter((i) => i.kind === 'tower')
    expect(towers.length).toBe(8)
    for (const t of towers) expect(t.loadCases.every((c) => !!c.reviewOnly)).toBe(true)
    const c = copy(STRUCTURAL_CATALOGUE) as any; delete c.items.find((i: any) => i.kind === 'tower').loadCases[0].reviewOnly
    expect(validateCatalogue(c).join()).toMatch('for reading only')
    expect(findTruss('prolyte-s52v').indicative).toBe(true)
  })
})

describe('frame benchmarks against closed-form statics', () => {
  const rated = (t: TrussObj) => { t.extraKg = 0; t.structural = { reference: 'Benchmark', momentKNm: 50, shearKN: 50, strongEIkNm2: 1200, weakEIkNm2: 1200 }; return t }
  it('simple beam: wL²/8 + PL/4, balanced in every case', () => {
    const p = newProject(), t = rated(makeTruss('eurotruss-fd34', { x: 0, y: 0, z: 5 }, 6, 'Beam'))
    const lamp = makeFixture(p, Object.keys(p.fixtureTypes)[0], t.pos)
    lamp.trussMount = { trussId: t.id, chord: 'bottom-near', station: 3 }
    p.objects = [t, makeHoist('h500', { x: 0, y: 0, z: 5.2 }), makeHoist('h500', { x: 6, y: 0, z: 5.2 }), lamp]
    const a = analyse(p), kg = a.trusses[t.id].loads[0].kg, f = solveFrame(p, a)
    const w = 6 * G / 1000
    // self weight is lumped at 1 m nodes, which is exact for bending at a node
    expect(f.members[0].momentKNm).toBeCloseTo(w * 36 / 8 + kg * G / 1000 * 6 / 4, 2)
    expect(f.balance.every((b) => b.ok && b.residualKg < .5)).toBe(true)
    expect(-f.balance[0].appliedKg.z).toBeCloseTo(36 + kg, 3)
  })
  it('ring on four points: support moment wr²(1 - π/4)', () => {
    const p = newProject(), ring = rated(makeTruss('eurotruss-fd34', { x: 0, y: 0, z: 5 }, 4 * Math.PI, 'Ring'))
    ring.piece = 'ring'; ring.ringDiameter = 4
    p.objects = [ring, ...[[2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, y]) => ({ ...makeHoist('h500', { x, y, z: 5.2 }), supportTrussId: ring.id }))]
    const f = solveFrame(p, analyse(p)), exact = 6 * G / 1000 * 4 * (1 - Math.PI / 4)
    expect(Math.abs(f.members[0].momentKNm / exact - 1)).toBeLessThan(.05)
    for (const r of f.reactions) expect(r.byCase.GQ.fz).toBeCloseTo(6 * Math.PI, 0)
  })
  it('upright with an eccentric coupler load: base moment is load × offset', () => {
    const p = newProject()
    const lane = rated(makeTruss('eurotruss-fd32', { x: 0, y: 0, z: 4 }, 3, 'Lane'))
    const shift = .24 * Math.sqrt(3) / 6
    const legs = [0, 3].map((x) => { const t = rated(makeTruss('eurotruss-fd33', { x: x - shift, y: .23, z: 0 }, 4.5, 'Leg ' + x)); t.rot.y = -90; return t })
    p.objects = [lane, ...legs]
    p.trussCouplers = legs.map((t, i) => ({ id: 'c' + i, kind: 'swivel', partId: 'doughty:T57100', centresMm: 110, a: { trussId: lane.id, chord: 'bottom', station: i * 3 }, b: { trussId: t.id, chord: 'bottom-near', station: 3.88 },
      verticalTransfer: { stiffnessKNm: 10000, limitKg: 100, reference: 'Benchmark' } }))
    const joint = inspectCoupler(p, p.trussCouplers[0])
    expect(joint.issues).toEqual([]); expect(joint.alongTube).toEqual(['Leg 0'])
    const a = analyse(p), f = solveFrame(p, a)
    const each = f.transfers![0].peakKg
    expect(each).toBeCloseTo(4.5, 1) // half of 3 m at 3 kg/m
    const offset = Math.hypot(joint.b!.x - legs[0].pos.x, joint.b!.y - legs[0].pos.y)
    expect(f.reactions.find((r) => r.id === legs[0].id)!.byCase.GQ.m!).toBeCloseTo(each * offset, 1)
    // the published rating is a straight pull: load along the leg stays unresolved until it is covered
    const slip = () => solveFrame(p, analyse(p)).links.filter((l) => l.kind === 'coupler' && !l.resolved).length
    expect(slip()).toBe(2)
    for (const c of p.trussCouplers) c.verticalTransfer!.alongTube = true
    expect(slip()).toBe(0)
    p.trussCouplers[0].verticalTransfer!.limitKg = 900
    expect(inspectCoupler(p, p.trussCouplers[0]).issues.join()).toMatch('above the published 750 kg')
  })
  it('corner joint: an arm on an upright puts its full moment into the base', () => {
    const p = newProject(), type = 'eurotruss-fd34', half = .145
    const leg = rated(makeTruss(type, { x: 0, y: 0, z: 0 }, 3, 'Leg')); leg.rot.y = -90
    const cube = makeTruss(type, { x: -half, y: 0, z: 3 + half }, .29, 'Corner'); cube.piece = 'cube'; cube.cornerWeightKg = 10
    const arm = rated(makeTruss(type, { x: half, y: 0, z: 3 + half }, 2, 'Arm'))
    p.objects = [leg, cube, arm]
    const f = solveFrame(p, analyse(p))
    expect(f.error).toBeUndefined()
    expect(f.reactions.find((r) => r.id === leg.id)!.byCase.GQ.m!).toBeCloseTo(12 * (half + 1), 0)
    expect(f.links.find((l) => l.kind === 'corner')).toMatchObject({ resolved: false })
    expect(f.links.find((l) => l.kind === 'base')).toMatchObject({ resolved: false })
    expect(f.unresolved.length).toBeGreaterThanOrEqual(2)
  })
  it('calls an indicative rating unresolved', () => {
    const p = newProject(), t = makeTruss('global-f34', { x: 0, y: 0, z: 5 }, 6, 'Beam')
    p.objects = [t, makeHoist('h500', { x: 0, y: 0, z: 5.2 }), makeHoist('h500', { x: 6, y: 0, z: 5.2 })]
    expect(solveFrame(p, analyse(p)).unresolved[0].text).toMatch('indicative')
  })
})
