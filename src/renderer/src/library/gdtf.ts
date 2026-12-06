import { readEmitterGeometry } from './fixtureEmitters'
import JSZip from 'jszip'
import { XMLParser } from 'fast-xml-parser'
import type { FixtureClass, FixtureType } from '../lib/types'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (n) => ['DMXMode', 'DMXChannel', 'Model', 'LogicalChannel'].includes(n) })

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
