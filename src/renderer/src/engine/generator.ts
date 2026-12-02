// Generator sizing and the distribution tree: from the patched load to a generator size (with switch-on
// steps, non-linear loads and redundancy), fuel for the day, and feeder / final-circuit cable sizes with
// volt drop from the generator to every distro and on to the furthest load.
import { findHoist } from '../library/builtin'
import type { HoistObj, Project, Vec3 } from '../lib/types'
import { planPower, PHASES, type Phase } from './power'

export const GEN_SIZES_KVA = [20, 30, 45, 60, 80, 100, 125, 150, 200, 250, 300, 400, 500, 650, 800, 1000]
/** copper flexible cable: current rating in free air (A) and 3-phase volt drop (mV/A/m), by cross-section mm² */
export const CABLES: { mm2: number; amps: number; mvam3: number }[] = [
  { mm2: 1.5, amps: 16, mvam3: 25 }, { mm2: 2.5, amps: 25, mvam3: 15 }, { mm2: 4, amps: 32, mvam3: 9.5 }, { mm2: 6, amps: 41, mvam3: 6.4 },
  { mm2: 10, amps: 57, mvam3: 3.8 }, { mm2: 16, amps: 76, mvam3: 2.4 }, { mm2: 25, amps: 101, mvam3: 1.5 }, { mm2: 35, amps: 125, mvam3: 1.1 },
  { mm2: 50, amps: 151, mvam3: 0.81 }, { mm2: 70, amps: 192, mvam3: 0.57 }, { mm2: 95, amps: 232, mvam3: 0.42 }, { mm2: 120, amps: 269, mvam3: 0.34 },
  { mm2: 150, amps: 309, mvam3: 0.29 }, { mm2: 185, amps: 353, mvam3: 0.24 }, { mm2: 240, amps: 415, mvam3: 0.2 }
]

export interface GeneratorSettings {
  pos?: Vec3
  redundancy: 'none' | 'n+1' | 'dual'
  showHours: number
  loadInHours: number
  /** largest share of the generator's rating to run at continuously */
  maxLoad: number
  /** feeder and circuit volt-drop limits, % of nominal */
  feederDropPct: number
  totalDropPct: number
}
export const defaultGenerator = (): GeneratorSettings => ({ redundancy: 'none', showHours: 6, loadInHours: 8, maxLoad: 0.8, feederDropPct: 3, totalDropPct: 5 })

export interface FeederPlan { distro: string; at: Vec3; lengthM: number; amps: number; supplyA: number; cable: number; dropPct: number; worstCircuit?: { name: string; lengthM: number; amps: number; mm2: number; dropPct: number }; totalDropPct: number; ok: boolean }
export interface GeneratorPlan {
  showKW: number; showKVA: number; pf: number
  phaseA: Record<Phase, number>; imbalancePct: number
  nonLinearShare: number
  stepKVA: number; stepNote: string
  loadInKW: number; motorStartKVA: number
  requiredKVA: number; sizeKVA: number; count: number; arrangement: string
  loadPct: number
  fuelLph: number; fuelShowL: number; fuelLoadInL: number; fuelDayL: number
  feeders: FeederPlan[]
  notes: string[]
}

const D = (a: Vec3, b: Vec3) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) // cables run along floors and up truss

function cableFor(amps: number, lengthM: number, v: number, maxDropPct: number, threePhase: boolean) {
  for (const c of CABLES) {
    if (c.amps < amps) continue
    const mv = threePhase ? c.mvam3 : c.mvam3 * 2 / Math.sqrt(3)
    const drop = (mv * amps * lengthM) / 1000 / (threePhase ? v * Math.sqrt(3) : v) * 100
    if (drop <= maxDropPct) return { mm2: c.mm2, dropPct: drop }
  }
  const c = CABLES[CABLES.length - 1]
  const mv = threePhase ? c.mvam3 : c.mvam3 * 2 / Math.sqrt(3)
  return { mm2: c.mm2, dropPct: (mv * amps * lengthM) / 1000 / (threePhase ? v * Math.sqrt(3) : v) * 100 }
}

/** Default spot for the generator: 15 m off stage left of everything, level with the stage front. */
export function defaultGenPos(p: Project): Vec3 {
  const xs = p.objects.map((o) => o.pos.x)
  return { x: (xs.length ? Math.max(...xs) : 0) + 15, y: 0, z: 0 }
}

export function planGenerator(p: Project, gs: GeneratorSettings = { ...defaultGenerator(), ...(p.generator ?? {}) }): GeneratorPlan {
  const plan = planPower(p)
  const s = plan.settings
  const notes: string[] = []
  const pf = s.pf || 0.9
  const showKW = plan.totals.watts / 1000
  const showKVA = showKW / pf
  const phaseA = plan.totals.phaseA
  const pa = PHASES.map((ph) => phaseA[ph])
  const avg = pa.reduce((a, b) => a + b, 0) / 3
  const imbalancePct = avg > 0 ? ((Math.max(...pa) - Math.min(...pa)) / avg) * 100 : 0
  if (imbalancePct > 20) notes.push(`Phases are ${imbalancePct.toFixed(0)} % out of balance (${pa.map((a) => a.toFixed(0)).join(' / ')} A): move circuits to even them up, or the generator has to be sized on the busiest phase.`)
  // switch-mode supplies (LED fixtures, LED walls, amplifiers) are non-linear: harmonics heat the alternator
  const objs = new Map(p.objects.map((o) => [o.id, o]))
  let nonLinearW = 0
  for (const l of plan.loads) {
    const o = objs.get(l.id)
    // tungsten (resistive) sources: blinders, fresnels, profiles and pars of 500 W or more that are not LED
    const ft = o?.kind === 'fixture' ? p.fixtureTypes[o.typeId] : undefined
    const conventional = !!ft && ['blinder', 'fresnel', 'profile', 'par'].includes(ft.cls) && (ft.powerW ?? 0) >= 500 && !/led/i.test(ft.name + ' ' + (ft.shortName ?? ''))
    if (!conventional) nonLinearW += l.watts
  }
  const nonLinearShare = plan.totals.watts > 0 ? nonLinearW / plan.totals.watts : 0
  const harmonic = nonLinearShare > 0.5 ? 1.25 : nonLinearShare > 0.25 ? 1.1 : 1
  if (harmonic > 1) notes.push(`${Math.round(nonLinearShare * 100)} % of the load is switch-mode (LED, amplifiers): allow ${Math.round((harmonic - 1) * 100)} % extra for harmonics and ask for a generator rated for non-linear loads.`)
  // the biggest block switched on at once: one distro's load, with switch-mode inrush (≈ 2× for a sequenced power-up)
  const biggestDistroKVA = Math.max(0, ...plan.distros.map((d) => d.circuits.reduce((a, c) => a + c.watts, 0) / 1000 / pf))
  const stepKVA = biggestDistroKVA * 2
  const stepNote = `Largest switch-on step: one distro (${biggestDistroKVA.toFixed(1)} kVA) at about 2× inrush. Power up distro by distro, and LED walls in sections.`
  // load-in: chain hoists draw about 1 kW each while moving and start at 6× current; a motor controller runs up to 8 together
  const hoists = p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && o.typeId !== 'tower-gs' && o.suspension !== 'ground')
  const motorKW = (h: HoistObj) => Math.max(0.5, findHoist(h.typeId).capacityKg / 1000 * 1.1)
  const running = hoists.map(motorKW).sort((a, b) => b - a).slice(0, 8)
  const loadInKW = running.reduce((a, b) => a + b, 0) + showKW * 0.3 // work lights, some fixtures on for focus
  // a motor controller starts the selected hoists together: about 6× their running kVA for a moment
  const motorStartKVA = (running.reduce((a, b) => a + b, 0) / 0.8) * 6
  // a diesel set takes a block load of about 60 % of its rating, and a motor start of about 2× its rating with a ≈ 30 % dip
  const requiredKVA = Math.max((showKVA * harmonic) / gs.maxLoad, stepKVA / 0.6, (loadInKW / pf) / gs.maxLoad, motorStartKVA / 2, 10)
  const sizeKVA = GEN_SIZES_KVA.find((k) => k >= requiredKVA) ?? Math.ceil(requiredKVA / 100) * 100
  const count = gs.redundancy === 'none' ? 1 : 2
  const arrangement = gs.redundancy === 'none' ? `1 × ${sizeKVA} kVA` : gs.redundancy === 'dual' ? `2 × ${sizeKVA} kVA, one running and one hot standby on an automatic changeover` : `2 × ${sizeKVA} kVA in sync, each able to carry the whole show alone`
  if (gs.redundancy === 'none' && showKW > 20) notes.push('Single generator: a failure blacks out the show. Consider a second set on an automatic changeover for audio, show control and emergency lighting.')
  const loadPct = (showKVA / (gs.redundancy === 'n+1' ? sizeKVA * 2 : sizeKVA)) * 100
  if (loadPct < 30) notes.push(`The generator runs at only ${loadPct.toFixed(0)} % in the show: diesel sets lightly loaded for hours wet-stack. A load bank, or a smaller set for the show with a bigger one for load-in, may suit better.`)
  // diesel: about 0.06 + 0.21 × load fraction litres per hour per rated kW
  const ratedKW = sizeKVA * 0.8
  const fuel = (kw: number) => ratedKW * (0.06 + 0.21 * Math.min(1, kw / ratedKW))
  const sets = gs.redundancy === 'none' ? 1 : 2
  const fuelLph = fuel(gs.redundancy === 'n+1' ? showKW / 2 : showKW) * (gs.redundancy === 'n+1' ? 2 : 1) + (gs.redundancy === 'dual' ? ratedKW * 0.06 : 0)
  const fuelShowL = fuelLph * gs.showHours
  const fuelLoadInL = (fuel(loadInKW) + (sets > 1 ? ratedKW * 0.06 : 0)) * gs.loadInHours
  // feeders: generator → each distro (at the middle of its loads), then the furthest load on its worst circuit
  const at = gs.pos ?? defaultGenPos(p)
  const v = s.voltage
  const feeders: FeederPlan[] = plan.distros.map((d) => {
    const pts = d.circuits.flatMap((c) => c.loads.map((l) => objs.get(l.id)?.pos)).filter((x): x is Vec3 => !!x)
    const centre = pts.length ? { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length, z: 0 } : at
    const lengthM = Math.ceil(D(at, centre) * 1.15 + 5)
    const amps = Math.max(...PHASES.map((ph) => d.phaseA[ph]))
    const supplyA = d.supplyA || d.capA
    const f = cableFor(supplyA, lengthM, v, gs.feederDropPct, true)
    let worst: FeederPlan['worstCircuit']
    for (const c of d.circuits) {
      const far = Math.max(0, ...c.loads.map((l) => { const o = objs.get(l.id); return o ? D(centre, o.pos) : 0 }))
      const len = Math.ceil(far * 1.2 + 3)
      const cc = cableFor(c.breakerA, len, v, gs.totalDropPct, false)
      const drop = cableDrop(cc.mm2, c.amps, len, v, false)
      if (!worst || drop > worst.dropPct) worst = { name: c.name, lengthM: len, amps: c.amps, mm2: cc.mm2, dropPct: drop }
    }
    const feederDrop = cableDrop(f.mm2, amps, lengthM, v, true)
    const total = feederDrop + (worst?.dropPct ?? 0)
    return { distro: d.name, at: centre, lengthM, amps, supplyA, cable: f.mm2, dropPct: feederDrop, worstCircuit: worst, totalDropPct: total, ok: total <= gs.totalDropPct }
  })
  for (const f of feeders) if (!f.ok) notes.push(`${f.distro}: ${f.totalDropPct.toFixed(1)} % volt drop to its furthest load (limit ${gs.totalDropPct} %). Move the distro closer to its loads or upsize the feeder.`)
  return { showKW, showKVA, pf, phaseA, imbalancePct, nonLinearShare, stepKVA, stepNote, loadInKW, motorStartKVA, requiredKVA, sizeKVA, count, arrangement, loadPct, fuelLph, fuelShowL, fuelLoadInL, fuelDayL: fuelShowL + fuelLoadInL, feeders, notes }
}

/** Volt drop (%) of a cable run at a given current. */
export function cableDrop(mm2: number, amps: number, lengthM: number, v: number, threePhase: boolean) {
  const c = CABLES.find((x) => x.mm2 === mm2) ?? CABLES[CABLES.length - 1]
  const mv = threePhase ? c.mvam3 : c.mvam3 * 2 / Math.sqrt(3)
  return (mv * amps * lengthM) / 1000 / (threePhase ? v * Math.sqrt(3) : v) * 100
}
