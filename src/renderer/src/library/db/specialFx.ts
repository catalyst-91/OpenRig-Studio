import type { Vec3 } from '../../lib/types'

export type EffectType = 'Haze' | 'Fog' | 'Snow & bubbles' | 'Pyrotechnic marker'
export interface SpecialEffect { id: string; name: string; kind: EffectType; source?: string; watts?: number; kg?: number; size?: Vec3 }

const antari = 'https://www.antari.com/ProductGuide/2026/2026ProductGuide.pdf'
const make = (id: string, name: string, kind: EffectType, watts?: number, source = antari, kg?: number, x = 0.5, y = 0.35, z = 0.3): SpecialEffect =>
  ({ id, name, kind, watts, source, kg, ...(kg !== undefined ? { size: { x, y, z } } : {}) })

export const SPECIAL_EFFECTS: SpecialEffect[] = [
  make('atme', 'MDG ATMe', 'Haze', 715, 'https://www.mdgfog.com/en/atme', 16.8, .685, .18, .30),
  make('theone', 'MDG theONE · generator', 'Fog', 1480, 'https://www.mdgfog.com/en/theone?market=1', 23, .25, .30, .61),
  make('stadium', 'Chauvet Amhaze Stadium', 'Haze', 2430, 'https://chauvetprofessional.com/wp-content/uploads/pdf/en/AMHAZESTADIUM.pdf', 17.4),
  make('vesuvio', 'Chauvet Vesuvio II', 'Fog', 2880, 'https://chauvetprofessional.com/product/vesuvio-ii/', 12.9, .495, .335, .239),
  make('z350', 'Antari Z-350 Fazer', 'Haze', 750, 'https://antari.com/products/z-350/', 8.7),
  make('z390', 'Antari Z-390', 'Haze', 1450),
  make('f7x', 'Antari F-7X', 'Fog', 1900),
  make('ft200', 'Antari FT-200', 'Fog', 1600),
  make('z800iii', 'Antari Z-800III', 'Fog', 800),
  make('z1000iii', 'Antari Z-1000III', 'Fog', 1000),
  make('z1200iii', 'Antari Z-1200III', 'Fog', 1200),
  make('z1500iii', 'Antari Z-1500III', 'Fog', 1500),
  make('z3000iii', 'Antari Z-3000III', 'Fog', 2500),
  make('s500', 'Antari S-500', 'Snow & bubbles', 900, 'https://antari.com/products/s-500/', 37.2, .592, .551, .651),
  make('s600', 'Antari S-600', 'Snow & bubbles', 1200),
  make('sw250', 'Antari SW-250', 'Snow & bubbles', 900),
  make('b200', 'Antari B-200', 'Snow & bubbles', 120),
  { id: 'pyro-stage', name: 'Stage pyrotechnic location', kind: 'Pyrotechnic marker' },
  { id: 'pyro-aerial', name: 'Aerial effect location', kind: 'Pyrotechnic marker' },
  { id: 'pyro-custom', name: 'Custom pyrotechnic location', kind: 'Pyrotechnic marker' }
]
