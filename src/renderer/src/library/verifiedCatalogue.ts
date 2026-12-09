// The versioned local catalogue of manufacturer-documented fixture figures (generated from the equipment seed by
// scripts/ingest-equipment-seed.mjs). Lookups are by exact identity only: GDTF GUID, SKU, or manufacturer + model.
import data from './db/verifiedSpecs.json'
import { canonicalMaker, normalName, normalSku, productKey, type FixtureIdentity, type SpecValue } from '../engine/fixtureSpecs'

export interface CatalogueEntry {
  maker: string
  model: string
  ids: string[]
  skus: string[]
  gdtf: { guid: string; revisionId: number | null }[]
  lifecycle?: string
  values: SpecValue[]
}
export interface Catalogue { version: number; seedDate: string; entries: CatalogueEntry[] }

export const VERIFIED_CATALOGUE = data as unknown as Catalogue

export interface CatalogueIndex {
  byKey: Map<string, CatalogueEntry[]>
  bySku: Map<string, CatalogueEntry[]>
  byGuid: Map<string, CatalogueEntry[]>
  all: CatalogueEntry[]
}

export function indexCatalogue(c: Catalogue): CatalogueIndex {
  const add = (m: Map<string, CatalogueEntry[]>, k: string, e: CatalogueEntry) => { if (!k) return; const l = m.get(k) ?? []; if (!l.includes(e)) l.push(e); m.set(k, l) }
  const ix: CatalogueIndex = { byKey: new Map(), bySku: new Map(), byGuid: new Map(), all: c.entries }
  for (const e of c.entries) {
    add(ix.byKey, productKey(e.maker, e.model), e)
    for (const s of e.skus) add(ix.bySku, canonicalMaker(e.maker) + '/' + normalSku(s), e)
    for (const g of e.gdtf) add(ix.byGuid, g.guid.toUpperCase(), e)
  }
  return ix
}

let defaultIndex: CatalogueIndex | undefined
export const catalogueIndex = () => (defaultIndex ??= indexCatalogue(VERIFIED_CATALOGUE))

export interface CatalogueMatch {
  entry?: CatalogueEntry
  how?: 'gdtf-guid' | 'sku' | 'exact-name'
  /** products with a similar name from the same manufacturer, when no exact match was found or several were */
  similar: string[]
}

/**
 * Exact identity only. A GUID or SKU that points at more than one product, or a name that only partly matches,
 * is returned as `similar` for review and never applied.
 */
export function lookupCatalogue(id: FixtureIdentity, ix = catalogueIndex()): CatalogueMatch {
  const one = (list: CatalogueEntry[] | undefined) => list && list.length === 1 ? list[0] : undefined
  const names = (list: CatalogueEntry[]) => list.map((e) => e.maker + ' ' + e.model)
  if (id.gdtfGuid) {
    const list = ix.byGuid.get(id.gdtfGuid.toUpperCase())
    if (one(list)) return { entry: one(list), how: 'gdtf-guid', similar: [] }
    if (list && list.length > 1) return { similar: names(list) }
  }
  for (const s of id.skus ?? []) {
    const list = ix.bySku.get(canonicalMaker(id.manufacturer) + '/' + normalSku(s))
    if (one(list)) return { entry: one(list), how: 'sku', similar: [] }
    if (list && list.length > 1) return { similar: names(list) }
  }
  for (const name of [id.model, id.shortName]) {
    if (!name) continue
    const list = ix.byKey.get(productKey(id.manufacturer, name))
    if (one(list)) return { entry: one(list), how: 'exact-name', similar: [] }
    if (list && list.length > 1) return { similar: names(list) }
  }
  // near misses: same manufacturer, one name contains the other (R2X Wash vs R2X Wash VW)
  const maker = canonicalMaker(id.manufacturer), want = normalName(id.model)
  const near = want.length >= 4 ? ix.all.filter((e) => canonicalMaker(e.maker) === maker && e.values.length) .filter((e) => {
    const n = normalName(e.model)
    return n !== want && (n.startsWith(want) || want.startsWith(n)) && Math.abs(n.length - want.length) <= 6
  }) : []
  return { similar: names(near).slice(0, 6) }
}
