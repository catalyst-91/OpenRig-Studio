// Special-effect previz settings (lasers, cold sparks, CO2) and their safety notes.
export type SfxKind = 'laser' | 'spark' | 'co2'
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
}
export const SFX_DEFAULTS: Record<SfxKind, SfxSettings> = {
  laser: { kind: 'laser', on: false, colour: '#19ff4a', pattern: 'fan', count: 12, spread: 60, tilt: 8, reach: 30, speed: 1 },
  spark: { kind: 'spark', on: false, colour: '#ffcf6a', height: 3 },
  co2: { kind: 'co2', on: false, colour: '#eef3f8', height: 6, burst: 2, tilt: 0 }
}
export const SFX_NOTES: Record<SfxKind, string> = {
  laser: 'Audience scanning needs a laser safety assessment (MPE) and local approval. Keep beams 3 m above any standing audience unless assessed.',
  spark: 'Cold-spark machines still heat their granules: keep the clearance the maker gives from drapes, scenery and people, and check the venue\'s detector plan.',
  co2: 'CO2 displaces oxygen in low, enclosed areas. Check ventilation, cylinder storage and restraint, and keep operators clear of the cold jet.'
}
/** The previz effect a library item drives. */
export const sfxKindOf = (effectKind: string): SfxKind | undefined => effectKind === 'Laser' ? 'laser' : effectKind === 'Cold spark' ? 'spark' : effectKind === 'CO2' ? 'co2' : undefined
