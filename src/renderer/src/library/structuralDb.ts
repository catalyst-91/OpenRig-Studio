import type { CatalogueItem, SimpleSpanCase, StructuralCatalogue, WllCase } from '../engine/structuralCatalogue'
import data from './db/structuralCatalogue.json'
import type { HitchStyle } from '../lib/types'
import { originalSpecId } from './specRegistry'

export const STRUCTURAL_CATALOGUE = data as unknown as StructuralCatalogue
const byId = new Map(STRUCTURAL_CATALOGUE.items.map((item) => [item.id, item]))
const bySection = new Map(STRUCTURAL_CATALOGUE.items.flatMap((item) => item.kind === 'straight' ? (item.fits ?? []).map((id) => [id, item] as const) : []))

export const cataloguePart = (id?: string) => id ? byId.get(id) : undefined
/** The straight-truss record for a placed truss profile. */
export const trussRecord = (typeId: string) => bySection.get(originalSpecId(typeId))
/** Every load table this profile may be checked against. Ladders can have one for each sideways support spacing. */
export const spanCharts = (typeId: string) =>
  (trussRecord(typeId)?.loadCases ?? []).filter((c): c is SimpleSpanCase => c.type === 'simple-span' && !c.reviewOnly)
/** The table that speaks for this span as it is held: the best one whose support spacing is met, or the one that says what is missing. */
export function spanChart(typeId: string, spanM?: number, heldEveryM?: number) {
  const charts = spanCharts(typeId), limit = (c: SimpleSpanCase) => c.conditions.maxUnrestrainedM ?? Infinity
  const covers = (c: SimpleSpanCase) => !spanM || spanM >= c.rows[0].spanM - .001 && spanM <= c.rows[c.rows.length - 1].spanM + .001
  const met = charts.filter((c) => limit(c) === Infinity || !!heldEveryM && heldEveryM > 0 && heldEveryM <= limit(c) + 1e-9).sort((a, b) => limit(a) - limit(b))
  return met.find(covers) ?? charts.filter(covers).sort((a, b) => limit(b) - limit(a))[0] ?? met[0] ?? charts[0]
}
/** Parts of one kind that belong with a truss profile. */
export const partsFor = (kind: CatalogueItem['kind'], typeId?: string) => STRUCTURAL_CATALOGUE.items.filter((item) =>
  item.kind === kind && (!typeId || !!item.fits?.includes(originalSpecId(typeId))))
export const publishedWll = (item?: CatalogueItem) => item?.loadCases.find((c): c is WllCase => c.type === 'wll')
/** Stock lengths the maker lists for this profile, longest first. */
export const stockLengths = (typeId: string) => {
  const lengths = trussRecord(typeId)?.pieces?.map((piece) => piece.lengthM).filter((length) => Math.abs(length * 4 - Math.round(length * 4)) < 1e-6)
  return lengths?.length ? [...new Set(lengths)].sort((a, b) => b - a) : undefined
}

/** A sling's published factor for how it is used, or undefined when the maker gives none. Angle is from vertical. */
export function publishedModeFactor(part: CatalogueItem | undefined, style: HitchStyle, angle: number): { factor: number; note: string } | undefined {
  const modes = publishedWll(part)?.modes
  if (style === 'straight') return part && { factor: 1, note: 'Straight pull' }
  if (!modes) return undefined
  if (style.startsWith('choke')) return { factor: modes.choke, note: 'Choke hitch' }
  if (style.startsWith('basket') && angle <= 0) return { factor: modes.basket, note: 'Basket, legs straight up' }
  const cap = style === 'bridle3' || style === 'bridle4' ? '. Extra legs add nothing: this catalogue counts two' : ''
  return angle <= 30 ? { factor: modes.included60, note: 'Up to 60° between the legs' + cap } : angle <= 45 ? { factor: modes.included90, note: 'Up to 90° between the legs' + cap }
    : angle <= 60 ? { factor: modes.included120, note: 'Up to 120° between the legs' + cap } : { factor: 0, note: 'Over 120° between the legs: not permitted' }
}
