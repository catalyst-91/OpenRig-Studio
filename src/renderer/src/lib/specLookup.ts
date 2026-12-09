// Gather source-backed figures for one fixture product, best source first, and decide what to apply.
// Order: the verified local catalogue and the manufacturer's own pages (one tier: they must agree), then GDTF
// physical properties, then the indicative built-in catalogue. A lower tier only fills fields a higher tier
// left unknown, and indicative values are always held for review.
import type { LookupResult, FetchedDoc } from '../../../main/specFetch'
import { canonicalMaker, fieldKey, htmlToText, mentionsModel, parseSpecText, productKey, resolveSpecs, type FixtureIdentity, type Resolution, type ResolvedTarget, type SpecValue } from '../engine/fixtureSpecs'
import type { CatalogueMatch } from '../library/verifiedCatalogue'
import type { FixtureType } from './types'

export interface LookupDeps {
  catalogue: (id: FixtureIdentity) => CatalogueMatch
  /** a local GDTF file for exactly this product */
  localGdtf?: (f: FixtureType) => FixtureType | undefined
  /** a GDTF Share revision for exactly this product (signed in only) */
  shareGdtf?: (f: FixtureType) => Promise<FixtureType | undefined>
  /** manufacturer pages, fetched in the main process */
  online?: (makerKey: string, model: string, sku?: string) => Promise<LookupResult>
  pdfText: (data: Uint8Array) => Promise<string[]>
  builtin?: (f: FixtureType) => FixtureType | undefined
  supplyV: number
  now?: () => string
}

export interface LookupOutcome {
  resolution: Resolution
  /** values that were looked at, by tier */
  tiers: { name: string; values: SpecValue[] }[]
  notes: string[]
  offline: boolean
}

export const identityOf = (f: FixtureType): FixtureIdentity => ({ manufacturer: f.manufacturer, model: f.name, shortName: f.shortName, gdtfGuid: f.gdtfGuid })
/** One lookup per product: GDTF GUID when there is one, otherwise manufacturer + model. */
export const productIdentityKey = (f: FixtureType) => f.gdtfGuid ? 'gdtf:' + f.gdtfGuid.toUpperCase() : productKey(f.manufacturer, f.name)

export async function documentValues(doc: FetchedDoc, model: string, pdfText: LookupDeps['pdfText']): Promise<{ values: SpecValue[]; note?: string }> {
  const source = { kind: 'manufacturer' as const, url: doc.finalUrl, retrieved: doc.retrieved.slice(0, 10) }
  if (doc.data) {
    const pages = await pdfText(doc.data)
    if (!pages.some((p) => mentionsModel(p, model))) return { values: [], note: 'The manufacturer document at ' + doc.finalUrl + ' does not name ' + model + '.' }
    const values = pages.flatMap((text, i) => parseSpecText(text, { model, source: { ...source, url: doc.finalUrl.replace(/#.*$/, '') + '#page=' + (i + 1) }, page: i + 1 }))
    return { values }
  }
  const text = htmlToText(doc.text ?? '')
  if (!mentionsModel(text, model)) return { values: [], note: 'The manufacturer page at ' + doc.finalUrl + ' does not name ' + model + '.' }
  return { values: parseSpecText(text, { model, source }) }
}

const gdtfValues = (g: FixtureType, kind: 'gdtf' | 'builtin', label: string): SpecValue[] => {
  const out: SpecValue[] = []
  const source = { kind, url: kind === 'gdtf' && g.gdtfGuid ? 'gdtf:' + g.gdtfGuid : undefined, label, revision: g.gdtfRid ? String(g.gdtfRid) : undefined }
  if (g.powerW && g.powerW > 0) out.push({ field: 'powerConsumptionW', value: g.powerW, unit: 'W', basis: 'consumption', model: g.name, source: { ...source, label: label + (kind === 'gdtf' ? ' · PowerConsumption' : '') } })
  if (g.weightKg > 0 && !g.weightEstimated) out.push({ field: 'weightKg', value: g.weightKg, unit: 'kg', basis: 'net', model: g.name, source: { ...source, label: label + (kind === 'gdtf' ? ' · Weight' : '') } })
  return out
}

const dedupe = (vs: SpecValue[]) => [...new Map(vs.map((v) => [fieldKey(v) + '|' + v.value, v])).values()]

/** Resolve tier by tier: a tier only fills what the tiers above it left unknown. */
export function resolveTiers(current: ResolvedTarget, tiers: { name: string; values: SpecValue[]; indicative?: boolean }[], supplyV: number, similar: string[], at: string): Resolution {
  const work: ResolvedTarget = { ...current }
  const out: Resolution = { status: 'unavailable', apply: {}, fields: [], proposed: {}, issues: [] }
  let reviewed = false, any = false
  tiers.forEach((tier, i) => {
    if (!tier.values.length) return
    const need = { power: !work.powerW || work.powerW <= 0, weight: !work.weightKg || work.weightKg <= 0 || !!work.weightEstimated }
    // below the first tier only consider fields that are still unknown
    const values = i === 0 ? tier.values : tier.values.filter((v) => v.field === 'weightKg' ? need.weight : need.power || !['maxMainsW', 'powerConsumptionW', 'typicalW', 'va', 'currentA'].includes(v.field))
    if (!values.length) { out.fields.push(...tier.values.map((v) => ({ ...v, review: 'superseded' as const, at }))); return }
    const r = resolveSpecs({ current: work, values, supplyV, similar: i === 0 ? similar : [], at })
    any = true
    if (tier.indicative && Object.keys(r.apply).length) {
      // indicative figures are never applied on their own authority
      for (const [k, v] of Object.entries(r.apply)) (out.proposed as Record<string, number>)[k] = v as number
      out.issues.push('Only an indicative ' + tier.name + ' figure is available for ' + Object.keys(r.apply).map((k) => k === 'powerW' ? 'power' : 'weight').join(' and ') + '. Confirm it from a manufacturer document.')
      out.fields.push(...r.fields.map((f) => ({ ...f, review: f.review === 'applied' ? 'needs-review' as const : f.review })))
      reviewed = true
      return
    }
    Object.assign(out.apply, r.apply)
    Object.assign(out.proposed, r.proposed)
    out.issues.push(...r.issues)
    out.fields.push(...r.fields)
    if (r.status === 'needs-review') reviewed = true
    if (r.apply.powerW !== undefined) work.powerW = r.apply.powerW
    if (r.apply.weightKg !== undefined) { work.weightKg = r.apply.weightKg; work.weightEstimated = false }
    if (r.apply.powerW !== undefined) work.autoPowerSource = current.autoPowerSource
  })
  if (!any && similar.length) { out.issues.push('Variant not confirmed: similar products ' + similar.slice(0, 4).join(', ') + '.'); reviewed = true }
  const missing = (!work.powerW || work.powerW <= 0) || (!work.weightKg || work.weightKg <= 0 || !!work.weightEstimated)
  out.status = reviewed ? 'needs-review' : !any ? 'unavailable' : missing && !Object.keys(out.apply).length ? 'unavailable' : 'resolved'
  return out
}

export async function lookupFixtureSpecs(f: FixtureType, deps: LookupDeps): Promise<LookupOutcome> {
  const at = deps.now?.() ?? new Date().toISOString()
  const notes: string[] = []
  const id = identityOf(f)
  const match = deps.catalogue(id)
  const top: SpecValue[] = match.entry ? [...match.entry.values] : []
  if (match.entry) notes.push('Verified catalogue: ' + match.entry.maker + ' ' + match.entry.model + ' (' + (match.how === 'gdtf-guid' ? 'GDTF GUID' : match.how === 'sku' ? 'SKU' : 'exact name') + ').')
  let offline = false
  const needsMore = (vs: SpecValue[]) => !vs.some((v) => ['maxMainsW', 'powerConsumptionW', 'typicalW', 'va', 'currentA'].includes(v.field)) || !vs.some((v) => v.field === 'weightKg')
  if (deps.online && needsMore(top)) {
    const model = match.entry?.model ?? f.name
    try {
      const res = await deps.online(canonicalMaker(f.manufacturer), model)
      offline = !!res.offline
      for (const doc of res.docs) {
        const { values, note } = await documentValues(doc, model, deps.pdfText)
        if (note) notes.push(note)
        top.push(...values)
        if (values.length) notes.push('Manufacturer document: ' + doc.finalUrl)
      }
      if (!res.ok && res.error && !/No manufacturer adapter/.test(res.error)) notes.push('Manufacturer lookup: ' + res.error + '.')
    } catch (e) { offline = true; notes.push('Manufacturer lookup failed: ' + (e as Error).message) }
  }
  const gdtf: SpecValue[] = []
  const local = deps.localGdtf?.(f)
  if (local) gdtf.push(...gdtfValues(local, 'gdtf', 'Local GDTF'))
  if (!local && deps.shareGdtf && needsMore([...top, ...gdtf])) {
    try { const share = await deps.shareGdtf(f); if (share) gdtf.push(...gdtfValues(share, 'gdtf', 'GDTF Share' + (share.gdtfRid ? ' #' + share.gdtfRid : ''))) } catch { /* Share is optional */ }
  }
  const builtin = deps.builtin?.(f)
  const tiers = [
    { name: 'manufacturer', values: dedupe(top) },
    { name: 'GDTF', values: dedupe(gdtf) },
    { name: 'built-in catalogue', values: builtin ? gdtfValues(builtin, 'builtin', 'Built-in catalogue (indicative)') : [], indicative: true },
  ]
  const current: ResolvedTarget = { powerW: f.powerW, weightKg: f.weightKg, weightEstimated: f.weightEstimated, autoPowerSource: f.autoPowerSource, specPinned: f.specPinned }
  // figures this lookup filled before (from an older catalogue), and the built-in database's indicative figures,
  // are not the show's own values: a source-backed figure may replace them
  const indicative = f.source === 'database' && (f as FixtureType & { approx?: boolean }).approx !== false
  if ((f.specFields && f.autoPowerSource || indicative && !f.autoPowerSource) && !f.specPinned?.includes('powerW')) current.powerW = undefined
  if ((f.specFields && f.autoWeightSource || indicative && !f.autoWeightSource) && !f.specPinned?.includes('weightKg')) { current.weightKg = 0; current.weightEstimated = true }
  const resolution = resolveTiers(current, tiers, deps.supplyV, match.similar, at)
  return { resolution, tiers, notes, offline }
}

/** Write a resolution into a fixture type (inside a store commit). Returns a short summary of what changed. */
export function applyResolution(fixture: FixtureType, r: Resolution, catalogueVersion: number, at: string): string[] {
  const changed: string[] = []
  const label = (field: 'powerW' | 'weightKg') => {
    const used = r.fields.find((x) => x.review === 'applied' && (field === 'weightKg' ? x.field === 'weightKg' : ['maxMainsW', 'powerConsumptionW', 'typicalW', 'va', 'currentA'].includes(x.field)))
    if (!used) return 'source-backed lookup'
    const where = used.source.kind === 'manufacturer' ? 'Manufacturer document' : used.source.kind === 'catalogue' ? 'Verified catalogue' : used.source.kind === 'gdtf' ? (used.source.label ?? 'GDTF') : 'Lookup'
    return where + (used.source.page ? ' p.' + used.source.page : '')
  }
  if (r.apply.powerW !== undefined && !fixture.specPinned?.includes('powerW')) {
    if (fixture.powerW !== r.apply.powerW) changed.push('power ' + (fixture.powerW ?? '—') + ' → ' + r.apply.powerW + ' W')
    fixture.powerW = r.apply.powerW; fixture.autoPowerSource = label('powerW')
  }
  if (r.apply.weightKg !== undefined && !fixture.specPinned?.includes('weightKg')) {
    if (fixture.weightKg !== r.apply.weightKg || fixture.weightEstimated) changed.push('weight ' + (fixture.weightEstimated ? 'estimate' : fixture.weightKg) + ' → ' + r.apply.weightKg + ' kg')
    fixture.weightKg = r.apply.weightKg; fixture.weightEstimated = false; fixture.autoWeightSource = label('weightKg')
  }
  fixture.specFields = Object.fromEntries(r.fields.map((x) => [fieldKey(x) + '|' + x.value, x]))
  fixture.specStatus = { state: r.status, at, catalogue: catalogueVersion, issues: r.issues, proposed: Object.keys(r.proposed).length ? r.proposed : undefined }
  return changed
}
