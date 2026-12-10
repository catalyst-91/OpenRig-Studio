import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { solveFrame } from '../src/renderer/src/engine/frame3d'
import { chartUtil, spanDemand } from '../src/renderer/src/engine/loadChart'
import { inspectCoupler } from '../src/renderer/src/engine/rigHardwareSelection'
import { diffCatalogues, duplicateSkus, factConflicts, lookalikes, validateCatalogue } from '../src/renderer/src/engine/structuralCatalogue'
import { cataloguePart, publishedWll, spanChart, STRUCTURAL_CATALOGUE, stockLengths, trussRecord } from '../src/renderer/src/library/structuralDb'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { TrussObj } from '../src/renderer/src/lib/types'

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
    expect(stockLengths('global-f34')).toBeUndefined()
  })
})

describe('manufacturer load table', () => {
  it('gives textbook bending and shear', () => {
    const d = spanDemand(6, 10, [{ s: 3, kg: 100 }])
    expect(Math.max(...d.map((p) => p.m))).toBeCloseTo(100 * 6 / 4 + 10 * 36 / 8, 6)
    expect(d[0].v).toBeCloseTo(80, 6)
  })
  it('returns every published load at its limit, and 2% more over it', () => {
    for (const type of ['eurotruss-fd32', 'eurotruss-fd33', 'eurotruss-fd34']) {
      const chart = spanChart(type)!
      const self = Math.min(...trussRecord(type)!.facts.filter((f) => f.field === 'massKgPerM').map((f) => Number(f.value)))
      for (const row of chart.rows) for (const [key, n] of [['udlKgM', 0], ['centreKg', 1], ['thirdKg', 2], ['quarterKg', 3], ['fifthKg', 4]] as const) {
        const at = (k: number) => chartUtil(chart, self, row.spanM, n ? self : self + row[key]! * k, n ? Array.from({ length: n }, (_, i) => ({ s: row.spanM * (i + 1) / (n + 1), kg: row[key]! * k })) : [])!.util
        expect(at(1), type + ' ' + row.spanM + ' ' + key).toBeLessThanOrEqual(1.0001)
        expect(at(1), type + ' ' + row.spanM + ' ' + key).toBeGreaterThan(.99)
        expect(at(1.02), type + ' ' + row.spanM + ' ' + key).toBeGreaterThan(1)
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
