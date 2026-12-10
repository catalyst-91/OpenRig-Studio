#!/usr/bin/env node
// Build the structural catalogue from transcribed manufacturer records and an equipment seed snapshot.
//   node scripts/ingest-structural.mjs <OpenRig-Equipment-Seed.json> [out.json] [records.json]
// Only manufacturer-documented records give figures. Listings give identity. openrig_seed records are ignored.
// Prints what changed against the existing output, and refuses to write anything that fails validation.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// the app's own validation and diff code, types stripped by Node (22.13 or newer)
const code = stripTypeScriptTypes(readFileSync(new URL('../src/renderer/src/engine/structuralCatalogue.ts', import.meta.url), 'utf8'))
const { diffCatalogues, duplicateSkus, factConflicts, skuKey, validateCatalogue } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))

const [, , seedPath, out = 'src/renderer/src/library/db/structuralCatalogue.json', recordsPath = 'scripts/data/structural-records.json'] = process.argv
if (!seedPath) { console.error('usage: ingest-structural.mjs <seed.json> [out.json] [records.json]'); process.exit(2) }
const seed = JSON.parse(readFileSync(seedPath, 'utf8')), records = JSON.parse(readFileSync(recordsPath, 'utf8'))
if (seed.format !== 'openrig-equipment-seed' || seed.schemaVersion !== 1 || records.format !== 'openrig-structural-records') { console.error('Unexpected input format.'); process.exit(1) }

const problems = []
const items = [...records.records]
const known = new Map(items.map((i) => [skuKey(i.maker, i.sku), i]))
const CATS = new Set(['coupler', 'shackle', 'base_plate', 'truss', 'truss_load_chart', 'truss_catalogue', 'rigging_catalogue', 'staging', 'staging_catalogue'])
const pageOf = (url) => { const m = /#page=(\d+)/.exec(url ?? ''); return m ? Number(m[1]) : undefined }
const kindOf = (r) => {
  if (r.category === 'coupler') return 'clamp'
  if (r.category === 'shackle') return 'shackle'
  if (r.category === 'base_plate') return 'base-plate'
  if (r.category === 'truss') return 'straight'
  if (r.category.startsWith('staging')) return 'staging'
  const handle = r.id.split(':').pop()
  return /hinge/.test(handle) ? 'hinge' : /base-?plate/.test(handle) ? 'base-plate' : /corner/.test(handle) ? 'corner' : /pin(bk)?$|spigot$/.test(handle) ? 'pin' :
    /clamp/.test(handle) ? 'clamp' : r.category === 'rigging_catalogue' ? 'rigging' : 'truss-part'
}

for (const r of seed.records) {
  if (!CATS.has(r.category) || r.status === 'openrig_seed') continue
  const d = r.data, documented = r.status === 'manufacturer_documented'
  if (r.category === 'truss_load_chart') {
    // the transcription is the record; the seed's sampled rows must agree with it
    const mine = items.find((i) => i.family === d.family && i.kind === 'straight')?.loadCases.find((c) => c.type === 'simple-span')
    for (const row of d.rows) {
      const m = mine?.rows.find((x) => x.spanM === row.spanM)
      if (!m || m.udlKgM !== row.udlKgPerM || m.centreKg !== row.centrePointKg) problems.push(`${r.id}: ${row.spanM} m differs from the transcribed chart`)
    }
    continue
  }
  const maker = d.manufacturer ?? { eurotruss: 'Eurotruss', doughty: 'Doughty', crosby: 'Crosby' }[r.id.split(':')[0]]
  const sku = d.sku ?? d.model ?? d.family
  if (!maker || !sku) { problems.push(r.id + ': no manufacturer or SKU'); continue }
  if (known.has(skuKey(maker, sku))) continue // a full transcription supersedes the seed summary
  const facts = [], loadCases = []
  const src = (field) => { const f = r.fieldSources?.[field], url = f?.source ?? r.source; return { url, page: pageOf(url), label: f?.publishedLabel, retrieved: seed.date } }
  const add = (field, value, unit, from) => { if (value != null) facts.push({ field, value, unit, source: src(from) }) }
  const tube = (field, t, from) => { if (t) { add(field + 'Mm', t.diameter, 'mm', from); add(field + 'WallMm', t.wall, 'mm', from) } }
  const unknown = []
  if (documented) {
    add('massKg', d.weightKg, 'kg', 'weightKg'); add('massKgPerM', d.approxMassKgPerM, 'kg/m', 'approxMassKgPerM'); add('lengthM', d.lengthM, 'm', 'lengthM')
    tube('mainTube', d.mainTubeMm, 'mainTubeMm'); tube('braceTube', d.braceTubeMm ?? d.diagonalBraceTubeMm, d.braceTubeMm ? 'braceTubeMm' : 'diagonalBraceTubeMm')
    add('alloy', d.alloy ?? d.material, undefined, d.alloy ? 'alloy' : 'material'); add('connector', d.connector, undefined, 'connector'); add('chords', d.chords, undefined, 'chords')
    add('nominalSectionMm', d.publishedNominalSectionMm, 'mm', 'publishedNominalSectionMm'); add('orientationNote', d.publishedOrientationNote, undefined, 'publishedOrientationNote')
    if (r.category === 'truss' && d.dimensionsMm) { add('heightMm', d.dimensionsMm[0], 'mm', 'dimensionsMm'); add('widthMm', d.dimensionsMm[1], 'mm', 'dimensionsMm') }
    else if (r.category === 'base_plate') { add('plateWidthMm', d.dimensionsMm[0], 'mm', 'dimensionsMm'); add('plateDepthMm', d.dimensionsMm[1], 'mm', 'dimensionsMm') }
    else { const dims = d.publishedDimensionsMm ?? d.dimensionsMm ?? d.publishedDiameterByLengthMm; if (dims) add('publishedDimensions', dims.join(' × ') + ' mm', undefined, 'publishedDimensionsMm') }
    if (d.tubeDiameterMm) { add('tubeMinMm', d.tubeDiameterMm[0], 'mm', 'tubeDiameterMm'); add('tubeMaxMm', d.tubeDiameterMm[1], 'mm', 'tubeDiameterMm') }
    if (d.nominalSizeIn) add('nominalSize', d.nominalSizeIn + ' in', undefined, 'nominalSizeIn')
    const base = { notes: r.scope ? [r.scope] : [], source: src('rating') }
    if (d.publishedLiftingWllKg || d.publishedStaticWllKg) loadCases.push({ id: r.id + ':wll', type: 'wll', liftingKg: d.publishedLiftingWllKg, staticKg: d.publishedStaticWllKg, direction: 'straight-pull', ...base })
    if (d.publishedWllMetricTonnes) loadCases.push({ id: r.id + ':wll', type: 'wll', liftingKg: Math.round(d.publishedWllMetricTonnes * 1000), direction: 'in-line', ...base })
    const areal = d.publishedSwlKgPerM2 ?? d.distributedLoadKgPerM2
    if (areal) loadCases.push({ id: r.id + ':areal', type: 'areal', kgPerM2: areal, requiredLegs: d.requiredLegCount, ...base })
    if (d.publishedStraightSpanExamples) loadCases.push({ id: r.id + ':simple-span', type: 'simple-span', conditions: {},
      rows: d.publishedStraightSpanExamples.map((x) => ({ spanM: x.spanM, udlKgM: x.udlKgPerM, centreKg: x.centrePointKg })),
      reviewOnly: 'Selected examples from the product page. The restraint, self weight and connection basis are not published.', ...base })
  }
  const kind = kindOf(r)
  if (kind === 'base-plate') unknown.push('installedCapacity', 'rotationalStiffness', 'plateThickness')
  else if (kind === 'clamp') unknown.push('alongTubeCapacity', 'torsionCapacity', ...(loadCases.length ? [] : ['loadRating']))
  else if (kind === 'shackle') unknown.push('sideLoadRating')
  else if (kind === 'corner' || kind === 'hinge') unknown.push('jointMomentCapacity', 'jointShearCapacity', 'jointRotationalStiffness')
  else if (!loadCases.some((c) => !c.reviewOnly)) unknown.push('loadRating')
  items.push({ id: r.id, maker, family: d.family ?? d.type, kind, sku, altSkus: (d.catalogueSkus ?? []).filter((s) => s !== sku), name: [d.type ?? d.family ?? d.model ?? (r.category === 'base_plate' ? 'Square steel base plate 80 cm' : undefined), d.finish].filter(Boolean).join(', '),
    ...(d.standardLengthsMm ? { pieces: d.standardLengthsMm.map((mm) => ({ sku: `${d.family} ${mm} mm (code not recorded)`, lengthM: mm / 1000, source: src('standardLengthsMm') })) } : {}),
    facts, loadCases, unknown, notes: [...(r.scope && !loadCases.length ? [r.scope] : []), ...(documented ? [] : ['Manufacturer listing only: identity confirmed, no figures checked.']), ...(d.lifecycle ? ['Lifecycle: ' + d.lifecycle] : [])] })
}

const catalogue = JSON.parse(JSON.stringify({ format: 'openrig-structural-catalogue', version: 1, date: records.date > seed.date ? records.date : seed.date,
  items: items.sort((a, b) => (a.maker + a.sku).localeCompare(b.maker + b.sku)) }))
problems.push(...validateCatalogue(catalogue))
if (problems.length) { console.error(problems.length + ' problems, nothing written:\n' + problems.slice(0, 40).join('\n')); process.exit(1) }
for (const d of duplicateSkus(catalogue.items)) console.log('possible duplicate: ' + d.sku + ' -> ' + d.ids.join(', '))
for (const i of catalogue.items) for (const c of factConflicts(i)) console.log(`sources disagree: ${i.id} ${c.field} ${c.facts.map((f) => f.value).join(' / ')}`)
if (existsSync(out)) {
  const changes = diffCatalogues(JSON.parse(readFileSync(out, 'utf8')).items, catalogue.items)
  for (const c of changes.slice(0, 60)) console.log(`${c.change}: ${c.name}${c.details.length ? ' (' + c.details.join('; ') + ')' : ''}`)
  console.log(changes.length + ' changes against the existing catalogue')
}
writeFileSync(out, JSON.stringify(catalogue))
console.log(`${catalogue.items.length} parts, ${catalogue.items.filter((i) => i.facts.length).length} with sourced facts, ${catalogue.items.filter((i) => i.loadCases.length).length} with published ratings -> ${out}`)
