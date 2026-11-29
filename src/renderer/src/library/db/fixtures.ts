// Commonly used touring / theatre / event fixtures.
// Weight (kg), max power (W), size (W × D × H mm) and beam/zoom are typical published-style values,
// rounded – always check the manufacturer's current spec sheet before sign-off.
// `gdtf` (GDTF Share fixture type GUID + mode footprints) is filled from GDTF Share by tools/match.
import type { FixtureClass, FixtureType } from '../../lib/types'

type Row = [maker: string, model: string, cls: FixtureClass, kg: number, w: number, mm: [number, number, number], beam: number | undefined, ch: number | readonly (number | readonly [string, number])[], tags?: string, guid?: string]

// prettier-ignore
const ROWS: Row[] = [
  // ---- Robe ----
  ['Robe', 'MegaPointe', 'moving', 22, 670, [395, 238, 680], 1.8, 39, 'beam spot'],
  ['Robe', 'Pointe', 'moving', 15.6, 470, [372, 222, 570], 2, 24, 'beam spot'],
  ['Robe', 'BMFL Spot', 'moving', 36, 2000, [544, 449, 791], 5, 41, 'spot'],
  ['Robe', 'BMFL WashBeam', 'moving', 36, 2000, [544, 449, 791], 3.5, 41, 'wash beam'],
  ['Robe', 'BMFL Blade', 'moving', 38, 2000, [544, 449, 807], 5, 42, 'profile shutters'],
  ['Robe', 'FORTE', 'moving', 36, 1250, [478, 330, 800], 3.8, 50, 'profile shutters'],
  ['Robe', 'ESPRITE', 'moving', 28.5, 850, [432, 284, 724], 5.5, 49, 'profile shutters'],
  ['Robe', 'T1 Profile', 'moving', 27.5, 800, [432, 284, 724], 5.5, 50, 'profile'],
  ['Robe', 'T2 Profile', 'moving', 33, 1200, [478, 330, 800], 5, 52, 'profile'],
  ['Robe', 'Spiider', 'wash', 18.2, 660, [360, 248, 506], 4, 49, 'wash'],
  ['Robe', 'LEDBeam 150', 'wash', 6.9, 220, [210, 150, 356], 3.8, 15, 'wash'],
  ['Robe', 'LEDBeam 350', 'wash', 11.5, 450, [300, 194, 470], 3.8, 28, 'wash'],
  ['Robe', 'Tetra2', 'bar', 15.6, 650, [966, 230, 375], 4, 59, 'batten'],
  ['Robe', 'iFORTE', 'moving', 39, 1250, [478, 330, 800], 3.8, 50, 'IP65 profile'],
  ['Robe', 'iPointe', 'moving', 25.5, 650, [395, 247, 640], 1.8, 34, 'IP65 beam'],
  ['Robe', 'PAINTE', 'moving', 21.5, 520, [400, 250, 663], 5, 47, 'profile'],
  ['Robe', 'LEDWash 600', 'wash', 11.4, 450, [358, 270, 452], 15, 15, 'wash'],
  ['Robe', 'Robin 600 LEDWash', 'wash', 11.4, 450, [358, 270, 452], 15, 15, 'wash'],
  ['Robe', 'Robin 1200 LEDWash', 'wash', 19, 800, [440, 304, 533], 10, 20, 'wash'],
  // ---- Martin ----
  ['Martin', 'MAC Aura XB', 'wash', 6.9, 300, [302, 206, 361], 11, 14, 'wash'],
  ['Martin', 'MAC Aura PXL', 'wash', 11.3, 460, [370, 230, 450], 6, 16, 'wash'],
  ['Martin', 'MAC Viper Profile', 'moving', 38, 1250, [404, 735, 735], 9, 34, 'profile shutters'],
  ['Martin', 'MAC Viper Performance', 'moving', 40, 1300, [404, 735, 735], 9, 36, 'profile shutters'],
  ['Martin', 'MAC Encore Performance CLD', 'moving', 34, 840, [404, 330, 700], 7, 38, 'profile shutters'],
  ['Martin', 'MAC Ultra Performance', 'moving', 51, 1900, [480, 360, 840], 7, 40, 'profile shutters'],
  ['Martin', 'MAC Ultra Wash', 'wash', 46, 1900, [480, 360, 790], 6, 34, 'wash'],
  ['Martin', 'MAC Allure Profile', 'moving', 30, 700, [407, 290, 680], 6, 37, 'profile'],
  ['Martin', 'MAC Quantum Wash', 'wash', 21.5, 1100, [470, 330, 595], 10, 26, 'wash'],
  ['Martin', 'ERA 300 Profile', 'moving', 21, 450, [300, 220, 640], 6, 32, 'profile'],
  ['Martin', 'ERA 600 Profile', 'moving', 30, 700, [407, 290, 690], 6, 38, 'profile'],
  ['Martin', 'ERA 800 Performance', 'moving', 37, 970, [404, 290, 735], 6, 44, 'profile shutters'],
  ['Martin', 'ELP CL', 'profile', 7.3, 250, [237, 450, 380], 26, 8, 'ellipsoidal'],
  ['Martin', 'MAC One', 'moving', 13, 300, [302, 206, 470], 1.5, 18, 'beam'],
  ['Martin', 'VDO Sceptron 10', 'bar', 2.6, 40, [1000, 46, 70], 25, 30, 'linear pixel'],
  ['Martin', 'Atomic 3000 LED', 'strobe', 10, 1100, [520, 230, 300], 110, 14, 'strobe'],
  // ---- Clay Paky ----
  ['Clay Paky', 'Sharpy', 'moving', 16, 470, [402, 266, 521], 0, 16, 'beam'],
  ['Clay Paky', 'Sharpy Plus', 'moving', 19, 470, [402, 266, 577], 0, 20, 'beam spot'],
  ['Clay Paky', 'Mythos 2', 'moving', 21.5, 520, [400, 250, 650], 0.8, 22, 'beam spot'],
  ['Clay Paky', 'Scenius Unico', 'moving', 41, 1400, [512, 350, 775], 5.5, 38, 'profile shutters'],
  ['Clay Paky', 'Axcor Profile 900', 'moving', 34, 1150, [455, 315, 745], 6, 40, 'profile shutters'],
  ['Clay Paky', 'Volero Wave', 'bar', 17, 600, [1000, 177, 350], 4, 50, 'batten'],
  ['Clay Paky', 'K20 B-EYE', 'wash', 18, 900, [396, 283, 474], 4, 26, 'wash'],
  ['Clay Paky', 'K15 B-EYE', 'wash', 14, 650, [372, 236, 435], 4, 26, 'wash'],
  ['Clay Paky', 'Xtylos', 'moving', 26, 620, [400, 270, 655], 0.8, 30, 'laser beam'],
  ['Clay Paky', 'Skylos', 'moving', 85, 1700, [600, 500, 960], 0.5, 30, 'IP66 searchlight'],
  // ---- GLP ----
  ['GLP', 'impression X4', 'wash', 6.4, 300, [270, 200, 340], 7, 14, 'wash'],
  ['GLP', 'impression X4 L', 'wash', 13.5, 700, [400, 280, 480], 7, 16, 'wash'],
  ['GLP', 'impression X4 Bar 20', 'bar', 11, 475, [1000, 120, 170], 7, 24, 'batten'],
  ['GLP', 'impression X4 Bar 10', 'bar', 6.5, 240, [500, 120, 170], 7, 14, 'batten'],
  ['GLP', 'JDC1', 'strobe', 13.5, 1500, [600, 230, 230], 110, 24, 'strobe'],
  ['GLP', 'JDC Line 1000', 'strobe', 8.5, 900, [1000, 120, 120], 110, 20, 'strobe'],
  ['GLP', 'impression FR1', 'wash', 3.5, 70, [160, 180, 210], 4, 11, 'beam'],
  ['GLP', 'impression S350', 'moving', 21, 470, [365, 260, 600], 6, 34, 'profile'],
  // ---- Ayrton ----
  ['Ayrton', 'Perseo Profile', 'moving', 38.5, 1000, [440, 330, 790], 5, 50, 'IP65 profile'],
  ['Ayrton', 'Khamsin-S', 'moving', 41, 1000, [440, 330, 790], 6, 50, 'profile shutters'],
  ['Ayrton', 'Ghibli', 'moving', 31, 750, [400, 300, 720], 7, 46, 'profile'],
  ['Ayrton', 'Diablo-S', 'moving', 24, 550, [360, 240, 630], 5, 43, 'profile'],
  ['Ayrton', 'Cobra', 'moving', 26, 560, [365, 240, 610], 0, 25, 'laser beam'],
  ['Ayrton', 'Domino Profile', 'moving', 42, 1000, [440, 330, 800], 5, 50, 'IP65 profile'],
  ['Ayrton', 'MagicBlade-R', 'bar', 8, 240, [480, 180, 230], 4, 17, 'batten'],
  ['Ayrton', 'Rivale Profile', 'moving', 28, 600, [380, 280, 690], 4.5, 45, 'IP65 profile'],
  // Chauvet Professional product specifications and published DMX channel counts.
  ['Chauvet Professional', 'Rogue Outcast 1 Beam', 'moving', 32, 451, [412.2, 310, 589.1], 1, [16, 19], 'outdoor beam'],
  ['Chauvet Professional', 'Rogue Outcast 1 Hybrid', 'moving', 38, 520, [404, 310, 766], undefined, [20, 25], 'outdoor hybrid', '5183E64A-41F1-474E-A5D6-661C088EFC72'],
  ['Chauvet Professional', 'Rogue Outcast 2X Wash', 'wash', 9.6, 291, [303, 218, 361], undefined, [15, 17, 22, 33, ['33CH MS', 33], 54, ['54CH MS', 54], 56], 'outdoor wash', 'BC2F6B96-7E0D-40D4-8677-C463CA6E3E1D'],
  ['Chauvet Professional', 'Rogue Outcast 3X Wash', 'wash', 17.38, 711, [396, 298, 437], undefined, [21, 62, 71, 107], 'outdoor wash', '6A609EB5-FC11-4FE1-AADC-FF1F16D8BE49'],
  ['Chauvet Professional', 'Rogue Outcast 3 Spot', 'moving', 23.2, 510, [366, 244, 639], 4.9, [20, 25], 'outdoor spot', '6C58D25B-204C-4689-BA8C-24CC8421386F'],
  ['Chauvet Professional', 'Rogue R3 Spot', 'moving', 22.7, 529, [373, 282, 601], undefined, [19, 25], 'spot', '29F29CF2-C900-11E7-BBED-525400685065'],
  // ---- Chauvet Professional ----
  ['Chauvet Professional', 'Maverick MK3 Profile', 'moving', 34, 1100, [458, 302, 762], 6, 40, 'profile shutters'],
  ['Chauvet Professional', 'Maverick Force 2 Profile', 'moving', 33, 700, [432, 290, 710], 6, 40, 'profile'],
  ['Chauvet Professional', 'Maverick Storm 1 Wash', 'wash', 24, 900, [433, 293, 597], 5, 24, 'IP65 wash'],
  ['Chauvet Professional', 'Rogue R2 Wash', 'wash', 10.8, 400, [360, 262, 481], 13, 15, 'wash'],
  ['Chauvet Professional', 'Rogue R3X Wash', 'wash', 14.5, 580, [380, 258, 485], 6, 19, 'wash'],
  ['Chauvet Professional', 'Rogue Outcast 2 Beam', 'moving', 25, 480, [410, 280, 630], 2, 22, 'IP65 beam'],
  ['Chauvet Professional', 'COLORado PXL Bar 16', 'bar', 12, 470, [1000, 133, 170], 4, 18, 'IP65 batten'],
  ['Chauvet Professional', 'COLORado 2 Solo', 'par', 9.5, 280, [340, 205, 340], 12, 13, 'IP65 wash'],
  ['Chauvet Professional', 'Ovation E-260WW', 'profile', 9, 230, [290, 550, 430], 26, 5, 'ellipsoidal'],
  ['Chauvet Professional', 'Ovation Rêve E-3', 'profile', 10.6, 320, [290, 590, 460], 26, 10, 'ellipsoidal'],
  ['Chauvet Professional', 'STRIKE 4', 'blinder', 12, 640, [560, 125, 560], 70, 12, 'blinder'],
  ['Chauvet Professional', 'STRIKE Array 2', 'blinder', 8, 360, [480, 120, 240], 70, 8, 'blinder'],
  ['Chauvet Professional', 'Color STRIKE M', 'strobe', 12, 720, [570, 170, 290], 110, 25, 'strobe'],
  ['Chauvet Professional', 'WELL Fit', 'par', 2.2, 45, [140, 120, 200], 30, 8, 'battery uplight'],
  // ---- Elation ----
  ['Elation', 'Proteus Maximus', 'moving', 51, 1100, [508, 380, 864], 5.5, 52, 'IP65 profile'],
  ['Elation', 'Proteus Hybrid', 'moving', 41, 800, [470, 340, 780], 1.5, 26, 'IP65 beam spot'],
  ['Elation', 'Proteus Rayzor 760', 'wash', 21, 650, [380, 276, 524], 4, 34, 'IP65 wash'],
  ['Elation', 'Artiste Monet', 'moving', 41, 1300, [450, 330, 794], 6, 46, 'profile shutters'],
  ['Elation', 'Fuze Profile', 'moving', 25, 400, [380, 260, 620], 9, 33, 'profile'],
  ['Elation', 'Chorus Line 16', 'bar', 12, 450, [1000, 125, 165], 4, 30, 'batten'],
  ['Elation', 'Smarty Hybrid', 'moving', 18, 470, [394, 270, 567], 1, 22, 'beam spot'],
  ['Elation', 'SixPar 200', 'par', 6, 220, [250, 135, 280], 10, 12, 'par'],
  ['Elation', 'KL Panel', 'par', 14, 550, [470, 200, 400], 100, 12, 'soft light'],
  ['Elation', 'DTW Blinder 700 IP', 'blinder', 9, 600, [440, 130, 440], 70, 6, 'blinder'],
  ['Elation', 'Paladin', 'strobe', 13, 1000, [560, 230, 325], 110, 30, 'IP65 strobe'],
  // ---- ETC ----
  ['ETC', 'Source Four LED Series 3 Lustr X8', 'profile', 9.8, 300, [355, 560, 460], 26, 10, 'ellipsoidal'],
  ['ETC', 'Source Four LED Series 2 Lustr', 'profile', 8.6, 175, [340, 500, 460], 26, 9, 'ellipsoidal'],
  ['ETC', 'Source Four 750W', 'profile', 7.4, 750, [340, 500, 460], 26, 1, 'ellipsoidal'],
  ['ETC', 'Source Four Fresnel', 'fresnel', 6.5, 750, [300, 330, 380], 50, 1, 'fresnel'],
  ['ETC', 'ColorSource PAR', 'par', 3.2, 130, [240, 170, 270], 25, 5, 'par'],
  ['ETC', 'ColorSource Spot', 'profile', 7.3, 165, [330, 480, 420], 26, 5, 'ellipsoidal'],
  ['ETC', 'Desire D60 Lustr', 'par', 6.2, 140, [280, 200, 300], 25, 9, 'par'],
  ['ETC', 'High End SolaFrame 3000', 'moving', 45, 1250, [460, 340, 820], 7, 44, 'profile shutters'],
  ['ETC', 'High End SolaSpot Pro 1500', 'moving', 36, 900, [440, 320, 780], 7, 40, 'profile'],
  ['ETC', 'High End Lonestar', 'moving', 42, 1300, [460, 340, 820], 6, 50, 'profile shutters'],
  ['ETC', 'fos/4 Panel', 'par', 14, 320, [560, 140, 380], 110, 10, 'soft light'],
  // ---- Vari-Lite ----
  ['Vari-Lite', 'VL3600 Profile', 'moving', 52, 1500, [520, 370, 850], 7, 45, 'profile shutters'],
  ['Vari-Lite', 'VL2600 Profile', 'moving', 27, 600, [400, 290, 700], 9, 41, 'profile'],
  ['Vari-Lite', 'VL2600 Wash', 'wash', 24, 600, [400, 290, 610], 9, 25, 'wash'],
  ['Vari-Lite', 'VL10 BeamWash', 'wash', 27, 950, [457, 320, 612], 4, 33, 'wash beam'],
  // ---- SGM ----
  ['SGM', 'P-5', 'par', 10, 400, [325, 190, 330], 11, 18, 'IP66 wash'],
  ['SGM', 'P-6', 'par', 15, 710, [384, 205, 374], 11, 18, 'IP66 wash'],
  ['SGM', 'Q-7', 'strobe', 11, 900, [480, 140, 305], 110, 24, 'IP66 strobe'],
  ['SGM', 'G-7 Spot', 'moving', 33, 900, [430, 300, 720], 4.5, 40, 'IP66 profile'],
  ['SGM', 'i-2', 'bar', 6, 160, [1000, 55, 75], 20, 12, 'IP66 linear'],
  // ---- Astera ----
  ['Astera', 'Titan Tube', 'bar', 2.2, 72, [1035, 50, 50], 120, 16, 'battery tube'],
  ['Astera', 'Helios Tube', 'bar', 1.2, 36, [518, 50, 50], 120, 8, 'battery tube'],
  ['Astera', 'AX3 LightDrop', 'par', 0.6, 15, [80, 80, 125], 50, 6, 'battery uplight'],
  ['Astera', 'AX5 TriplePAR', 'par', 1.2, 30, [110, 110, 145], 18, 6, 'battery par'],
  ['Astera', 'PixelBrick', 'par', 1.5, 50, [130, 130, 130], 30, 9, 'battery'],
  ['Astera', 'HydraPanel', 'par', 0.9, 30, [190, 25, 120], 100, 6, 'battery panel'],
  // ---- ARRI ----
  ['ARRI', 'SkyPanel S60-C', 'par', 12.5, 450, [645, 115, 351], 110, 8, 'soft light'],
  ['ARRI', 'SkyPanel S30-C', 'par', 7.8, 220, [677, 109, 207], 110, 8, 'soft light'],
  ['ARRI', 'Orbiter', 'moving', 9.5, 500, [384, 320, 290], 25, 14, 'soft/spot'],
  ['ARRI', 'L7-C', 'fresnel', 7.9, 220, [330, 340, 380], 50, 8, 'fresnel'],
  ['ARRI', 'L10-C', 'fresnel', 12.3, 400, [400, 380, 460], 50, 8, 'fresnel'],
  // ---- Prolights / Showtec / Briteq / ADJ (budget-pro) ----
  ['Prolights', 'Eclipse Pro HD', 'profile', 9.7, 300, [330, 570, 450], 26, 10, 'ellipsoidal'],
  ['Prolights', 'LumiPar 12UQPro', 'par', 4.5, 150, [240, 190, 290], 25, 8, 'par'],
  ['Prolights', 'Panorama IP Wash', 'par', 8, 300, [310, 170, 320], 25, 12, 'IP65 wash'],
  ['Showtec', 'Sunstrip Active MKII', 'bar', 7.5, 500, [1000, 120, 180], 60, 10, 'warm batten'],
  ['Showtec', 'Spectral PPU 4000', 'par', 4, 120, [220, 200, 250], 25, 8, 'par'],
  ['Briteq', 'BT-Blinder 2 FC', 'blinder', 5.5, 220, [460, 130, 230], 60, 6, 'blinder'],
  ['ADJ', 'Ultra Hex Bar 12', 'bar', 4.4, 150, [1000, 80, 100], 25, 12, 'batten'],
  // Chauvet published product specifications. Verify the selected DMX personality before patching.
  ['Chauvet Professional', 'Ovation Rêve F2', 'fresnel', 8.43, 347, [302, 388, 448], 10.5, 20, 'theatre fresnel'],
  ['Chauvet Professional', 'Ovation Rêve P2 IP', 'par', 9.2, 260, [326, 452, 213], 25, 19, 'outdoor par'],
  // ---- Generic conventional ----
  ['Generic', 'PAR64 1kW CP62', 'par', 3, 1000, [260, 260, 400], 25, 1, 'conventional'],
  ['Generic', 'Mole Fay 8-lite', 'blinder', 9, 5200, [500, 200, 500], 30, 2, 'conventional blinder'],
  ['Generic', 'Mole 2-lite DWE', 'blinder', 4, 1300, [500, 150, 250], 60, 1, 'conventional blinder'],
  ['Generic', '4-cell cyc flood 1kW', 'bar', 12, 4000, [1200, 200, 300], 100, 4, 'conventional cyc'],
  ['Generic', 'Fresnel 2kW', 'fresnel', 11, 2000, [360, 400, 450], 50, 1, 'conventional'],
  ['Generic', 'Followspot LED 1200W', 'profile', 45, 1200, [400, 1400, 600], 6, 6, 'followspot'],
  ['Generic', 'Hazer (DMX)', 'other', 12, 1500, [450, 300, 300], 0, 2, 'atmosphere'],
  ['Generic', 'Low-fog machine', 'other', 35, 3000, [700, 450, 450], 0, 3, 'atmosphere']
]

export interface DbFixture extends FixtureType {
  tags?: string
  approx: true
}

/** Footprints / GUIDs found on GDTF Share for these rows (see library/db/gdtfMatches.ts). */
import { GDTF_MATCHES } from './gdtfMatches'

export const DB_FIXTURES: DbFixture[] = ROWS.map(([maker, model, cls, kg, w, mm, beam, ch, tags, guid]) => {
  const id = `db:${maker}/${model}`.toLowerCase().replace(/[^a-z0-9:/]+/g, '-')
  const m = GDTF_MATCHES[`${maker}|${model}`]
  const profiles = typeof ch === 'number' ? [ch] : ch
  const modes = profiles.map((mode) => typeof mode === 'number'
    ? { name: `${mode}ch`, footprint: mode }
    : { name: mode[0], footprint: mode[1] })
  return {
    id,
    source: 'database',
    manufacturer: maker,
    name: model,
    shortName: model,
    cls,
    weightKg: kg,
    dims: { w: mm[0] / 1000, d: mm[1] / 1000, h: mm[2] / 1000 },
    modes: m?.modes?.length ? m.modes : modes,
    beamAngle: beam,
    powerW: w,
    gdtfGuid: m?.uuid ?? guid,
    gdtfRid: m?.rid,
    tags,
    approx: true
  } as DbFixture
})
