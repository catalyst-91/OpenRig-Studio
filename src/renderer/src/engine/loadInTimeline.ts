// Load-in timeline: timed tasks built from the rig, scheduled against crew calls, and a build
// state at any minute for the 3D step-through (what is in, and which truss is still on the floor).
import type { Project, SceneObj, TrussObj } from '../lib/types'
import { nearestTruss } from './hang'
import { isBeam, trussEnds3 } from './joints'
import type { Department, LoadInTask } from './loadIn'

export interface CrewCall { id: string; department: Department; start: number; end: number; people: number; label?: string }

/** Labour minutes per item (one person), used to size generated tasks. */
export const LABOUR = { point: 30, trussPiece: 12, fixture: 8, speakerBox: 12, ledPanel: 4, screen: 90, deck: 15, set: 20, lift: 40, focus: 4 }

const SLOT = 5 // scheduling grid, minutes
const roundUp = (m: number) => Math.max(SLOT, Math.ceil(m / SLOT) * SLOT)
export const clock = (m: number) => { const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = Math.round(m % 60); return `${d ? `D${d + 1} ` : ''}${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}` }
export const parseClock = (s: string): number | null => { const m = /^\s*(?:D(\d+)\s+)?(\d{1,2})[:.]?(\d{2})\s*$/i.exec(s); return m ? (Number(m[1] ?? 1) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]) : null }
export const taskMinutes = (t: LoadInTask) => t.minutes ?? 30
export const taskCrew = (t: LoadInTask) => Math.max(1, t.crew ?? 2)

/** Truss pieces that touch end to end, as build groups (one lift each). */
export function trussGroups(p: Project): TrussObj[][] {
  const truss = p.objects.filter((o): o is TrussObj => o.kind === 'truss' && !o.ledWallId)
  const parent = truss.map((_, i) => i)
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]))
  const ends = truss.map((t) => t.piece === 'cube' || t.piece === 'ring' ? [t.pos] : trussEnds3(t))
  for (let i = 0; i < truss.length; i++) for (let j = i + 1; j < truss.length; j++) {
    if (ends[i].some((a) => ends[j].some((b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.6))) parent[find(i)] = find(j)
  }
  const groups = new Map<number, TrussObj[]>()
  truss.forEach((t, i) => { const k = find(i); groups.set(k, [...(groups.get(k) ?? []), t]) })
  return [...groups.values()]
}

const groupName = (g: TrussObj[]) => g.length === 1 ? g[0].name : `${g[0].name} (+${g.length - 1})`
const flownSpeaker = (p: Project, o: SceneObj) => o.kind === 'speaker' && (p.objects.some((h) => h.kind === 'hoist' && h.directLoadId === o.id) || o.pos.z > 2.5)

/** A timed build sequence for the whole rig: points, decks, truss on the floor, fixtures, lifts, PA, video, focus. */
export function timedSequence(p: Project, id: () => string): LoadInTask[] {
  const out: LoadInTask[] = []
  const add = (t: Omit<LoadInTask, 'id' | 'after'> & { after?: string[] }) => { const task = { id: id(), after: [], ...t } as LoadInTask; out.push(task); return task }
  const sized = (labour: number, crew: number) => ({ minutes: roundUp(labour / crew), crew })
  const venue = add({ title: 'Venue access, induction and mark-out', department: 'Venue', ...sized(60, 2) })
  const hoists = p.objects.filter((o) => o.kind === 'hoist')
  const points = hoists.length ? add({ title: `Hang ${hoists.length} rig points and motors`, department: 'Rigging', objectIds: hoists.map((h) => h.id), after: [venue.id], ...sized(hoists.length * LABOUR.point, Math.min(6, Math.max(2, Math.ceil(hoists.length / 4)))) }) : undefined
  const decks = p.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  const stage = decks.length ? add({ title: `Build stage (${decks.length} deck${decks.length === 1 ? '' : 's'})`, department: 'Production', objectIds: decks.map((d) => d.id), after: [venue.id], ...sized(decks.length * LABOUR.deck, 4) }) : undefined
  const base = (points ?? venue).id
  const lifts: string[] = []
  const onTruss = new Set<string>()
  for (const g of trussGroups(p)) {
    const ids = new Set(g.map((t) => t.id))
    const fixtures = p.objects.filter((o) => o.kind === 'fixture' && (() => { const n = nearestTruss(p, o, 1.2); return !!n && ids.has(n.t.id) })())
    fixtures.forEach((f) => onTruss.add(f.id))
    const name = groupName(g)
    const flies = g.some((t) => isBeam(t) && t.pos.z > 1.5) || hoists.some((h) => h.kind === 'hoist' && h.supportTrussId && ids.has(h.supportTrussId))
    const build = add({ title: `Assemble ${name} on the floor`, department: 'Rigging', objectIds: g.map((t) => t.id), after: [flies ? base : (stage ?? venue).id], ...sized(g.length * LABOUR.trussPiece, 4), state: flies ? 'floor' : undefined })
    let last = build
    if (fixtures.length) last = add({ title: `Hang and cable ${fixtures.length} fixtures on ${name}`, department: 'Lighting', objectIds: fixtures.map((f) => f.id), after: [build.id], ...sized(fixtures.length * LABOUR.fixture, Math.min(6, Math.max(2, Math.ceil(fixtures.length / 8)))), state: flies ? 'floor' : undefined })
    if (flies) {
      const lift = add({ title: `Lift ${name} to trim`, department: 'Rigging', objectIds: g.map((t) => t.id), after: [last.id, ...(points ? [points.id] : [])], ...sized(LABOUR.lift + g.length * 4, 4), lift: true, state: 'flown', beforeLift: 'Clear the area under the truss, check every motor runs the right way and the chain bags are clear.' })
      lifts.push(lift.id)
    }
  }
  const floorFx = p.objects.filter((o) => o.kind === 'fixture' && !onTruss.has(o.id))
  if (floorFx.length) add({ title: `Place ${floorFx.length} floor and stage fixtures`, department: 'Lighting', objectIds: floorFx.map((f) => f.id), after: [(stage ?? venue).id], ...sized(floorFx.length * LABOUR.fixture, 2) })
  const speakers = p.objects.filter((o) => o.kind === 'speaker')
  const pa: string[] = []
  for (const s of speakers) {
    if (s.kind !== 'speaker') continue
    const flown = flownSpeaker(p, s)
    pa.push(add({ title: `${flown ? 'Fly' : 'Stack'} ${s.name} (${s.count} box${s.count === 1 ? '' : 'es'})`, department: 'Audio', objectId: s.id, objectIds: [s.id], after: [flown ? base : (stage ?? venue).id], ...sized(s.count * LABOUR.speakerBox + 20, flown ? 4 : 2), state: flown ? 'flown' : undefined }).id)
  }
  if (pa.length) add({ title: 'PA system check and line check', department: 'Audio', after: pa, ...sized(120, 2) })
  for (const o of p.objects) {
    if (o.kind !== 'box' || !(o.led || o.role === 'screen' || o.projection)) continue
    const panels = o.led ? Math.max(1, Math.round((o.size.x * o.size.z) / 0.25)) : 0
    const support = p.objects.find((t) => t.kind === 'truss' && t.ledWallId === o.id)
    add({ title: `Build ${o.name}${panels ? ` (about ${panels} panels)` : ''}`, department: 'Video', objectId: o.id, objectIds: [o.id, ...(support ? [support.id] : [])], after: [support ? base : (stage ?? venue).id],
      ...sized(panels ? panels * LABOUR.ledPanel + 30 : LABOUR.screen, 4) })
  }
  const set = p.objects.filter((o) => o.kind === 'box' && (o.role === 'set' || o.role === 'load') && !o.venueMarker && !o.led && !o.seatingSection && o.layer !== 'Venue walls' && !o.layer.startsWith('Venue walls'))
  if (set.length) add({ title: `Place ${set.length} set pieces and furniture`, department: 'Production', objectIds: set.map((o) => o.id), after: [(stage ?? venue).id], ...sized(Math.min(set.length, 400) * LABOUR.set / 4, 4) })
  const fx = p.objects.filter((o) => o.kind === 'fixture')
  if (fx.length) add({ title: `Focus ${fx.length} fixtures`, department: 'Lighting', after: [...lifts, ...out.filter((t) => t.department === 'Lighting').map((t) => t.id)].filter((v, i, a) => a.indexOf(v) === i), ...sized(fx.length * LABOUR.focus, 2) })
  return out
}

export interface Scheduled { id: string; start: number; end: number; issues: string[] }

/** Topological order (tasks whose prerequisites are missing or circular go last, in list order). */
function ordered(tasks: LoadInTask[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const out: LoadInTask[] = [], state = new Map<string, 1 | 2>()
  const visit = (t: LoadInTask) => {
    if (state.get(t.id) === 2) return
    if (state.get(t.id) === 1) return // loop: ignore the back edge
    state.set(t.id, 1)
    for (const a of t.after) { const d = byId.get(a); if (d) visit(d) }
    state.set(t.id, 2); out.push(t)
  }
  tasks.forEach(visit)
  return out
}

/**
 * Schedule each task at the earliest time its prerequisites are finished and its department has
 * enough people on a crew call for the whole task. A pinned start is kept (and checked).
 */
export function schedule(tasks: LoadInTask[], calls: CrewCall[], dayStart = 8 * 60): Record<string, Scheduled> {
  const result: Record<string, Scheduled> = {}
  const horizon = dayStart + 3 * 1440
  const slots = Math.ceil(horizon / SLOT) + 1
  const capacity = new Map<Department, Int16Array>(), used = new Map<Department, Int16Array>()
  for (const c of calls) {
    const cap = capacity.get(c.department) ?? new Int16Array(slots)
    for (let s = Math.max(0, Math.floor(c.start / SLOT)); s < Math.min(slots, Math.ceil(c.end / SLOT)); s++) cap[s] += c.people
    capacity.set(c.department, cap)
  }
  const fits = (dep: Department, start: number, minutes: number, crew: number) => {
    const cap = capacity.get(dep), u = used.get(dep)
    if (!cap) return true
    for (let s = Math.floor(start / SLOT); s < Math.ceil((start + minutes) / SLOT); s++) if (s >= slots || cap[s] - (u?.[s] ?? 0) < crew) return false
    return true
  }
  const book = (dep: Department, start: number, minutes: number, crew: number) => {
    if (!capacity.has(dep)) return
    const u = used.get(dep) ?? new Int16Array(slots)
    for (let s = Math.floor(start / SLOT); s < Math.min(slots, Math.ceil((start + minutes) / SLOT)); s++) u[s] += crew
    used.set(dep, u)
  }
  for (const t of ordered(tasks)) {
    const minutes = taskMinutes(t), crew = taskCrew(t), issues: string[] = []
    const ready = Math.max(dayStart, ...t.after.map((a) => result[a]?.end ?? dayStart))
    let start = t.pin != null ? t.pin : ready
    if (t.pin != null && t.pin < ready) issues.push(`starts at ${clock(t.pin)} before its prerequisites finish (${clock(ready)})`)
    const cap = capacity.get(t.department)
    if (!cap) issues.push(`no ${t.department} crew call`)
    else if (t.pin != null) { if (!fits(t.department, start, minutes, crew)) issues.push(`not enough ${t.department} crew on call at ${clock(start)}`) }
    else {
      let s = Math.ceil(start / SLOT) * SLOT
      while (s < horizon && !fits(t.department, s, minutes, crew)) s += SLOT
      if (s >= horizon) { issues.push(`no ${t.department} call with ${crew} people for ${minutes} min`); s = Math.ceil(start / SLOT) * SLOT }
      start = s
    }
    if (cap) {
      const peak = Math.max(...cap)
      if (crew > peak) issues.push(`needs ${crew} people; the largest ${t.department} call has ${peak}`)
    }
    book(t.department, start, minutes, crew)
    result[t.id] = { id: t.id, start, end: start + minutes, issues }
  }
  return result
}

/** Calls whose booked work runs past their end, and departments with idle called crew. */
export function callChecks(tasks: LoadInTask[], calls: CrewCall[], sched: Record<string, Scheduled>) {
  const out: { level: 'error' | 'warn' | 'info'; text: string }[] = []
  for (const dep of [...new Set(calls.map((c) => c.department))]) {
    const mine = tasks.filter((t) => t.department === dep && sched[t.id])
    if (!mine.length) { out.push({ level: 'info', text: `${dep} is called but has no tasks.` }); continue }
    const lastEnd = Math.max(...mine.map((t) => sched[t.id].end))
    const callEnd = Math.max(...calls.filter((c) => c.department === dep).map((c) => c.end))
    if (lastEnd > callEnd) out.push({ level: 'error', text: `${dep} work runs to ${clock(lastEnd)}, ${lastEnd - callEnd} min past the end of the last call (${clock(callEnd)}).` })
    const called = calls.filter((c) => c.department === dep).reduce((s, c) => s + (c.end - c.start) * c.people, 0)
    const work = mine.reduce((s, t) => s + taskMinutes(t) * taskCrew(t), 0)
    if (called > 0 && work / called < 0.35) out.push({ level: 'info', text: `${dep}: ${Math.round(work / called * 100)}% of called hours are booked. The call could be shorter or smaller.` })
  }
  return out
}

export interface BuildState { hidden: Set<string>; lowered: Map<string, number>; active: string[] }

/**
 * What is in the room at a minute of the build. Objects appear when their first task starts; truss
 * and its fixtures sit at floor height until the lift task has finished (a lift in progress moves up).
 */
export function buildStateAt(p: Project, tasks: LoadInTask[], sched: Record<string, Scheduled>, minute: number): BuildState {
  const first = new Map<string, number>()
  const liftFor = new Map<string, { start: number; end: number }>()
  for (const t of tasks) {
    const s = sched[t.id]
    if (!s) continue
    const ids = t.objectIds ?? (t.objectId ? [t.objectId] : [])
    for (const id of ids) {
      if (!first.has(id) || first.get(id)! > s.start) first.set(id, s.start)
      if (t.lift) liftFor.set(id, { start: s.start, end: s.end })
    }
  }
  // fixtures ride with the truss they hang on
  const groupLift = new Map<string, { start: number; end: number }>()
  for (const t of tasks) if (t.lift) for (const id of t.objectIds ?? []) groupLift.set(id, liftFor.get(id)!)
  const hidden = new Set<string>(), lowered = new Map<string, number>()
  const trim = new Map<string, number>() // lift group → trim (lowest bottom chord of the group)
  for (const t of tasks) if (t.lift) {
    const zs = (t.objectIds ?? []).map((id) => p.objects.find((o) => o.id === id)).filter((o): o is TrussObj => !!o && o.kind === 'truss' && isBeam(o)).map((o) => o.pos.z)
    if (!zs.length) continue
    // assembled on whatever floor is under it: a stage deck, or the venue floor
    const members = (t.objectIds ?? []).map((id) => p.objects.find((o) => o.id === id)).filter((o): o is SceneObj => !!o)
    const cx = members.reduce((a, o) => a + o.pos.x, 0) / members.length, cy = members.reduce((a, o) => a + o.pos.y, 0) / members.length
    const floor = Math.max(0, ...p.objects.filter((o) => o.kind === 'box' && o.role === 'deck' && Math.abs(o.pos.x - cx) < o.size.x / 2 && Math.abs(o.pos.y - cy) < o.size.y / 2)
      .map((o) => o.kind === 'box' ? o.pos.z + o.size.z / 2 : 0))
    for (const id of t.objectIds ?? []) trim.set(id, Math.min(...zs) - floor - 0.6)
  }
  for (const o of p.objects) {
    const at = first.get(o.id)
    if (at != null && minute < at) { hidden.add(o.id); continue }
    let lift = liftFor.get(o.id)
    if (!lift && o.kind === 'fixture') { const n = nearestTruss(p, o, 1.2); if (n) lift = groupLift.get(n.t.id) }
    if (!lift) continue
    const drop = trim.get(o.id) ?? (o.kind === 'fixture' ? (() => { const n = nearestTruss(p, o, 1.2); return n ? trim.get(n.t.id) : undefined })() : undefined)
    if (drop == null || drop <= 0) continue
    const f = minute <= lift.start ? 0 : minute >= lift.end ? 1 : (minute - lift.start) / (lift.end - lift.start)
    if (f < 1) lowered.set(o.id, drop * (1 - f))
  }
  const active = tasks.filter((t) => sched[t.id] && sched[t.id].start <= minute && minute < sched[t.id].end).map((t) => t.id)
  return { hidden, lowered, active }
}

/** Default crew calls for the departments a sequence uses: 08:00–18:00 with enough people for its largest task. */
export function defaultCalls(tasks: LoadInTask[], id: () => string, dayStart = 8 * 60): CrewCall[] {
  const deps = [...new Set(tasks.map((t) => t.department))]
  return deps.map((d) => ({ id: id(), department: d, start: dayStart, end: dayStart + 10 * 60, people: Math.max(2, ...tasks.filter((t) => t.department === d).map(taskCrew)) }))
}
