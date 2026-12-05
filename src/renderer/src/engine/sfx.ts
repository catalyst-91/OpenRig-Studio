// Special-effect previz settings (lasers, cold sparks, CO2, flames, low fog, confetti) and their safety notes.
export type SfxKind = 'laser' | 'spark' | 'co2' | 'flame' | 'fog' | 'haze' | 'low-fog' | 'confetti'
export interface SfxSettings {
  kind: SfxKind
  on: boolean
  colour?: string
  /** lasers */
  pattern?: 'fan' | 'beam' | 'tunnel' | 'sheet'
  count?: number
  spread?: number // degrees
  tilt?: number // degrees up from horizontal (lasers) or towards the audience (jets)
  reach?: number // m
  speed?: number
  /** sparks and CO2: plume height, m; CO2 burst length, s */
  height?: number
  burst?: number
  /** fog: how far the low fog spreads, m; confetti: second colour */
  reach2?: number
  colour2?: string
  triggerChannel?: number // 1-based preview input
  triggerThreshold?: number
  output?: number // percent of the preview output
}
export const SFX_DEFAULTS: Record<SfxKind, SfxSettings> = {
  laser: { kind: 'laser', on: false, colour: '#19ff4a', pattern: 'fan', count: 12, spread: 60, tilt: 8, reach: 30, speed: 1 },
  spark: { kind: 'spark', on: false, colour: '#ffcf6a', height: 3 },
  co2: { kind: 'co2', on: false, colour: '#eef3f8', height: 6, burst: 2, tilt: 0 },
  flame: { kind: 'flame', on: false, colour: '#ff8a1f', height: 5, burst: 1, tilt: 0 },
  fog: { kind: 'fog', on: false, colour: '#dfe6ee', reach2: 6, height: 1.5, spread: 65, tilt: 0, output: 100 },
  haze: { kind: 'haze', on: false, colour: '#dfe6ee', reach2: 9, height: 2.5, spread: 80, tilt: 12, output: 100 },
  'low-fog': { kind: 'low-fog', on: false, colour: '#dfe6ee', reach2: 6, height: 0.4, spread: 135, tilt: 0, output: 100 },
  confetti: { kind: 'confetti', on: false, colour: '#ff3b6b', colour2: '#ffd34d', height: 12, burst: 1.5, tilt: 0 }
}
export const SFX_NOTES: Record<SfxKind, string> = {
  laser: 'Audience scanning needs a laser safety assessment (MPE) and local approval. Keep beams 3 m above any standing audience unless assessed.',
  spark: 'Cold-spark machines still heat their granules: keep the clearance the maker gives from drapes, scenery and people, and check the venue\'s detector plan.',
  co2: 'CO2 displaces oxygen in low, enclosed areas. Check ventilation, cylinder storage and restraint, and keep operators clear of the cold jet.',
  flame: 'Flame projectors need a licensed operator, local fire authority approval, safety distances from the maker (often 3–5 m sideways and well above the flame height) and an interlocked arming system.',
  haze: 'Room haze is a visual estimate. Check the venue’s ventilation and detector plan.',
  fog: 'Fog can obscure exits and sight lines. Check the venue’s detector plan.',
  'low-fog': 'Low fog hides floor edges and steps: mark them, keep it off stairs and escape routes, and check the venue\'s detector plan. Dry-ice and LN2 fog displaces oxygen in pits and low spaces.',
  confetti: 'Use flame-retardant confetti, keep cannons clear of moving lights and heads, and plan the clean-up and any drains. Pressurised cannons need restraint.'
}
/** The previz effect a library item drives. */
const KIND_OF: Record<string, SfxKind> = { Laser: 'laser', 'Cold spark': 'spark', CO2: 'co2', Flame: 'flame', Haze: 'haze', Fog: 'fog', 'Low fog': 'low-fog', Confetti: 'confetti' }
export const sfxKindOf = (effectKind: string): SfxKind | undefined => KIND_OF[effectKind]

export const stageAirEffect = (name: string): SfxKind | undefined => {
  const label = name.replace(/ \d+$/, '')
  if (label === 'Hazer') return 'haze'
  if (label === 'Fog machine') return 'fog'
  if (label === 'Low fog machine') return 'low-fog'
}

export interface RoomHazeSettings {
  volumeM3: number
  halfLifeS: number
}
export const ROOM_HAZE_DEFAULTS: RoomHazeSettings = { volumeM3: 3000, halfLifeS: 60 }

export const isAirEffect = (kind: SfxKind) => kind === 'co2' || kind === 'fog' || kind === 'low-fog' || kind === 'haze'
export const effectLevel = (effect: SfxSettings) => Math.max(0, Math.min(1, (effect.output ?? 100) / 100))

export function roomHazeRate(effect: SfxSettings, secondsSinceTrigger: number) {
  switch (effect.kind) {
    case 'haze': return .026 * effectLevel(effect)
    case 'fog': return .045 * effectLevel(effect)
    case 'low-fog': return .004 * effectLevel(effect)
    case 'co2': return secondsSinceTrigger < (effect.burst ?? 2) ? .009 * effectLevel(effect) : 0
    default: return 0
  }
}

export function advanceRoomHaze(level: number, seconds: number, rate: number, settings: RoomHazeSettings) {
  const clearance = Math.log(2) / Math.max(1, settings.halfLifeS)
  const retained = Math.exp(-seconds * clearance)
  const concentration = level * retained + rate * (3000 / Math.max(1, settings.volumeM3)) * (1 - retained) / clearance
  return Math.max(0, Math.min(1, concentration))
}
