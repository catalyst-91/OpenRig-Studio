// Seat kills and accessible seating for the box office: which seats come off sale (no view, camera
// positions and shots, special-effects safety distances, the FOH riser), which sell as restricted view,
// and wheelchair spaces checked for a view over a standing audience in front, with a companion seat.
import type { BoxObj, Project, SpeakerType } from '../lib/types'
import { defaultZone } from './sfxSafety'
import { SIGHT_DEFAULTS, seatObjects, seatSightlines, sightTargets, type SightState } from './sightlines'

export type SeatStatus = 'open' | 'restricted' | 'hold' | 'kill' | 'wheelchair' | 'companion'
export type SeatOverride = 'open' | 'restricted' | 'hold' | 'kill'

export interface SeatKillSettings {
  /** screens or decks the audience watch (none: every screen, else the stage) */
  targets: string[]
  /** "partial": partly blocked seats come off sale too; "blocked": they sell as restricted view */
  killOn: 'blocked' | 'partial'
  /** clear radius around a camera standing in the seating, m */
  cameraClearM: number
  /** seats whose heads cut into a camera's shot come off sale */
  cameraShots: boolean
  sfx: boolean
  /** FOH and other boxes taken out of the seating (none: found by name) */
  foh: string[]
  fohMarginM: number
  /** wheelchair spaces (seat ids) and companion seats per space */
  wheelchair: string[]
  companions: number
  /** wheelchair users' eye height, m (seated in the chair) */
  wheelchairEyeM: number
  /** the audience in front stands during the show (gigs): check wheelchair views over standing heads */
  standingFront: boolean
  /** clear width a wheelchair space needs, m */
  wheelchairWidthM: number
  overrides: Record<string, SeatOverride>
}

export const KILL_DEFAULTS: SeatKillSettings = {
  targets: [], killOn: 'blocked', cameraClearM: 1.2, cameraShots: true, sfx: true, foh: [], fohMarginM: 0.6,
  wheelchair: [], companions: 1, wheelchairEyeM: 1.25, standingFront: true, wheelchairWidthM: 0.9, overrides: {}
}

export interface SeatVerdict {
  id: string; name: string; section: string; row: string; seat: number
  status: SeatStatus; reasons: string[]; view?: SightState
}
export interface WheelchairCheck {
  id: string; label: string; ok: boolean
  /** share of the target in view over the people in front */
  overStanding?: number; overSeated: number
  notes: string[]; companions: string[]; removed: string[]
}
export interface SeatKillResult { seats: SeatVerdict[]; wheelchair: WheelchairCheck[]; sections: { section: string; total: number; sellable: number; restricted: number; kill: number; hold: number; wheelchair: number; companion: number }[] }

export const STATUS_COLOURS: Record<SeatStatus, string> = { open: '#2fb86b', restricted: '#e0b12c', hold: '#a074e0', kill: '#d8403a', wheelchair: '#3d8be0', companion: '#7fc0f0' }
export const STATUS_LABEL: Record<SeatStatus, string> = { open: 'On sale', restricted: 'Restricted view', hold: 'Hold', kill: 'Kill', wheelchair: 'Wheelchair space', companion: 'Companion' }

const plan = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const floorOf = (s: BoxObj) => s.pos.z - s.size.z / 2

/** Seats for sale: chairs only, not the tables of a banquet layout. */
export function saleSeats(p: Project): BoxObj[] {
  return seatObjects(p).filter((s) => !(s.shape === 'cylinder' && !s.furnitureParts?.length) && !/\btable\b/i.test(s.name))
}

/** Row letters from the front of each section (nearest the stage, +Y) and seat numbers from house left (−X). */
export function rowsAndNumbers(seats: BoxObj[]): Map<string, { section: string; row: string; seat: number }> {
  const out = new Map<string, { section: string; row: string; seat: number }>()
  const bySection = new Map<string, BoxObj[]>()
  for (const s of seats) { const k = s.seatingSection ?? s.layer ?? 'Seating'; bySection.set(k, [...(bySection.get(k) ?? []), s]) }
  for (const [section, list] of bySection) {
    const sorted = [...list].sort((a, b) => b.pos.y - a.pos.y)
    const rows: BoxObj[][] = []
    for (const s of sorted) { const r = rows[rows.length - 1]; if (r && Math.abs(r[0].pos.y - s.pos.y) < 0.3) r.push(s); else rows.push([s]) }
    rows.forEach((r, i) => {
      const letter = rowLetter(i)
      r.sort((a, b) => a.pos.x - b.pos.x).forEach((s, j) => out.set(s.id, { section, row: letter, seat: j + 1 }))
    })
  }
  return out
}
/** A..Z, then AA, BB... (I and O are skipped, as on most seating plans) */
export function rowLetter(i: number): string {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  return L[i % L.length].repeat(Math.floor(i / L.length) + 1)
}

const FOH_NAME = /\bfoh\b|front of house|mix(ing)? (position|desk|riser|platform)|control (position|riser)|tech desk/i
export function fohBoxes(p: Project, ids: string[]): BoxObj[] {
  return p.objects.filter((o): o is BoxObj => o.kind === 'box' && (ids.length ? ids.includes(o.id) : FOH_NAME.test(o.name)))
}
function inBox(b: BoxObj, q: { x: number; y: number }, margin: number) {
  const c = Math.cos((b.rot.z * Math.PI) / 180), s = Math.sin((b.rot.z * Math.PI) / 180)
  const dx = q.x - b.pos.x, dy = q.y - b.pos.y
  const u = dx * c + dy * s, v = -dx * s + dy * c
  return Math.abs(u) <= b.size.x / 2 + margin && Math.abs(v) <= b.size.y / 2 + margin
}

/** How much of the target a viewer sees over the heads in front (head tops at a fixed height above their floor). */
function overHeads(eye: { x: number; y: number; z: number }, samples: { x: number; y: number; z: number }[], front: BoxObj[], headTop: number): number {
  let seen = 0
  for (const q of samples) {
    const dx = q.x - eye.x, dy = q.y - eye.y, L2 = dx * dx + dy * dy
    if (L2 < 1e-6) { seen++; continue }
    const hit = front.some((s) => {
      const t = ((s.pos.x - eye.x) * dx + (s.pos.y - eye.y) * dy) / L2
      if (t <= 0.02 || t >= 1) return false
      const lat = Math.abs((s.pos.x - eye.x) * dy - (s.pos.y - eye.y) * dx) / Math.sqrt(L2)
      if (lat > 0.25) return false
      return eye.z + (q.z - eye.z) * t < floorOf(s) + headTop
    })
    if (!hit) seen++
  }
  return samples.length ? seen / samples.length : 1
}

export function seatKills(p: Project, opts: Partial<SeatKillSettings> = {}, speakers: SpeakerType[] = []): SeatKillResult {
  const s = { ...KILL_DEFAULTS, ...opts }
  const seats = saleSeats(p)
  const numbers = rowsAndNumbers(seats)
  const seatIds = new Set(seats.map((x) => x.id))
  const reasons = new Map<string, string[]>(seats.map((x) => [x.id, []]))
  const kill = new Set<string>(), restricted = new Set<string>()
  const add = (id: string, why: string, k: 'kill' | 'restricted') => { const r = reasons.get(id); if (!r) return; if (!r.includes(why)) r.push(why); (k === 'kill' ? kill : restricted).add(id) }

  // view: only chairs count as seats here, so tables still block like any other box
  const allSeats = new Set(seatObjects(p).map((x) => x.id))
  const proj = { ...p, objects: p.objects.filter((o) => !allSeats.has(o.id) || seatIds.has(o.id)) }
  // no screens: the audience watch the stage
  const all = sightTargets(p)
  const targetIds = s.targets.length ? s.targets : all.some((t) => t.kind === 'screen') ? [] : all.filter((t) => t.kind === 'stage').map((t) => t.id)
  const sight = seatSightlines(proj, targetIds, SIGHT_DEFAULTS, speakers)
  const view = new Map(sight.seats.map((v) => [v.id, v]))
  for (const v of sight.seats) {
    if (v.state === 'blocked') add(v.id, `no view of ${v.target ?? 'the stage'}${v.blockers.length ? ` (${v.blockers.slice(0, 2).join(', ')})` : ''}`, 'kill')
    else if (v.state === 'partial') add(v.id, `partly blocked${v.blockers.length ? ` by ${v.blockers.slice(0, 2).join(', ')}` : ''}`, s.killOn === 'partial' ? 'kill' : 'restricted')
    else if (v.state === 'poor') add(v.id, v.notes.join(', ') || 'poor angle', 'restricted')
  }

  // cameras standing in the seating, and heads that cut into a low camera's shot
  for (const c of p.cameras ?? []) {
    for (const x of seats) {
      const f = floorOf(x)
      if (c.pos.z - f < 3 && plan(c.pos, x.pos) < s.cameraClearM) add(x.id, `camera position: ${c.name}`, 'kill')
      if (!s.cameraShots) continue
      const dx = c.target.x - c.pos.x, dy = c.target.y - c.pos.y, L2 = dx * dx + dy * dy
      if (L2 < 1) continue
      const t = ((x.pos.x - c.pos.x) * dx + (x.pos.y - c.pos.y) * dy) / L2
      if (t <= 0.02 || t >= 1) continue
      const lat = Math.abs((x.pos.x - c.pos.x) * dy - (x.pos.y - c.pos.y) * dx) / Math.sqrt(L2)
      const rayZ = c.pos.z + (c.target.z - c.pos.z) * t
      if (lat < 0.35 && rayZ < f + 1.4 && plan(c.pos, x.pos) >= s.cameraClearM) add(x.id, `heads in the shot of ${c.name}`, 'kill')
    }
  }

  // special effects: the audience safety distance around flames, sparks, CO2 and confetti
  if (s.sfx) for (const b of p.objects) {
    if (b.kind !== 'box' || !b.sfx || b.sfx.kind === 'laser' || ['fog', 'haze', 'low-fog'].includes(b.sfx.kind)) continue
    const zone = { ...defaultZone(b.sfx.kind, b.sfx.height), ...(b.sfxZone ?? {}) }
    for (const x of seats) if (plan(b.pos, x.pos) < zone.audienceM) add(x.id, `inside the ${zone.audienceM.toFixed(1)} m safety distance of ${b.name}`, 'kill')
  }

  // FOH and other positions built over the seating
  for (const b of fohBoxes(p, s.foh)) for (const x of seats) if (inBox(b, x.pos, s.fohMarginM)) add(x.id, `under ${b.name}`, 'kill')

  // wheelchair spaces: view from a wheelchair, over seated and standing heads, a step-free floor, companions
  const wc = s.wheelchair.filter((id) => seatIds.has(id))
  const wheelchairChecks: WheelchairCheck[] = []
  const companion = new Set<string>(), removed = new Set<string>()
  const lowest = seats.length ? Math.min(...seats.map(floorOf)) : 0
  const wcSight = wc.length ? seatSightlines({ ...proj, objects: proj.objects.filter((o) => !seatIds.has(o.id) || wc.includes(o.id)) }, targetIds, { ...SIGHT_DEFAULTS, eyeHeight: s.wheelchairEyeM }, speakers) : null
  const byId = new Map(seats.map((x) => [x.id, x]))
  for (const id of wc) {
    const w = byId.get(id)!
    const n = numbers.get(id)!
    const eye = { x: w.pos.x, y: w.pos.y, z: floorOf(w) + s.wheelchairEyeM }
    const tgt = (wcSight?.targets.find((t) => t.name === wcSight.seats.find((q) => q.id === id)?.target) ?? wcSight?.targets[0])
    const samples = tgt?.samples ?? []
    // people in front: closer to the target than this space, within 12 m
    const front = seats.filter((x) => x.id !== id && !wc.includes(x.id) && tgt && plan(x.pos, tgt.centre) < plan(w.pos, tgt.centre) - 0.3 && plan(x.pos, w.pos) < 12)
    const fixed = wcSight?.seats.find((q) => q.id === id)
    const overSeated = Math.min(fixed?.visible ?? 1, overHeads(eye, samples, front, 1.3))
    const overStanding = s.standingFront ? Math.min(fixed?.visible ?? 1, overHeads(eye, samples, front, 1.75)) : undefined
    const notes: string[] = []
    if (fixed && fixed.state === 'blocked') notes.push(`set or rig blocks the view from a wheelchair (${fixed.blockers.slice(0, 2).join(', ') || 'see sightlines'})`)
    if (overSeated < 0.7) notes.push(`only ${Math.round(overSeated * 100)}% of the view over seated people in front`)
    if (overStanding !== undefined && overStanding < 0.7) notes.push(`only ${Math.round(overStanding * 100)}% of the view when people in front stand: use a raised platform or a front-row position`)
    if (floorOf(w) - lowest > 0.25) notes.push(`${(floorOf(w) - lowest).toFixed(2)} m above the lowest floor: needs a step-free route or lift`)
    // same row neighbours, nearest first: companions on one side, seats removed for the space's width
    const row = seats.filter((x) => x.id !== id && numbers.get(x.id)?.section === n.section && numbers.get(x.id)?.row === n.row).sort((a, b) => plan(a.pos, w.pos) - plan(b.pos, w.pos))
    const pitch = row.length ? plan(row[0].pos, w.pos) : 1
    const needRemove = pitch > 0 ? Math.max(0, Math.ceil(s.wheelchairWidthM / pitch) - 1) : 0
    const left = row.filter((x) => x.pos.x < w.pos.x), right = row.filter((x) => x.pos.x >= w.pos.x)
    const [remSide, compSide] = left.length <= right.length ? [left, right] : [right, left]
    const rem = remSide.filter((x) => !wc.includes(x.id)).slice(0, needRemove)
    const comp = compSide.filter((x) => !wc.includes(x.id) && !removed.has(x.id) && !kill.has(x.id) && !s.overrides[x.id]).slice(0, s.companions)
    for (const x of rem) { removed.add(x.id); add(x.id, `removed for the wheelchair space at ${n.row}${n.seat}`, 'kill') }
    for (const x of comp) companion.add(x.id)
    if (!comp.length && s.companions) notes.push('no seat beside it for a companion')
    wheelchairChecks.push({ id, label: `${n.section} ${n.row}${n.seat}`, ok: !notes.length, overSeated, overStanding, notes, companions: comp.map((x) => label(numbers, x.id)), removed: rem.map((x) => label(numbers, x.id)) })
  }

  const verdicts: SeatVerdict[] = seats.map((x) => {
    const n = numbers.get(x.id)!
    const why = reasons.get(x.id) ?? []
    const o = s.overrides[x.id]
    let status: SeatStatus = wc.includes(x.id) ? 'wheelchair' : kill.has(x.id) ? 'kill' : companion.has(x.id) ? 'companion' : restricted.has(x.id) ? 'restricted' : 'open'
    if (companion.has(x.id) && restricted.has(x.id)) why.push('companion seat')
    if (o && !wc.includes(x.id)) { status = o; why.push(`set by hand: ${STATUS_LABEL[o].toLowerCase()}`) }
    return { id: x.id, name: x.name, section: n.section, row: n.row, seat: n.seat, status, reasons: why, view: view.get(x.id)?.state }
  }).sort((a, b) => a.section.localeCompare(b.section) || rowIndex(a.row) - rowIndex(b.row) || a.seat - b.seat)

  const sections = [...new Set(verdicts.map((v) => v.section))].map((section) => {
    const l = verdicts.filter((v) => v.section === section)
    const c = (k: SeatStatus) => l.filter((v) => v.status === k).length
    return { section, total: l.length, sellable: c('open') + c('restricted'), restricted: c('restricted'), kill: c('kill'), hold: c('hold'), wheelchair: c('wheelchair'), companion: c('companion') }
  })
  return { seats: verdicts, wheelchair: wheelchairChecks, sections }
}

const label = (numbers: Map<string, { section: string; row: string; seat: number }>, id: string) => { const n = numbers.get(id); return n ? `${n.row}${n.seat}` : id }
const rowIndex = (r: string) => { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; return (r.length - 1) * L.length + L.indexOf(r[0]) }

const csvCell = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
/** Box-office manifest: one line per seat. */
export function boxOfficeCsv(r: SeatKillResult): string {
  return [['Section', 'Row', 'Seat', 'Status', 'Reason', 'Object'], ...r.seats.map((v) => [v.section, v.row, v.seat, STATUS_LABEL[v.status], v.reasons.join('; '), v.id])]
    .map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}
