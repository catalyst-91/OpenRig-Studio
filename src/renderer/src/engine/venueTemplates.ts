import type { BoxObj, Project, Underlay } from '../lib/types'
import type { HouseCircuit } from './power'

export interface VenueReference {
  id: string
  name: string
  reviewed: string
  access: string
  confirmed?: string
}
export interface VenueTemplate extends VenueReference {
  format: 'openrig-venue'
  underlays: Underlay[]
  stage: BoxObj[]
  house: HouseCircuit[]
  houseOn: boolean
  voltage?: number
  datum?: NonNullable<Project['fieldWork']>['datum']
  zones?: NonNullable<Project['fieldWork']>['zones']
  layers: Project['layers']
}
export const venueDay = () => {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

export function captureVenue(project: Project, review: VenueReference): VenueTemplate {
  const stage = project.objects.filter((o): o is BoxObj => o.kind === 'box' && (o.role === 'deck' || o.layer === 'Stage' || o.layer === 'Set') && !o.effectId && !o.led && !o.projection && o.role !== 'screen')
  return structuredClone({
    ...review, format: 'openrig-venue',
    underlays: project.underlays,
    stage: stage.map(({ media: _media, ...o }) => o),
    house: project.power?.house ?? [], houseOn: project.power?.houseOn === true,
    voltage: project.power?.voltage,
    datum: project.fieldWork?.datum, zones: project.fieldWork?.zones,
    layers: project.layers.filter((layer) => stage.some((o) => o.layer === layer.name))
  })
}

export function applyVenue(project: Project, template: VenueTemplate, id: () => string, house: boolean) {
  if (project.venueReference?.id === template.id) return false
  const venue = structuredClone(template)
  project.underlays.push(...venue.underlays.map((u) => ({
    ...u, id: id(), rigPoints: u.rigPoints?.map((point) => ({ ...point, id: id() }))
  })))
  project.objects.push(...venue.stage.map((o) => ({ ...o, id: id() })))
  project.layers.push(...venue.layers.filter((layer) => !project.layers.some((l) => l.name === layer.name)))
  if (house) project.power = { ...project.power, house: venue.house, houseOn: venue.houseOn,
    voltage: venue.voltage ?? project.power?.voltage }
  if (venue.datum || venue.zones?.length) project.fieldWork = {
    ...project.fieldWork, datum: venue.datum ?? project.fieldWork?.datum,
    zones: [...(project.fieldWork?.zones ?? []), ...(venue.zones ?? []).map((zone) => ({ ...zone, id: id() }))]
  }
  project.venue = venue.name
  project.titleBlock.values.venue = venue.name
  project.venueReference = { id: venue.id, reviewed: venue.reviewed, name: venue.name, access: venue.access }
  return true
}
