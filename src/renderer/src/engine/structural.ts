// Engineering checks beyond the per-piece analysis: continuous truss runs solved as one stiff beam
// (load share between motors), bridle leg geometry, and the assumptions behind every figure.
import type { Project, TrussObj } from '../lib/types'
import { findTruss } from '../library/builtin'
import type { Analysis } from './analysis'
import { aluminiumEI, solveBeam, type BeamResult } from './beam'
import { isBeam, trussAxis, trussEnds3 } from './joints'

export interface ChainResult {
  ids: string[]
  name: string
  length: number
  beam: BeamResult
  /** per support: continuous share vs the piece-by-piece (simple span) figure */
  share: { id: string; name: string; s: number; continuousKg: number; simpleKg: number }[]
  utilMoment: number
  notes: string[]
}

const near = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, d: number) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < d

/** Horizontal truss pieces joined end to end along one straight line, ordered along it. */
export function continuousChains(p: Project): TrussObj[][] {
  const beams = p.objects.filter((o): o is TrussObj => o.kind === 'truss' && isBeam(o) && !o.directMount)
  const used = new Set<string>(), chains: TrussObj[][] = []
  const parallel = (a: TrussObj, b: TrussObj) => { const u = trussAxis(a), v = trussAxis(b); return Math.abs(u.x * v.x + u.y * v.y + u.z * v.z) > Math.cos(2 * Math.PI / 180) }
  const sameType = (a: TrussObj, b: TrussObj) => findTruss(a.typeId).shape === findTruss(b.typeId).shape && Math.abs(findTruss(a.typeId).depth - findTruss(b.typeId).depth) < 0.02
  for (const start of beams) {
    if (used.has(start.id)) continue
    const chain = [start]; used.add(start.id)
    let grew = true
    while (grew) {
      grew = false
      for (const t of beams) {
        if (used.has(t.id) || !parallel(t, start) || !sameType(t, start)) continue
        const [a0, a1] = trussEnds3(t)
        if (chain.some((c) => { const [b0, b1] = trussEnds3(c); return near(a0, b1, 0.08) || near(a1, b0, 0.08) || near(a0, b0, 0.08) || near(a1, b1, 0.08) })) {
          chain.push(t); used.add(t.id); grew = true
        }
      }
    }
    if (chain.length > 1) {
      const u = trussAxis(start), o = trussEnds3(start)[0]
      const along = (t: TrussObj) => Math.min(...trussEnds3(t).map((e) => (e.x - o.x) * u.x + (e.y - o.y) * u.y + (e.z - o.z) * u.z))
      chains.push(chain.sort((a, b) => along(a) - along(b)))
    }
  }
  return chains
}

/**
 * Solve each continuous run as one beam: the spigot or bolted joints are taken as fully rigid, so
 * moment carries across them. Shows how load shares between the motors compared with the
 * piece-by-piece figures, where each piece is treated as simply supported.
 */
export function solveChains(p: Project, a: Analysis): ChainResult[] {
  const out: ChainResult[] = []
  for (const chain of continuousChains(p)) {
    const u = trussAxis(chain[0])
    const origin = trussEnds3(chain[0]).reduce((best, e) => ((e.x - best.x) * u.x + (e.y - best.y) * u.y + (e.z - best.z) * u.z) < 0 ? e : best)
    const offset = (t: TrussObj) => { const [e0, e1] = trussEnds3(t); const s0 = (e0.x - origin.x) * u.x + (e0.y - origin.y) * u.y + (e0.z - origin.z) * u.z, s1 = (e1.x - origin.x) * u.x + (e1.y - origin.y) * u.y + (e1.z - origin.z) * u.z; return { s: Math.min(s0, s1), flip: s1 < s0 } }
    const supports: { s: number; id: string }[] = [], loads: { s: number; kg: number; id: string; label?: string }[] = []
    let length = 0, EI = Infinity
    for (const t of chain) {
      const r = a.trusses[t.id]
      if (!r) continue
      const tt = findTruss(t.typeId)
      const { s: base, flip } = offset(t)
      const at = (s: number) => base + (flip ? t.length - s : s)
      for (const sp of r.supports) if (!supports.some((x) => x.id === sp.id && Math.abs(x.s - at(sp.s)) < 0.05)) supports.push({ s: at(sp.s), id: sp.id })
      for (const l of r.loads) loads.push({ s: at(l.s), kg: l.kg, id: l.id, label: l.label })
      // the piece's own weight as point loads so mixed lengths and allowances stay exact
      const w = tt.weightPerM + (t.extraKg ?? 0)
      for (let k = 0; k < 4; k++) loads.push({ s: at((k + 0.5) * t.length / 4), kg: w * t.length / 4, id: t.id + ':self', label: t.name + ' self weight' })
      length = Math.max(length, base + t.length)
      const chords = tt.shape === 'box' ? 4 : tt.shape === 'tri' ? 3 : 2
      EI = Math.min(EI, aluminiumEI(tt.chordD, tt.chordT, tt.chordSpacing, chords, tt.E))
    }
    // one support per motor (a motor at a joint appears on both pieces)
    const merged = supports.filter((s, i) => supports.findIndex((x) => x.id === s.id) === i)
    const beam = solveBeam({ length, EI, udlKgPerM: 0, supports: merged, loads })
    const tt = findTruss(chain[0].typeId)
    const notes: string[] = []
    const share = merged.map((sp) => {
      const simple = chain.reduce((sum, t) => sum + (a.trusses[t.id]?.beam.reactions.find((r) => r.id === sp.id)?.kg ?? 0), 0)
      const cont = beam.reactions.find((r) => r.id === sp.id)?.kg ?? 0
      const name = p.objects.find((o) => o.id === sp.id)?.name ?? sp.id
      return { id: sp.id, name, s: sp.s, continuousKg: cont, simpleKg: simple }
    }).sort((x, y) => x.s - y.s)
    if (!beam.ok) notes.push(beam.error ?? 'Could not solve the run.')
    for (const s of share) if (s.simpleKg > 0 && s.continuousKg > s.simpleKg * 1.08) notes.push(`${s.name} carries ${Math.round((s.continuousKg / s.simpleKg - 1) * 100)}% more as a continuous run (${s.continuousKg.toFixed(0)} kg) than piece by piece (${s.simpleKg.toFixed(0)} kg).`)
    if (beam.ok && beam.reactions.some((r) => r.kg < -0.5)) notes.push('A motor would be lifted (negative reaction): the run hogs over it. Move the motor or add load.')
    const unsupportedPieces = chain.filter((t) => (a.trusses[t.id]?.supports.length ?? 0) < 2)
    if (unsupportedPieces.length && beam.ok) notes.push(`${unsupportedPieces.map((t) => t.name).join(', ')} ${unsupportedPieces.length === 1 ? 'has fewer than two motors of its own' : 'have fewer than two motors each'}. It is only stable because the joints carry moment: check the joint rating for the moment at each joint.`)
    out.push({ ids: chain.map((t) => t.id), name: chain.length > 1 ? `${chain[0].name} – ${chain[chain.length - 1].name}` : chain[0].name, length, beam, share,
      utilMoment: tt.allowMoment > 0 ? beam.maxMomentKNm / (tt.allowMoment / p.settings.safetyFactorTruss) : NaN, notes })
  }
  return out
}

export interface BridleCheck { id: string; name: string; legs: { angleFromVertical: number; tensionKg: number; horizontalKg: number; length: number }[]; included: number; loadKg: number; issues: { level: 'error' | 'warn'; text: string }[] }

/** Bridle leg geometry: included angle, each leg's angle from vertical and the sideways pull on each beam. */
export function bridleChecks(p: Project, a: Analysis): BridleCheck[] {
  const out: BridleCheck[] = []
  for (const h of p.objects) {
    if (h.kind !== 'hoist') continue
    const r = a.hoists[h.id]?.bridle
    if (!r) continue
    const load = a.hoists[h.id].buildingKg
    const issues: BridleCheck['issues'] = []
    if (r.includedAngle > 120) issues.push({ level: 'error', text: `included angle ${r.includedAngle.toFixed(0)}° is over 120°: each leg carries more than the whole load` })
    else if (r.includedAngle > 90) issues.push({ level: 'warn', text: `included angle ${r.includedAngle.toFixed(0)}° is over 90°` })
    r.legs.forEach((l, i) => {
      if (l.angleFromVertical > 60) issues.push({ level: 'error', text: `leg ${i + 1} is ${l.angleFromVertical.toFixed(0)}° from vertical (over 60°)` })
      if (l.horizontalKg > Math.max(50, load * 0.5)) issues.push({ level: 'warn', text: `leg ${i + 1} pulls ${l.horizontalKg.toFixed(0)} kg sideways on its anchor: confirm the beam or clamp takes horizontal load` })
      if (l.length < 0.5) issues.push({ level: 'warn', text: `leg ${i + 1} is only ${(l.length * 1000).toFixed(0)} mm: too short to make up with standard steels` })
    })
    const t = r.legs.map((l) => l.tensionKg)
    if (t.length >= 2 && Math.max(...t) > Math.min(...t) * 2) issues.push({ level: 'warn', text: `legs are unequal: ${t.map((x) => x.toFixed(0)).join(' / ')} kg` })
    out.push({ id: h.id, name: h.name, legs: r.legs, included: r.includedAngle, loadKg: load, issues })
  }
  return out
}

/** Every assumption behind the figures, for the engineer's summary. */
export function assumptions(p: Project): string[] {
  const s = p.settings
  return [
    'Loads are static weights from the equipment library or entered values. Dynamic effects are covered only by the factor on each motor.',
    `Motors: design load = hook load × dynamic factor (default ${s.defaultDynamicFactor}). The full fitted chain, motor body and rigging hardware are added to the building load.`,
    `Truss: allowable bending and shear are the manufacturer's figures divided by a safety factor of ${s.safetyFactorTruss}. Deflection is limited to span / ${s.deflectionLimit}.`,
    'Truss stiffness is taken from the chord tube sizes and spacing in aluminium (E = 70 GPa); bracing is assumed to make the section act as one.',
    'Each truss piece is analysed as a beam on its motors and towers. Continuous runs are also solved as one beam with fully rigid joints; compare both and use the worse figure for each motor.',
    'Fixtures, speakers and other loads act at their clamp or pick point. Off-centre chord loads are flagged; torsion is not calculated.',
    `Cable allowance: ${s.cableKgPerFixture} kg per fixture plus any per-metre allowance entered on each truss.`,
    'Bridles: two-leg bridles are solved exactly; three or more legs assume equal leg stiffness. Leg tensions use pin-to-pin geometry.',
    'Inclined or rolled truss is analysed as horizontal.',
    'No wind, snow, seismic or impact loads are included. Outdoor structures need a separate wind assessment.',
    'Rig point capacities, beam ratings and floor loads come from the venue or the user. They are not checked against the building structure.',
    'This summary supports a competent person\'s review. It is not a structural certificate.'
  ]
}
