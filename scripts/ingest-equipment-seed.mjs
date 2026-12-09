#!/usr/bin/env node
// Build the verified fixture specification catalogue from an OpenRig equipment seed snapshot.
//   node scripts/ingest-equipment-seed.mjs <OpenRig-Equipment-Seed.json> [out.json]
// Only manufacturer-documented fixture and effects records with a source become values. Seed and listing-only
// records contribute identity (manufacturer, model, SKU, GDTF GUID) but never figures. Nulls stay unknown.
import { readFileSync, writeFileSync } from 'node:fs'

const [, , input, output = 'src/renderer/src/library/db/verifiedSpecs.json'] = process.argv
if (!input) { console.error('usage: ingest-equipment-seed.mjs <seed.json> [out.json]'); process.exit(2) }
const seed = JSON.parse(readFileSync(input, 'utf8'))
const errors = []
const fail = (id, why) => errors.push(`${id}: ${why}`)

if (seed.format !== 'openrig-equipment-seed' || seed.schemaVersion !== 1) { console.error('Not an OpenRig equipment seed (format/schemaVersion).'); process.exit(1) }
const STATUSES = new Set(['openrig_seed', 'manufacturer_documented', 'manufacturer_listed'])
const FIXTURE_CATS = new Set(['fixture', 'fixture_enrichment', 'fixture_catalogue', 'effects_catalogue'])
const httpsUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u)
const positive = (v, max) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max
const range = (r) => Array.isArray(r) && r.length === 2 && r.every((v) => positive(v, 480)) && r[0] <= r[1]

const ids = new Set()
const entries = new Map()
const key = (maker, model) => `${maker}\u0000${model}`
let documented = 0, skipped = 0

for (const r of seed.records) {
  if (!r || typeof r.id !== 'string') { fail('?', 'record without id'); continue }
  if (ids.has(r.id)) { fail(r.id, 'duplicate id'); continue }
  ids.add(r.id)
  if (!STATUSES.has(r.status)) { fail(r.id, 'unknown status ' + r.status); continue }
  if (!r.data || typeof r.data !== 'object') { fail(r.id, 'no data'); continue }
  if (!FIXTURE_CATS.has(r.category)) continue
  const d = r.data
  const maker = d.manufacturer, model = d.model ?? d.name
  if (typeof maker !== 'string' || typeof model !== 'string' || !maker.trim() || !model.trim()) { fail(r.id, 'missing manufacturer or model'); continue }
  const k = key(maker.trim(), model.trim())
  const e = entries.get(k) ?? { maker: maker.trim(), model: model.trim(), ids: [], skus: [], gdtf: [], values: [] }
  entries.set(k, e)
  e.ids.push(r.id)
  for (const s of d.catalogueSkus ?? []) if (typeof s === 'string' && s.trim() && !e.skus.includes(s.trim())) e.skus.push(s.trim())
  const guid = r.gdtf?.guid ?? d.gdtfGuid
  if (typeof guid === 'string' && /^[0-9A-F-]{36}$/i.test(guid)) {
    if (!e.gdtf.some((g) => g.guid === guid.toUpperCase())) e.gdtf.push({ guid: guid.toUpperCase(), revisionId: r.gdtf?.revisionId ?? d.gdtfRid ?? null })
  }
  if (typeof d.lifecycle === 'string') e.lifecycle = d.lifecycle
  if (r.status !== 'manufacturer_documented') { skipped++; continue }
  if (!httpsUrl(r.source) && !r.fieldSources) { fail(r.id, 'documented record without a source'); continue }
  documented++
  const src = (field) => {
    const f = r.fieldSources?.[field]
    const url = f?.source ?? r.source
    if (!httpsUrl(url)) { fail(r.id, `field ${field} has no https source`); return null }
    return { kind: 'catalogue', url, label: f?.publishedLabel ?? undefined, section: f?.section ?? undefined, page: f?.page ?? pageOf(url),
      retrieved: seed.date, scope: r.scope ?? undefined, record: r.id }
  }
  const add = (field, value, unit, basis, extra = {}, fromField = field) => {
    const max = unit === 'kg' ? 2000 : unit === 'A' ? 100 : unit === '' ? 1 : 20000
    if (value === null || value === undefined) return
    if (!positive(value, max)) { fail(r.id, `${field} out of range: ${value}`); return }
    const source = src(fromField)
    if (source) e.values.push({ field, value, unit, basis, ...extra, model: e.model, source })
  }
  const vr = range(d.voltageRangeV) ? d.voltageRangeV : undefined
  add('weightKg', d.weightKg, 'kg', 'net')
  add('maxMainsW', d.maxMainsW, 'W', 'maximum', vr ? { voltageRangeV: vr } : {})
  add('powerConsumptionW', d.powerConsumptionW, 'W', 'consumption', vr ? { voltageRangeV: vr } : {})
  add('lampW', d.lampW, 'W', 'lamp')
  add('powerFactor', d.powerFactor, '', undefined)
  for (const el of Array.isArray(d.electrical) ? d.electrical : []) {
    const where = typeof el.volts === 'number' ? { volts: el.volts } : range(el.voltageRangeV) ? { voltageRangeV: el.voltageRangeV } : null
    if (!where) { fail(r.id, 'electrical row without supply voltage'); continue }
    if (typeof el.hz === 'number') where.hz = el.hz
    const basis = el.basis === 'typical' ? 'typical' : el.basis === 'consumption' ? 'consumption' : 'maximum'
    const field = basis === 'typical' ? 'typicalW' : basis === 'consumption' ? 'powerConsumptionW' : 'maxMainsW'
    if (el.watts != null) add(field, el.watts, 'W', basis, where, 'electrical')
    if (el.amps != null && where.volts) add('currentA', el.amps, 'A', basis, where, 'electrical')
    if (el.va != null) add('va', el.va, 'VA', basis, where, 'electrical')
  }
}

function pageOf(url) { const m = /#page=(\d+)/.exec(url ?? ''); return m ? Number(m[1]) : undefined }

if (errors.length) {
  console.error(errors.length + ' validation problems:\n' + errors.slice(0, 40).join('\n'))
  if (errors.length > 40) console.error('…')
}
const list = [...entries.values()].filter((e) => e.values.length || e.gdtf.length || e.skus.length)
  .sort((a, b) => (a.maker + a.model).localeCompare(b.maker + b.model))
const out = { format: 'openrig-verified-fixture-specs', version: 1, seedDate: seed.date, seedBaseCommit: seed.baseCommit,
  note: 'Generated by scripts/ingest-equipment-seed.mjs. Values are manufacturer-documented within their scope; review before safety-critical use.',
  entries: list }
writeFileSync(output, JSON.stringify(out))
console.log(`${list.length} products (${list.filter((e) => e.values.length).length} with documented values, ${documented} documented records, ${skipped} identity-only) -> ${output}`)
process.exit(errors.length ? 1 : 0)
