import { planPower } from './power'

import type { Project, SceneObj, Vec3 } from '../lib/types'
import { chordPosition, mountStation } from './trussChords'

export interface SurveyReading { id: string; objectId: string; pos: Vec3; note: string; at: string; size?: Vec3 }
export interface CrewMarkup { id: string; objectId: string; note: string; photo?: string; videoSeconds?: number }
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
