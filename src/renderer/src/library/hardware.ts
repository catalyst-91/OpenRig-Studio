// Rigging hardware: roof attachments, truss attachments, motor/chain-block geometry and the
// vertical rig stack from roof steel down to the truss. Lengths are effective drops (incl. shackle).
// Figures are typical – check the actual hardware and its certificates.
import type { HoistObj } from '../lib/types'
import { findHoist } from './builtin'

export interface HardwareItem {
  id: string
  name: string
  drop: number // m effective drop added to the stack
  kg: number
  wllKg: number
  note?: string
}

export const ROOF_ATTACH: HardwareItem[] = [
  { id: 'none', name: 'Motor hook straight onto rig point', drop: 0, kg: 0, wllKg: 99999 },
  { id: 'eye', name: 'Eye / hard point + 3.25 t shackle', drop: 0.1, kg: 0.6, wllKg: 3250 },
  { id: 'beamclamp-2t', name: 'Beam clamp 2 t + shackle', drop: 0.18, kg: 4.2, wllKg: 2000 },
  { id: 'beamclamp-3t', name: 'Beam clamp 3 t + shackle', drop: 0.21, kg: 7.1, wllKg: 3000 },
  { id: 'rs-basket-1', name: 'Round sling 1 m basket over steel + shackle', drop: 0.45, kg: 1.2, wllKg: 2000, note: 'Basket on steel – protect sharp edges' },
  { id: 'rs-basket-2', name: 'Round sling 2 m basket over steel + shackle', drop: 0.95, kg: 1.8, wllKg: 2000 },
  { id: 'wr-basket-2', name: 'Wire rope 2 m basket + burlap + shackle', drop: 0.95, kg: 3.2, wllKg: 2000, note: 'Use burlap/softener on steel' },
  { id: 'stac-1', name: 'Steel (STAC) 1 m + shackle', drop: 1.05, kg: 2.1, wllKg: 2000 },
  { id: 'stac-2', name: 'Steel (STAC) 2 m + shackle', drop: 2.05, kg: 3.4, wllKg: 2000 },
  { id: 'custom', name: 'Custom (enter drop)', drop: 0.5, kg: 1, wllKg: 2000 }
]

export const TRUSS_ATTACH: HardwareItem[] = [
  { id: 'rs-choke-1', name: 'Round sling 1 m choked on top chord + shackle', drop: 0.35, kg: 0.9, wllKg: 1600, note: 'Choke reduces WLL to 80 %' },
  { id: 'rs-basket-1', name: 'Round sling 1 m basket round both top chords + shackle', drop: 0.4, kg: 0.9, wllKg: 2000 },
  { id: 'spanset-2', name: 'Spanset 2 m basket wrap + shackle', drop: 0.6, kg: 1.4, wllKg: 2000 },
  { id: 'truss-hanger', name: 'Truss hanger / swivel coupler + shackle', drop: 0.12, kg: 1.8, wllKg: 750 },
  { id: 'pickup', name: 'Pre-rig pickup / hook direct', drop: 0.05, kg: 0.3, wllKg: 1000 },
  { id: 'custom', name: 'Custom (enter drop)', drop: 0.3, kg: 1, wllKg: 1000 }
]

/** Closed height (hook to hook) and default fitted chain for each hoist type. */
export function motorSpec(typeId: string) {
  const t = findHoist(typeId)
  const head = typeId.startsWith('block') ? (t.capacityKg >= 2000 ? 0.48 : 0.36) : t.capacityKg <= 250 ? 0.45 : t.capacityKg <= 500 ? 0.55 : t.capacityKg <= 1000 ? 0.62 : 0.78
  return { headroom: t.id === 'deadhang' || t.id === 'tower-gs' ? 0 : head, lift: t.id === 'deadhang' ? 0 : 20, manual: typeId.startsWith('block') }
}

export interface RigSettings {
  steelZ: number // underside of roof steel / rig point, m
  roofItem: string
  roofDrop: number
  trussItem: string
  trussDrop: number
  lift: number // m of chain fitted to the motor
  mode: 'hook-up' | 'climbing'
}

export function defaultRig(h: HoistObj): RigSettings {
  const m = motorSpec(h.typeId)
  return {
    steelZ: Math.round(((h.hookHeight ?? h.pos.z + 2) + 0.45 + m.headroom) * 1000) / 1000,
    roofItem: 'rs-basket-1',
    roofDrop: 0.45,
    trussItem: 'rs-choke-1',
    trussDrop: 0.35,
    lift: m.lift,
    mode: 'hook-up'
  }
}

export interface StackLevel { label: string; z: number; len: number; kind: 'steel' | 'roof' | 'motor' | 'chain' | 'truss' | 'load' }
export interface RigStack {
  levels: StackLevel[]
  chainOut: number // m of chain between motor and truss attachment
  chainSpare: number // m left in the bag
  hardwareKg: number
  hookZ: number // motor bottom hook (top of the chain in hook-up mode)
  warnings: string[]
}

export function rigStack(h: HoistObj): RigStack | null {
  if (!h.rig || h.suspension === 'ground') return null
  const r = h.rig
  const m = motorSpec(h.typeId)
  const roof = ROOF_ATTACH.find((x) => x.id === r.roofItem) ?? ROOF_ATTACH[0]
  const tr = TRUSS_ATTACH.find((x) => x.id === r.trussItem) ?? TRUSS_ATTACH[0]
  const top = h.suspension === 'bridle2' ? h.apexZ ?? r.steelZ : r.steelZ
  const motorTop = top - r.roofDrop
  const hookZ = motorTop - m.headroom
  const loadTop = h.pos.z + r.trussDrop
  const chainOut = hookZ - loadTop
  const levels: StackLevel[] = [
    { label: h.suspension === 'bridle2' ? 'Bridle apex' : 'Roof steel / rig point', z: top, len: 0, kind: 'steel' },
    { label: roof.name, z: motorTop, len: r.roofDrop, kind: 'roof' },
    { label: `${findHoist(h.typeId).name}${r.mode === 'climbing' ? ' (climbing)' : ''}`, z: hookZ, len: m.headroom, kind: 'motor' },
    { label: 'Chain', z: loadTop, len: Math.max(0, chainOut), kind: 'chain' },
    { label: tr.name, z: h.pos.z, len: r.trussDrop, kind: 'truss' },
    { label: 'Truss top chord', z: h.pos.z, len: 0, kind: 'load' }
  ]
  if (r.mode === 'climbing') {
    // motor body rides on the truss; the chain is fixed at the roof attachment
    levels[2] = { label: 'Chain', z: h.pos.z + r.trussDrop + m.headroom, len: Math.max(0, chainOut), kind: 'chain' }
    levels[3] = { label: `${findHoist(h.typeId).name} (climbing)`, z: loadTop, len: m.headroom, kind: 'motor' }
  }
  const warnings: string[] = []
  if (chainOut < 0) warnings.push(`Stack is ${Math.round(-chainOut * 1000)} mm too long – the truss can't reach this trim. Shorten the attachments or lower the trim.`)
  else if (chainOut < 0.3) warnings.push('Less than 300 mm of chain out – no room to level the truss.')
  if (m.lift && chainOut > r.lift) warnings.push(`Needs ${chainOut.toFixed(2)} m of chain but only ${r.lift} m is fitted – add steel or use a longer-chain motor.`)
  return { levels, chainOut, chainSpare: m.lift ? r.lift - Math.max(0, chainOut) : 0, hardwareKg: roof.kg + tr.kg, hookZ, warnings }
}
