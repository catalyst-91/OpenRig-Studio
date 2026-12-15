import JSZip from 'jszip'
import { createWriteStream, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Project } from '../renderer/src/lib/types'
import { MAX_DROPBOX_PROJECT_BYTES, PACKAGE_ASSET, projectAssetPaths } from '../shared/projectPackage'

export async function unpackDropboxProject(bytes: Uint8Array, root: string) {
  if (bytes.byteLength > MAX_DROPBOX_PROJECT_BYTES) throw new Error('This Dropbox package exceeds 150 MB.')
  const zip = await JSZip.loadAsync(bytes)
  const entries = Object.values(zip.files)
  if (!zip.file('Show.orig') || entries.length > 10_000 || entries.some((entry) =>
    (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name) ||
    (entry.dir ? entry.name !== 'assets/' : entry.name !== 'Show.orig' && entry.name !== 'README.txt' && !PACKAGE_ASSET.test(entry.name)))) {
    throw new Error('This is not an OpenRig project package.')
  }
  await fs.mkdir(root, { recursive: true })
  const folder = await fs.mkdtemp(join(root, 'Show-'))
  const path = join(folder, 'Show.orig')
  let remaining = MAX_DROPBOX_PROJECT_BYTES
  try {
    await fs.mkdir(join(folder, 'assets'))
    for (const entry of entries) {
      if (entry.dir || entry.name === 'README.txt') continue
      await pipeline(entry.nodeStream(), new Transform({
        transform(chunk, _encoding, done) {
          remaining -= chunk.length
          if (remaining < 0) done(new Error('The unpacked project exceeds 150 MB.'))
          else done(null, chunk)
        },
      }), createWriteStream(join(folder, entry.name), { flags: 'wx' }))
    }
    const data = await fs.readFile(path)
    const project = JSON.parse(data.toString('utf8')) as Project
    if (project?.format !== 'openrig-project' || !Array.isArray(project.objects) || !project.fixtureTypes ||
      projectAssetPaths(project).some((ref) => !PACKAGE_ASSET.test(ref) || !zip.file(ref))) {
      throw new Error('The OpenRig package is invalid or references missing assets.')
    }
    return { path, bytes: new Uint8Array(data) }
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
