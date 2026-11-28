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
  const modes = (ft.DMXModes?.DMXMode ?? []).map((m: Record<string, unknown>) => {
    const chans = ((m.DMXChannels as Record<string, unknown>)?.DMXChannel ?? []) as Record<string, unknown>[]
    let footprint = 0
    const slots: Record<number, string> = {}
    for (const c of chans) {
      const off = String(c.Offset ?? '')
      const lc = (c.LogicalChannel as Record<string, unknown>[] | undefined)?.[0]
      const attr = String(lc?.Attribute ?? c.Name ?? '')
      if (off && off !== 'None') {
        const nums = off.split(',').map(Number).filter((n) => !isNaN(n))
        footprint = Math.max(footprint, ...nums)
        nums.forEach((n, i) => (slots[n] = i === 0 ? attr : `${attr} fine`))
      }
    }
    const names = Array.from({ length: footprint }, (_, i) => slots[i + 1] ?? `Ch${i + 1}`)
    return { name: String(m.Name), footprint: footprint || chans.length, channels: names }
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
    weightKg: weight || estimateWeight(w, d, h),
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

// ---------- RigFrame JSON catalogue → FixtureType ----------
interface RfLoad {
  brand: string
  label?: string
  short_name?: string
  description?: string
  class?: { motion?: string; optics?: string; form?: string }
  weight_kg?: number
  width_m?: number
  length_m?: number
  height_m?: number
  gdtf_guid?: string
  key: string
  channel_layout?: string[]
}

export function fromRigFrame(l: RfLoad): FixtureType {
  const optics = (l.class?.optics ?? '').toLowerCase()
  const motion = l.class?.motion ?? ''
  let cls: FixtureClass = classify(`${l.label ?? ''} ${optics} ${l.class?.form ?? ''}`)
  if (motion === 'moving head') cls = 'moving'
  const modes = (l.channel_layout ?? []).map((s) => {
    const [name, fp, chans] = s.split('\t')
    return { name, footprint: Number(fp) || 1, channels: chans ? chans.split('|') : undefined }
  })
  return {
    id: `rigframe:${l.key}`,
    source: 'rigframe',
    manufacturer: l.brand,
    name: (l.label ?? l.short_name ?? l.key).trim(),
    shortName: l.short_name,
    cls,
    weightKg: l.weight_kg ?? 10,
    dims: { w: l.length_m ?? 0.3, d: l.width_m ?? 0.3, h: l.height_m ?? 0.4 },
    modes: modes.length ? modes : [{ name: 'Default', footprint: 1 }],
    gdtfGuid: l.gdtf_guid
  }
}

// ---------- GDTF Share list entry ----------
export interface ShareEntry {
  rid: number
  fixture: string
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
