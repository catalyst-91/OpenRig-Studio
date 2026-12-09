// Manufacturer specification lookups, run in the main process. The renderer passes product identifiers only
// (manufacturer and model, optionally a SKU); no project data, file paths or credentials leave the machine.
// Requests go only to manufacturer-owned domains, follow redirects only within them, are size- and
// time-bounded, retried on transient failures and cached on disk. Responses are returned as data to parse.
import { createHash } from 'node:crypto'
import { promises as fs, existsSync } from 'node:fs'
import { join } from 'node:path'

export interface SpecAdapter {
  id: string
  name: string
  /** canonical manufacturer keys (see engine/fixtureSpecs MAKER_ALIASES) this adapter serves */
  makers: string[]
  domains: string[]
  /** candidate first-party pages for a product, most specific first */
  urls(model: string, sku?: string): string[]
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const compact = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')

export const ADAPTERS: SpecAdapter[] = [
  { id: 'robe', name: 'Robe', makers: ['robe'], domains: ['robe.cz'],
    urls: (m) => [...new Set([`https://www.robe.cz/${compact(m)}`, `https://www.robe.cz/${slug(m)}`])] },
  { id: 'martin', name: 'Martin', makers: ['martin'], domains: ['martin.com'],
    urls: (m) => [`https://www.martin.com/en/products/${slug(m)}`] },
  { id: 'etc', name: 'ETC', makers: ['etc'], domains: ['etcconnect.com'],
    urls: (m) => [`https://www.etcconnect.com/Products/Lighting-Fixtures/${slug(m)}/`] },
  { id: 'chauvet', name: 'CHAUVET Professional', makers: ['chauvetprofessional'], domains: ['chauvetprofessional.com'],
    urls: (m) => [`https://www.chauvetprofessional.com/products/${slug(m)}/`] },
  { id: 'glp', name: 'GLP', makers: ['glp'], domains: ['glp.de'],
    urls: (m) => [`https://www.glp.de/en/products/${slug(m)}`] },
  { id: 'ayrton', name: 'Ayrton', makers: ['ayrton'], domains: ['ayrton.eu'],
    urls: (m) => [`https://www.ayrton.eu/product/${slug(m)}/`] },
]

export const approvedHost = (host: string, domains = ADAPTERS.flatMap((a) => a.domains)) => {
  const h = host.toLowerCase().replace(/\.$/, '')
  return domains.some((d) => h === d || h.endsWith('.' + d))
}

export interface FetchedDoc {
  url: string
  finalUrl: string
  status: number
  contentType: string
  retrieved: string
  /** text for HTML/plain responses */
  text?: string
  /** bytes for PDF responses (parsed in the renderer with pdf.js) */
  data?: Uint8Array
}

export interface LookupResult { ok: boolean; adapter?: string; docs: FetchedDoc[]; error?: string; offline?: boolean }

const MAX_BYTES = 8 * 1024 * 1024
const TIMEOUT_MS = 12_000
const TTL_OK = 30 * 24 * 3600_000
const TTL_MISS = 7 * 24 * 3600_000
const UA = 'OpenRigStudio (fixture spec lookup; +https://github.com/catalyst-91/OpenRig-Studio)'

async function readBounded(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > MAX_BYTES) throw new Error('Response too large')
  if (!res.body) return new Uint8Array(await res.arrayBuffer()).slice(0, MAX_BYTES)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) { await reader.cancel(); throw new Error('Response too large') }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.byteLength }
  return out
}

/** One GET with manual redirects restricted to approved hosts. */
export async function fetchApproved(url: string, domains: string[], fetchImpl: typeof fetch = fetch): Promise<FetchedDoc> {
  let current = url
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(current)
    if (u.protocol !== 'https:' || !approvedHost(u.hostname, domains)) throw new Error('Refused: ' + u.hostname + ' is not an approved manufacturer domain')
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetchImpl(current, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'text/html,application/pdf;q=0.9,*/*;q=0.5' } })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { current = new URL(res.headers.get('location')!, current).toString(); continue }
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
      const retrieved = new Date().toISOString()
      if (!res.ok) return { url, finalUrl: current, status: res.status, contentType, retrieved }
      const bytes = await readBounded(res)
      const isPdf = contentType.includes('pdf') || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)
      if (isPdf) return { url, finalUrl: current, status: res.status, contentType: 'application/pdf', retrieved, data: bytes }
      if (!/text\/html|text\/plain|application\/xhtml|json/.test(contentType) && contentType) return { url, finalUrl: current, status: 415, contentType, retrieved }
      return { url, finalUrl: current, status: res.status, contentType: contentType || 'text/html', retrieved, text: new TextDecoder().decode(bytes) }
    } finally { clearTimeout(timer) }
  }
  throw new Error('Too many redirects')
}

const transient = (e: unknown) => e instanceof Error && !/Refused|too large|Too many redirects/i.test(e.message)

export async function fetchWithRetry(url: string, domains: string[], fetchImpl: typeof fetch = fetch, tries = 3): Promise<FetchedDoc> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      const doc = await fetchApproved(url, domains, fetchImpl)
      if (doc.status >= 500 && i < tries - 1) { await new Promise((r) => setTimeout(r, 400 * 2 ** i)); continue }
      return doc
    } catch (e) {
      last = e
      if (!transient(e) || i === tries - 1) break
      await new Promise((r) => setTimeout(r, 400 * 2 ** i))
    }
  }
  throw last instanceof Error ? last : new Error(String(last))
}

const clean = (s: unknown, max = 120) => typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : ''

export class SpecFetcher {
  constructor(private cacheDir: string, private fetchImpl: typeof fetch = fetch, private now = () => Date.now()) {}

  private async cached(url: string): Promise<FetchedDoc | undefined> {
    const file = join(this.cacheDir, createHash('sha256').update(url).digest('hex') + '.json')
    if (!existsSync(file)) return undefined
    try {
      const raw = JSON.parse(await fs.readFile(file, 'utf8'))
      const age = this.now() - Date.parse(raw.retrieved)
      if (age > (raw.status === 200 ? TTL_OK : TTL_MISS)) return undefined
      return { ...raw, data: raw.data ? new Uint8Array(Buffer.from(raw.data, 'base64')) : undefined }
    } catch { return undefined }
  }

  private async store(doc: FetchedDoc) {
    await fs.mkdir(this.cacheDir, { recursive: true })
    const file = join(this.cacheDir, createHash('sha256').update(doc.url).digest('hex') + '.json')
    await fs.writeFile(file, JSON.stringify({ ...doc, data: doc.data ? Buffer.from(doc.data).toString('base64') : undefined }))
  }

  /** Fetch the candidate pages for a product from its manufacturer. `makerKey` is the canonical manufacturer key. */
  async lookup(makerKey: unknown, model: unknown, sku?: unknown): Promise<LookupResult> {
    const maker = clean(makerKey, 60).toLowerCase(), name = clean(model), code = clean(sku, 40)
    if (!maker || name.length < 2) return { ok: false, docs: [], error: 'Missing manufacturer or model' }
    const adapter = ADAPTERS.find((a) => a.makers.includes(maker))
    if (!adapter) return { ok: false, docs: [], error: 'No manufacturer adapter for ' + maker }
    const docs: FetchedDoc[] = []
    let offline = false, error: string | undefined
    for (const url of adapter.urls(name, code || undefined)) {
      let doc = await this.cached(url)
      if (!doc) {
        try { doc = await fetchWithRetry(url, adapter.domains, this.fetchImpl); await this.store(doc) } catch (e) {
          error = (e as Error).message
          offline ||= /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|network|abort/i.test(error)
          continue
        }
      }
      if (doc.status === 200 && (doc.text || doc.data)) { docs.push(doc); break }
    }
    return { ok: docs.length > 0, adapter: adapter.id, docs, error: docs.length ? undefined : error ?? 'No product page found', offline }
  }
}
