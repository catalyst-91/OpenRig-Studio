import { children, readEmitterGeometry, transform } from './fixtureEmitters'
import JSZip from 'jszip'
import { XMLParser } from 'fast-xml-parser'
import { base64, type FixtureModelNode, type ModelAsset } from './customModels'
import type { FixtureClass, FixtureType } from '../lib/types'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (n, _path, _leaf, attribute) => !attribute && ['DMXMode', 'DMXChannel', 'Model', 'LogicalChannel'].includes(n) })

export function classify(text: string): FixtureClass {
  const t = text.toLowerCase()
  if (/blind|molefay|audience/.test(t)) return 'blinder'
  if (/strobe|atomic|jdc|x4 bar 20/.test(t)) return 'strobe'
  if (/bar|batten|strip|pixel line|sunstrip/.test(t)) return 'bar'
  if (/fresnel/.test(t)) return 'fresnel'
  if (/profile|leko|ellipsoidal|source four|s4/.test(t) && !/moving|spot|mh/.test(t)) return 'profile'
  if (/par\b|par[ -]?\d|parcan/.test(t)) return 'par'
  if (/wash|spot|beam|profile|hybrid|moving|mh/.test(t)) return 'moving'
  return 'other'
}

/** Parse a .gdtf file (zip) into a FixtureType. Reads name, maker, modes, weight and model sizes. */
export async function parseGdtf(data: Uint8Array, path?: string, source: FixtureType['source'] = 'gdtf-file'): Promise<FixtureType> {
  const zip = await JSZip.loadAsync(data)
  const desc = zip.file('description.xml')
  if (!desc) throw new Error('Not a GDTF file (no description.xml)')
  const xml = parser.parse(await desc.async('string'))
  const ft = xml.GDTF?.FixtureType
  if (!ft) throw new Error('GDTF missing FixtureType')
  const dmxModes: Record<string, unknown>[] = ft.DMXModes?.DMXMode ?? []
  const descriptors = dmxModes.map((mode) => {
    const channels = ((mode.DMXChannels as Record<string, unknown>)?.DMXChannel ?? []) as Record<string, unknown>[]
    return { name: String(mode.Name), root: String(mode.Geometry ?? ''), channels: channels.flatMap((channel) => {
      const raw = String(channel.Offset ?? '')
      const offsets = raw && raw !== 'None' ? raw.split(',').map((n) => Number(n) - 1) : []
      const logical = (channel.LogicalChannel as Record<string, unknown>[] | undefined)?.[0]
      if (!offsets.length || !offsets.every((offset) => Number.isInteger(offset) && offset >= 0 && offset < 512)) return []
      return [{ attribute: String(logical?.Attribute ?? channel.Name ?? ''), geometry: String(channel.Geometry ?? ''),
        dmxBreak: String(channel.DMXBreak ?? '1'), offsets }]
    }) }
  })
  const { geometry: emitterGeometry, bindings } = readEmitterGeometry(ft.Geometries ?? {}, descriptors)
  const modes = descriptors.map(({ name, channels }, index) => {
    const { pixels, shared } = bindings[index]
    const slots: Record<number, string> = {}
    const put = (attribute: string, offsets: number[]) => offsets.forEach((offset, byte) => {
      slots[offset] = byte === 0 ? attribute : byte === 1 ? attribute + ' fine' : attribute + ' byte ' + (byte + 1)
    })
    // Preserve non-visual controls and the declared patch footprint, including when geometry data is incomplete.
    for (const channel of channels) if (channel.dmxBreak === '1') put(channel.attribute, channel.offsets)
    for (const channel of shared) put(channel.attribute, channel.offsets)
    pixels?.forEach((pixel, i) => pixel.channels.forEach((channel) => put('Pixel ' + (i + 1) + ' ' + channel.attribute, channel.offsets)))
    const footprint = Math.max(1, ...Object.keys(slots).map((offset) => Number(offset) + 1))
    return { name, footprint, channels: Array.from({ length: footprint }, (_, i) => slots[i] ?? 'Ch' + (i + 1)), pixels }
  })
  const models = (ft.Models?.Model ?? []) as Record<string, string>[]
  let w = 0.3, d = 0.3, h = 0.4
  if (models.length) {
    // largest model dims approximate overall size (GDTF Length = X, Width = Y, Height = Z)
    const base = models.find((m) => /base/i.test(m.Name)) ?? models[0]
    const head = models.find((m) => /head|body|yoke/i.test(m.Name))
    w = Math.max(...models.map((m) => Number(m.Length) || 0)) || w
    d = Math.max(...models.map((m) => Number(m.Width) || 0)) || d
    h = (Number(base?.Height) || 0) + (Number(head?.Height) || 0) || Math.max(...models.map((m) => Number(m.Height) || 0)) || h
  }
  const embeddedModel = await readEmbeddedModel(zip, ft.Geometries ?? {}, models, descriptors, { x: w, y: d, z: h },
    String(ft.FixtureTypeID || ft.Name), String(ft.ShortName || ft.Name))
  const props = ft.PhysicalDescriptions?.Properties
  const weight = Number(props?.Weight?.Value) || 0
  const pc = props?.PowerConsumption
  const powerW = (Array.isArray(pc) ? pc : pc ? [pc] : []).reduce((a: number, x: { Value?: string | number }) => a + (Number(x?.Value) || 0), 0)
  const name = String(ft.LongName || ft.Name)
  return {
    id: `gdtf:${ft.FixtureTypeID || ft.Manufacturer + '/' + ft.Name}`,
    source,
    manufacturer: String(ft.Manufacturer ?? 'Unknown'),
    name,
    shortName: String(ft.ShortName ?? ft.Name ?? ''),
    cls: classify(name + ' ' + (ft.Description ?? '')),
    emitterGeometry,
    embeddedModel,
    weightKg: weight || estimateWeight(w, d, h),
    weightEstimated: !weight || undefined,
    dims: { w, d, h },
    modes: modes.length ? modes : [{ name: 'Default', footprint: 1 }],
    gdtfGuid: String(ft.FixtureTypeID ?? ''),
    gdtfPath: path,
    powerW: powerW || undefined
  }
}

function estimateWeight(w: number, d: number, h: number) {
  return Math.round(w * d * h * 180 * 10) / 10
}

// ---------- GDTF Share list entry ----------
export interface ShareEntry {
  rid: number
  fixture: string
  longName?: string
  manufacturer: string
  revision: string
  uuid?: string
  rating?: string
  version?: string
  creator?: string
  uploader?: string
  lastModified?: number
  filesize?: number
  modes?: { name: string; dmxfootprint: number }[]
}

/** Keep the preferred file for each fixture ID in source order. */
export function mergeGdtfFiles(...groups: ReadonlyArray<readonly FixtureType[]>): FixtureType[] {
  const seen = new Set<string>()
  return groups.flat().filter((fixture) => {
    const id = (fixture.gdtfGuid || fixture.id).toUpperCase()
    if (!fixture.gdtfPath || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/** Keep GDTF pivots and mesh assets together rather than flattening them into one prop. */
async function readEmbeddedModel(zip: JSZip, geometries: object, models: Record<string, string>[],
  modes: { root: string; channels: { attribute: string; geometry: string }[] }[],
  size: ModelAsset['size'], id: string, name: string): Promise<ModelAsset | undefined> {
  const roots = children(geometries)
  const mode = modes[0]
  const root = roots.find(({ item }) => item.Name === mode?.root) ?? roots[0]
  if (!root) return
  const parts = new Map(models.map((model) => [model.Name, model]))
  const axes = new Map(mode?.channels.filter(({ attribute }) => attribute === 'Pan' || attribute === 'Tilt')
    .map(({ geometry, attribute }) => [geometry, attribute]))
  const files = new Set<string>()
  let count = 0
  const visit = ({ tag, item }: typeof root, chain: Set<object>, instance = false): FixtureModelNode | undefined => {
    if (chain.has(item) || chain.size >= 40 || ++count > 1024) return
    const expanded = new Set([...chain, item])
    const definition = item.Model ? parts.get(String(item.Model)) : undefined
    const file = definition?.File
    const mesh = file && !/[\\/]/.test(file) && zip.file('models/gltf/' + file + '.glb') ? file : undefined
    if (mesh) files.add(mesh)
    const nested = children(item).flatMap((child) => visit(child, expanded) ?? [])
    if (tag === 'GeometryReference') {
      const target = roots.find(({ item: source }) => source.Name === item.Geometry)
      const part = target && visit(target, expanded, true)
      if (part) nested.push(part)
    }
    return { name: axes.get(item.Name ?? '') ?? (tag === 'Beam' ? 'OpenRigEmitter' : String(item.Name ?? tag)),
      matrix: transform(instance ? undefined : item.Position).toArray(), mesh,
      meshSize: mesh && definition ? { x: Number(definition.Length), y: Number(definition.Width), z: Number(definition.Height) } : undefined,
      children: nested }
  }
  const tree = visit(root, new Set())
  if (!tree || !files.size) return
  const meshes: Record<string, string> = {}
  let sizeBytes = 0
  let hash = 2166136261
  for (const file of files) {
    const data = await zip.file('models/gltf/' + file + '.glb')!.async('uint8array')
    sizeBytes += data.length
    if (sizeBytes > 48_000_000) return
    if (data.length < 20 || new DataView(data.buffer, data.byteOffset).getUint32(0, true) !== 0x46546c67) return
    for (const byte of data) hash = Math.imul(hash ^ byte, 16777619)
    meshes[file] = base64(data)
  }
  for (const char of JSON.stringify(tree)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return { id: 'gdtf-model:' + id + ':' + (hash >>> 0).toString(16), name, format: 'glb', data: '', size,
    embedded: { root: tree, meshes } }
}
