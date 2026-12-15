import { fixtureWatts } from './fixtureSpecs'
import { findWinch } from './kinetics'
import { AMPLIFIERS, DISTRO_PROFILES, amplifierMains, type DistroProfileId } from '../library/db/powerEquipment'
import { findSpeaker } from '../library/builtin'
// Power planning: collects loads (fixtures, LED walls, anything with a power figure), packs them into
// circuits grouped by position, then onto house circuits and/or 3-phase distros, balancing phases and
// adding distros as each one fills. Figures are planning estimates, not an electrical design.
import type { BoxObj, Project, SceneObj } from '../lib/types'
import { ledBuild } from './led'

export const PHASES = ['L1', 'L2', 'L3'] as const
export type Phase = typeof PHASES[number]
export interface HouseCircuit { name: string; amps: number; phase: Phase }
export interface ExtraPowerLoad {
  id: string
  name: string
  group: string
  quantity: number
  amplifierId?: string
  watts?: number
  amps?: number
}
/** A physical, independent site supply. Only a matching, user-confirmed distro profile is allocated. */
export interface SiteFeed {
  name: string; amps: number; phase: Phase | 'three'; connector: 'outlet' | 'iec' | 'powerlock' | 'other'
  x: number; y: number; distroProfileId?: DistroProfileId
}
export interface PowerSettings {
  siteFeeds?: SiteFeed[] // when present, even empty, never invent more supplies
  houseOn: boolean
  distroOn: boolean
  voltage: number // phase-to-neutral, V (230 / 120)
  pf: number // power factor
  derate: number // continuous-load factor, e.g. 0.8
  ledBasis: 'max' | 'avg'
  circuitA: number // outgoing circuit breaker, A
  distroA: number // per phase, A (e.g. 63 / 125)
  distroWays: number // outgoing circuits per distro
  distroOutletPhases?: Phase[] // physical outlet number, by index
  distroName: string
  distroProfileId?: DistroProfileId
  overflowDistro?: { profileId: DistroProfileId; after: number }
  extraLoads: ExtraPowerLoad[]
  house: HouseCircuit[]
  groupBy: 'position' | 'type' | 'none'
}
export const defaultPower = (): PowerSettings => ({
  houseOn: false,
  distroOn: true,
  voltage: 230,
  pf: 0.95,
  derate: 0.8,
  ledBasis: 'max',
  circuitA: 16,
  distroA: 63,
  distroWays: 18,
  distroName: 'Distro',
  extraLoads: [],
  house: [
    { name: 'House 1', amps: 16, phase: 'L1' },
    { name: 'House 2', amps: 16, phase: 'L2' },
    { name: 'House 3', amps: 16, phase: 'L3' }
  ],
  groupBy: 'position'
})

export interface Load { id: string; name: string; group: string; watts: number; amps: number; part?: string; planOnly?: boolean }
export interface Circuit { id: string; name: string; outlet: number; phase: Phase; breakerA: number; amps: number; watts: number; loads: Load[] }
export interface Distro { name: string; phaseA: Record<Phase, number>; capA: number; supplyA: number; profile?: string; ways: number; circuits: Circuit[]; outlets: Circuit[] }
function outletCount(ways: number, phaseIndex: number) {
  return Math.floor(ways / PHASES.length) + Number(phaseIndex < ways % PHASES.length)
}

export interface HouseUse extends HouseCircuit { used: number; loads: Load[] }
export interface PowerPlan {
  settings: PowerSettings
  loads: Load[]
  house: HouseUse[]
  distros: Distro[]
  unassigned: Load[]
  unknown: { id: string; name: string }[]
  totals: { watts: number; amps: number; phaseA: Record<Phase, number> }
  warnings: string[]
}

/** Watts for one object, or null if not known. */
export function objectWatts(p: Project, o: SceneObj, basis: 'max' | 'avg' = 'max'): number | null {
  if (o.kind === 'fixture' && o.effectFixtureFor) return null
  if (o.kind === 'box' && o.role === 'screen' && o.led) {
    const lw = ledWall(o)
    return lw ? (basis === 'avg' ? lw.avgW : lw.maxW) : null
  }
  if (o.powerW != null && o.powerW > 0) return o.powerW
  if (o.kind === 'fixture') {
    const ft = p.fixtureTypes[o.typeId]
    // source-backed ratings are per supply: use the one for this show's voltage
    const w = ft && fixtureWatts(ft, p.power?.voltage ?? defaultPower().voltage)
    return w && w > 0 ? w : null
  }
  if (o.kind === 'speaker') {
    const t = findSpeaker(o.typeId)
    return t.active && t.powerW ? t.powerW * o.count : null
  }
  return null
}

export function ledWall(o: BoxObj) {
  const b = ledBuild(o)
  return b ? { ...b, kg: b.panelKg } : null
}

function collect(p: Project, s: PowerSettings) {
  const loads: Load[] = []
  const unknown: { id: string; name: string }[] = []
  const amps = (w: number) => w / (s.voltage * s.pf)
  for (const o of p.objects) {
    if (o.kind === 'box' && o.role === 'screen' && o.led) {
      // LED walls are fed in power runs (drawn in LED setup, or worked out from the link-through limit)
      const b = ledBuild(o, { voltage: s.voltage, circuitA: s.circuitA, derate: s.derate, pf: s.pf })!
      const per = s.ledBasis === 'avg' ? b.avgPer : b.maxPer
      if (!(per > 0) || !Number.isFinite(per)) { unknown.push({ id: o.id, name: o.name + ' (LED cabinet mains demand)' }); continue }
      for (const r of b.powerRuns) {
        if (!r.count) continue
        const w = r.count * per
        loads.push({ id: o.id, name: `${o.name} ${r.run.name}`, group: o.name, watts: w, amps: amps(w), part: `${r.count} × ${b.panel.name}` })
      }
      continue
    }
    if (o.kind === 'focus' || o.kind === 'truss' || (o.kind === 'fixture' && o.effectFixtureFor)) continue
    const w = objectWatts(p, o, s.ledBasis)
    if (w == null) {
      if (o.kind === 'box' && o.patchEquipment?.preset.startsWith('smart-')) unknown.push({id:o.id,name:o.name+' (infrastructure mains demand)'})
      if (o.kind === 'fixture') unknown.push({ id: o.id, name: `${o.fid} ${o.name}` })
      continue
    }
    const group =
      s.groupBy === 'none' ? 'All' :
      s.groupBy === 'type' ? (o.kind === 'fixture' ? p.fixtureTypes[o.typeId]?.shortName || p.fixtureTypes[o.typeId]?.name || 'Fixtures' : o.kind) :
      o.kind === 'fixture' ? o.position || 'Unassigned position' : o.kind === 'speaker' ? 'Audio' : o.layer
    loads.push({ id: o.id, name: o.kind === 'fixture' ? `${o.fid} ${o.name}` : o.name, group, watts: w, amps: amps(w) })
  }
  // kinetic winches, a few to a feed (each array's winches loop power in runs of up to 8)
  for (const k of p.kinetics ?? []) {
    const w = findWinch(k.winchId), n = k.rows * k.cols
    for (let i = 0; i < n; i += 8) { const c = Math.min(8, n - i), watts = c * w.powerW; loads.push({ id: `${k.id}:r${i / 8}`, name: `${k.name} W${i + 1}–${i + c}`, group: s.groupBy === 'type' ? 'Kinetic winches' : k.name, watts, amps: amps(watts), part: `${c} × ${w.name}` }) }
  }
  const presetAmplifiers = new Set<string>()
  for (const item of s.extraLoads) {
    const amp = AMPLIFIERS.find((model) => model.id === item.amplifierId)
    const preset = amplifierMains(amp, s.voltage)
    const manual = (item.watts ?? 0) > 0 || (item.amps ?? 0) > 0
    const current = item.amps || (manual ? 0 : preset.amps) || amps(item.watts || (manual ? 0 : preset.watts) || 0)
    const watts = item.watts || (manual ? 0 : preset.watts) || current * s.voltage * s.pf
    if (!Number.isFinite(current) || current <= 0) {
      unknown.push({ id: item.id, name: item.name })
      continue
    }
    if (amp && !manual) presetAmplifiers.add(amp.name)
    const quantity = Math.min(200, Math.max(1, Math.round(item.quantity) || 1))
    const group = s.groupBy === 'none' ? 'All' : s.groupBy === 'type' ? (amp ? 'Amplifiers' : 'Additional equipment') : item.group || 'Additional equipment'
    for (let unit = 1; unit <= quantity; unit++) {
      loads.push({ id: item.id, name: quantity === 1 ? item.name : `${item.name} #${unit}`, group, watts, amps: current, planOnly: true, part: amp?.name })
    }
  }
  return { loads, unknown, presetAmplifiers }
}

/** Pack loads into circuits of `capA` amps, keeping each group together. */
function packCircuits(loads: Load[], capA: number) {
  const groups = new Map<string, Load[]>()
  for (const l of loads) groups.set(l.group, [...(groups.get(l.group) ?? []), l])
  const out: { group: string; loads: Load[]; amps: number; watts: number }[] = []
  for (const [group, ls] of groups) {
    let cur: (typeof out)[number] | null = null
    for (const l of ls) {
      if (!cur || cur.amps + l.amps > capA + 1e-9) {
        cur = { group, loads: [], amps: 0, watts: 0 }
        out.push(cur)
      }
      cur.loads.push(l)
      cur.amps += l.amps
      cur.watts += l.watts
    }
  }
  return out
}

export function planPower(p: Project): PowerPlan {
  const s = { ...defaultPower(), ...(p.power ?? {}) }
  const fixed = s.siteFeeds !== undefined
  if (fixed) {
    s.houseOn = true
    s.house = (s.siteFeeds ?? []).filter(f => f.phase !== 'three' && f.connector === 'outlet' && Number.isFinite(f.amps) && f.amps > 0)
      .map(f => ({ name: f.name, amps: f.amps, phase: f.phase as Phase }))
    s.distroOn = true
  }
  const { loads, unknown, presetAmplifiers } = collect(p, s)
  const warnings: string[] = []
  const totalW = loads.reduce((a, l) => a + l.watts, 0)
  const capCircuit = s.circuitA * s.derate
  for (const l of loads) if (l.amps > capCircuit) warnings.push(`${l.name} draws ${l.amps.toFixed(1)} A – more than one ${s.circuitA} A circuit allows (${capCircuit.toFixed(1)} A continuous).`)
  const blocks = packCircuits(loads, capCircuit)
  const house: HouseUse[] = s.house.map((h) => ({ ...h, used: 0, loads: [] })).sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase))
  const distros: Distro[] = []
  const unassigned: Load[] = []

  let rest = blocks
  if (s.houseOn && house.length) {
    // Fill the least loaded eligible phase first, then use the smallest fitting circuit on it.
    const usedPhase: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
    const left: typeof blocks = []
    for (const b of [...blocks].sort((x, y) => y.amps - x.amps)) {
      const fit = house.filter((h) => h.used + b.amps <= h.amps * s.derate + 1e-9).sort((x, y) => usedPhase[x.phase] - usedPhase[y.phase] || x.amps * s.derate - x.used - (y.amps * s.derate - y.used))[0]
      if (fit) {
        usedPhase[fit.phase] += b.amps
        fit.used += b.amps
        fit.loads.push(...b.loads)
      } else left.push(b)
    }
    rest = left
  }
  if (s.distroOn) {
    const profile = DISTRO_PROFILES.find((entry) => entry.id === s.distroProfileId)
    const overflow = DISTRO_PROFILES.find((entry) => entry.id === s.overflowDistro?.profileId && entry.amps > s.distroA)
    const after = Math.max(1, s.overflowDistro?.after ?? 1)
    let baseCount = 0, overflowCount = 0
    const overall: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
    for (const circuit of house) overall[circuit.phase] += circuit.used
    const physical = new Map<Distro, Record<Phase, number[]>>()
    const pick = (distro: Distro, loadA: number) => PHASES
      .filter((phase) => distro.circuits.filter((circuit) => circuit.phase === phase).length < physical.get(distro)![phase].length &&
        distro.phaseA[phase] + loadA <= distro.capA + 1e-9)
      .sort((a, b) => distro.phaseA[a] - distro.phaseA[b] || overall[a] - overall[b])[0]
    if (fixed) {
      const names = new Set<string>()
      for (const f of s.siteFeeds ?? []) {
        if (f.phase !== 'three') {
          if (f.connector !== 'outlet') warnings.push(f.name + ': single-phase connector is not confirmed as a direct outlet.')
          continue
        }
        const profile = DISTRO_PROFILES.find(entry => entry.id === f.distroProfileId)
        const compatible = profile && profile.amps === f.amps && (profile.id.startsWith('ce') ? f.connector === 'iec' : f.connector === 'powerlock')
        if (!compatible || !profile || names.has(f.name)) {
          warnings.push(f.name + ': no matching confirmed distro profile; supply not allocated.')
          continue
        }
        names.add(f.name)
        const distro: Distro = { name: f.name, supplyA: f.amps, profile: profile.label,
          phaseA: { L1: 0, L2: 0, L3: 0 }, capA: f.amps * s.derate, ways: profile.ways, circuits: [], outlets: [] }
        const numbers: Record<Phase, number[]> = { L1: [], L2: [], L3: [] }
        let number = 1
        PHASES.forEach((phase, i) => { for (let way = 0; way < outletCount(profile.ways, i); way++) numbers[phase].push(number++) })
        physical.set(distro, numbers)
        distros.push(distro)
      }
    }
    for (const block of [...rest].sort((x, y) => y.amps - x.amps)) {
      if (block.amps > capCircuit + 1e-9) {
        unassigned.push(...block.loads)
        continue
      }
      let distro = distros.find((candidate) => pick(candidate, block.amps))
      if (!distro && fixed) {
        unassigned.push(...block.loads)
        continue
      }
      if (!distro) {
        const upgraded = overflow && (baseCount >= after || block.amps > s.distroA * s.derate) ? overflow : undefined
        const supplyA = upgraded?.amps ?? s.distroA
        if (block.amps > supplyA * s.derate + 1e-9) {
          unassigned.push(...block.loads)
          continue
        }
        const no = upgraded ? ++overflowCount : ++baseCount
        const baseName = upgraded?.label ?? s.distroName
        distro = { name: no > 1 ? `${baseName} ${no}` : baseName, supplyA, profile: upgraded?.label ?? profile?.label,
          phaseA: { L1: 0, L2: 0, L3: 0 }, capA: supplyA * s.derate, ways: upgraded?.ways ?? Math.max(1, Math.round(s.distroWays) || 1), circuits: [], outlets: [] }
        const entered = !upgraded && s.distroOutletPhases?.length === distro.ways && s.distroOutletPhases.every((phase) => PHASES.includes(phase))
          ? s.distroOutletPhases : undefined
        const ways = distro.ways
        const phases = entered ?? PHASES.flatMap((phase, i) => Array<Phase>(outletCount(ways, i)).fill(phase))
        const numbers: Record<Phase, number[]> = { L1: [], L2: [], L3: [] }
        phases.forEach((phase, i) => numbers[phase].push(i + 1))
        physical.set(distro, numbers)
        distros.push(distro)
      }
      const phase = pick(distro, block.amps)!
      distro.phaseA[phase] += block.amps
      overall[phase] += block.amps
      distro.circuits.push({ id: '', name: '', outlet: 0, phase, breakerA: s.circuitA, amps: block.amps, watts: block.watts, loads: block.loads })
    }
    const order = new Map(rest.map((block, index) => [block.loads[0], index]))
    for (const distro of distros) {
      distro.circuits.sort((x, y) => PHASES.indexOf(x.phase) - PHASES.indexOf(y.phase) ||
        (order.get(x.loads[0]) ?? 0) - (order.get(y.loads[0]) ?? 0))
      for (const phase of PHASES) {
        const assigned = distro.circuits.filter((c) => c.phase === phase)
        for (const [i, number] of physical.get(distro)![phase].entries()) {
          const circuit = assigned[i] ?? { phase, breakerA: s.circuitA, amps: 0, watts: 0, loads: [] }
          distro.outlets.push(Object.assign(circuit, {
            outlet: number, id: `${distro.name}/${number}`,
            name: `${distro.name} · ${number} (${phase})${circuit.loads.length ? ' ' + circuit.loads[0].group : ''}`
          }))
        }
      }
    }
  } else unassigned.push(...rest.flatMap((b) => b.loads))

  if (unassigned.length) {
    const need = packCircuits(unassigned, capCircuit).length
    warnings.push(`${unassigned.length} load${unassigned.length > 1 ? 's' : ''} not powered – needs about ${need} more ${s.circuitA} A circuit${need > 1 ? 's' : ''}${fixed ? '. Site supplies are limited; reduce demand or verify additional independent supplies.' : s.distroOn ? '' : '. Turn on the 3-phase distro or add house circuits.'}`)
  }
  if (unknown.length) warnings.push(`${unknown.length} items have no mains power figure. Enter it in the object properties or power equipment list.`)
  if (presetAmplifiers.size) warnings.push(`Amplifier mains figures use the listed manufacturer conditions for ${[...presetAmplifiers].join(', ')}. Verify circuit sizing for the actual operating load.`)
  for (const dd of distros) {
    const v = PHASES.map((phase) => dd.phaseA[phase])
    const max = Math.max(...v), min = Math.min(...v)
    if (max > 0 && (max - min) / max > 0.25 && dd.circuits.length >= 3) warnings.push(`${dd.name}: phases are unbalanced (${PHASES.map((phase) => phase + ' ' + dd.phaseA[phase].toFixed(1)).join(' / ')} A).`)
  }
  const phaseA: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  distros.forEach((dd) => PHASES.forEach((ph) => (phaseA[ph] += dd.phaseA[ph])))
  house.forEach((h) => (phaseA[h.phase] += h.used))
  return { settings: s, loads, house, distros, unassigned, unknown, totals: { watts: totalW, amps: loads.reduce((sum, load) => sum + load.amps, 0), phaseA }, warnings }
}

/** Circuit name for each object id (first circuit it appears on). */
export function circuitNames(plan: PowerPlan): Record<string, string> {
  const out: Record<string, string> = {}
  for (const d of plan.distros) d.circuits.forEach((c) => c.loads.forEach((l) => (out[l.id] ??= c.id)))
  for (const h of plan.house) h.loads.forEach((l) => (out[l.id] ??= h.name))
  return out
}
