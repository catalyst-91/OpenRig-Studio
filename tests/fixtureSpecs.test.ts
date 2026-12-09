import { describe, expect, it } from 'vitest'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { htmlToText, mainsWattsFor, parseSpecText, productKey, resolveSpecs, type SpecValue } from '../src/renderer/src/engine/fixtureSpecs'
import { indexCatalogue, lookupCatalogue, VERIFIED_CATALOGUE, type Catalogue } from '../src/renderer/src/library/verifiedCatalogue'
import { applyResolution, lookupFixtureSpecs, productIdentityKey, type LookupDeps } from '../src/renderer/src/lib/specLookup'
import { CATALOGUE_VERSION, needsLookup } from '../src/renderer/src/lib/fixtureAutoSpecs'
import { fetchApproved, fetchWithRetry, SpecFetcher, type FetchedDoc } from '../src/main/specFetch'
import { objectWatts } from '../src/renderer/src/engine/power'
import type { FixtureType, Project } from '../src/renderer/src/lib/types'

const saved = (name: string) => readFileSync(join(__dirname, 'fixtures/specs', name), 'utf8')
const doc = (name: string, url: string): FetchedDoc => ({ url, finalUrl: url, status: 200, contentType: 'text/html', retrieved: '2026-12-10T00:00:00Z', text: saved(name) })
const fixture = (over: Partial<FixtureType> = {}): FixtureType => ({ id: 'ft1', source: 'gdtf-file', manufacturer: 'Robe', name: 'MegaPointe', cls: 'moving',
  weightKg: 20, weightEstimated: true, dims: { w: 0.4, d: 0.24, h: 0.68 }, modes: [{ name: 'Mode 1', footprint: 39 }], ...over })
const deps = (over: Partial<LookupDeps> = {}): LookupDeps => ({ catalogue: (id) => lookupCatalogue(id), pdfText: async () => [], supplyV: 230, now: () => '2026-12-10T00:00:00Z', ...over })
const cat = (field: SpecValue['field'], value: number, extra: Partial<SpecValue> = {}): SpecValue =>
  ({ field, value, unit: field === 'weightKg' ? 'kg' : field === 'currentA' ? 'A' : 'W', model: 'X', source: { kind: 'catalogue', url: 'https://example.invalid/a' }, ...extra })

describe('reading manufacturer pages', () => {
  it('keeps Robe MegaPointe mains input and lamp rating apart and ignores the safety wire', () => {
    const values = parseSpecText(htmlToText(saved('robe-megapointe.html')), { model: 'MegaPointe', source: { kind: 'manufacturer', url: 'https://www.robe.cz/megapointe' } })
    const by = (f: string) => values.filter((v) => v.field === f).map((v) => v.value)
    expect(by('powerConsumptionW')).toEqual([670])
    expect(by('lampW')).toEqual([470])
    expect(by('weightKg')).toEqual([22])
    expect(values.find((v) => v.field === 'powerConsumptionW')!.source.label).toBe('Power consumption')
  })

  it('reads Martin maximum, typical, per-voltage current and power factor; skips shipping weight', () => {
    const values = parseSpecText(htmlToText(saved('martin-mac-aura-xb.html')), { model: 'MAC Aura XB', source: { kind: 'manufacturer' } })
    expect(values.filter((v) => v.field === 'maxMainsW').map((v) => v.value)).toEqual([400])
    expect(values.filter((v) => v.field === 'typicalW').map((v) => v.value)).toEqual([359])
    expect(values.filter((v) => v.field === 'weightKg').map((v) => v.value)).toEqual([6.5])
    const amps = values.filter((v) => v.field === 'currentA')
    expect(amps.find((a) => a.volts === 120)?.value).toBe(3.8)
    expect(amps.find((a) => a.volts === 230)?.value).toBe(1.8)
    expect(values.some((v) => v.field === 'powerFactor')).toBe(true)
  })
})

describe('verified catalogue', () => {
  it('holds the MegaPointe figures with provenance, lamp separate from mains input', () => {
    const m = lookupCatalogue({ manufacturer: 'Robe Lighting', model: 'MegaPointe' })
    expect(m.entry?.model).toBe('MegaPointe')
    const mains = m.entry!.values.find((v) => v.field === 'maxMainsW')!
    expect(mains.value).toBe(670)
    expect(mains.source.url).toMatch(/^https:\/\/www\.robe\.cz\/.*MegaPointe\.pdf#page=38$/)
    expect(m.entry!.values.find((v) => v.field === 'lampW')!.value).toBe(470)
  })

  it('matches a GDTF GUID exactly and tells similarly named variants apart', () => {
    expect(lookupCatalogue({ manufacturer: 'Robe', model: 'Something else', gdtfGuid: 'e3bd5003-c35c-4c69-ad69-e63ecf0ffb6b' }).how).toBe('gdtf-guid')
    expect(lookupCatalogue({ manufacturer: 'Chauvet', model: 'Rogue R2X Wash' }).entry?.model).toBe('Rogue R2X Wash')
    expect(lookupCatalogue({ manufacturer: 'CHAUVET Professional', model: 'Rogue R2X Wash VW' }).entry?.model).toBe('Rogue R2X Wash VW')
    const near = lookupCatalogue({ manufacturer: 'CHAUVET Professional', model: 'Rogue R2X' })
    expect(near.entry).toBeUndefined()
    expect(near.similar.length).toBeGreaterThan(0)
  })

  it('refuses an identity shared by two products', () => {
    const c: Catalogue = { version: 1, seedDate: '2026-12-08', entries: [
      { maker: 'Acme', model: 'Beam A', ids: [], skus: ['X-1'], gdtf: [], values: [cat('weightKg', 10)] },
      { maker: 'Acme', model: 'Beam B', ids: [], skus: ['X1'], gdtf: [], values: [cat('weightKg', 12)] }] }
    const m = lookupCatalogue({ manufacturer: 'Acme', model: 'Unknown', skus: ['x-1'] }, indexCatalogue(c))
    expect(m.entry).toBeUndefined()
    expect(m.similar).toEqual(['Acme Beam A', 'Acme Beam B'])
  })
})

describe('resolving figures', () => {
  it('fills a missing MegaPointe with 670 W (not the 470 W lamp) and 22 kg, from the catalogue alone', async () => {
    const f = fixture()
    const { resolution } = await lookupFixtureSpecs(f, deps())
    expect(resolution.status).toBe('resolved')
    expect(resolution.apply).toEqual({ powerW: 670, weightKg: 22 })
    applyResolution(f, resolution, CATALOGUE_VERSION, '2026-12-10')
    expect(f.powerW).toBe(670)
    expect(f.weightEstimated).toBe(false)
    expect(f.autoPowerSource).toBe('Verified catalogue p.38')
    expect(Object.values(f.specFields!).some((r) => r.field === 'lampW' && r.value === 470)).toBe(true)
  })

  it('uses the rating for the show supply voltage', () => {
    const e = lookupCatalogue({ manufacturer: 'CHAUVET Professional', model: 'Rogue R2X Wash' }).entry!
    const at120 = mainsWattsFor(e.values, 120), at230 = mainsWattsFor(e.values, 230)
    expect(at120 && 'watts' in at120 && at120.watts).toBe(342)
    expect(at230 && 'watts' in at230 && at230.watts).toBe(344)
  })

  it('falls back to rated current when watts are not published, and says so', () => {
    const r = mainsWattsFor([cat('currentA', 2, { volts: 230 })], 230)
    expect(r && 'watts' in r && r.watts).toBe(460)
    expect(r && 'basis' in r && r.basis).toMatch(/current/)
  })

  it('holds back weights that disagree', () => {
    const r = resolveSpecs({ current: { weightKg: 0 }, values: [cat('weightKg', 22), cat('weightKg', 24.5, { source: { kind: 'manufacturer', url: 'https://www.robe.cz/x' } })], supplyV: 230 })
    expect(r.status).toBe('needs-review')
    expect(r.apply.weightKg).toBeUndefined()
    expect(r.issues[0]).toMatch(/Weights disagree/)
  })

  it('never overwrites a show value: proposes instead, and pinned values are left alone', () => {
    const kept = resolveSpecs({ current: { powerW: 700, weightKg: 22 }, values: [cat('maxMainsW', 670), cat('weightKg', 22)], supplyV: 230 })
    expect(kept.apply.powerW).toBeUndefined()
    expect(kept.proposed.powerW).toBe(670)
    expect(kept.status).toBe('needs-review')
    const pinned = resolveSpecs({ current: { powerW: 700, weightKg: 22, specPinned: ['powerW'] }, values: [cat('maxMainsW', 670), cat('weightKg', 22)], supplyV: 230 })
    expect(pinned.proposed.powerW).toBeUndefined()
    expect(pinned.apply.powerW).toBeUndefined()
  })

  it('does not apply power published only for another supply', () => {
    const r = resolveSpecs({ current: {}, values: [cat('maxMainsW', 55, { volts: 120 })], supplyV: 230 })
    expect(r.apply.powerW).toBeUndefined()
    expect(r.issues[0]).toMatch(/only for other supplies/)
  })

  it('uses a manufacturer page when the catalogue has nothing, and rejects a page that does not name the product', async () => {
    const aura = fixture({ manufacturer: 'Martin', name: 'MAC Aura XB', powerW: undefined })
    const ok = await lookupFixtureSpecs(aura, deps({ online: async () => ({ ok: true, docs: [doc('martin-mac-aura-xb.html', 'https://www.martin.com/en/products/mac-aura-xb')] }) }))
    expect(ok.resolution.apply).toEqual({ powerW: 400, weightKg: 6.5 })
    const wrong = await lookupFixtureSpecs(aura, deps({ online: async () => ({ ok: true, docs: [doc('other-product.html', 'https://www.martin.com/en/products')] }) }))
    expect(wrong.resolution.apply).toEqual({})
    expect(wrong.notes.join(' ')).toMatch(/does not name MAC Aura XB/)
  })

  it('carries on from the catalogue when the manufacturer lookup times out or the machine is offline', async () => {
    const r = await lookupFixtureSpecs(fixture(), deps({ online: async () => { throw new Error('The operation was aborted') } }))
    expect(r.resolution.apply.powerW).toBe(670)
    const unknown = await lookupFixtureSpecs(fixture({ manufacturer: 'Robe', name: 'NoSuchFixture 9000' }), deps({ online: async () => ({ ok: false, docs: [], error: 'fetch failed', offline: true }) }))
    expect(unknown.offline).toBe(true)
    expect(unknown.resolution.status).toBe('unavailable')
  })

  it('leaves several unknown fixtures unknown', async () => {
    for (const name of ['Prototype A', 'Prototype B', 'Prototype C']) {
      const f = fixture({ manufacturer: 'Nobody', name, powerW: undefined })
      const { resolution } = await lookupFixtureSpecs(f, deps())
      expect(resolution.status).toBe('unavailable')
      applyResolution(f, resolution, CATALOGUE_VERSION, '2026-12-10')
      expect(f.powerW).toBeUndefined()
      expect(f.weightEstimated).toBe(true)
    }
  })

  it('fills only unknown fields from GDTF, and holds indicative built-in figures for review', async () => {
    const f = fixture({ manufacturer: 'Nobody', name: 'Spot 1' })
    const gdtf = { ...f, weightKg: 18, weightEstimated: false, powerW: 500 }
    const r = await lookupFixtureSpecs(f, deps({ localGdtf: () => gdtf }))
    expect(r.resolution.apply).toEqual({ powerW: 500, weightKg: 18 })
    const b = await lookupFixtureSpecs(f, deps({ builtin: () => gdtf }))
    expect(b.resolution.apply).toEqual({})
    expect(b.resolution.proposed).toEqual({ powerW: 500, weightKg: 18 })
    expect(b.resolution.status).toBe('needs-review')
  })
})

describe('repeat placement and reopening', () => {
  it('looks a product up once, by GDTF GUID or manufacturer and model', () => {
    const a = fixture({ id: 'a', gdtfGuid: 'e3bd5003-c35c-4c69-ad69-e63ecf0ffb6b' }), b = fixture({ id: 'b', name: 'MegaPointe (copy)', gdtfGuid: 'E3BD5003-C35C-4C69-AD69-E63ECF0FFB6B' })
    expect(productIdentityKey(a)).toBe(productIdentityKey(b))
    expect(productIdentityKey(fixture({ id: 'c' }))).toBe(productKey('Robe', 'MegaPointe'))
  })

  it('does not look again when a saved show is reopened with the same catalogue', async () => {
    const f = fixture()
    const { resolution } = await lookupFixtureSpecs(f, deps())
    applyResolution(f, resolution, CATALOGUE_VERSION, '2026-12-10')
    const reopened: FixtureType = JSON.parse(JSON.stringify(f))
    expect(needsLookup(reopened, true)).toBe(false)
    expect(reopened.powerW).toBe(670)
    expect(needsLookup({ ...reopened, specStatus: { ...reopened.specStatus!, catalogue: CATALOGUE_VERSION - 1 } }, true)).toBe(true)
  })
})

describe('power plan', () => {
  it('uses the pinned per-voltage rating for the show supply', async () => {
    const f = fixture({ id: 'rogue', manufacturer: 'CHAUVET Professional', name: 'Rogue R2X Wash', powerW: undefined })
    const { resolution } = await lookupFixtureSpecs(f, deps({ supplyV: 120 }))
    applyResolution(f, resolution, CATALOGUE_VERSION, '2026-12-10')
    expect(f.powerW).toBe(342)
    const o = { id: 'o', kind: 'fixture', typeId: 'rogue' }
    const p = (voltage: number) => ({ objects: [o], fixtureTypes: { rogue: f }, power: { voltage } }) as unknown as Project
    expect(objectWatts(p(120), o as never)).toBe(342)
    expect(objectWatts(p(230), o as never)).toBe(344)
  })
})

describe('manufacturer fetches', () => {
  const res = (status: number, body = '', headers: Record<string, string> = {}) => new Response(status >= 300 && status < 400 ? null : body, { status, headers: { 'content-type': 'text/html', ...headers } })
  it('refuses redirects off approved manufacturer domains', async () => {
    const f = (async () => res(302, '', { location: 'https://evil.example.com/p' })) as unknown as typeof fetch
    await expect(fetchApproved('https://www.robe.cz/x', ['robe.cz'], f)).rejects.toThrow(/not an approved/)
    await expect(fetchApproved('http://www.robe.cz/x', ['robe.cz'], f)).rejects.toThrow(/not an approved/)
  })

  it('follows redirects within the manufacturer domain and caps response size', async () => {
    let n = 0
    const f = (async () => ++n === 1 ? res(301, '', { location: '/en/megapointe' }) : res(200, '<h1>MegaPointe</h1>')) as unknown as typeof fetch
    const d = await fetchApproved('https://www.robe.cz/megapointe', ['robe.cz'], f)
    expect(d.finalUrl).toBe('https://www.robe.cz/en/megapointe')
    const big = (async () => res(200, 'x', { 'content-length': String(50 * 1024 * 1024) })) as unknown as typeof fetch
    await expect(fetchApproved('https://www.robe.cz/x', ['robe.cz'], big)).rejects.toThrow(/too large/)
  })

  it('retries transient failures', async () => {
    let n = 0
    const f = (async () => { n++; if (n === 1) throw new Error('fetch failed'); if (n === 2) return res(503); return res(200, 'ok') }) as unknown as typeof fetch
    const d = await fetchWithRetry('https://www.robe.cz/x', ['robe.cz'], f, 3)
    expect(d.status).toBe(200)
    expect(n).toBe(3)
  })

  it('caches results on disk and sends only identifiers', async () => {
    const urls: string[] = []
    const f = (async (u: string) => { urls.push(u); return res(200, '<h1>MegaPointe</h1>') }) as unknown as typeof fetch
    const s = new SpecFetcher(mkdtempSync(join(tmpdir(), 'spec-cache-')), f)
    expect((await s.lookup('robe', 'MegaPointe')).ok).toBe(true)
    expect((await s.lookup('robe', 'MegaPointe')).ok).toBe(true)
    expect(urls).toEqual(['https://www.robe.cz/megapointe'])
    expect((await s.lookup('unknownmaker', 'Beam 5')).error).toMatch(/No manufacturer adapter/)
  })
})

describe('seed ingestion', () => {
  it('validates records and rejects documented figures without a source', () => {
    const dir = mkdtempSync(join(tmpdir(), 'seed-'))
    const bad = { format: 'openrig-equipment-seed', schemaVersion: 1, date: '2026-12-08', baseCommit: 'x', records: [
      { id: 'a', category: 'fixture_catalogue', status: 'manufacturer_documented', data: { manufacturer: 'Acme', model: 'Beam', weightKg: 10 } },
      { id: 'a', category: 'fixture_catalogue', status: 'manufacturer_listed', data: { manufacturer: 'Acme', model: 'Beam' } }] }
    writeFileSync(join(dir, 'seed.json'), JSON.stringify(bad))
    let failed = false
    try { execFileSync('node', ['scripts/ingest-equipment-seed.mjs', join(dir, 'seed.json'), join(dir, 'out.json')], { stdio: 'pipe' }) } catch (e) {
      failed = true
      expect(String((e as { stderr: Buffer }).stderr)).toMatch(/without a source|duplicate id/)
    }
    expect(failed).toBe(true)
  })

  it('ships a catalogue whose values all carry an https source', () => {
    for (const e of VERIFIED_CATALOGUE.entries) for (const v of e.values) expect(v.source.url).toMatch(/^https:\/\//)
  })
})

describe('built-in database figures', () => {
  it('lets a source-backed figure replace an indicative database figure, keeping it when nothing better exists', async () => {
    const db = fixture({ source: 'database', manufacturer: 'Martin', name: 'MAC Aura XB', powerW: 300, weightKg: 6.9, weightEstimated: false })
    const r = await lookupFixtureSpecs(db, deps({ online: async () => ({ ok: true, docs: [doc('martin-mac-aura-xb.html', 'https://www.martin.com/en/products/mac-aura-xb')] }) }))
    expect(r.resolution.apply).toEqual({ powerW: 400, weightKg: 6.5 })
    const none = await lookupFixtureSpecs(db, deps({ builtin: () => db }))
    expect(none.resolution.apply).toEqual({})
    applyResolution(db, none.resolution, CATALOGUE_VERSION, '2026-12-10')
    expect(db.powerW).toBe(300)
  })
})
