import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app, dialog, net, shell, type BrowserWindow } from 'electron'
import manifest from '../shared/productionModelsPack.json'

const indexPath = () => join(app.getPath('userData'), 'production-models-pack.json')
const defaultServer = 'https://github.com/catalyst-91/OpenRig-Studio/releases/download/production-models-v1/'
let busy = false

export async function productionModelsStatus(): Promise<boolean> {
  try {
    const index = JSON.parse(await fs.readFile(indexPath(), 'utf8'))
    return index.sha256 === manifest.sha256 && (await fs.stat(index.path)).size === manifest.bytes
  } catch { return false }
}

export async function revealProductionModelsPack() {
  if (!await productionModelsStatus()) return false
  const index = JSON.parse(await fs.readFile(indexPath(), 'utf8'))
  shell.showItemInFolder(index.path)
  return true
}

async function register(path: string) {
  const index = indexPath()
  const pending = `${index}.pending`
  await fs.writeFile(pending, JSON.stringify({ path, sha256: manifest.sha256, entries: manifest.entries }))
  await fs.rename(pending, index)
}

function verifyDigest(hash: ReturnType<typeof createHash>, bytes: number) {
  if (bytes !== manifest.bytes || hash.digest('hex') !== manifest.sha256) {
    throw new Error('This ZIP does not match the OpenRig Production Models pack. Check that you selected the complete archive.')
  }
}

function secureUrl(address: unknown) {
  let url: URL
  try { url = new URL(typeof address === 'string' ? address : '') } catch { throw new Error('A direct HTTPS pack URL is required.') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('A direct HTTPS pack URL is required.')
  return url
}

async function* downloadParts(parts: { url: URL; bytes: number; sha256: string }[], archiveHash: ReturnType<typeof createHash>) {
  for (const [index, part] of parts.entries()) {
    const response = await net.fetch(part.url.href, { signal: AbortSignal.timeout(60 * 60_000) })
    if (!response.ok || !response.body || !response.url.startsWith('https://')) {
      await response.body?.cancel()
      throw new Error(`Pack download part ${index + 1} failed (HTTP ${response.status}). Check that the pack is published.`)
    }
    const declaredSize = response.headers.get('content-length')
    if (declaredSize !== null && Number(declaredSize) !== part.bytes) {
      await response.body.cancel()
      throw new Error(`Pack download part ${index + 1} has an unexpected size.`)
    }
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of Readable.from(response.body)) {
      size += chunk.length
      if (size > part.bytes) throw new Error(`Pack download part ${index + 1} exceeds its expected size.`)
      hash.update(chunk)
      archiveHash.update(chunk)
      yield chunk
    }
    if (size !== part.bytes || hash.digest('hex') !== part.sha256) {
      throw new Error(`Pack download part ${index + 1} failed its integrity check.`)
    }
  }
}

export async function installProductionModelsPack(window: BrowserWindow, downloadUrl?: unknown) {
  if (busy) throw new Error('An OpenRig Production Models pack operation is already in progress.')
  busy = true
  let temporaryDirectory: string | undefined
  try {
    if (downloadUrl === undefined) {
      const { canceled, filePaths: [path] } = await dialog.showOpenDialog(window, {
        properties: ['openFile'], filters: [{ name: 'ZIP archive', extensions: ['zip'] }]
      })
      if (canceled || !path) return false
      if ((await fs.stat(path)).size !== manifest.bytes) throw new Error('This ZIP is not the complete OpenRig Production Models pack.')
      const hash = createHash('sha256')
      let bytes = 0
      for await (const chunk of createReadStream(path)) { bytes += chunk.length; hash.update(chunk) }
      verifyDigest(hash, bytes)
      await register(path)
      return true
    }
    const url = secureUrl(downloadUrl === true ? process.env.OPENRIG_MODELS_PACK_URL?.trim() || defaultServer : downloadUrl)
    const parts = url.pathname.endsWith('/')
      ? manifest.parts.map((part) => ({ ...part, url: new URL(part.name, url) }))
      : [{ url, bytes: manifest.bytes, sha256: manifest.sha256 }]
    const directory = join(app.getPath('userData'), 'packs')
    await fs.mkdir(directory, { recursive: true })
    const filePath = join(directory, manifest.name)
    temporaryDirectory = await fs.mkdtemp(join(dirname(filePath), '.openrig-pack-'))
    const partial = join(temporaryDirectory, manifest.name)
    const hash = createHash('sha256')
    await pipeline(Readable.from(downloadParts(parts, hash)), createWriteStream(partial))
    verifyDigest(hash, (await fs.stat(partial)).size)
    await fs.rename(partial, filePath)
    await register(filePath)
    return true
  } finally {
    try {
      if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true })
    } finally {
      busy = false
    }
  }
}
