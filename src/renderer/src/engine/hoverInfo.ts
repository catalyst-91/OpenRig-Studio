// What the mouse-over card shows for each kind of object: patch, power (circuit, distro, phase), weight,
// load and capacity, amps and signal connections. Built from the same analysis and power plan as the reports.
import type { Analysis } from './analysis'
import { findWinch, footprint, kineticState, winches } from './kinetics'
import { ledBuild, elecOf } from './led'
import { objectWatts, type PowerPlan } from './power'
import { findHoist, findSpeaker, findTruss } from '../library/builtin'
import type { Project } from '../lib/types'
import { showTime } from '../lib/showPlayback'

export interface PowerAt { circuit: string; distro: string; phase?: string; breakerA?: number; circuitA?: number }
/** Load id → where it is powered. */
export function powerIndex(plan: PowerPlan): Record<string, PowerAt> {
  const out: Record<string, PowerAt> = {}
  for (const d of plan.distros) for (const c of d.circuits) for (const l of c.loads) out[l.id] ??= { circuit: (c as { outlet?: number }).outlet != null ? `${d.name} ${(c as { outlet?: number }).outlet}` : c.name || c.id, distro: d.name, phase: c.phase, breakerA: c.breakerA, circuitA: c.amps }
  for (const h of plan.house) for (const l of h.loads) out[l.id] ??= { circuit: h.name, distro: 'House power' }
  return out
}

export interface HoverInfo { title: string; sub?: string; rows: [string, string, ('warn' | 'bad' | 'dim')?][] }
const kg = (v: number) => `${v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString('en-GB')} kg`
const pct = (u: number) => `${Math.round(u * 100)} %`
const lvl = (u: number) => (u > 1 ? 'bad' : u > 0.85 ? 'warn' : undefined)
const powerRow = (at: PowerAt | undefined, watts?: number | null): [string, string, ('warn' | 'bad' | 'dim')?] =>
  at ? ['Power', `${at.circuit.startsWith(at.distro) ? '' : at.distro + ' · '}${at.circuit}${at.phase ? ` (${at.phase})` : ''}${watts ? ` · ${Math.round(watts)} W` : ''}`] : ['Power', watts ? `not on a circuit · ${Math.round(watts)} W` : 'no power data', 'warn']

export function hoverInfo(p: Project, a: Analysis, pw: Record<string, PowerAt>, id: string): HoverInfo | null {
  if (id.startsWith('kin:')) {
    const [, aid, n] = id.split(':')
    const k = (p.kinetics ?? []).find((x) => x.id === aid)
    if (!k) return null
    const ws = winches(k), w = ws[Number(n)], wt = findWinch(k.winchId)
    if (!w) return null
    const drop = kineticState(k, showTime(), ws)[Number(n)]?.drop ?? 0
    const run = pw[`${k.id}:r${Math.floor(Number(n) / 8)}`]
    const truss = Object.values(a.trusses).find((t) => t.loads.some((l) => l.id === `${k.id}:k${w.n}`))
    return { title: `${k.name} · W${w.n}`, sub: `Row ${w.i + 1}, column ${w.j + 1}`, rows: [
      ['DMX', `${w.universe}.${w.address} · ${footprint(k)} ch`],
      ['Height', `${(k.origin.z - drop - k.sizeM).toFixed(2)} m to the bottom · ${drop.toFixed(2)} m down`],
      ['Winch', `${wt.name.replace(/ \(.*/, '')} · ${wt.maxKg} kg, ${wt.speedMps} m/s`],
      ['Weight', `${kg(wt.bodyKg + k.elementKg)} (winch ${kg(wt.bodyKg)} + element ${kg(k.elementKg)})`, k.elementKg > wt.maxKg ? 'bad' : undefined],
      powerRow(run, wt.powerW),
      ['Hangs from', truss ? (p.objects.find((o) => o.id === truss.id)?.name ?? '—') : 'Roof (no truss)', truss ? undefined : 'warn']
    ] }
  }
  const o = p.objects.find((x) => x.id === id)
  if (!o) return null
  const on = a.attached[o.id] ? p.objects.find((x) => x.id === a.attached[o.id])?.name : undefined
  switch (o.kind) {
    case 'fixture': {
      const ft = p.fixtureTypes[o.typeId]
      return { title: `#${o.fid} ${ft?.shortName || ft?.name || o.name}`, sub: o.position, rows: [
        ['DMX', `${o.universe}.${o.address}${o.mode ? ` · ${o.mode}` : ''}`],
        ['Fixture no.', `${o.fid}${o.unit ? ` · unit ${o.unit}` : ''}`],
        ['Weight', `${kg((ft?.weightKg ?? 0) + o.clampKg)} incl. clamp`],
        powerRow(o.circuit ? { circuit: o.circuit, distro: pw[o.id]?.distro ?? '—', phase: pw[o.id]?.phase } : pw[o.id], objectWatts(p, o)),
        ...(on ? [['Hangs from', on] as [string, string]] : [])
      ] }
    }
    case 'speaker': {
      const t = findSpeaker(o.typeId)
      const routes = (p.production?.routes ?? []).filter((r) => r.points[0]?.objectId === o.id || r.points.at(-1)?.objectId === o.id)
      const amps = routes.map((r) => { const other = r.points[0]?.objectId === o.id ? r.points.at(-1)?.objectId : r.points[0]?.objectId; const ob = p.objects.find((x) => x.id === other); return ob ? `${ob.name}${r.name ? ` (${r.name})` : ''}` : r.name }).filter(Boolean)
      const watts = objectWatts(p, o)
      return { title: `${t.maker} ${t.model}`, sub: o.name, rows: [
        ['Cabinets', `${o.count}${t.kind ? ` · ${t.kind.replace('-', ' ')}` : ''}`],
        ['Weight', kg(t.weightKg * o.count)],
        [t.active ? 'Power' : 'Amps', t.active ? (pw[o.id] ? `${pw[o.id].circuit}${watts ? ` · ${Math.round(watts)} W` : ''}` : 'self-powered: not on a circuit') : amps.length ? amps.join(', ') : 'no amplifier connected', !t.active && !amps.length ? 'warn' : undefined],
        ...(t.active && amps.length ? [['Signal', amps.join(', ')] as [string, string]] : []),
        ...(on ? [['Hangs from', on] as [string, string]] : [])
      ] }
    }
    case 'hoist': {
      const h = a.hoists[o.id], ht = findHoist(o.typeId)
      return { title: o.name, sub: ht.name, rows: [
        ['Hook load', h ? `${kg(h.loadKg)} · ${pct(h.util)} of ${kg(h.capacityKg)}` : '—', h ? lvl(h.util) : undefined],
        ['To the roof', h ? kg(h.buildingKg) : '—'],
        ['Trim', `${o.pos.z.toFixed(2)} m`],
        ['Speed', ht.maxSpeedMpm ? `variable, up to ${ht.maxSpeedMpm} m/min` : `${ht.speedMpm ?? 4} m/min fixed`],
        ['Standard', ht.standard],
        ...(on ? [['Carries', on] as [string, string]] : []),
        ...(pw[o.id] ? [powerRow(pw[o.id], objectWatts(p, o))] : [])
      ] }
    }
    case 'truss': {
      const r = a.trusses[o.id], tt = findTruss(o.typeId)
      const hung = p.objects.filter((x) => a.attached[x.id] === o.id && x.kind !== 'hoist')
      const fx = hung.filter((x) => x.kind === 'fixture')
      const circuits = [...new Set(hung.map((x) => (x.kind === 'fixture' && x.circuit) || pw[x.id]?.circuit).filter(Boolean))] as string[]
      const distros = [...new Set(hung.map((x) => pw[x.id]?.distro).filter(Boolean))] as string[]
      const unis = [...new Set(fx.map((x) => (x.kind === 'fixture' ? x.universe : 0)))].sort((m, n) => m - n)
      const loadKg = r ? r.loads.reduce((s, l) => s + l.kg, 0) : 0
      const util = r?.util ?? 0
      const rated = !!r && r.basis !== 'none'
      const more = util > 0.02 && util < 1 ? loadKg * (1 / util - 1) : 0
      const motors = r ? r.supports.map((s) => p.objects.find((x) => x.id === s.id)?.name).filter(Boolean) : []
      const watts = hung.reduce((s, x) => s + (objectWatts(p, x) ?? 0), 0)
      return { title: o.name, sub: `${tt.maker} ${tt.model} · ${o.length.toFixed(2)} m`, rows: [
        ['Load', r ? `${kg(loadKg)} + ${kg(r.selfKg)} self` : `self ${kg(tt.weightPerM * o.length)}`],
        ['Use', r ? !rated ? `no strength rating (sag ${pct(r.utilDefl)})` : r.basis === 'chart' ? `${pct(util)} (manufacturer table, sag ${pct(r.utilDefl)})` : `${pct(util)} ${r.basis === 'indicative' ? 'indicative ' : ''}(moment ${pct(r.utilMoment)}, shear ${pct(r.utilShear)}, sag ${pct(r.utilDefl)})` : 'not analysed as a span', rated ? lvl(util) : 'dim'],
        ['Left', rated ? (util >= 1 ? 'none: over the table' : util > 0.02 ? `≈ ${kg(more)} more, spread like the current load` : 'nearly all of the table') : '—', rated ? lvl(util) : undefined],
        ['Trim', `${o.pos.z.toFixed(2)} m`],
        ['On it', `${fx.length} fixture${fx.length === 1 ? '' : 's'}${hung.length > fx.length ? `, ${hung.length - fx.length} other` : ''}${watts ? ` · ${(watts / 1000).toFixed(1)} kW` : ''}`],
        ['Universes', unis.length ? unis.join(', ') : '—'],
        ['Circuits', circuits.length ? (circuits.length > 8 ? `${circuits.slice(0, 8).join(', ')} +${circuits.length - 8}` : circuits.join(', ')) : '—'],
        ['Distros', distros.join(', ') || '—'],
        ['Motors', motors.length ? motors.join(', ') : on ?? 'none', motors.length || on ? undefined : 'warn']
      ] }
    }
    case 'box': {
      if (o.led) {
        const b = ledBuild(o, elecOf(p.power))
        if (!b) return null
        const runs = b.powerRuns.filter((x) => x.count)
        const at = pw[o.id]
        return { title: o.name, sub: `${b.panel.maker} ${b.panel.name} · ${b.panel.pitch} mm`, rows: [
          ['Panels', `${b.n} (${b.cols} × ${b.rows}) · ${b.widthM.toFixed(2)} × ${b.heightM.toFixed(2)} m`],
          ['Resolution', `${b.resW} × ${b.resH} px`],
          ['Data', `${b.ports} port${b.ports === 1 ? '' : 's'} · ${b.processors} × ${b.proc.name}${b.unassignedData.length ? ` · ${b.unassignedData.length} panels unrouted` : ''}`, b.unassignedData.length ? 'warn' : undefined],
          ['Power', `${(b.maxW / 1000).toFixed(1)} kW max · ${(b.avgW / 1000).toFixed(1)} kW typical · ${runs.length} run${runs.length === 1 ? '' : 's'}${at ? ` · ${at.distro}` : ''}`],
          ['Weight', `${kg(b.totalKg)} (panels ${kg(b.panelKg)}, rigging ${kg(b.rigKg)})`],
          ['Mount', b.mount === 'flown' ? `flown${b.rig ? ` on ${b.rig.name}` : ''}${on ? ` from ${on}` : ''}` : b.mount === 'ground' ? 'ground stacked' : 'floor']
        ] }
      }
      if (o.role === 'deck') return null
      const watts = objectWatts(p, o)
      return { title: o.name, rows: [
        ['Size', `${o.size.x.toFixed(2)} × ${o.size.y.toFixed(2)} × ${o.size.z.toFixed(2)} m`],
        ...(o.weightKg ? [['Weight', kg(o.weightKg)] as [string, string]] : []),
        ...(watts ? [powerRow(pw[o.id], watts)] : []),
        ...(o.ampRack ? [['Amp channels', String(o.ampRack.channels)] as [string, string]] : []),
        ...(on ? [['Hangs from', on] as [string, string]] : [])
      ] }
    }
    default: return null
  }
}
