// The structural equipment catalogue: what a manufacturer published about a truss, corner, coupler, plate or
// shackle, with the source of every fact. Geometry and mass are kept apart from ratings, and each rating is a
// scoped load case. This file has no imports so scripts/ingest-structural.mjs can run the same validation.

export interface CatalogueSource { url: string; page?: number; label?: string; revision?: string; retrieved: string }
export interface CatalogueFact { field: string; value: number | string; unit?: string; source: CatalogueSource }
export type SpanCase = 'udl' | 'centre' | 'third' | 'quarter' | 'fifth'
export interface SpanRow {
  spanM: number
  udlKgM?: number
  /** kg at each point: one at the centre, two at thirds, three at quarters, four at fifths */
  centreKg?: number; thirdKg?: number; quarterKg?: number; fifthKg?: number
  sagMm?: Partial<Record<SpanCase, number>>
  connectionLimited?: SpanCase[]
}
interface CaseBase { id: string; basis?: string; notes?: string[]; /** why this case may only be read, never checked against */ reviewOnly?: string; source: CatalogueSource }
/** A simply supported straight span. Says nothing about uprights, corners, cantilevers or sideways load. */
export interface SimpleSpanCase extends CaseBase {
  type: 'simple-span'
  rows: SpanRow[]
  conditions: { maxUnrestrainedM?: number; ansiFactor?: number; selfWeight?: 'excluded'; /** published conditions the drawing cannot show, each confirmed by a person */ confirm?: string[] }
}
export interface CantileverCase extends CaseBase { type: 'cantilever'; label?: string; rows: { lengthM: number; pointKg: number; udlKgM?: number }[] }
/** Factors on a sling's straight rating, by the angle between its legs. */
export interface SlingModes { choke: number; basket: number; included60: number; included90: number; included120: number; source: CatalogueSource }
export interface WllCase extends CaseBase { type: 'wll'; liftingKg?: number; staticKg?: number; direction: 'straight-pull' | 'in-line'; modes?: SlingModes }
export interface ArealCase extends CaseBase { type: 'areal'; kgPerM2: number; requiredLegs?: number }
/** A maker's headline tower maximum. It depends on the whole structure, so it is always for reading only. */
export interface TowerCase extends CaseBase { type: 'tower'; maxKg: number; reviewOnly: string }
export type LoadCase = SimpleSpanCase | CantileverCase | WllCase | ArealCase | TowerCase

export const PART_KINDS = {
  straight: 'Straight truss', corner: 'Corner', coupler: 'Coupler', clamp: 'Clamp', 'base-plate': 'Base plate', hinge: 'Hinge',
  pin: 'Pin or spigot', shackle: 'Shackle', 'truss-part': 'Truss part', rigging: 'Rigging', staging: 'Staging',
  sling: 'Sling', hoist: 'Chain hoist', tower: 'Ground support tower'
} as const
export type PartKind = keyof typeof PART_KINDS

export interface CatalogueItem {
  id: string
  maker: string
  family?: string
  kind: PartKind
  sku: string
  altSkus?: string[]
  name: string
  /** OpenRig truss profiles this belongs with */
  fits?: string[]
  couplerKind?: 'fixed' | 'swivel' | 'parallel'
  pieces?: { sku: string; lengthM: number; massKg?: number; source: CatalogueSource }[]
  facts: CatalogueFact[]
  loadCases: LoadCase[]
  /** engineering data the sources do not give */
  unknown: string[]
  notes: string[]
}
export interface StructuralCatalogue { format: 'openrig-structural-catalogue'; version: 1; date: string; items: CatalogueItem[] }

export const FIELD_LABELS: Record<string, string> = {
  heightMm: 'Height', widthMm: 'Width', mainTubeMm: 'Main tube', mainTubeWallMm: 'Main tube wall', braceTubeMm: 'Brace tube', braceTubeWallMm: 'Brace tube wall',
  massKgPerM: 'Mass per metre', massKg: 'Mass', alloy: 'Alloy', connector: 'Connector', legMm: 'Leg size', ways: 'Ways', angleDeg: 'Angle', tubeMinMm: 'Smallest tube',
  tubeMaxMm: 'Largest tube', tubeCentresMm: 'Tube centres', clampWidthMm: 'Clamp width', maxTorqueNm: 'Maximum torque', lengthM: 'Length', nominalSize: 'Nominal size',
  publishedDimensions: 'Dimensions (published order)', orientationNote: 'Orientation note', chords: 'Chords', nominalSectionMm: 'Nominal section', plateWidthMm: 'Plate width', plateDepthMm: 'Plate depth',
  uprightCapacity: 'upright capacity', weakAxisCapacity: 'sideways bending capacity', torsionCapacity: 'twisting capacity', lateralLoadCapacity: 'sideways load capacity',
  pieceMass: 'mass of each stock length', jointMomentCapacity: 'joint bending capacity', jointShearCapacity: 'joint shear capacity', jointRotationalStiffness: 'joint stiffness',
  alongTubeCapacity: 'capacity along the tube', stiffness: 'stiffness', installedCapacity: 'installed capacity', rotationalStiffness: 'rotational stiffness', plateThickness: 'plate thickness',
  loadRating: 'load rating', sideLoadRating: 'side-load rating', centresMm: 'Main tube centres', centresHeightMm: 'Main tube centres, height', chainKgPerM: 'Chain weight per metre', chainSize: 'Chain', falls: 'Chain falls',
  liftSpeedMpm: 'Lifting speed', dutyClass: 'Duty class', headroomMm: 'Closed height', thicknessMm: 'Thickness under load', edgeRadiusMm: 'Smallest edge radius', colour: 'Colour', stretch: 'stretch under load',
  slingModes: 'choke and basket factors', maxHeightM: 'Maximum height', liftHeightM: 'Lifting height', mast: 'Mast', ballastKg: 'Ballast', windAreaFrontM2: 'Wind area, front', windAreaSideM2: 'Wind area, side', maxWindMs: 'Maximum wind speed',
  towerCombinedLoads: 'capacity by height, wind and load position'
}
export const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field

const NUMERIC_MAX: Record<string, number> = { mm: 20000, 'kg/m': 200, kg: 5000, m: 30, 'N·m': 2000, '°': 180, 'm/min': 100, 'm/s': 60, 'm²': 100 }
const SPAN_KEYS = ['udlKgM', 'centreKg', 'thirdKg', 'quarterKg', 'fifthKg'] as const
const positive = (v: unknown, max = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : []

/** Every problem that stops a file being used as a catalogue. Empty means valid. */
export function validateCatalogue(data: unknown): string[] {
  if (!object(data) || data.format !== 'openrig-structural-catalogue' || data.version !== 1) return ['This is not an OpenRig structural catalogue (format or version).']
  if (!Array.isArray(data.items)) return ['The catalogue has no items.']
  const errors: string[] = []
  if (!text(data.date) || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) errors.push('The catalogue date is missing.')
  const ids = new Set<string>()
  data.items.forEach((raw: unknown, index) => {
    if (!object(raw) || !text(raw.id)) { errors.push('Item ' + (index + 1) + ': no id'); return }
    const id = raw.id, fail = (why: string) => errors.push(id + ': ' + why)
    if (ids.has(id)) fail('duplicate id')
    ids.add(id)
    if (!text(raw.maker) || !text(raw.sku) || !text(raw.name)) fail('manufacturer, SKU or name missing')
    if (!text(raw.kind) || !Object.hasOwn(PART_KINDS, raw.kind)) fail('unknown kind')
    for (const key of ['facts', 'loadCases', 'unknown', 'notes']) if (!Array.isArray(raw[key])) fail(key + ' must be a list')
    if ([...list(raw.unknown), ...list(raw.notes), ...list(raw.fits), ...list(raw.altSkus)].some((v) => typeof v !== 'string')) fail('unexpected value in a text list')
    const source = (value: unknown, where: string) => {
      if (!object(value) || !text(value.url) || !/^https:\/\/[^\s]+$/.test(value.url)) fail(where + ' has no https source')
      else if (!text(value.retrieved)) fail(where + ' has no retrieval date')
    }
    for (const fact of list(raw.facts)) {
      if (!object(fact) || !text(fact.field)) { fail('fact without a field'); continue }
      source(fact.source, fact.field)
      if (typeof fact.value === 'number' ? !positive(fact.value, NUMERIC_MAX[String(fact.unit)] ?? 1e6) : !text(fact.value)) fail(fact.field + ' out of range')
    }
    for (const piece of list(raw.pieces)) {
      if (!object(piece) || !text(piece.sku) || !positive(piece.lengthM, 12) || piece.massKg !== undefined && !positive(piece.massKg, 1000)) fail('stock length without a SKU or length, or with an impossible mass')
      else source(piece.source, piece.sku)
    }
    for (const c of list(raw.loadCases)) {
      if (!object(c) || !text(c.id)) { fail('load case without an id'); continue }
      source(c.source, 'load case ' + c.id)
      const rows = list(c.rows)
      if (c.type === 'simple-span') {
        if (!object(c.conditions)) fail('span chart without conditions')
        else if (c.conditions.confirm !== undefined && (!Array.isArray(c.conditions.confirm) || !c.conditions.confirm.every(text))) fail('span chart with an unreadable condition')
        if (!rows.length) fail('span chart without rows')
        let last = 0
        const before: Record<string, number> = {}
        for (const row of rows) {
          if (!object(row) || !positive(row.spanM, 60)) { fail('span chart row without a span'); continue }
          if (row.spanM <= last) fail('span chart rows out of order at ' + row.spanM + ' m')
          last = row.spanM
          if (!SPAN_KEYS.some((key) => row[key] !== undefined)) fail('span chart row ' + row.spanM + ' m has no loads')
          for (const key of SPAN_KEYS) {
            const v = row[key]
            if (v === undefined) continue
            if (!positive(v, 50000)) { fail(key + ' out of range at ' + row.spanM + ' m'); continue }
            if (before[key] !== undefined && v > before[key]) fail(key + ' rises with span at ' + row.spanM + ' m')
            before[key] = v
          }
        }
      } else if (c.type === 'cantilever') {
        if (!rows.length || rows.some((row) => !object(row) || !positive(row.lengthM, 20) || !positive(row.pointKg, 50000) || row.udlKgM !== undefined && !positive(row.udlKgM, 50000))) fail('cantilever row out of range')
      } else if (c.type === 'wll') {
        if (!positive(c.liftingKg, 200000) && !positive(c.staticKg, 200000)) fail('working load limit missing')
        if (positive(c.liftingKg) && positive(c.staticKg) && c.liftingKg > c.staticKg) fail('lifting limit above the static limit')
        if (c.direction !== 'straight-pull' && c.direction !== 'in-line') fail('working load limit without a direction')
        if (c.modes !== undefined) {
          const m = c.modes
          if (!object(m) || !['choke', 'basket', 'included60', 'included90', 'included120'].every((key) => positive(m[key], 2))) fail('sling factor out of range')
          else source(m.source, 'sling factors')
        }
      } else if (c.type === 'tower') {
        if (!positive(c.maxKg, 50000)) fail('tower maximum out of range')
        if (!text(c.reviewOnly)) fail('a tower maximum must be for reading only')
      } else if (c.type === 'areal') { if (!positive(c.kgPerM2, 5000)) fail('area load out of range') }
      else fail('unknown load case type')
    }
  })
  return errors
}

export const skuKey = (maker: string, sku: string) => (maker + '|' + sku).toLowerCase().replace(/[^a-z0-9|]/g, '')

/** The same manufacturer SKU on more than one record: usually one product listed twice. */
export function duplicateSkus(items: CatalogueItem[]): { sku: string; ids: string[] }[] {
  const by = new Map<string, { sku: string; ids: Set<string> }>()
  for (const item of items) for (const sku of [item.sku, ...(item.altSkus ?? [])]) {
    const key = skuKey(item.maker, sku), entry = by.get(key) ?? { sku: item.maker + ' ' + sku, ids: new Set<string>() }
    entry.ids.add(item.id); by.set(key, entry)
  }
  return [...by.values()].filter((e) => e.ids.size > 1).map((e) => ({ sku: e.sku, ids: [...e.ids] }))
}

/** Fields where the manufacturer's own documents disagree. */
export function factConflicts(item: CatalogueItem): { field: string; facts: CatalogueFact[] }[] {
  const by = new Map<string, CatalogueFact[]>()
  for (const fact of item.facts) by.set(fact.field, [...(by.get(fact.field) ?? []), fact])
  return [...by].filter(([, facts]) => new Set(facts.map((f) => String(f.value))).size > 1).map(([field, facts]) => ({ field, facts }))
}

export const factValue = (item: CatalogueItem, field: string) => {
  const values = item.facts.filter((f) => f.field === field)
  return values.length && values.every((f) => f.value === values[0].value) ? values[0].value : undefined
}

/** Parts that share a section or tube size with this one but come from another range: easy to mix up, not interchangeable. */
export function lookalikes(item: CatalogueItem, items: CatalogueItem[]): CatalogueItem[] {
  const keys = item.kind === 'straight' ? ['heightMm', 'widthMm', 'mainTubeMm'] : item.kind === 'coupler' ? ['tubeMinMm', 'tubeMaxMm', 'tubeCentresMm'] : []
  if (!keys.length || keys.some((key) => factValue(item, key) === undefined)) return []
  return items.filter((other) => other.id !== item.id && other.kind === item.kind && (other.maker !== item.maker || other.family !== item.family) &&
    keys.every((key) => factValue(other, key) === factValue(item, key)))
}

export interface CatalogueChange { id: string; name: string; change: 'added' | 'removed' | 'changed'; details: string[] }
/** What differs between two catalogue revisions, per field and per rating. Retrieval dates alone are not a change. */
export function diffCatalogues(before: CatalogueItem[], after: CatalogueItem[]): CatalogueChange[] {
  const old = new Map(before.map((i) => [i.id, i])), next = new Map(after.map((i) => [i.id, i]))
  const name = (i: CatalogueItem) => i.maker + ' ' + i.sku
  const out: CatalogueChange[] = []
  const values = (i: CatalogueItem, field: string) => i.facts.filter((f) => f.field === field).map((f) => f.value + (f.unit ? ' ' + f.unit : '')).join(' / ') || 'unknown'
  const undated = (v: unknown) => JSON.stringify(v, (key, value) => key === 'retrieved' ? undefined : value)
  for (const item of after) {
    const was = old.get(item.id)
    if (!was) { out.push({ id: item.id, name: name(item), change: 'added', details: [] }); continue }
    const details: string[] = []
    for (const field of new Set([...was.facts, ...item.facts].map((f) => f.field)))
      if (values(was, field) !== values(item, field)) details.push(fieldLabel(field) + ': ' + values(was, field) + ' → ' + values(item, field))
    const cases = new Map(was.loadCases.map((c) => [c.id, c]))
    for (const c of item.loadCases) {
      const prev = cases.get(c.id)
      cases.delete(c.id)
      if (!prev) details.push('Rating added: ' + c.id)
      else if (undated(prev) !== undated(c)) details.push('Rating changed: ' + c.id)
    }
    for (const id of cases.keys()) details.push('Rating removed: ' + id)
    if (!details.length && undated(was) !== undated(item)) details.push('Identity, source, stock lengths or notes changed')
    if (details.length) out.push({ id: item.id, name: name(item), change: 'changed', details })
  }
  for (const item of before) if (!next.has(item.id)) out.push({ id: item.id, name: name(item), change: 'removed', details: [] })
  return out
}
