// Drawing classes: a discipline split that works alongside layers.
// An object is visible only when both its layer and its class are visible.
import type { Project, SceneObj } from '../lib/types'

export type ClassId = 'rigging' | 'lighting' | 'audio' | 'video' | 'staging' | 'venue'

export const CLASSES: { id: ClassId; label: string; color: string }[] = [
  { id: 'rigging', label: 'Structural rigging', color: '#d9a441' },
  { id: 'lighting', label: 'Lighting', color: '#5aa0e6' },
  { id: 'audio', label: 'Audio', color: '#7bbf6a' },
  { id: 'video', label: 'Video', color: '#c77de0' },
  { id: 'staging', label: 'Staging', color: '#8a8f98' },
  { id: 'venue', label: 'Venue architecture', color: '#a3876a' }
]

export interface ClassState { visible: boolean; locked?: boolean }

export function classOf(o: SceneObj): ClassId {
  if (o.cls) return o.cls
  switch (o.kind) {
    case 'truss': case 'hoist': return 'rigging'
    case 'fixture': case 'focus': return 'lighting'
    case 'speaker': return 'audio'
    case 'box':
      if (o.venueMarker || o.seatingGroup) return 'venue'
      if (o.led || o.role === 'screen' || o.projection || o.projectorSource) return 'video'
      if (o.stageIo || o.ampRack) return 'audio'
      if (o.layer === 'Venue') return 'venue'
      if (o.layer === 'Lighting') return 'lighting'
      if (o.layer === 'Audio') return 'audio'
      if (o.layer === 'Video') return 'video'
      if (o.role === 'load') return 'rigging'
      return 'staging'
  }
}

export function classState(p: Project, id: ClassId): ClassState {
  return p.classes?.[id] ?? { visible: true }
}

export function classVisible(p: Project, o: SceneObj) {
  return classState(p, classOf(o)).visible
}

export function classLocked(p: Project, o: SceneObj) {
  return !!classState(p, classOf(o)).locked
}

/** Object can't be moved: locked itself, or its layer or class is locked. */
export function isLocked(p: Project, o: SceneObj) {
  return !!o.locked || !!p.layers.find((l) => l.name === o.layer)?.locked || classLocked(p, o)
}
