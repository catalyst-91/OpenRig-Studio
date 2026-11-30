import { planPower } from './power'

import type { Project, SceneObj, Vec3 } from '../lib/types'
import { chordPosition, mountStation } from './trussChords'

export interface SurveyReading { id: string; objectId: string; pos: Vec3; note: string; at: string; size?: Vec3 }
export interface CrewMarkup { id: string; objectId: string; note: string; photo?: string; videoSeconds?: number; author?: string; at?: string; revision?: string; reviewed?: boolean }
export interface VenueZone { id: string; name: string; kind: 'access' | 'keep clear' | 'audience'; pos: Vec3; size: Vec3 }
export interface PowerFeed { connector: string; lengthM: number; areaMm2: number; phaseMode: 'single' | 'three'; via?: string }
export interface AudioChannel { rack: string; amp: string; dsp: string; circuit: string; polarity: 'normal' | 'reversed'; measurement: string }
export interface FieldWork {
  surveys?: SurveyReading[]
  markups?: CrewMarkup[]
  zones?: VenueZone[]
  datum?: Vec3
  feeds?: Record<string, PowerFeed>
  audio?: Record<string, AudioChannel>
  sources?: Record<string, { url: string; revision: string; verified: boolean; attachmentId?: string }>
}

export function applySurvey(project: Project, reading: SurveyReading) {
  const object = project.objects.find((item) => item.id === reading.objectId)
  if (!object || object.locked) return false
  if (object.trussMount) {
    const mount = object.trussMount
    const truss = project.objects.find((item) => item.kind === 'truss' && item.id === mount.trussId)
    if (truss?.kind !== 'truss') return false
    const proposed = { ...mount, station: mountStation(truss, reading.pos) }
    const target = chordPosition(truss, proposed, object)
    if (!target || Math.hypot(target.x - reading.pos.x, target.y - reading.pos.y, target.z - reading.pos.z) > .005) return false
    object.trussMount = proposed
  }
  object.pos = { ...reading.pos }
  if (object.kind === 'box' && reading.size) object.size = { ...reading.size }
  return true
}

/** Steady-state resistive drop for a copper feed. Use measured worst-phase current. */
export function voltageDrop(feed: PowerFeed, current: number) {
  if (!(feed.areaMm2 > 0 && feed.lengthM >= 0 && current >= 0)) return undefined
  const factor = feed.phaseMode === 'three' ? Math.sqrt(3) : 2
  return factor * .0237 * feed.lengthM * current / feed.areaMm2
}

export function zoneIntersections(project: Project, zone: VenueZone): SceneObj[] {
  return project.objects.filter((object) => {
    if (object.kind !== 'box' || object.role === 'deck') return false
    const angle = object.rot.z * Math.PI / 180
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
    return Math.abs(object.pos.x - zone.pos.x) < (zone.size.x + c * object.size.x + s * object.size.y) / 2 &&
      Math.abs(object.pos.y - zone.pos.y) < (zone.size.y + s * object.size.x + c * object.size.y) / 2 &&
      Math.abs(object.pos.z - zone.pos.z) < (zone.size.z + object.size.z) / 2
  })
}

export function powerFeedRows(project: Project) {
  const plan = planPower(project)
  return [
    ...plan.house.map((c) => ({ id: 'house:' + c.name, path: 'House supply → ' + c.name, phase: c.phase, current: c.used })),
    ...plan.distros.flatMap((d) => [
      { id: 'input:' + d.name, path: 'Supply → ' + d.name, phase: '3 phase', current: Math.max(...Object.values(d.phaseA)) },
      ...d.circuits.map((c) => ({ id: c.id, path: d.name + ' → ' + c.name, phase: c.phase, current: c.amps }))
    ])
  ]
}

export function prepareCrewMarkups(project: Project, value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Choose an OpenRig markup report.')
  const data = value as Record<string, unknown>
  const issued = project.issues?.some((issue) => data.show === (project.name || 'Show') + ' · ' + issue.revision)
  if (!Array.isArray(data.markups) || (data.sourceShow !== undefined ? data.sourceShow !== project.name : data.show !== project.name && !issued))
    throw new Error('Choose a markup report for this show.')
  const ids = new Set(project.objects.map((o) => o.id))
  const seen = new Set(project.fieldWork?.markups?.map((m) => m.id))
  const rows: CrewMarkup[] = []
  let missing = 0, duplicates = 0, invalid = Math.max(0, data.markups.length - 500)
  for (const record of data.markups.slice(0, 500)) {
    if (!record || typeof record !== 'object') { invalid++; continue }
    const m = record as Record<string, unknown>
    if (typeof m.id !== 'string' || !m.id || m.id.length > 200 || typeof m.objectId !== 'string' || typeof m.note !== 'string') { invalid++; continue }
    if (seen.has(m.id)) { duplicates++; continue }
    if (!ids.has(m.objectId)) { missing++; continue }
    const photo = typeof m.photo === 'string' && m.photo.length <= 1500000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(m.photo) ? m.photo : undefined
    const note = m.note.trim().slice(0, 4000)
    if (!note && !photo) { invalid++; continue }
    const revision = typeof data.revision === 'string' ? data.revision.slice(0, 120) : issued && typeof data.show === 'string' ? data.show.slice((project.name || 'Show').length + 3) : undefined
    const videoSeconds = typeof m.videoSeconds === 'number' && Number.isFinite(m.videoSeconds) && m.videoSeconds >= 0 ? m.videoSeconds : undefined
    rows.push({ id: m.id, objectId: m.objectId, note, photo, revision, videoSeconds,
      author: typeof m.author === 'string' ? m.author.slice(0, 120) : undefined,
      at: typeof m.at === 'string' && m.at.length <= 40 && Number.isFinite(Date.parse(m.at)) ? m.at : undefined })
    seen.add(m.id)
  }
  return { rows, missing, duplicates, invalid }
}
