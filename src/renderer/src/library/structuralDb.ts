import type { CatalogueItem, SimpleSpanCase, StructuralCatalogue, WllCase } from '../engine/structuralCatalogue'
import data from './db/structuralCatalogue.json'
import { originalSpecId } from './specRegistry'

export const STRUCTURAL_CATALOGUE = data as unknown as StructuralCatalogue
const byId = new Map(STRUCTURAL_CATALOGUE.items.map((item) => [item.id, item]))
const bySection = new Map(STRUCTURAL_CATALOGUE.items.flatMap((item) => item.kind === 'straight' ? (item.fits ?? []).map((id) => [id, item] as const) : []))

export const cataloguePart = (id?: string) => id ? byId.get(id) : undefined
/** The straight-truss record for a placed truss profile. */
export const trussRecord = (typeId: string) => bySection.get(originalSpecId(typeId))
export const spanChart = (typeId: string) =>
  trussRecord(typeId)?.loadCases.find((c): c is SimpleSpanCase => c.type === 'simple-span' && !c.reviewOnly)
/** Parts of one kind that belong with a truss profile. */
export const partsFor = (kind: CatalogueItem['kind'], typeId?: string) => STRUCTURAL_CATALOGUE.items.filter((item) =>
  item.kind === kind && (!typeId || !!item.fits?.includes(originalSpecId(typeId))))
export const publishedWll = (item?: CatalogueItem) => item?.loadCases.find((c): c is WllCase => c.type === 'wll')
/** Stock lengths the maker lists for this profile, longest first. */
export const stockLengths = (typeId: string) => {
  const lengths = trussRecord(typeId)?.pieces?.map((piece) => piece.lengthM).filter((length) => Math.abs(length * 4 - Math.round(length * 4)) < 1e-6)
  return lengths?.length ? [...new Set(lengths)].sort((a, b) => b - a) : undefined
}
