// Source-backed fixture specifications: identity, per-field provenance, reading published spec text, and
// deciding which values can be applied automatically and which need a person to review them.
// Unknown stays unknown: nothing here estimates a figure.

export type SpecField = 'maxMainsW' | 'typicalW' | 'powerConsumptionW' | 'va' | 'currentA' | 'powerFactor' | 'lampW' | 'weightKg'
/** What a figure measures. Lamp or LED output is never a mains input figure; peak is kept apart from continuous. */
export type SpecBasis = 'maximum' | 'typical' | 'consumption' | 'peak' | 'continuous' | 'lamp' | 'net'
export type SourceKind = 'catalogue' | 'manufacturer' | 'gdtf' | 'builtin' | 'manual'

export interface SpecSource {
  kind: SourceKind
  url?: string
  /** the label as printed, e.g. "Power consumption" */
  label?: string
  section?: string
  page?: number
  revision?: string
  /** ISO date the document was read */
  retrieved?: string
  scope?: string
}

export interface SpecValue {
  field: SpecField
  value: number
  unit: 'W' | 'VA' | 'A' | 'kg' | ''
  basis?: SpecBasis
  /** a single supply voltage the figure applies to */
  volts?: number
  /** a supply range the figure applies to */
  voltageRangeV?: [number, number]
  hz?: number
  source: SpecSource
  /** the exact product the document describes */
  model: string
  variant?: string
}

export type ReviewState = 'applied' | 'needs-review' | 'pinned' | 'superseded'
export interface FieldRecord extends SpecValue { review: ReviewState; at: string }

export interface FixtureIdentity { manufacturer: string; model: string; shortName?: string; skus?: string[]; gdtfGuid?: string }

// ---- identity -----------------------------------------------------------------------------------------

const MAKER_ALIASES: Record<string, string> = {
  robelighting: 'robe', robe: 'robe', robin: 'robe',
  martin: 'martin', martinprofessional: 'martin', martinbyharman: 'martin', harmanmartin: 'martin',
  etc: 'etc', electronictheatrecontrols: 'etc', highendsystems: 'etc',
  chauvet: 'chauvetprofessional', chauvetprofessional: 'chauvetprofessional', chauvetpro: 'chauvetprofessional',
  glp: 'glp', germanlightproducts: 'glp',
  ayrton: 'ayrton',
  elation: 'elation', elationprofessional: 'elation', adj: 'adj', americandj: 'adj',
}
export const normalName = (s?: string) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')
export const canonicalMaker = (maker?: string) => { const n = normalName(maker); return MAKER_ALIASES[n] ?? n }
/** One key per exact product: canonical manufacturer plus normalised model name (variant suffixes included). */
export const productKey = (maker: string, model: string) => canonicalMaker(maker) + '/' + normalName(model)
export const normalSku = (s?: string) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// ---- reading published spec text ---------------------------------------------------------------------

/** Plain text lines from an HTML page, including spec strings some sites keep in embedded JSON. */
export function htmlToText(html: string): string {
  const embedded: string[] = []
  for (const m of html.matchAll(/"(?:text|value|content)"\s*:\s*"((?:[^"\\]|\\.){2,400})"/g)) {
    try { embedded.push(JSON.parse('"' + m[1] + '"')) } catch { /* not a JSON string */ }
  }
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|\/p|\/li|\/tr|\/h\d|\/div|\/dt|\/dd|\/td|\/th)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', times: '×' }
  const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : entities[e.toLowerCase()] ?? all)
  return [decode(body), ...embedded].join('\n').split(/[\r\n]+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

const num = (s: string) => Number(s.replace(',', '.'))
const VOLTS = /(\d{2,3})\s*(?:-|–|to)\s*(\d{2,3})\s*V/i
const AT_VOLTS = /@\s*(\d{2,3})\s*V(?:\s*\/\s*(\d{2,3})\s*V)?/i

export interface ParseContext { model: string; source: Omit<SpecSource, 'label' | 'section' | 'page'>; page?: number }

/**
 * Read labelled figures from a spec sheet, product page or manual text. Only figures printed next to a
 * recognised label are taken; anything else (safety wire ratings, case weights, accessory power) is ignored.
 */
export function parseSpecText(text: string, ctx: ParseContext, pageOf?: (line: number) => number | undefined): SpecValue[] {
  const lines = text.split('\n')
  const out: SpecValue[] = []
  let heading = ''
  const push = (v: Omit<SpecValue, 'source' | 'model'>, label: string, i: number) =>
    out.push({ ...v, model: ctx.model, source: { ...ctx.source, label, section: heading || undefined, page: pageOf?.(i) ?? ctx.page } })
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lower = line.toLowerCase()
    // a heading on its own line sets the context for "Maximum: 400 W" style rows below it
    if (/^(power consumption|power|electrical|weight|weights|physical)\s*:?$/i.test(line)) { heading = line.replace(/:$/, ''); continue }
    const range = line.match(VOLTS)
    const voltageRangeV = range ? [num(range[1]), num(range[2])] as [number, number] : undefined
    if (/input voltage|voltage range|supply voltage|power supply.*\d+\s*-\s*\d+\s*v/i.test(lower) && voltageRangeV) continue
    const watts = [...line.matchAll(/(\d{1,5}(?:[.,]\d+)?)\s*W\b(?!h)/g)]
    const inPower = /power|consumption|electrical/i.test(heading) || /power consumption|power draw|max(?:imum)? power|typical power|consumption/i.test(lower)
    if (/^lamp\b|lamp:|lamp type|light source power|led power|lamp power/i.test(lower) && watts.length) {
      push({ field: 'lampW', value: num(watts[0][1]), unit: 'W', basis: 'lamp' }, line.split(':')[0], i); continue
    }
    if (inPower && watts.length && !/lamp|led engine|output|per (?:pixel|cell|emitter)|battery|stand-?by|standby|link|through|throughput|thru|max\.?\s*link/i.test(lower)) {
      const basis: SpecBasis = /typical|typ\.|average/.test(lower) ? 'typical' : /peak/.test(lower) ? 'peak' : /continuous/.test(lower) ? 'continuous'
        : /max/.test(lower) ? 'maximum' : 'consumption'
      const field: SpecField = basis === 'typical' ? 'typicalW' : basis === 'maximum' || basis === 'peak' || basis === 'continuous' ? 'maxMainsW' : 'powerConsumptionW'
      // "Power consumption: 670 W" or "560 W @ 230 V"
      const at = line.match(AT_VOLTS)
      for (const w of watts.slice(0, 1)) push({ field, value: num(w[1]), unit: 'W', basis, voltageRangeV, volts: at ? num(at[1]) : undefined }, line.split(':')[0], i)
      continue
    }
    if (/apparent power|\bva\b/i.test(lower) && /(\d{2,5})\s*VA\b/.test(line)) {
      push({ field: 'va', value: num(line.match(/(\d{2,5}(?:[.,]\d+)?)\s*VA\b/)![1]), unit: 'VA', basis: /max/.test(lower) ? 'maximum' : 'consumption' }, line.split(':')[0], i)
      continue
    }
    if (/current/.test(lower) && /\d\s*A\b/.test(line) && !/inrush|link|thru|through/.test(lower)) {
      // "Max current draw: 3.8 A @ 100 V / 120 V , 1.8 A @ 208 V / 230 V"
      const basis: SpecBasis = /typical/.test(lower) ? 'typical' : 'maximum'
      for (const part of line.split(/,(?=\s*\d)/)) {
        const a = part.match(/(\d{1,2}(?:[.,]\d+)?)\s*A\b/)
        if (!a) continue
        const volts = [...part.matchAll(/(\d{2,3})\s*V/g)].map((m) => num(m[1]))
        if (!volts.length) push({ field: 'currentA', value: num(a[1]), unit: 'A', basis }, line.split(':')[0], i)
        for (const v of volts) push({ field: 'currentA', value: num(a[1]), unit: 'A', basis, volts: v }, line.split(':')[0], i)
      }
      continue
    }
    if (/power factor/.test(lower)) {
      const pf = line.match(/(0[.,]\d{1,3})/)
      if (pf) push({ field: 'powerFactor', value: num(pf[1]), unit: '', volts: line.match(AT_VOLTS) ? num(line.match(AT_VOLTS)![1]) : undefined }, 'Power factor', i)
      continue
    }
    const isWeightLine = /^(net |fixture |product |total )?weight\b|^weight\s*\(|weight:/i.test(line) || (/^weights?$/i.test(heading) && /^(product|fixture|net|head)\b/i.test(line))
    if (isWeightLine && !/packag|shipping|gross|case|flight|with (?:case|packag)|carton|ratio|per\s+m|capacity|load|safety|max(?:imum)? (?:load|weight)/i.test(lower)) {
      const kg = line.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*kg\b/i)
      if (kg) push({ field: 'weightKg', value: num(kg[1]), unit: 'kg', basis: 'net' }, line.split(':')[0] || 'Weight', i)
      else {
        const lb = line.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:lbs?|pounds)\b/i)
        if (lb) push({ field: 'weightKg', value: Math.round(num(lb[1]) * 0.45359237 * 100) / 100, unit: 'kg', basis: 'net' }, (line.split(':')[0] || 'Weight') + ' (converted from lb)', i)
      }
    }
  }
  return out
}

/** Does this text describe the product? Every word of the model name must appear, as a whole token run. */
export function mentionsModel(text: string, model: string) {
  const want = normalName(model)
  if (want.length < 3) return false
  return normalName(text).includes(want)
}

// ---- deciding what to apply --------------------------------------------------------------------------

export interface ResolvedTarget {
  powerW?: number
  weightKg?: number
  weightEstimated?: boolean
  autoPowerSource?: string
  autoWeightSource?: string
  specFields?: Record<string, FieldRecord>
  specPinned?: string[]
}

export interface Resolution {
  status: 'resolved' | 'needs-review' | 'unavailable'
  /** values to write into the project; only fields that were missing and are unambiguous */
  apply: { powerW?: number; weightKg?: number }
  /** every source-backed figure seen, with its review state */
  fields: FieldRecord[]
  /** proposed values held back for a person to accept */
  proposed: { powerW?: number; weightKg?: number }
  issues: string[]
}

export const inRange = (v: SpecValue, volts: number) =>
  v.volts !== undefined ? Math.abs(v.volts - volts) <= 5 : v.voltageRangeV ? volts >= v.voltageRangeV[0] - 5 && volts <= v.voltageRangeV[1] + 5 : true
const agree = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b))
const describe = (v: SpecValue) => v.value + (v.unit ? ' ' + v.unit : '') + (v.volts ? ' at ' + v.volts + ' V' : v.voltageRangeV ? ' (' + v.voltageRangeV[0] + '–' + v.voltageRangeV[1] + ' V)' : '') +
  ' from ' + sourceName(v.source)
export const sourceName = (s: SpecSource) => s.kind === 'catalogue' ? 'verified catalogue' : s.kind === 'manufacturer' ? 'manufacturer document' : s.kind === 'gdtf' ? 'GDTF' : s.kind === 'builtin' ? 'built-in catalogue (indicative)' : 'manual entry'
const distinctValues = (vs: SpecValue[], tol: number) => vs.reduce<SpecValue[]>((acc, v) => acc.some((a) => agree(a.value, v.value, tol)) ? acc : [...acc, v], [])

/**
 * The applicable mains figure for a supply: maximum input first, then stated consumption, then typical,
 * then apparent power, then current at that voltage. Returns the value used and how it was reached.
 */
export function mainsWattsFor(values: SpecValue[], volts: number): { watts: number; basis: string; from: SpecValue[] } | { conflict: SpecValue[] } | undefined {
  const pick = (field: SpecField) => values.filter((v) => v.field === field && inRange(v, volts))
  for (const field of ['maxMainsW', 'powerConsumptionW', 'typicalW'] as SpecField[]) {
    const vs = pick(field)
    if (!vs.length) continue
    // a figure for this exact voltage beats a range
    const exact = vs.filter((v) => v.volts !== undefined)
    const use = exact.length ? exact : vs
    const distinct = distinctValues(use, 0.03)
    if (distinct.length > 1) return { conflict: distinct }
    return { watts: Math.round(use[0].value), basis: field === 'maxMainsW' ? 'maximum mains input' : field === 'typicalW' ? 'typical input' : 'stated consumption', from: use }
  }
  const va = pick('va')
  if (va.length) {
    const distinct = distinctValues(va, 0.03)
    return distinct.length > 1 ? { conflict: distinct } : { watts: Math.round(va[0].value), basis: 'apparent power (VA, used as W)', from: va }
  }
  const amps = values.filter((v) => v.field === 'currentA' && v.basis !== 'typical' && v.volts !== undefined && Math.abs(v.volts - volts) <= 5)
  if (amps.length) {
    const distinct = distinctValues(amps, 0.03)
    return distinct.length > 1 ? { conflict: distinct } : { watts: Math.round(amps[0].value * volts), basis: 'rated current × supply voltage (VA)', from: amps }
  }
}

export interface ResolveInput {
  /** the project's figures now */
  current: ResolvedTarget
  /** source-backed values from exact identity matches, best source first */
  values: SpecValue[]
  supplyV: number
  /** similar but not exact products found (variant ambiguity) */
  similar?: string[]
  at?: string
}

const isMissingPower = (t: ResolvedTarget) => !t.powerW || t.powerW <= 0
const isMissingWeight = (t: ResolvedTarget) => !t.weightKg || t.weightKg <= 0 || !!t.weightEstimated

/** Decide which figures to apply automatically and which to hold for review. */
export function resolveSpecs({ current, values, supplyV, similar = [], at = new Date().toISOString() }: ResolveInput): Resolution {
  const issues: string[] = []
  const apply: Resolution['apply'] = {}
  const proposed: Resolution['proposed'] = {}
  const records: FieldRecord[] = values.map((v) => ({ ...v, review: 'superseded', at }))
  const mark = (used: SpecValue[], review: ReviewState) => { for (const r of records) if (used.some((u) => u.field === r.field && u.value === r.value && u.source.url === r.source.url && u.source.kind === r.source.kind)) r.review = review }
  const pinned = new Set(current.specPinned ?? [])
  if (!values.length && similar.length) issues.push('Variant not confirmed: similar products ' + similar.slice(0, 4).join(', ') + '. Choose the exact model in Equipment Spec Review.')

  // power, for the project's supply
  const power = mainsWattsFor(values, supplyV)
  if (power && 'conflict' in power) {
    issues.push('Power figures disagree for ' + supplyV + ' V: ' + power.conflict.map(describe).join('; ') + '.')
    mark(power.conflict, 'needs-review')
  } else if (power) {
    const label = sourceName(power.from[0].source) + ' · ' + power.basis
    if (pinned.has('powerW')) mark(power.from, current.powerW === power.watts ? 'applied' : 'needs-review')
    else if (isMissingPower(current)) { apply.powerW = power.watts; mark(power.from, 'applied'); current.autoPowerSource = label }
    else if (current.powerW !== power.watts && !agree(current.powerW!, power.watts, 0.02)) {
      proposed.powerW = power.watts; mark(power.from, 'needs-review')
      issues.push('Project power ' + current.powerW + ' W differs from ' + power.watts + ' W (' + label + '). Kept the project value.')
    } else mark(power.from, 'applied')
  } else if (values.some((v) => ['maxMainsW', 'powerConsumptionW', 'typicalW', 'va', 'currentA'].includes(v.field))) {
    issues.push('Power is published only for other supplies, not ' + supplyV + ' V.')
    mark(values.filter((v) => ['maxMainsW', 'powerConsumptionW', 'typicalW', 'va', 'currentA'].includes(v.field)), 'needs-review')
  }

  // weight: the fixture's own net weight
  const weights = values.filter((v) => v.field === 'weightKg')
  const distinct = distinctValues(weights, 0.02)
  if (distinct.length > 1) {
    issues.push('Weights disagree: ' + distinct.map(describe).join('; ') + '.')
    mark(weights, 'needs-review')
  } else if (distinct.length === 1) {
    const kg = distinct[0].value
    if (pinned.has('weightKg')) mark(weights, current.weightKg === kg ? 'applied' : 'needs-review')
    else if (isMissingWeight(current)) { apply.weightKg = kg; mark(weights, 'applied') }
    else if (!agree(current.weightKg!, kg, 0.02)) {
      proposed.weightKg = kg; mark(weights, 'needs-review')
      issues.push('Project weight ' + current.weightKg + ' kg differs from ' + kg + ' kg (' + sourceName(distinct[0].source) + '). Kept the project value.')
    } else mark(weights, 'applied')
  }
  // figures that are recorded but never applied as mains power
  mark(values.filter((v) => v.field === 'lampW' || v.field === 'powerFactor'), 'applied')

  const stillMissing = (isMissingPower(current) && apply.powerW === undefined) || (isMissingWeight(current) && apply.weightKg === undefined)
  const status: Resolution['status'] = issues.length ? 'needs-review' : !values.length || stillMissing && !Object.keys(apply).length ? 'unavailable' : 'resolved'
  return { status, apply, fields: records, proposed, issues }
}

/** Watts for a fixture on a given supply, from its pinned source-backed ratings, falling back to the stored figure. */
export function fixtureWatts(f: { powerW?: number; specFields?: Record<string, FieldRecord>; specPinned?: string[]; autoPowerSource?: string }, volts: number) {
  if (f.specPinned?.includes('powerW') || !f.autoPowerSource || !f.specFields) return f.powerW
  const values = Object.values(f.specFields).filter((r) => r.review !== 'needs-review')
  const r = mainsWattsFor(values, volts)
  return r && !('conflict' in r) ? r.watts : f.powerW
}

export const fieldKey = (v: SpecValue) => [v.field, v.basis ?? '', v.volts ?? '', v.voltageRangeV?.join('-') ?? '', v.source.kind, v.source.url ?? ''].join('|')
