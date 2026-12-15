import JSZip from 'jszip'
import type { Project, SpeakerType } from '../lib/types'
import { mediaFiles } from '../engine/preflight'
import { pinEquipment } from '../engine/specReview'
import { MAX_DROPBOX_PROJECT_BYTES } from '../../../shared/projectPackage'

type ReadAsset = (path: string, remaining: number) => Promise<Uint8Array>
export async function collectProjectAssets(project: Project, readAsset: ReadAsset, maxBytes = Infinity) {
  const copy = structuredClone(project)
  const zip = new JSZip()
  let totalBytes = 0
  const files = new Map<string, string | null>()
  const copyAsset = async (path: string) => {
    if (files.has(path)) return files.get(path) ?? undefined
    const extension = /\.([a-z0-9]{1,8})$/i.exec(path)?.[1].toLowerCase() ?? 'bin'
    const relative = 'assets/' + (files.size + 1) + '.' + extension
    let bytes: Uint8Array
    try {
      bytes = await readAsset(path, maxBytes - totalBytes)
    } catch {
      files.set(path, null)
      return undefined
    }
    totalBytes += bytes.byteLength
    files.set(path, relative)
    zip.file(relative, bytes)
    return relative
  }
  const missing = new Set<string>()
  const missingProfiles = new Set<string>()
  const designs = [copy, ...(copy.variants ?? []).filter((v) => v.id !== copy.activeVariant).map((v) => v.design)]
  for (const design of designs) {
    for (const ref of mediaFiles(design)) {
      const target = design.objects.find((o) => o.id === ref.id)
      const path = await copyAsset(ref.path)
      if (!path) missing.add(ref.path)
      if (target?.kind === 'box' && target.media) target.media.path = path
    }
    const fixtureIds = new Set(design.objects.flatMap((o) => o.kind === 'fixture' ? [o.typeId] : []))
    for (const [id, fixture] of Object.entries(design.fixtureTypes)) {
      if (!fixture.gdtfPath) continue
      if (!fixtureIds.has(id)) {
        delete fixture.gdtfPath
        continue
      }
      fixture.gdtfPath = await copyAsset(fixture.gdtfPath)
      if (!fixture.gdtfPath) missingProfiles.add(fixture.manufacturer + ' ' + fixture.name)
    }
    for (const o of design.objects) {
      if (o.kind === 'box' && o.media?.kind === 'image' && o.media.imageData) delete o.media.path
      if (o.kind === 'box' && (o.media?.kind === 'camera' || o.media?.kind === 'window')) {
        delete o.media.path
        delete o.media.deviceId
        delete o.media.sourceId
      }
    }
    for (const drawing of design.underlays ?? []) {
      if (!drawing.link?.path) continue
      const source = drawing.link.path
      const local = await copyAsset(source)
      if (local) drawing.link.path = local
      else {
        missing.add(source)
        delete drawing.link
      }
    }
  }
  const active = copy.variants?.find((v) => v.id === copy.activeVariant)
  if (active) {
    const { variants: _variants, revisions: _revisions, activeVariant: _activeVariant, ...design } = copy
    active.design = design
  }
  return { copy, zip, missing, missingProfiles, totalBytes }
}

export async function makeDropboxPackage(project: Project, speakers: SpeakerType[], readAsset: ReadAsset) {
  const { copy, zip, missing, missingProfiles, totalBytes } = await collectProjectAssets(project, readAsset, MAX_DROPBOX_PROJECT_BYTES)
  if (missing.size || missingProfiles.size) {
    throw new Error('The package could not include these files. Reconnect missing assets or check their size before uploading: ' +
      [...missing, ...missingProfiles].join(', '))
  }
  pinEquipment(copy, speakers, true)
  const text = JSON.stringify(copy)
  const projectBytes = new TextEncoder().encode(text)
  if (totalBytes + projectBytes.byteLength > MAX_DROPBOX_PROJECT_BYTES) throw new Error('This Dropbox package exceeds 150 MB.')
  zip.file('Show.orig', projectBytes)
  zip.file('README.txt', 'Extract the entire ZIP, then open Show.orig in OpenRig Studio. Keep the assets folder next to Show.orig. Reconnect any live cameras or display captures.')
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' })
  if (bytes.byteLength > MAX_DROPBOX_PROJECT_BYTES) throw new Error('This Dropbox package exceeds 150 MB.')
  return bytes
}
