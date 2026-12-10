import { speakerSpecs, trussSpecs } from './specRegistry'
import { DB_TRUSSES } from './db/trusses'
// Built-in reference data. Weights and dimensions are taken from typical published figures and are
// APPROXIMATE. Always confirm against the manufacturer's current data sheets / rigging software
// (Soundvision, ArrayCalc, MAPP 3D, EASE Focus, manufacturer truss load tables) before rigging.
import type { FixtureType, HoistType, SpeakerType, TrussType } from '../lib/types'
import { DB_SPEAKERS, BUILTIN_BUMPER_RIG, BUILTIN_RIGGING } from './db/speakers'

const box = (
  id: string, maker: string, model: string, depth: number, spacing: number, chordD: number, chordT: number,
  braceD: number, kgm: number, M: number, V: number
): TrussType => ({ id, maker, model, shape: 'box', depth, chordSpacing: spacing, chordD, chordT, braceD, weightPerM: kgm, allowMoment: M, allowShear: V, indicative: true })
const tri = (
  id: string, maker: string, model: string, depth: number, spacing: number, chordD: number, chordT: number,
  braceD: number, kgm: number, M: number, V: number
): TrussType => ({ id, maker, model, shape: 'tri', depth, chordSpacing: spacing, chordD, chordT, braceD, weightPerM: kgm, allowMoment: M, allowShear: V, indicative: true })

// Layout catalogue entries without manufacturer load tables.
const layoutTruss = (t: Omit<TrussType, 'allowMoment' | 'allowShear' | 'layoutOnly'>): TrussType =>
  ({ ...t, allowMoment: 0, allowShear: 0, layoutOnly: true })

export const TRUSS_TYPES: TrussType[] = [
  // Prolyte X-H30 user manual, part 2 (July 2023). Average self-weight per metre.
  layoutTruss({ id: 'prolyte-x30l', maker: 'Prolyte', model: 'X30L ladder', shape: 'ladder', depth: 0.29, chordSpacing: 0.239, chordD: 0.051, chordT: 0.002, braceD: 0.016, weightPerM: 2.5 }),
  layoutTruss({ id: 'prolyte-x30d', maker: 'Prolyte', model: 'X30D triangle', shape: 'tri', depth: 0.258, width: 0.29, chordSpacing: 0.239, chordD: 0.051, chordT: 0.002, braceD: 0.016, weightPerM: 3.8 }),
  layoutTruss({ id: 'prolyte-x30v', maker: 'Prolyte', model: 'X30V box', shape: 'box', depth: 0.29, chordSpacing: 0.239, chordD: 0.051, chordT: 0.002, braceD: 0.016, weightPerM: 5.1 }),
  // Eurotruss FD32/FD33 specifications and Global Truss F32100 product data.
  layoutTruss({ id: 'eurotruss-fd32', maker: 'Eurotruss', model: 'FD32 ladder', shape: 'ladder', depth: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 3, loadTableUrl: 'https://www.eurotruss.com/wp-content/uploads/2016/04/FD32-Ladder-Truss-Eurotruss-1.pdf' }),
  layoutTruss({ id: 'eurotruss-fd33', maker: 'Eurotruss', model: 'FD33 triangle', shape: 'tri', depth: 0.258, width: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 4.5, loadTableUrl: 'https://www.eurotruss.com/wp-content/uploads/2016/04/FD33-Triangle-Truss-Eurotruss.pdf' }),
  layoutTruss({ id: 'global-f32', maker: 'Global Truss', model: 'F32 ladder', shape: 'ladder', depth: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 2.5 }),
  // Prolyte and Global Truss sizes and weights follow the sourced catalogue records. Their moment and shear limits stay indicative.
  box('prolyte-h30v', 'Prolyte', 'H30V (287 mm box)', 0.287, 0.239, 0.048, 0.003, 0.016, 6.3, 9.5, 6.5),
  box('prolyte-h40v', 'Prolyte', 'H40V (387 mm box)', 0.387, 0.339, 0.048, 0.003, 0.02, 6.9, 15.5, 7.5),
  box('prolyte-s52v', 'Prolyte', 'S52V (530 mm box)', 0.53, 0.47, 0.05, 0.004, 0.03, 15, 36, 14),
  box('global-f34', 'Global Truss', 'F34 (290 mm box)', 0.29, 0.24, 0.05, 0.002, 0.02, 6.0, 8.7, 6.0),
  box('global-f44', 'Global Truss', 'F44 (400 mm box)', 0.4, 0.35, 0.05, 0.002, 0.025, 6.7, 14, 7.0),
  layoutTruss({ id: 'global-f45-five', maker: 'Global Truss', model: 'F45 five-chord (400 mm)', shape: 'box',
    fifthChord: true, depth: .4, chordSpacing: .35, chordD: .05, chordT: .004, braceD: .025, weightPerM: 14.22,
    loadTableUrl: 'https://shop.globaltruss.de/out/media/download/globaltruss/Datasheet_F45_E.pdf' }),
  box('global-f45', 'Global Truss', 'Legacy heavy box (390 mm)', 0.39, 0.34, 0.05, 0.004, 0.02, 9.5, 22, 10),
  { ...box('eurotruss-fd34', 'Eurotruss', 'FD34 (290 mm box)', 0.29, 0.24, 0.05, 0.002, 0.02, 6, 9.0, 6.0), loadTableUrl: 'https://www.eurotruss.com/wp-content/uploads/2016/04/FD34-Square-Truss-Eurotruss.pdf' },
  box('eurotruss-hd44', 'Eurotruss', 'HD44 (400 mm box)', 0.4, 0.35, 0.05, 0.003, 0.02, 8.8, 20, 9.5),
  box('tomcat-12', 'Tomcat', '12" x 12" Box', 0.305, 0.254, 0.051, 0.0032, 0.019, 5.8, 11, 7),
  box('tomcat-20x20', 'Tomcat', '20.5" x 20.5" Box', 0.52, 0.47, 0.051, 0.0048, 0.025, 13, 40, 15),
  box('tyler-gt', 'Tyler Truss', 'GT (Pre-rig)', 0.76, 0.66, 0.051, 0.0048, 0.025, 29, 80, 25),
  { ...tri('global-f33', 'Global Truss', 'F33 (290 mm triangle)', 0.257, 0.24, 0.05, 0.002, 0.02, 4.8, 4.7, 4.0), width: 0.29 },
  { ...tri('prolyte-h30d', 'Prolyte', 'H30D (287 mm triangle)', 0.255, 0.239, 0.048, 0.003, 0.016, 5, 6.0, 4.5), width: 0.287 },
  layoutTruss({ id: 'prolyte-h30l', maker: 'Prolyte', model: 'H30L ladder', shape: 'ladder', depth: 0.287, chordSpacing: 0.239, chordD: 0.048, chordT: 0.003, braceD: 0.016, weightPerM: 3.1 }),
  layoutTruss({ id: 'milos-m290-quatro', maker: 'Milos', model: 'M290 Quatro', shape: 'box', depth: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 0 }),
  layoutTruss({ id: 'milos-m290-trio', maker: 'Milos', model: 'M290 Trio', shape: 'tri', depth: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 0 }),
  layoutTruss({ id: 'generic-pole-50', maker: 'Generic', model: '50 mm pole', shape: 'pole', depth: .05, chordSpacing: 0,
    chordD: .05, chordT: .003, braceD: 0, weightPerM: 0 }),
  ...DB_TRUSSES,
  layoutTruss({ id: 'milos-m290-duo', maker: 'Milos', model: 'M290 Duo', shape: 'ladder', depth: 0.29, chordSpacing: 0.24, chordD: 0.05, chordT: 0.002, braceD: 0.02, weightPerM: 0 })
]

export const HOIST_TYPES: HoistType[] = [
  { id: 'h250-d8p', name: '250 kg chain hoist D8+', capacityKg: 250, bodyKg: 22, chainKgPerM: 0.9, standard: 'D8+' },
  { id: 'h500-d8p', name: '500 kg chain hoist D8+', capacityKg: 500, bodyKg: 32, chainKgPerM: 1.1, standard: 'D8+' },
  { id: 'h1000-d8p', name: '1000 kg chain hoist D8+', capacityKg: 1000, bodyKg: 48, chainKgPerM: 1.7, standard: 'D8+' },
  { id: 'h2000-d8p', name: '2000 kg chain hoist D8+', capacityKg: 2000, bodyKg: 62, chainKgPerM: 3.1, standard: 'D8+' },
  { id: 'h500-c1', name: '500 kg chain hoist BGV-C1', capacityKg: 500, bodyKg: 38, chainKgPerM: 1.1, standard: 'BGV-C1' },
  { id: 'h1000-c1', name: '1000 kg chain hoist BGV-C1', capacityKg: 1000, bodyKg: 55, chainKgPerM: 1.7, standard: 'BGV-C1' },
  { id: 'h250-c1', name: '250 kg chain hoist BGV-C1', capacityKg: 250, bodyKg: 26, chainKgPerM: 0.9, standard: 'BGV-C1' },
  { id: 'h500-d8p-16', name: '500 kg chain hoist D8+, 16 m/min', capacityKg: 500, bodyKg: 40, chainKgPerM: 1.1, standard: 'D8+', speedMpm: 16 },
  { id: 'vs-250-c1', name: 'Variable-speed automation hoist 250 kg (Kinesys, Movecat or similar)', capacityKg: 250, bodyKg: 45, chainKgPerM: 0.9, standard: 'BGV-C1', maxSpeedMpm: 24 },
  { id: 'vs-500-c1', name: 'Variable-speed automation hoist 500 kg (Kinesys, Movecat or similar)', capacityKg: 500, bodyKg: 58, chainKgPerM: 1.1, standard: 'BGV-C1', maxSpeedMpm: 24 },
  { id: 'vs-1000-c1', name: 'Variable-speed automation hoist 1000 kg (Kinesys, Movecat or similar)', capacityKg: 1000, bodyKg: 75, chainKgPerM: 1.7, standard: 'BGV-C1', maxSpeedMpm: 12 },
  { id: 'block-500', name: '500 kg manual chain block', capacityKg: 500, bodyKg: 9, chainKgPerM: 1.6, standard: 'D8', manual: true },
  { id: 'block-1000', name: '1000 kg manual chain block', capacityKg: 1000, bodyKg: 12, chainKgPerM: 2.2, standard: 'D8', manual: true },
  { id: 'block-2000', name: '2000 kg manual chain block', capacityKg: 2000, bodyKg: 20, chainKgPerM: 3.6, standard: 'D8', manual: true },
  { id: 'deadhang', name: 'Dead hang (steel only)', capacityKg: 2000, bodyKg: 2, chainKgPerM: 0, standard: 'D8' },
  { id: 'tower-gs', name: 'Ground support tower', capacityKg: 1000, bodyKg: 120, chainKgPerM: 0, standard: 'D8' },
  // Maker's figures, each matching its catalogue record. The closed height is not published and stays an estimate.
  ...([['prolyte:prolyft-250', 'Prolyft', 250, 21, .53], ['prolyte:prolyft-500', 'Prolyft', 500, 24, .78], ['prolyte:prolyft-1000', 'Prolyft', 1000, 43, 1.39], ['prolyte:prolyft-2000', 'Prolyft', 2000, 45, 2.78],
    ['chainmaster:SB1.1/16B', 'ChainMaster', 250, 15, .35], ['chainmaster:SK030/76U', 'ChainMaster', 500, 20, .59], ['chainmaster:SK070/76U', 'ChainMaster', 1000, 37, 1.3], ['chainmaster:SB8.2/14U', 'ChainMaster', 2000, 68, 2.85]] as const)
    .map(([partId, maker, capacityKg, bodyKg, chainKgPerM]): HoistType => ({ id: maker.toLowerCase() + '-' + capacityKg, name: maker + ' ' + capacityKg + ' kg D8+', capacityKg, bodyKg, chainKgPerM, standard: 'D8+', speedMpm: 4, partId }))
]

const la = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number, maxSplay: number, bumperId?: string): SpeakerType =>
  ({ id, maker, model, kind: 'line-array', weightKg: kg, dims: { w, h, d }, maxSplay, minSplay: 0, bumperId, approx: true })
const sub = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number): SpeakerType =>
  ({ id, maker, model, kind: 'sub', weightKg: kg, dims: { w, h, d }, maxSplay: 0, approx: true })
const ps = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number): SpeakerType =>
  ({ id, maker, model, kind: 'point-source', weightKg: kg, dims: { w, h, d }, approx: true })
const bump = (id: string, maker: string, model: string, kg: number, w: number, d: number): SpeakerType =>
  ({ id, maker, model, kind: 'bumper', weightKg: kg, dims: { w, h: 0.12, d }, approx: true })

export const SPEAKER_TYPES: SpeakerType[] = [
  la('la-k1', 'L-Acoustics', 'K1', 106, 1.342, 0.444, 0.56, 5, 'la-k1-bump'),
  la('la-k2', 'L-Acoustics', 'K2', 56, 1.338, 0.358, 0.4, 10, 'la-k2-bump'),
  la('la-k3', 'L-Acoustics', 'K3', 43, 1.1, 0.317, 0.43, 10, 'la-k2-bump'),
  la('la-kara2', 'L-Acoustics', 'Kara II', 26, 0.73, 0.25, 0.48, 10, 'la-kara-bump'),
  la('la-kiva2', 'L-Acoustics', 'Kiva II', 14, 0.585, 0.165, 0.37, 15, 'la-kara-bump'),
  sub('la-ks28', 'L-Acoustics', 'KS28', 79, 1.342, 0.55, 0.7),
  sub('la-k1sb', 'L-Acoustics', 'K1-SB', 108, 1.342, 0.444, 0.56),
  bump('la-k1-bump', 'L-Acoustics', 'K1-BUMP', 110, 1.4, 0.9),
  bump('la-k2-bump', 'L-Acoustics', 'K2-BUMP', 64, 1.38, 0.8),
  bump('la-kara-bump', 'L-Acoustics', 'M-BUMP (Kara)', 23, 0.78, 0.6),
  la('db-gsl8', 'd&b audiotechnik', 'GSL8', 80, 1.31, 0.4, 0.58, 10, 'db-gsl-bump'),
  la('db-ksl8', 'd&b audiotechnik', 'KSL8', 60, 1.12, 0.38, 0.55, 10, 'db-gsl-bump'),
  la('db-v8', 'd&b audiotechnik', 'V8', 37, 1.12, 0.29, 0.4, 14, 'db-v-bump'),
  la('db-y8', 'd&b audiotechnik', 'Y8', 23, 0.73, 0.24, 0.4, 14, 'db-y-bump'),
  sub('db-slsub', 'd&b audiotechnik', 'SL-SUB', 158, 1.31, 0.6, 1.1),
  sub('db-jsub', 'd&b audiotechnik', 'J-SUB', 75, 1.12, 0.47, 0.75),
  bump('db-gsl-bump', 'd&b audiotechnik', 'GSL/KSL flying frame', 72, 1.35, 1.0),
  bump('db-v-bump', 'd&b audiotechnik', 'V flying frame', 28, 1.15, 0.8),
  bump('db-y-bump', 'd&b audiotechnik', 'Y flying frame', 15, 0.75, 0.6),
  la('meyer-panther', 'Meyer Sound', 'PANTHER', 68, 1.35, 0.34, 0.56, 10, 'meyer-panther-bump'),
  la('meyer-leo', 'Meyer Sound', 'LEO-M', 116, 1.37, 0.44, 0.58, 5, 'meyer-leo-bump'),
  la('meyer-lyon', 'Meyer Sound', 'LYON-M', 99, 1.37, 0.37, 0.56, 7, 'meyer-leo-bump'),
  la('meyer-leopard', 'Meyer Sound', 'LEOPARD', 34, 0.93, 0.34, 0.55, 15, 'meyer-leopard-bump'),
  sub('meyer-1100lfc', 'Meyer Sound', '1100-LFC', 113, 1.37, 0.56, 0.76),
  bump('meyer-panther-bump', 'Meyer Sound', 'MG-PANTHER grid', 60, 1.4, 0.9),
  bump('meyer-leo-bump', 'Meyer Sound', 'MG-LEOPARD/LEO grid', 75, 1.4, 0.9),
  bump('meyer-leopard-bump', 'Meyer Sound', 'MG-LEOPARD grid', 30, 0.95, 0.7),
  la('jbl-vtxa12', 'JBL Professional', 'VTX A12', 64, 1.22, 0.37, 0.5, 10, 'jbl-a12-bump'),
  la('jbl-vtxa8', 'JBL Professional', 'VTX A8', 38, 0.9, 0.27, 0.43, 10, 'jbl-a12-bump'),
  bump('jbl-a12-bump', 'JBL Professional', 'VTX A12 array frame', 45, 1.26, 0.8),
  la('ma-wpl', 'Martin Audio', 'WPL', 79, 1.2, 0.37, 0.6, 10, 'ma-wpl-bump'),
  la('ma-wpc', 'Martin Audio', 'WPC', 47, 1.08, 0.3, 0.48, 10, 'ma-wpl-bump'),
  bump('ma-wpl-bump', 'Martin Audio', 'WPL grid', 55, 1.25, 0.8),
  la('adamson-e15', 'Adamson', 'E15', 81, 1.3, 0.4, 0.56, 10, 'adamson-e-bump'),
  la('adamson-s10', 'Adamson', 'S10', 34, 0.98, 0.27, 0.51, 10, 'adamson-s-bump'),
  bump('adamson-e-bump', 'Adamson', 'E-Series frame', 72, 1.35, 0.9),
  bump('adamson-s-bump', 'Adamson', 'S-Series frame', 28, 1.0, 0.7),
  la('nexo-geo-m12', 'NEXO', 'GEO M12', 32, 0.75, 0.32, 0.43, 10, 'adamson-s-bump'),
  la('rcf-hdl50', 'RCF', 'HDL 50-A', 55, 1.2, 0.36, 0.48, 10, 'jbl-a12-bump'),
  ps('la-x15', 'L-Acoustics', 'X15 HiQ', 21, 0.43, 0.6, 0.35),
  ps('db-e12', 'd&b audiotechnik', 'E12', 32, 0.43, 0.6, 0.39),
  ps('meyer-ultra-x40', 'Meyer Sound', 'ULTRA-X40', 34, 0.43, 0.65, 0.4)
]

// Generic fixtures so the app is usable without any downloads.
const gf = (id: string, name: string, cls: FixtureType['cls'], kg: number, w: number, d: number, h: number, fp: number, beam: number, powerW: number): FixtureType => ({
  id: `generic:${id}`, source: 'generic', manufacturer: 'Generic', name, cls, weightKg: kg, dims: { w, d, h },
  modes: [{ name: `${fp}ch`, footprint: fp }], beamAngle: beam, powerW
})
export const GENERIC_FIXTURES: FixtureType[] = [
  gf('spot', 'Moving Spot 600W-class', 'moving', 30, 0.42, 0.3, 0.68, 32, 18, 800),
  gf('beam', 'Moving Beam', 'moving', 18, 0.35, 0.27, 0.55, 20, 3, 450),
  gf('washmh', 'Moving Wash LED', 'moving', 22, 0.38, 0.27, 0.5, 24, 30, 600),
  gf('profile', 'LED Profile (ellipsoidal)', 'profile', 11, 0.3, 0.75, 0.45, 6, 26, 300),
  gf('par', 'LED PAR', 'par', 6, 0.28, 0.22, 0.32, 8, 25, 200),
  gf('fresnel', 'LED Fresnel', 'fresnel', 12, 0.36, 0.38, 0.4, 6, 40, 350),
  gf('bar', 'LED Batten 1 m', 'bar', 7, 1.0, 0.12, 0.15, 12, 30, 150),
  gf('blinder', '4-lite Blinder', 'blinder', 9, 0.55, 0.15, 0.55, 4, 50, 400),
  gf('strobe', 'LED Strobe', 'strobe', 10, 0.55, 0.15, 0.25, 16, 110, 800)
]

// Approximate acoustic data (max SPL @1 m, horizontal / per-element vertical coverage).
const ACOUSTIC: Record<string, [number, number, number]> = {
  'la-k1': [149, 90, 5], 'la-k2': [147, 90, 10], 'la-k3': [143, 90, 10], 'la-kara2': [142, 110, 10], 'la-kiva2': [137, 110, 15],
  'la-ks28': [143, 360, 360], 'la-k1sb': [143, 360, 360], 'la-x15': [137, 40, 60],
  'db-gsl8': [150, 80, 10], 'db-ksl8': [146, 80, 10], 'db-v8': [142, 80, 14], 'db-y8': [139, 80, 14], 'db-slsub': [144, 360, 360], 'db-jsub': [139, 360, 360], 'db-e12': [134, 75, 50],
  'meyer-panther': [150, 95, 10], 'meyer-leo': [152, 90, 5], 'meyer-lyon': [148, 100, 7], 'meyer-leopard': [138, 110, 15], 'meyer-1100lfc': [140, 360, 360], 'meyer-ultra-x40': [137, 80, 50],
  'jbl-vtxa12': [146, 90, 10], 'jbl-vtxa8': [142, 110, 10], 'ma-wpl': [147, 100, 10], 'ma-wpc': [143, 100, 10],
  'adamson-e15': [150, 90, 10], 'adamson-s10': [141, 110, 10], 'nexo-geo-m12': [140, 80, 10], 'rcf-hdl50': [143, 90, 10]
}
for (const s of SPEAKER_TYPES) {
  const a = ACOUSTIC[s.id]
  if (a) [s.maxSpl, s.hCov, s.vCov] = a
  if (s.kind === 'bumper' && BUILTIN_BUMPER_RIG[s.id]) s.rig = BUILTIN_BUMPER_RIG[s.id]
  if (BUILTIN_RIGGING[s.id]) s.rigging = BUILTIN_RIGGING[s.id]
}
// Merge the larger speaker + flying-frame database (library/db/speakers.ts).
{
  const have = new Set(SPEAKER_TYPES.map((s) => s.id))
  for (const s of DB_SPEAKERS) if (!have.has(s.id)) SPEAKER_TYPES.push(s)
}
/** Every frame that can fly this element. */
export const bumpersFor = (t: SpeakerType, user: SpeakerType[] = []): SpeakerType[] =>
  (t.bumperIds ?? (t.bumperId ? [t.bumperId] : [])).map((id) => speakerSpecs.get(id) ?? [...user, ...SPEAKER_TYPES].find((x) => x.id === id)).filter((x): x is SpeakerType => !!x)

export const findTruss = (id: string) => trussSpecs.get(id) ?? TRUSS_TYPES.find((t) => t.id === id) ?? TRUSS_TYPES[0]
export const findHoist = (id: string) => HOIST_TYPES.find((t) => t.id === id) ?? HOIST_TYPES[1]
export const findSpeaker = (id: string, user: SpeakerType[] = []) =>
  speakerSpecs.get(id) ?? [...user, ...SPEAKER_TYPES].find((t) => t.id === id) ?? SPEAKER_TYPES[1]
