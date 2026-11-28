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
  footprint: number
  names: string[]
}

export function channelMap(ft: FixtureType | undefined, mode: string): ChannelMap {
  const m = ft?.modes.find((x) => x.name === mode) ?? ft?.modes[0]
  const fp = m?.footprint ?? 1
  const names = m?.channels?.length ? m.channels : guessGeneric(ft, fp)
  const roles: ChannelMap['roles'] = {}
  names.forEach((n, i) => {
    const r = roleOf(n)
    if (r !== 'other' && roles[r] == null) roles[r] = i
  })
  return { roles, footprint: fp, names }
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
}

const PAN_RANGE = 540
const TILT_RANGE = 270

export function lookFromDmx(f: FixtureObj, ft: FixtureType | undefined): LiveLook | null {
  if (!f.address) return null
  const map = channelMap(ft, f.mode)
  const at = (r: Role) => (map.roles[r] != null ? channelValue(f.universe, f.address + map.roles[r]!) : undefined)
  const fine = (r: Role, fr: Role) => {
    const c = at(r)
    if (c == null) return undefined
    const lo = at(fr) ?? 0
    return (c * 256 + lo) / 65535
  }
  const dim = fine('dimmer', 'dimmerFine')
  const r = at('red'), g = at('green'), b = at('blue'), w = at('white') ?? 0, a = at('amber') ?? 0
  const hasColor = r != null || g != null || b != null
  let R = 255, G = 255, B = 255
  if (hasColor) {
    R = Math.min(255, (r ?? 0) + w + a)
    G = Math.min(255, (g ?? 0) + w + a * 0.6)
    B = Math.min(255, (b ?? 0) + w)
  }
  const shutter = at('shutter')
  const closed = shutter != null && shutter < 8
  let intensity = dim != null ? dim : hasColor ? Math.max(R, G, B) / 255 : 0
  if (closed) intensity = 0
  if (hasColor && dim == null) {
    const mx = Math.max(R, G, B, 1)
    R = (R / mx) * 255
    G = (G / mx) * 255
    B = (B / mx) * 255
  }
  const pan = fine('pan', 'panFine')
  const tilt = fine('tilt', 'tiltFine')
  const zoom = at('zoom')
  const base = ft?.beamAngle ?? 20
  return {
    intensity,
    color: `#${[R, G, B].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`,
    pan: pan != null ? (pan - 0.5) * PAN_RANGE : f.pan,
    tilt: tilt != null ? (tilt - 0.5) * TILT_RANGE : f.tilt,
    zoom: zoom != null ? base * 0.4 + (zoom / 255) * base * 1.6 : undefined
  }
}
