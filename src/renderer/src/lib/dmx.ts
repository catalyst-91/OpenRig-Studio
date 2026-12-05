import { isSurfBar } from '../library/fixtureEmitters'
// DMX state for the visualiser: network input (Art-Net / sACN), local programmer (faders), Art-Net output.
import { create } from 'zustand'
import type { FixtureObj, FixtureType } from './types'

export interface DmxState {
  live: boolean // drive the visualiser from DMX
  input: Record<number, Uint8Array>
  prog: Record<number, Uint8Array> // programmer values
  progMask: Record<number, Uint8Array> // 1 where programmer owns the channel
  frame: number
  output: { enabled: boolean; target: string; universes: number[] }
  listen: { artnet: boolean; sacn: boolean }
  set: (p: Partial<DmxState>) => void
}

export const useDmx = create<DmxState>((set) => ({
  live: false,
  input: {},
  prog: {},
  progMask: {},
  frame: 0,
  output: { enabled: false, target: '2.255.255.255', universes: [1] },
  listen: { artnet: true, sacn: true },
  set: (p) => set(p)
}))

let unsub: (() => void) | null = null
export function attachDmxInput() {
  unsub?.()
  unsub = window.api.onDmx((f) => {
    const s = useDmx.getState()
    const input = { ...s.input }
    for (const [u, arr] of Object.entries(f)) input[Number(u)] = Uint8Array.from(arr)
    useDmx.setState({ input, frame: s.frame + 1 })
  })
}

export function channelValue(u: number, ch: number): number {
  const s = useDmx.getState()
  if (s.progMask[u]?.[ch - 1]) return s.prog[u][ch - 1]
  return s.input[u]?.[ch - 1] ?? 0
}

export function setProg(u: number, ch: number, v: number) {
  const s = useDmx.getState()
  const prog = { ...s.prog, [u]: s.prog[u] ? Uint8Array.from(s.prog[u]) : new Uint8Array(512) }
  const mask = { ...s.progMask, [u]: s.progMask[u] ? Uint8Array.from(s.progMask[u]) : new Uint8Array(512) }
  prog[u][ch - 1] = Math.max(0, Math.min(255, Math.round(v)))
  mask[u][ch - 1] = 1
  useDmx.setState({ prog, progMask: mask, frame: s.frame + 1 })
  pushOutput(u)
}

export function clearProg() {
  useDmx.setState((s) => ({ prog: {}, progMask: {}, frame: s.frame + 1 }))
  useDmx.getState().output.universes.forEach(pushOutput)
}

export function pushOutput(u: number) {
  const s = useDmx.getState()
  if (!s.output.enabled || !s.output.universes.includes(u)) return
  const buf = new Uint8Array(512)
  for (let i = 1; i <= 512; i++) buf[i - 1] = channelValue(u, i)
  window.api.dmxSendArtnet(s.output.target, u, buf)
}

// ---------- channel role mapping ----------
export type Role = 'dimmer' | 'dimmerFine' | 'pan' | 'panFine' | 'tilt' | 'tiltFine' | 'red' | 'green' | 'blue' | 'white' | 'amber' | 'zoom' | 'shutter' | 'cto' | 'other'

export function roleOf(name: string): Role {
  const n = name.toLowerCase().replace(/[\s_-]+/g, '')
  if (/^dimmer(fine|16|lsb)|^intensityfine/.test(n)) return 'dimmerFine'
  if (/^(dimmer|intensity|master)/.test(n)) return 'dimmer'
  if (/^panfine|^pan(lsb|16)/.test(n)) return 'panFine'
  if (/^pan(?!.*(speed|rot|mode))/.test(n)) return 'pan'
  if (/^tiltfine|^tilt(lsb|16)/.test(n)) return 'tiltFine'
  if (/^tilt(?!.*(speed|mode))/.test(n)) return 'tilt'
  if (/coloradd(r|red)$|colorrgbred|^red$|^r$|colorr$/.test(n)) return 'red'
  if (/coloradd(g|green)$|colorrgbgreen|^green$|^g$|colorg$/.test(n)) return 'green'
  if (/coloradd(b|blue)$|colorrgbblue|^blue$|^b$|colorb$/.test(n)) return 'blue'
  if (/coloradd(w|white)$|^white$|^w$/.test(n)) return 'white'
  if (/coloradd(a|amber)$|^amber$/.test(n)) return 'amber'
  if (/^zoom/.test(n)) return 'zoom'
  if (/^shutter|^strobe/.test(n)) return 'shutter'
  if (/^cto/.test(n)) return 'cto'
  return 'other'
}

export interface ChannelMap {
  roles: Partial<Record<Role, number>> // offset 0-based within footprint
  pixels: { name: string; roles: ChannelMap['roles'] }[]
  footprint: number
  names: string[]
}

const channelMaps = new WeakMap<FixtureType, Map<string, ChannelMap>>()

export function channelMap(ft: FixtureType | undefined, mode: string): ChannelMap {
  if (!ft) return buildChannelMap(ft, mode)
  let maps = channelMaps.get(ft)
  if (!maps) {
    maps = new Map()
    channelMaps.set(ft, maps)
  }
  let map = maps.get(mode)
  if (!map) {
    map = buildChannelMap(ft, mode)
    maps.set(mode, map)
  }
  return map
}

function buildChannelMap(ft: FixtureType | undefined, mode: string): ChannelMap {
  const m = ft?.modes.find((x) => x.name === mode) ?? ft?.modes[0]
  const fp = m?.footprint ?? 1
  const surf = isSurfBar(ft)
  const fallbackPixels = surf && fp === 56 ? Array.from({ length: 12 }, (_, index) => ({
    name: 'Pixel ' + (index + 1),
    channels: ['Red', 'Green', 'Blue', 'White'].map((attribute, c) => ({ attribute, offsets: [8 + index * 4 + c] })),
  })) : []
  const profile = m?.pixels?.length && (!fallbackPixels.length || m.pixels.length === 12) ? m.pixels : fallbackPixels
  const names = fallbackPixels.length && profile === fallbackPixels
    ? ['Tilt', 'Tilt fine', 'Tilt speed', 'Zoom', 'Dimmer', 'Dimmer fine', 'Strobe', 'Reset',
      ...profile.flatMap((pixel) => pixel.channels.map((channel) => pixel.name + ' ' + channel.attribute))]
    : m?.channels?.some((name) => roleOf(name) !== 'other') ? m.channels
      : surf && fp === 18 ? ['Tilt', 'Tilt fine', 'Tilt speed', 'Zoom', 'Dimmer', 'Dimmer fine', 'Strobe',
        'Red', 'Green', 'Blue', 'White', 'Effect', 'Speed', 'Direction', 'Foreground colour', 'Background colour', 'Background level', 'Reset']
        : m?.channels?.length ? m.channels : guessGeneric(ft, fp)
  const pixelOffsets = new Set(profile.flatMap((pixel) => pixel.channels.flatMap((channel) => channel.offsets)))
  const pixels = profile.map(({ name, channels }) => {
    const roles: ChannelMap['roles'] = {}
    for (const { attribute, offsets } of channels) {
      const role = roleOf(attribute)
      if (role === 'other') continue
      roles[role] ??= offsets[0]
      if (offsets[1] != null && (role === 'dimmer' || role === 'pan' || role === 'tilt')) roles[(role + 'Fine') as Role] ??= offsets[1]
    }
    return { name, roles }
  })
  const roles: ChannelMap['roles'] = {}
  names.forEach((n, i) => {
    if (pixelOffsets.has(i)) return
    const r = roleOf(n)
    if (r !== 'other' && roles[r] == null) roles[r] = i
  })
  return { roles, pixels, footprint: fp, names }
}

function guessGeneric(ft: FixtureType | undefined, fp: number): string[] {
  // sensible defaults for generic fixtures without channel lists
  if (ft?.cls === 'moving') return ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'Speed', 'Dimmer', 'Shutter', 'Red', 'Green', 'Blue', 'White', 'Zoom', ...Array.from({ length: Math.max(0, fp - 12) }, (_, i) => `Ch${i + 13}`)].slice(0, fp)
  if (fp >= 7) return ['Dimmer', 'Red', 'Green', 'Blue', 'White', 'Shutter', 'Zoom', ...Array.from({ length: fp - 7 }, (_, i) => `Ch${i + 8}`)]
  if (fp >= 4) return ['Dimmer', 'Red', 'Green', 'Blue', ...Array.from({ length: fp - 4 }, (_, i) => `Ch${i + 5}`)]
  if (fp === 3) return ['Red', 'Green', 'Blue']
  return Array.from({ length: fp }, (_, i) => (i === 0 ? 'Dimmer' : `Ch${i + 1}`))
}

export interface LiveLook {
  intensity: number
  color: string
  pan: number
  tilt: number
  zoom?: number
  pixels?: ({ intensity: number; color: string; pan?: number; tilt?: number; zoom?: number } | undefined)[]
}

const PAN_RANGE = 540
const TILT_RANGE = 270

export function lookFromDmx(f: FixtureObj, ft: FixtureType | undefined): LiveLook | null {
  if (!f.address) return null
  const map = channelMap(ft, f.mode)
  const at = (r: Role, roles = map.roles) => {
    const offset = roles[r]
    return offset == null || f.address + offset > 512 ? undefined : channelValue(f.universe, f.address + offset)
  }
  const fine = (r: Role, fr: Role, roles = map.roles) => {
    const coarse = at(r, roles)
    if (coarse == null) return undefined
    const low = at(fr, roles)
    return low == null ? coarse / 255 : (coarse * 256 + low) / 65535
  }
  const mix = (roles: ChannelMap['roles']) => {
    const r = at('red', roles), g = at('green', roles), b = at('blue', roles)
    const white = at('white', roles), amber = at('amber', roles)
    if ([r, g, b, white, amber].every((value) => value == null)) return undefined
    const w = white ?? 0, a = amber ?? 0
    const rgb = [Math.min(255, (r ?? 0) + w + a), Math.min(255, (g ?? 0) + w + a * .6), Math.min(255, (b ?? 0) + w)]
    const max = Math.max(...rgb)
    return { intensity: max / 255, color: '#' + rgb.map((n) => Math.round((n / (max || 1)) * 255).toString(16).padStart(2, '0')).join('') }
  }
  const surf = isSurfBar(ft)
  const shutter = at('shutter')
  const closed = shutter != null && shutter < 8 && !surf
  const dim = fine('dimmer', 'dimmerFine')
  const master = mix(map.roles)
  const intensity = closed ? 0 : (dim ?? (master || map.pixels.length ? 1 : 0)) * (master?.intensity ?? 1)
  const color = master?.color ?? '#ffffff'
  const base = ft?.beamAngle ?? 20
  const zoomAngle = (value: number) => surf ? 40 - value / 255 * 37 : base * .4 + value / 255 * base * 1.6
  const pixels = map.pixels.map(({ roles }) => {
    if (!Object.keys(roles).length) return undefined
    const local = mix(roles)
    const level = fine('dimmer', 'dimmerFine', roles) ?? 1
    const shutter = at('shutter', roles)
    const pan = fine('pan', 'panFine', roles), tilt = fine('tilt', 'tiltFine', roles)
    const zoom = at('zoom', roles)
    return { intensity: shutter != null && shutter < 8 ? 0 : intensity * level * (local?.intensity ?? 1),
      color: local?.color ?? color, pan: pan == null ? undefined : (pan - .5) * PAN_RANGE,
      tilt: tilt == null ? undefined : (tilt - .5) * TILT_RANGE, zoom: zoom == null ? undefined : zoomAngle(zoom) }
  })
  const pan = fine('pan', 'panFine')
  const tilt = fine('tilt', 'tiltFine')
  const zoom = at('zoom')
  return {
    intensity: pixels.length ? Math.max(...pixels.map((pixel) => pixel?.intensity ?? intensity)) : intensity,
    color, pixels: pixels.length ? pixels : undefined,
    pan: pan != null ? (pan - .5) * PAN_RANGE : f.pan,
    tilt: tilt != null ? (tilt - .5) * (surf ? 220 : TILT_RANGE) : f.tilt,
    zoom: zoom == null ? undefined : zoomAngle(zoom),
  }
}
