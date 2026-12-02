// Special-effect previz settings (lasers, cold sparks, CO2, flames, low fog, confetti) and their safety notes.
export type SfxKind = 'laser' | 'spark' | 'co2' | 'flame' | 'fog' | 'confetti'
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
}
export const SFX_DEFAULTS: Record<SfxKind, SfxSettings> = {
  laser: { kind: 'laser', on: false, colour: '#19ff4a', pattern: 'fan', count: 12, spread: 60, tilt: 8, reach: 30, speed: 1 },
  spark: { kind: 'spark', on: false, colour: '#ffcf6a', height: 3 },
  co2: { kind: 'co2', on: false, colour: '#eef3f8', height: 6, burst: 2, tilt: 0 },
  flame: { kind: 'flame', on: false, colour: '#ff8a1f', height: 5, burst: 1, tilt: 0 },
  fog: { kind: 'fog', on: false, colour: '#dfe6ee', reach2: 6, height: 0.4 },
  confetti: { kind: 'confetti', on: false, colour: '#ff3b6b', colour2: '#ffd34d', height: 12, burst: 1.5, tilt: 0 }
}
export const SFX_NOTES: Record<SfxKind, string> = {
  laser: 'Audience scanning needs a laser safety assessment (MPE) and local approval. Keep beams 3 m above any standing audience unless assessed.',
  spark: 'Cold-spark machines still heat their granules: keep the clearance the maker gives from drapes, scenery and people, and check the venue\'s detector plan.',
  co2: 'CO2 displaces oxygen in low, enclosed areas. Check ventilation, cylinder storage and restraint, and keep operators clear of the cold jet.',
  flame: 'Flame projectors need a licensed operator, local fire authority approval, safety distances from the maker (often 3–5 m sideways and well above the flame height) and an interlocked arming system.',
  fog: 'Low fog hides floor edges and steps: mark them, keep it off stairs and escape routes, and check the venue\'s detector plan. Dry-ice and LN2 fog displaces oxygen in pits and low spaces.',
  confetti: 'Use flame-retardant confetti, keep cannons clear of moving lights and heads, and plan the clean-up and any drains. Pressurised cannons need restraint.'
}
/** The previz effect a library item drives. */
const KIND_OF: Record<string, SfxKind> = { Laser: 'laser', 'Cold spark': 'spark', CO2: 'co2', Flame: 'flame', 'Low fog': 'fog', Confetti: 'confetti' }
export const sfxKindOf = (effectKind: string): SfxKind | undefined => KIND_OF[effectKind]
