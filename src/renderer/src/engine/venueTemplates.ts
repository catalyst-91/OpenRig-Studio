import type { BoxObj, Project, TrussObj, Underlay } from '../lib/types'
import type { HouseCircuit, SiteFeed } from './power'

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
  houseTruss?: TrussObj[]
  designVenue?: Pick<import('./autoDesign').DesignInput, 'width' | 'depth' | 'height' | 'environment' | 'roomShape' | 'notchWidth' | 'notchDepth'>
  siteFeeds?: SiteFeed[]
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
  const stage = project.objects.filter((o): o is BoxObj => o.kind === 'box' && (o.venueMarker || ((o.role === 'deck' || o.layer === 'Stage' || o.layer === 'Set') && o.role !== 'screen')) && !o.effectId && !o.led && !o.projection)
  return structuredClone({
    ...review, format: 'openrig-venue',
    underlays: project.underlays,
    stage: stage.map(({ media: _media, ...o }) => o),
    houseTruss: project.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.locked === true),
    designVenue: project.autoDesign && (({width,depth,height,environment,roomShape,notchWidth,notchDepth}) => ({width,depth,height,environment,roomShape,notchWidth,notchDepth}))(project.autoDesign.input),
    siteFeeds: project.power?.siteFeeds,
    house: project.power?.house ?? [], houseOn: project.power?.houseOn === true,
    voltage: project.power?.voltage,
    datum: project.fieldWork?.datum, zones: project.fieldWork?.zones,
    layers: project.layers.filter((layer) => stage.some((o) => o.layer === layer.name))
  })
}

export function applyVenue(project: Project, template: VenueTemplate, id: () => string, house: boolean) {
  if (project.venueReference?.id === template.id) return false
  const venue = structuredClone(template)
  const sheets = new Map(venue.underlays.map((u) => [u.id, id()]))
  const points = new Map(venue.underlays.flatMap((u) => u.rigPoints?.map((p) => [p.id, id()] as const) ?? []))
  project.underlays.push(...venue.underlays.map((u) => ({
    ...u, id: sheets.get(u.id)!,
    link: u.link?.dxf ? { ...u.link, dxf: { ...u.link.dxf, points: u.link.dxf.points.flatMap((q) => points.has(q.id) ? [{ ...q, id: points.get(q.id)! }] : []) } } : u.link,
    venueDrawing: u.venueDrawing && { ...u.venueDrawing, marks: u.venueDrawing.marks.map((mark) => ({ ...mark,
      imported: mark.imported && (mark.kind === 'rig-point' || venue.stage.some((o) => o.venueMarker?.underlayId === u.id && o.venueMarker.markId === mark.id)) })) },
    rigPoints: u.rigPoints?.map((point) => ({ ...point, id: points.get(point.id)!,
      referenceForPointId: point.referenceForPointId ? points.get(point.referenceForPointId) : undefined }))
  })))
  project.objects.push(...venue.stage.map((o) => {
    const sheet = o.venueMarker && sheets.get(o.venueMarker.underlayId)
    return { ...o, id: id(), venueMarker: o.venueMarker && sheet ? { ...o.venueMarker, underlayId: sheet } : undefined }
  }))
  project.objects.push(...(venue.houseTruss ?? []).map(o => ({ ...o, id: id(), locked: true, trussMount: undefined })))
  project.layers.push(...venue.layers.filter((layer) => !project.layers.some((l) => l.name === layer.name)))
  if (house) project.power = { ...project.power, house: venue.house, houseOn: venue.houseOn, siteFeeds: venue.siteFeeds,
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
