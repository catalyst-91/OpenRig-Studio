// Carbon and sustainability report: show power (generator fuel or grid), haulage, crew travel and
// hotel nights, and any extra lines, in kg CO2e, per show and per guest, with what would save the most.
// Emission factors are editable defaults in the range of the UK government (DESNZ/DEFRA) conversion
// factors; use your country's current factors and your suppliers' figures for anything you publish.
import type { Project, SpeakerType } from '../lib/types'
import { analyse } from './analysis'
import { defaultGenerator, planGenerator } from './generator'
import { objectWatts } from './power'
import { saleSeats } from './seatKills'

export type PowerSource = 'diesel' | 'hvo' | 'hybrid' | 'grid'
export type TravelMode = 'car' | 'van' | 'rail' | 'coach' | 'flight'
export interface CarbonLine { id: string; name: string; qty: number; unit: string; kgPerUnit: number }
export interface CarbonSettings {
  showDays: number; buildDays: number
  source: PowerSource
  /** kg CO2e per unit */
  factors: { dieselL: number; hvoL: number; gridKwh: number; truckKm: number; vanKm: number; carKm: number; railPkm: number; coachPkm: number; flightPkm: number; hotelNight: number }
  /** hybrid battery: share of generator fuel saved */
  hybridSavingPct: number
  haulKm: number
  /** trucks: none = worked out from the kit's weight */
  trucks?: number
  truckPayloadKg: number
  vans: number
  crew: number; crewKm: number; crewMode: TravelMode
  /** people per car or van when crew drive */
  carShare: number
  hotelNights: number
  /** guests per show: none = the seats in the show */
  guests?: number
  extra: CarbonLine[]
}
export const CARBON_DEFAULTS: CarbonSettings = {
  showDays: 1, buildDays: 1, source: 'diesel',
  factors: { dieselL: 2.66, hvoL: 0.35, gridKwh: 0.21, truckKm: 0.95, vanKm: 0.25, carKm: 0.17, railPkm: 0.035, coachPkm: 0.027, flightPkm: 0.25, hotelNight: 14 },
  hybridSavingPct: 30, haulKm: 150, truckPayloadKg: 9000, vans: 1,
  crew: 12, crewKm: 150, crewMode: 'car', carShare: 2, hotelNights: 0, extra: []
}
export const carbonSettings = (p: Project): CarbonSettings => {
  const c = p.carbon ?? {}
  return { ...CARBON_DEFAULTS, ...c, factors: { ...CARBON_DEFAULTS.factors, ...(c.factors ?? {}) } }
}

export interface CarbonRow { category: 'Power' | 'Haulage' | 'Crew travel' | 'Hotels' | 'Other'; item: string; qty: string; kg: number }
export interface CarbonResult {
  rows: CarbonRow[]
  totalKg: number
  perGuestKg?: number
  guests: number
  energy: { kwh: number; fuelL: number; showKW: number; loadPct: number; sizeKVA: number; count: number }
  /** show power by department, kW */
  departments: { name: string; kw: number }[]
  kitKg: number; trucks: number
  savings: { text: string; kg: number }[]
}

const LITRE_KWH = 3.0 // useful electrical kWh per litre for a part-loaded set (for grid comparison)

function departments(p: Project): { name: string; kw: number }[] {
  const d: Record<string, number> = {}
  const add = (k: string, w: number | null) => { if (w) d[k] = (d[k] ?? 0) + w }
  for (const o of p.objects) {
    const w = objectWatts(p, o, 'avg')
    if (o.kind === 'fixture') add('Lighting', w)
    else if (o.kind === 'speaker') add('Audio', w)
    else if (o.kind === 'box' && o.led) add('Video', w)
    else if (o.kind === 'hoist') add('Motors', w)
    else add('Other', w)
  }
  for (const k of p.kinetics ?? []) add('Kinetics', k.rows * k.cols * 40)
  return Object.entries(d).map(([name, w]) => ({ name, kw: w / 1000 })).sort((a, b) => b.kw - a.kw)
}

export function carbonReport(p: Project, user: SpeakerType[] = [], settings?: CarbonSettings): CarbonResult {
  const s = settings ?? carbonSettings(p)
  const f = s.factors
  const rows: CarbonRow[] = []
  const gen = planGenerator(p, { ...defaultGenerator(), ...(p.generator ?? {}) })
  const showDays = Math.max(0, s.showDays), buildDays = Math.max(0, s.buildDays)
  // a show day runs the show and its load-in; extra build days run at load-in power
  const genSettings = { ...defaultGenerator(), ...(p.generator ?? {}) }
  const fuelL = gen.fuelDayL * showDays + gen.fuelLoadInL * Math.max(0, buildDays - 1)
  const kwh = (gen.showKW * genSettings.showHours + gen.loadInKW * genSettings.loadInHours) * showDays + gen.loadInKW * genSettings.loadInHours * Math.max(0, buildDays - 1)
  const powerKg = (src: PowerSource) => src === 'grid' ? kwh * f.gridKwh : src === 'hvo' ? fuelL * f.hvoL : src === 'hybrid' ? fuelL * (1 - s.hybridSavingPct / 100) * f.dieselL : fuelL * f.dieselL
  const powerLabel = { diesel: 'Diesel generator', hvo: 'HVO generator', hybrid: 'Diesel + battery hybrid', grid: 'Mains (grid) power' }[s.source]
  rows.push({ category: 'Power', item: powerLabel, qty: s.source === 'grid' ? `${kwh.toFixed(0)} kWh` : `${(s.source === 'hybrid' ? fuelL * (1 - s.hybridSavingPct / 100) : fuelL).toFixed(0)} L`, kg: powerKg(s.source) })

  // haulage: trucks out and back
  const a = analyse(p, user)
  const kitKg = (a.totals.flownKg + a.totals.groundKg) * 1.3 // cases, cable, spares
  const trucks = s.trucks ?? Math.max(kitKg > 0 ? 1 : 0, Math.ceil(kitKg / Math.max(1000, s.truckPayloadKg)))
  if (trucks) rows.push({ category: 'Haulage', item: `Articulated trucks × ${trucks}`, qty: `${(trucks * s.haulKm * 2).toFixed(0)} km`, kg: trucks * s.haulKm * 2 * f.truckKm })
  if (s.vans) rows.push({ category: 'Haulage', item: `Vans × ${s.vans}`, qty: `${(s.vans * s.haulKm * 2).toFixed(0)} km`, kg: s.vans * s.haulKm * 2 * f.vanKm })

  // crew
  const crewKg = (mode: TravelMode) => {
    const pkm = s.crew * s.crewKm * 2
    if (mode === 'car' || mode === 'van') return Math.ceil(s.crew / Math.max(1, s.carShare)) * s.crewKm * 2 * (mode === 'car' ? f.carKm : f.vanKm)
    return pkm * (mode === 'rail' ? f.railPkm : mode === 'coach' ? f.coachPkm : f.flightPkm)
  }
  if (s.crew) rows.push({ category: 'Crew travel', item: `${s.crew} crew by ${s.crewMode}`, qty: `${s.crewKm} km each way`, kg: crewKg(s.crewMode) })
  if (s.hotelNights && s.crew) rows.push({ category: 'Hotels', item: `${s.crew} crew × ${s.hotelNights} nights`, qty: `${s.crew * s.hotelNights} room nights`, kg: s.crew * s.hotelNights * f.hotelNight })
  for (const x of s.extra) rows.push({ category: 'Other', item: x.name, qty: `${x.qty} ${x.unit}`, kg: x.qty * x.kgPerUnit })

  const totalKg = rows.reduce((t, r) => t + r.kg, 0)
  const guests = s.guests ?? saleSeats(p).length
  const savings: { text: string; kg: number }[] = []
  const cur = powerKg(s.source)
  if (s.source === 'diesel' || s.source === 'hybrid') savings.push({ text: `Run the generators on HVO instead of diesel: ${(cur - powerKg('hvo')).toFixed(0)} kg less.`, kg: cur - powerKg('hvo') })
  if (s.source !== 'grid') savings.push({ text: `Use a mains connection if the site has one (${f.gridKwh} kg/kWh): ${(cur - powerKg('grid')).toFixed(0)} kg less.`, kg: cur - powerKg('grid') })
  if (s.source === 'diesel' && gen.showKW > 0 && gen.loadPct < 0.4 && fuelL > 0) savings.push({ text: `The generator runs at ${Math.round(gen.loadPct * 100)} % of its rating: a battery hybrid saves about ${s.hybridSavingPct} % of the fuel, ${(cur - powerKg('hybrid')).toFixed(0)} kg.`, kg: cur - powerKg('hybrid') })
  if (s.crew && (s.crewMode === 'car' || s.crewMode === 'flight')) { const alt = crewKg('rail'); if (alt < crewKg(s.crewMode)) savings.push({ text: `Crew by rail instead of ${s.crewMode}: ${(crewKg(s.crewMode) - alt).toFixed(0)} kg less.`, kg: crewKg(s.crewMode) - alt }) }
  if (s.crew && s.crewMode === 'car' && s.carShare < 3) { const alt = Math.ceil(s.crew / 3) * s.crewKm * 2 * f.carKm; savings.push({ text: `Three to a car: ${(crewKg('car') - alt).toFixed(0)} kg less.`, kg: crewKg('car') - alt }) }
  if (trucks > 1 && s.trucks === undefined) { const fill = kitKg / (trucks * s.truckPayloadKg); if (fill < 0.7) savings.push({ text: `Trucks are about ${Math.round(fill * 100)} % full by weight: check the pack, one fewer saves ${(s.haulKm * 2 * f.truckKm).toFixed(0)} kg.`, kg: s.haulKm * 2 * f.truckKm }) }
  const tungsten = p.objects.filter((o) => o.kind === 'fixture' && /tungsten|par ?64|profile.*(575|750)w|fresnel|cyc|blinder|molefay|halogen/i.test(p.fixtureTypes[o.typeId]?.name ?? '')).length
  if (tungsten) { const kw = tungsten * 0.5, kg = kw * genSettings.showHours * showDays * (s.source === 'grid' ? f.gridKwh : f.dieselL / LITRE_KWH); savings.push({ text: `${tungsten} tungsten fixtures: LED equivalents draw about 0.5 kW less each, ${kg.toFixed(0)} kg over the run.`, kg }) }

  return { rows, totalKg, perGuestKg: guests ? totalKg / guests : undefined, guests, energy: { kwh, fuelL, showKW: gen.showKW, loadPct: gen.loadPct, sizeKVA: gen.sizeKVA, count: gen.count }, departments: departments(p), kitKg, trucks, savings: savings.filter((x) => x.kg > 1).sort((a, b) => b.kg - a.kg) }
}

const csvCell = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
export function carbonCsv(r: CarbonResult): string {
  return [['Category', 'Item', 'Quantity', 'kg CO2e'], ...r.rows.map((x) => [x.category, x.item, x.qty, x.kg.toFixed(1)]), ['Total', '', '', r.totalKg.toFixed(1)], ...(r.perGuestKg ? [['Per guest', '', String(r.guests), r.perGuestKg.toFixed(2)]] : [])]
    .map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}
