import type { Project, Vec3 } from '../lib/types'

export const surveyKinds = ['Rig point', 'Power outlet', 'Obstruction', 'Access', 'Dimension', 'Other'] as const
export interface SurveyVisit { id: string; name: string; at: string }
export interface VenuePin {
  id: string; visitId: string; name: string; kind: typeof surveyKinds[number]; pos: Vec3
  area: string; measurement: string; note: string; owner: string; closed: boolean; photo?: string
  objectId?: string; rigPointId?: string; underlayId?: string
}
export interface ShowDayChange {
  id: string; at: string; title: string; note: string; owner: string; objectId?: string; reviewed: boolean
}
export interface VenueSurvey { visits: SurveyVisit[]; pins: VenuePin[]; changes: ShowDayChange[] }
export const emptySurvey = (): VenueSurvey => ({ visits: [], pins: [], changes: [] })

export function compareVisits(pins: VenuePin[], before: string, after: string) {
  const identities = new Map<string, { before?: VenuePin; after?: VenuePin }>()
  for (const pin of pins) {
    const side = pin.visitId === before ? 'before' : pin.visitId === after ? 'after' : undefined
    if (!side) continue
    const base = (pin.rigPointId || pin.objectId || pin.area + '/' + pin.name).toLowerCase() + '/' + pin.kind
    let key = base
    for (let i = 2; identities.get(key)?.[side]; i++) key = base + '/' + i
    const pair = identities.get(key) ?? {}
    pair[side] = pin
    identities.set(key, pair)
  }
  return [...identities.values()].map(({ before, after }) => ({
    before, after,
    distance: before && after ? Math.hypot(after.pos.x - before.pos.x, after.pos.y - before.pos.y, after.pos.z - before.pos.z) : undefined
  }))
}

export function affectedPaperwork(project: Project, change: ShowDayChange) {
  const object = project.objects.find((o) => o.id === change.objectId)
  switch (object?.kind) {
    case 'fixture': return ['Lighting plot', 'Patch and power', 'Clearance checks', 'Console export']
    case 'truss':
    case 'hoist': return ['Rigging plot', 'Structural checks', 'Hoist and rig point reports']
    case 'speaker': return ['Audio plan', 'SPL map', 'Rigging checks', 'Power']
    case 'focus': return ['Lighting plot', 'Console focus export']
    case 'box': return object.led ? ['LED build and cabling', 'Power', 'Rigging checks'] : ['Venue drawings', 'Clearance checks']
    default: return ['Venue drawings', 'Relevant checks and paperwork']
  }
}
