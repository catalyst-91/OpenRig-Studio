// Speaker and flying-hardware database.
// Weights, sizes, splay ranges, SPL and frame limits are indicative figures collected from public
// spec sheets. Every flown array must be checked in the manufacturer's own modelling/rigging software
// (Soundvision, ArrayCalc, MAPP, EASE Focus, Blueprint AV, NS-1, Compass…) before it is hung.
import type { BumperRig, SpeakerType } from '../../lib/types'

type Opt = Partial<SpeakerType>
const mm = (w: number, h: number, d: number) => ({ w: w / 1000, h: h / 1000, d: d / 1000 })

/** Line-array element. */
const L = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number, maxSplay: number, bumpers: string[], spl: number, hCov: number, vCov: number, o: Opt = {}): SpeakerType => ({
  id, maker, model, kind: 'line-array', weightKg: kg, dims: mm(w, h, d), maxSplay, minSplay: 0,
  bumperId: bumpers[0], bumperIds: bumpers, maxSpl: spl, hCov, vCov, approx: true, ...o
})
/** Subwoofer (flown or stacked). */
const S = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number, spl: number, bumpers: string[] = [], o: Opt = {}): SpeakerType => ({
  id, maker, model, kind: 'sub', weightKg: kg, dims: mm(w, h, d), maxSplay: 0, bumperId: bumpers[0], bumperIds: bumpers.length ? bumpers : undefined,
  maxSpl: spl, hCov: 360, vCov: 360, approx: true, ...o
})
/** Point source / fill. */
const P = (id: string, maker: string, model: string, kg: number, w: number, h: number, d: number, spl: number, hCov: number, vCov: number, o: Opt = {}): SpeakerType => ({
  id, maker, model, kind: 'point-source', weightKg: kg, dims: mm(w, h, d), maxSpl: spl, hCov, vCov, approx: true, ...o
})
/** Flying frame / bumper. */
const B = (id: string, maker: string, model: string, kg: number, w: number, d: number, rig: BumperRig, h = 120): SpeakerType => ({
  id, maker, model, kind: 'bumper', weightKg: kg, dims: mm(w, h, d), rig, approx: true
})

const COMP = 'compression links (angle set on the rear link)'
const TENS = 'tension rigging (angles set in the air under load)'
const HINGE = 'front hinge + rear splay bar'

export const DB_SPEAKERS: SpeakerType[] = [
  // Yamaha DZR/DXS-XLF reference manual, DZR/CZR brochure and DXR mkII specifications.
  P('yamaha-dzr315', 'Yamaha', 'DZR315', 41.6, 550, 897, 520, 143, 75, 50, { active: true }),
  P('yamaha-dzr15', 'Yamaha', 'DZR15', 25.2, 450, 761, 460, 139, 90, 50, { active: true }),
  P('yamaha-dzr12', 'Yamaha', 'DZR12', 21.4, 410, 646, 394, 139, 90, 60, { active: true }),
  P('yamaha-dzr10', 'Yamaha', 'DZR10', 17.9, 315, 537, 345, 137, 90, 60, { active: true }),
  S('yamaha-dxs18xlf', 'Yamaha', 'DXS18XLF', 48.9, 550, 657, 720, 136, [], { active: true }),
  S('yamaha-dxs15xlf', 'Yamaha', 'DXS15XLF', 40, 450, 587, 600, 136, [], { active: true }),
  P('yamaha-czr15', 'Yamaha', 'CZR15', 21.3, 450, 761, 460, 129, 90, 50),
  P('yamaha-czr12', 'Yamaha', 'CZR12', 18, 410, 646, 394, 129, 90, 60),
  P('yamaha-czr10', 'Yamaha', 'CZR10', 14, 315, 537, 345, 127, 90, 60),
  S('yamaha-cxs15xlf', 'Yamaha', 'CXS15XLF', 35.6, 450, 587, 600, 130),
  P('yamaha-dxr15mkii', 'Yamaha', 'DXR15mkII', 21.8, 445, 700, 380, 134, 90, 60, { active: true }),
  P('yamaha-dxr12mkii', 'Yamaha', 'DXR12mkII', 18.6, 362, 601, 350, 134, 90, 60, { active: true }),
  P('yamaha-dxr10mkii', 'Yamaha', 'DXR10mkII', 13.9, 305, 502, 310, 132, 90, 60, { active: true }),
  P('yamaha-dxr8mkii', 'Yamaha', 'DXR8mkII', 12.8, 280, 458, 280, 130, 90, 60, { active: true }),

  // JBL SRX900 published cabinet specifications. AC demand and rigging depend on setup.
  L('jbl-srx906la', 'JBL', 'SRX906LA', 16.8, 507, 243, 420, 12, [], 134, 105, 0, { active: true, vCov: undefined, minSplay: 0.5 }),
  L('jbl-srx910la', 'JBL', 'SRX910LA', 26.7, 716, 305, 519, 12, [], 135, 105, 0, { active: true, vCov: undefined, minSplay: 0.5 }),
  S('jbl-srx928s', 'JBL', 'SRX928S', 70.3, 1205, 565, 681, 140, [], { active: true }),

  // ---------- L-Acoustics ----------
  L('la-l2', 'L-Acoustics', 'L2', 230, 1340, 1000, 640, 10, ['la-l-bump'], 150, 70, 40, { active: false, rigging: 'progressive (1 element = 4 sub-elements), 2 links' }),
  L('la-l2d', 'L-Acoustics', 'L2D', 210, 1340, 1000, 640, 20, ['la-l-bump'], 149, 70, 60, { rigging: 'progressive downfill element' }),
  L('la-a15f', 'L-Acoustics', 'A15 Focus', 37, 735, 395, 470, 10, ['la-a-bump'], 141, 110, 10, { rigging: COMP }),
  L('la-a15w', 'L-Acoustics', 'A15 Wide', 37, 735, 395, 470, 10, ['la-a-bump'], 139, 110, 30, { rigging: COMP }),
  L('la-a10f', 'L-Acoustics', 'A10 Focus', 22, 581, 350, 367, 0, ['la-a10-bump'], 140, 110, 10, { rigging: COMP }),
  L('la-a10w', 'L-Acoustics', 'A10 Wide', 20, 581, 347, 367, 0, ['la-a10-bump'], 137, 110, 30, { rigging: COMP }),
  L('la-kara', 'L-Acoustics', 'Kara (I)', 26, 730, 250, 482, 10, ['la-kara-bump'], 142, 110, 10, { rigging: COMP }),
  L('la-k3i', 'L-Acoustics', 'K3i', 43, 1100, 317, 430, 10, ['la-k2-bump'], 143, 90, 10, { rigging: COMP }),
  S('la-ks21', 'L-Acoustics', 'KS21', 49, 700, 550, 690, 136, ['la-kara-bump']),
  S('la-sb18', 'L-Acoustics', 'SB18', 52, 700, 550, 707, 136, ['la-kara-bump']),
  S('la-sb28', 'L-Acoustics', 'SB28', 93, 1340, 550, 700, 141, ['la-k2-bump']),
  S('la-sb10i', 'L-Acoustics', 'SB10i', 31, 735, 395, 470, 131),
  P('la-x12', 'L-Acoustics', 'X12', 20, 430, 430, 330, 134, 90, 60),
  // L-Acoustics Xi and Ai product specifications. Installation brackets are model-specific.
  P('la-x6i', 'L-Acoustics', 'X6i', 6.3, 187, 362, 170, 123, 90, 90, { rigging: 'X6i-onCW, X6i-HBAR / VBAR and TILT installation hardware' }),
  P('la-x8i', 'L-Acoustics', 'X8i', 11, 240, 480, 217, 129, 90, 90, { rigging: 'X8i-specific installation hardware; see X8i system manual' }),
  L('la-a10if', 'L-Acoustics', 'A10i Focus', 19, 569, 350, 367, 0, [], 140, 110, 10, { rigging: 'Constant curvature; A10i-BUMP / A10i-LIFT / A10i-RIGBAR' }),
  L('la-a10iw', 'L-Acoustics', 'A10i Wide', 18, 569, 347, 366, 0, [], 137, 110, 30, { rigging: 'Constant curvature; A10i-BUMP / A10i-LIFT / A10i-RIGBAR' }),
  L('la-a15if', 'L-Acoustics', 'A15i Focus', 32, 752, 427, 522, 0, [], 144, 110, 10, { rigging: 'Constant curvature; use A15i installation hardware' }),
  L('la-a15iw', 'L-Acoustics', 'A15i Wide', 29, 752, 424, 523, 0, [], 141, 110, 30, { rigging: 'Constant curvature; use A15i installation hardware' }),
  P('la-x8', 'L-Acoustics', 'X8', 12, 250, 420, 250, 129, 100, 100),
  P('la-syva', 'L-Acoustics', 'Syva', 25, 142, 1150, 200, 135, 140, 26),
  P('la-5xt', 'L-Acoustics', '5XT', 3, 165, 165, 165, 121, 110, 110),
  P('la-x4i', 'L-Acoustics', 'X4i', 1, 100, 100, 100, 116, 110, 110),

  // ---------- d&b audiotechnik ----------
  L('db-gsl12', 'd&b audiotechnik', 'GSL12', 80, 1310, 400, 580, 10, ['db-gsl-bump'], 150, 120, 10, { rigging: COMP }),
  L('db-ksl12', 'd&b audiotechnik', 'KSL12', 60, 1120, 380, 550, 10, ['db-gsl-bump'], 146, 120, 10, { rigging: COMP }),
  L('db-j8', 'd&b audiotechnik', 'J8', 60, 1120, 360, 500, 7, ['db-j-bump'], 148, 80, 7, { rigging: COMP }),
  L('db-j12', 'd&b audiotechnik', 'J12', 60, 1120, 360, 500, 14, ['db-j-bump'], 147, 120, 14, { rigging: COMP }),
  L('db-v12', 'd&b audiotechnik', 'V12', 37, 1120, 290, 400, 14, ['db-v-bump'], 142, 120, 14, { rigging: COMP }),
  L('db-y12', 'd&b audiotechnik', 'Y12', 23, 730, 240, 400, 14, ['db-y-bump'], 138, 120, 14, { rigging: COMP }),
  L('db-xsli8', 'd&b audiotechnik', 'XSLi8', 39, 700, 280, 503, 14, ['db-xsli-top-mount'], 141, 80, 10, { rigging: TENS }),
  L('db-xsli12', 'd&b audiotechnik', 'XSLi12', 39, 700, 280, 503, 14, ['db-xsli-top-mount'], 140, 120, 10, { rigging: TENS }),
  S('db-xsl-gsub', 'd&b audiotechnik', 'XSL-GSUB', 62, 700, 565, 772, 139, [], { rigging: 'Ground deployment; Z5777 XSL stacking frame' }),
  L('db-xsl8', 'd&b audiotechnik', 'XSL8', 39, 700, 283, 507, 14, ['db-xsl-bump', 'db-xsl-top-mount'], 141, 80, 10, { rigging: COMP }),
  L('db-xsl12', 'd&b audiotechnik', 'XSL12', 39, 700, 283, 507, 14, ['db-xsl-bump', 'db-xsl-top-mount'], 140, 120, 10, { rigging: COMP }),
  L('db-q1', 'd&b audiotechnik', 'Q1', 25, 640, 290, 390, 14, ['db-q-bump'], 136, 75, 14, { rigging: HINGE }),
  L('db-t10', 'd&b audiotechnik', 'T10', 18, 590, 220, 340, 15, ['db-t-bump'], 131, 90, 15, { rigging: HINGE }),
  L('db-cl-a', 'd&b audiotechnik', 'CCL8', 39, 880, 330, 420, 10, ['db-v-bump'], 140, 80, 10, { rigging: COMP }),
  S('db-slgsub', 'd&b audiotechnik', 'SL-GSUB', 158, 1310, 600, 1100, 144, ['db-gsl-bump']),
  S('db-sl-sub-xs', 'd&b audiotechnik', 'XSL-SUB', 66, 700, 565, 772, 139, ['db-xsl-sub-mount']),
  S('db-jinfra', 'd&b audiotechnik', 'J-INFRA', 125, 1120, 780, 970, 142),
  S('db-vsub', 'd&b audiotechnik', 'V-SUB', 63, 1120, 380, 760, 136, ['db-v-bump']),
  S('db-ysub', 'd&b audiotechnik', 'Y-SUB', 54, 730, 400, 750, 131, ['db-y-bump']),
  S('db-b22', 'd&b audiotechnik', 'B22-SUB', 70, 1120, 600, 650, 137),
  S('db-b6', 'd&b audiotechnik', 'B6-SUB', 49, 590, 640, 620, 133),
  P('db-y10p', 'd&b audiotechnik', 'Y10P', 18, 330, 610, 340, 136, 90, 50),
  P('db-v10p', 'd&b audiotechnik', 'V10P', 30, 400, 740, 400, 139, 110, 40),
  P('db-e8', 'd&b audiotechnik', 'E8', 12, 250, 420, 245, 126, 90, 50),
  P('db-44s', 'd&b audiotechnik', '44S', 3, 136, 300, 125, 118, 90, 70),
  P('db-m4', 'd&b audiotechnik', 'M4 monitor', 22, 525, 345, 430, 134, 50, 50),

  // ---------- Meyer Sound (self-powered) ----------
  L('meyer-mica', 'Meyer Sound', 'MICA', 79, 1050, 345, 570, 5, ['meyer-mica-bump'], 143, 100, 10, { active: true, powerW: 640, rigging: 'GuideALinks (fixed angles 0–5°)' }),
  L('meyer-mina', 'Meyer Sound', 'MINA', 25, 520, 220, 450, 15, ['meyer-mina-bump'], 133, 100, 15, { active: true, powerW: 210, rigging: 'QuickFly links' }),
  L('meyer-lina', 'Meyer Sound', 'LINA', 29, 610, 211, 460, 15, ['meyer-lina-bump'], 137, 110, 15, { active: true, powerW: 260, rigging: 'QuickFly links' }),
  L('meyer-m1d', 'Meyer Sound', 'M1D', 25, 530, 172, 462, 15, ['meyer-mina-bump'], 131, 110, 15, { active: true, powerW: 180, rigging: 'QuickFly links' }),
  L('meyer-panther-w', 'Meyer Sound', 'PANTHER-W', 68, 1350, 340, 560, 10, ['meyer-panther-bump'], 149, 110, 10, { active: true, powerW: 660, rigging: COMP }),
  S('meyer-2100lfc', 'Meyer Sound', '2100-LFC', 152, 1370, 640, 840, 143, [], { active: true, powerW: 1600 }),
  S('meyer-900lfc', 'Meyer Sound', '900-LFC', 95, 1370, 550, 760, 136, ['meyer-leopard-bump'], { active: true, powerW: 1000 }),
  S('meyer-750lfc', 'Meyer Sound', '750-LFC', 60, 914, 420, 710, 133, ['meyer-lina-bump'], { active: true, powerW: 700 }),
  S('meyer-usw-1p', 'Meyer Sound', 'USW-1P', 47, 580, 480, 560, 130, [], { active: true, powerW: 500 }),
  P('meyer-ultra-x20', 'Meyer Sound', 'ULTRA-X20', 15, 280, 480, 300, 132, 110, 50, { active: true, powerW: 220 }),
  P('meyer-upa1p', 'Meyer Sound', 'UPA-1P', 34, 343, 581, 457, 135, 80, 40, { active: true, powerW: 300 }),
  P('meyer-upj1p', 'Meyer Sound', 'UPJ-1P', 23, 307, 530, 368, 132, 80, 50, { active: true, powerW: 250 }),
  P('meyer-upm1p', 'Meyer Sound', 'UPM-1P', 7, 152, 330, 200, 122, 100, 60, { active: true, powerW: 120 }),
  P('meyer-mjf210', 'Meyer Sound', 'MJF-210 monitor', 30, 650, 330, 460, 135, 50, 70, { active: true, powerW: 420 }),

  // ---------- JBL Professional ----------
  // JBL VRX900 user guides and JBL/Hibino VRX-AF product details.
  L('jbl-vrx932la', 'JBL Professional', 'VRX932LA', 21, 597, 349, 376, 15, ['jbl-vrx-af'], 130, 100, 15,
    { minSplay: 15, splaySteps: [15], maxFlownElements: 6, rigging: 'Constant-curvature cabinet with integral links' }),
  L('jbl-vrx932la-1', 'JBL Professional', 'VRX932LA-1', 21, 597, 349, 376, 15, ['jbl-vrx-af'], 130, 100, 15,
    { minSplay: 15, splaySteps: [15], maxFlownElements: 6, rigging: 'Constant-curvature cabinet with integral links' }),
  L('jbl-vrx932lap', 'JBL Professional', 'VRX932LAP', 24, 597, 349, 444, 15, ['jbl-vrx-af'], 136, 100, 15,
    { minSplay: 15, splaySteps: [15], maxFlownElements: 5, active: true, rigging: 'Constant-curvature cabinet with integral links' }),
  L('jbl-vtxa6', 'JBL Professional', 'VTX A6', 18, 560, 190, 380, 15, ['jbl-a6-bump'], 134, 110, 15, { rigging: COMP }),
  L('jbl-vtxv25', 'JBL Professional', 'VTX V25-II', 94, 1240, 400, 610, 10, ['jbl-v25-bump'], 149, 90, 10, { rigging: COMP }),
  L('jbl-vtxv20', 'JBL Professional', 'VTX V20', 55, 1020, 300, 500, 15, ['jbl-v20-bump'], 143, 100, 15, { rigging: COMP }),
  S('jbl-vtxb28', 'JBL Professional', 'VTX B28', 103, 1240, 650, 900, 142, ['jbl-v25-bump']),
  S('jbl-vtxb18', 'JBL Professional', 'VTX B18', 75, 1220, 520, 800, 139, ['jbl-a12-bump']),
  S('jbl-srx828sp', 'JBL Professional', 'SRX828SP', 97, 1180, 640, 750, 139, [], { active: true, powerW: 1200 }),
  P('jbl-srx835p', 'JBL Professional', 'SRX835P', 46, 470, 1000, 470, 136, 75, 50, { active: true, powerW: 500 }),
  P('jbl-prx915', 'JBL Professional', 'PRX915', 23, 430, 710, 380, 135, 90, 60, { active: true, powerW: 330 }),
  P('jbl-vtxm22', 'JBL Professional', 'VTX M22 monitor', 33, 620, 360, 470, 136, 60, 60),

  // ---------- Martin Audio ----------
  L('ma-mla', 'Martin Audio', 'MLA', 101, 1220, 380, 640, 10, ['ma-mla-bump'], 150, 90, 10, { rigging: COMP }),
  L('ma-mlac', 'Martin Audio', 'MLA Compact', 35, 900, 274, 500, 10, ['ma-mlac-bump'], 142, 100, 10, { rigging: COMP }),
  L('ma-mlam', 'Martin Audio', 'MLA Mini', 11, 500, 160, 320, 15, ['ma-mlam-bump'], 130, 100, 15, { active: true, powerW: 150, rigging: COMP }),
  L('ma-wpm', 'Martin Audio', 'WPM', 17, 580, 190, 380, 10, ['ma-wpm-bump'], 135, 100, 10, { rigging: COMP }),
  L('ma-wps', 'Martin Audio', 'WPS', 30, 800, 255, 450, 10, ['ma-wpl-bump'], 140, 100, 10, { rigging: COMP }),
  S('ma-mlx', 'Martin Audio', 'MLX', 140, 1220, 700, 1000, 144, ['ma-mla-bump']),
  S('ma-sxh218', 'Martin Audio', 'SXH218', 112, 1220, 550, 900, 140),
  S('ma-sxc118', 'Martin Audio', 'SXC118', 66, 600, 560, 900, 136),
  P('ma-cdd12', 'Martin Audio', 'CDD12', 18, 360, 590, 360, 129, 90, 60),
  P('ma-xe500', 'Martin Audio', 'XE500 monitor', 33, 610, 360, 500, 137, 50, 50),

  // ---------- Adamson ----------
  L('adamson-e12', 'Adamson', 'E12', 70, 1300, 350, 560, 10, ['adamson-e-bump'], 147, 90, 10, { rigging: COMP }),
  L('adamson-s7', 'Adamson', 'S7', 20, 650, 210, 450, 10, ['adamson-s7-bump'], 135, 110, 10, { rigging: COMP }),
  L('adamson-cs10', 'Adamson', 'CS10', 46, 990, 280, 500, 10, ['adamson-s-bump'], 141, 110, 10, { active: true, powerW: 400, rigging: COMP }),
  L('adamson-is10', 'Adamson', 'IS10', 37, 990, 280, 500, 10, ['adamson-s-bump'], 141, 110, 10, { rigging: COMP }),
  S('adamson-e219', 'Adamson', 'E219', 122, 1300, 600, 900, 143, ['adamson-e-bump']),
  S('adamson-s119', 'Adamson', 'S119', 68, 990, 520, 800, 137, ['adamson-s-bump']),
  P('adamson-pc6', 'Adamson', 'PC6', 15, 200, 510, 300, 128, 100, 60),

  // ---------- NEXO ----------
  L('nexo-stm-m28', 'NEXO', 'STM M28', 59, 1000, 360, 600, 10, ['nexo-stm-bump'], 144, 90, 10, { rigging: COMP }),
  L('nexo-geo-m10', 'NEXO', 'GEO M10', 21, 600, 250, 350, 10, ['nexo-m10-bump'], 136, 80, 10, { rigging: COMP }),
  L('nexo-geo-m6', 'NEXO', 'GEO M6', 11, 400, 190, 250, 10, ['nexo-m6-bump'], 129, 80, 10, { rigging: COMP }),
  S('nexo-rs18', 'NEXO', 'RS18', 95, 1180, 590, 800, 141),
  S('nexo-ms18', 'NEXO', 'MSUB18', 63, 1000, 530, 680, 136, ['nexo-m10-bump']),
  P('nexo-p15', 'NEXO', 'P15', 33, 430, 690, 430, 138, 90, 50),
  P('nexo-p12', 'NEXO', 'P12', 22, 360, 580, 360, 134, 90, 50),
  P('nexo-ps15', 'NEXO', 'PS15-R2', 29, 438, 700, 392, 134, 90, 50),

  // ---------- RCF (active) ----------
  L('rcf-hdl30', 'RCF', 'HDL 30-A', 37, 1015, 330, 482, 10, ['rcf-hdl30-bump'], 135, 100, 10, { active: true, powerW: 500, rigging: COMP }),
  L('rcf-hdl20', 'RCF', 'HDL 20-A', 23, 690, 290, 430, 10, ['rcf-hdl20-bump'], 133, 100, 15, { active: true, powerW: 350, rigging: COMP }),
  L('rcf-hdl10', 'RCF', 'HDL 10-A', 16, 590, 210, 320, 10, ['rcf-hdl20-bump'], 131, 100, 15, { active: true, powerW: 300, rigging: COMP }),
  S('rcf-sub9007', 'RCF', 'SUB 9007-AS', 120, 1300, 650, 900, 142, [], { active: true, powerW: 1600 }),
  S('rcf-sub8006', 'RCF', 'SUB 8006-AS', 82, 700, 760, 900, 139, [], { active: true, powerW: 1000 }),
  P('rcf-tt25a', 'RCF', 'TT 25-A', 22, 360, 600, 380, 132, 90, 60, { active: true, powerW: 350 }),
  P('rcf-art935', 'RCF', 'ART 935-A', 26, 450, 740, 410, 134, 90, 60, { active: true, powerW: 400 }),

  // ---------- Coda Audio ----------
  L('coda-airay', 'Coda Audio', 'AiRAY', 57, 1060, 330, 530, 10, ['coda-airay-bump'], 147, 90, 10, { rigging: COMP }),
  L('coda-nray', 'Coda Audio', 'N-RAY', 27, 760, 250, 450, 10, ['coda-nray-bump'], 138, 90, 10, { rigging: COMP }),
  L('coda-viray', 'Coda Audio', 'ViRAY', 30, 790, 230, 410, 15, ['coda-nray-bump'], 139, 90, 15, { rigging: COMP }),
  S('coda-sc2f', 'Coda Audio', 'SC2-F', 52, 1060, 330, 760, 140, ['coda-airay-bump']),
  S('coda-scp', 'Coda Audio', 'SCP-F', 60, 760, 550, 700, 136, ['coda-nray-bump']),

  // ---------- Electro-Voice ----------
  L('ev-x1-90', 'Electro-Voice', 'X1-212/90', 59, 1060, 330, 520, 10, ['ev-x1-bump'], 145, 90, 10, { rigging: COMP }),
  L('ev-x2-90', 'Electro-Voice', 'X2-212/90', 66, 1140, 345, 540, 10, ['ev-x2-bump'], 147, 90, 10, { rigging: COMP }),
  S('ev-x12-128', 'Electro-Voice', 'X12-128', 72, 1060, 540, 780, 139, ['ev-x1-bump']),
  P('ev-etx35p', 'Electro-Voice', 'ETX-35P', 39, 470, 1000, 480, 136, 90, 40, { active: true, powerW: 450 }),
  P('ev-ekx15p', 'Electro-Voice', 'EKX-15P', 23, 430, 710, 380, 134, 90, 60, { active: true, powerW: 300 }),

  // ---------- Outline ----------
  L('outline-gto', 'Outline', 'GTO', 120, 1380, 450, 630, 10, ['outline-gto-bump'], 150, 90, 10, { rigging: COMP }),
  L('outline-gtoc12', 'Outline', 'GTO C-12', 63, 1130, 360, 530, 10, ['outline-gtoc-bump'], 146, 90, 10, { rigging: COMP }),
  L('outline-mantas28', 'Outline', 'Mantas 28', 30, 780, 290, 420, 10, ['outline-mantas-bump'], 139, 90, 10, { rigging: COMP }),

  // ---------- Funktion-One / K-array / QSC / Alcons / Danley ----------
  L('f1-vero', 'Funktion-One', 'Vero V90', 120, 1200, 450, 750, 10, ['f1-vero-bump'], 148, 90, 10, { rigging: 'hinged frame pins' }),
  P('f1-res2', 'Funktion-One', 'Res 2', 75, 700, 1000, 700, 138, 75, 50),
  L('kar-kh7', 'K-array', 'Firenze KH7', 45, 360, 1000, 520, 0, [], 140, 90, 20, { active: true, powerW: 600, rigging: 'column, fixed curvature' }),
  P('qsc-k122', 'QSC', 'K12.2', 18, 356, 602, 351, 132, 75, 75, { active: true, powerW: 300 }),
  S('qsc-ks118', 'QSC', 'KS118', 40, 552, 657, 772, 136, [], { active: true, powerW: 600 }),
  L('alcons-lr28', 'Alcons Audio', 'LR28', 44, 1020, 255, 480, 10, ['alcons-lr28-bump'], 146, 90, 10, { rigging: COMP }),
  P('danley-sh96', 'Danley Sound Labs', 'SH96HO', 82, 890, 890, 890, 141, 90, 60),

  // ---------- Flying frames already used by the original list get rigging data below ----------
  // L-Acoustics
  B('la-l-bump', 'L-Acoustics', 'L-BUMP', 140, 1400, 1100, { maxBoxes: 4, maxBoxesExt: 4, picks: 2, pickSpanM: 0.9, wllKg: 1500, notes: 'L2/L2D, add K1 below with L-K1 link' }),
  B('la-a-bump', 'L-Acoustics', 'A-BUMP', 26, 780, 600, { maxBoxes: 12, maxBoxesExt: 16, extName: 'A-BAR', extKg: 6, picks: 2, pickSpanM: 0.45, pickHoles: 18, holePitchMm: 25, stackMax: 4 }),
  B('la-a10-bump', 'L-Acoustics', 'A10-BUMP', 13, 560, 450, { maxBoxes: 12, picks: 2, pickSpanM: 0.33, pickHoles: 14, holePitchMm: 25, stackMax: 4 }),
  // d&b
  B('db-j-bump', 'd&b audiotechnik', 'J flying frame', 50, 1150, 950, { maxBoxes: 24, picks: 2, pickSpanM: 0.75, pickHoles: 24, holePitchMm: 25, notes: 'J-SUB may hang above J8/J12 in the same frame' }),
  // d&b Z5778/Z5779 and XSLi rigging manuals. SWL refers to the total suspended system.
  B('db-xsl-top-mount', 'd&b audiotechnik', 'Z5778 XSL Top mounting frame', 10, 660, 610, { maxBoxes: 12, picks: 2, wllKg: 500, notes: 'Use ArrayCalc for permitted hole positions and motor configuration.' }, 154),
  B('db-xsl-sub-mount', 'd&b audiotechnik', 'Z5779 XSL-SUB mounting frame', 11, 660, 610, { maxBoxes: 7, picks: 2, wllKg: 500, notes: 'Use ArrayCalc for permitted hole positions and motor configuration.' }),
  B('db-xsli-top-mount', 'd&b audiotechnik', 'Z5787 XSLi Top mounting frame', 10, 660, 610, { maxBoxes: 12, picks: 2, wllKg: 500, notes: 'Use ArrayCalc for permitted hole positions and motor configuration.' }, 154),
  B('db-xsl-bump', 'd&b audiotechnik', 'XSL flying frame', 45, 1040, 850, { maxBoxes: 18, maxBoxesExt: 24, extName: 'XSL extension', extKg: 13, picks: 2, pickSpanM: 0.65 }),
  B('db-q-bump', 'd&b audiotechnik', 'Q flying frame', 11, 660, 450, { maxBoxes: 16, picks: 2, pickSpanM: 0.35, pickHoles: 11, holePitchMm: 40, stackMax: 4 }),
  B('db-t-bump', 'd&b audiotechnik', 'T flying frame', 7, 610, 400, { maxBoxes: 12, picks: 1, pickHoles: 9, holePitchMm: 40, stackMax: 3 }),
  // Meyer
  B('meyer-mica-bump', 'Meyer Sound', 'MG-MICA grid', 36, 1080, 800, { maxBoxes: 16, picks: 2, pickSpanM: 0.6 }),
  B('meyer-mina-bump', 'Meyer Sound', 'MG-MINA grid', 12, 560, 600, { maxBoxes: 16, picks: 2, pickSpanM: 0.4, stackMax: 4 }),
  B('meyer-lina-bump', 'Meyer Sound', 'MG-LINA grid', 14, 640, 600, { maxBoxes: 16, picks: 2, pickSpanM: 0.4, stackMax: 4 }),
  // JBL
  B('jbl-vrx-af', 'JBL Professional', 'VRX-AF / VRX932LA-AF', 5, 635, 445, {
    maxBoxes: 6, picks: 1, notes: 'Check the JBL deployment tables for array limits, pick holes and permitted suspension configurations.'
  }, 51),
  B('jbl-a6-bump', 'JBL Professional', 'VTX A6 array frame', 14, 600, 520, { maxBoxes: 16, picks: 2, pickSpanM: 0.35, pickHoles: 15, holePitchMm: 25 }),
  B('jbl-v25-bump', 'JBL Professional', 'VTX V25 array frame', 60, 1280, 950, { maxBoxes: 24, picks: 2, pickSpanM: 0.75 }),
  B('jbl-v20-bump', 'JBL Professional', 'VTX V20 array frame', 38, 1060, 800, { maxBoxes: 18, picks: 2, pickSpanM: 0.6 }),
  // Martin Audio
  B('ma-mla-bump', 'Martin Audio', 'MLA grid', 85, 1260, 1050, { maxBoxes: 24, picks: 2, pickSpanM: 0.85, notes: 'set in DISPLAY 3 – angles optimised per box' }),
  B('ma-mlac-bump', 'Martin Audio', 'MLA Compact grid', 32, 940, 750, { maxBoxes: 24, picks: 2, pickSpanM: 0.6 }),
  B('ma-mlam-bump', 'Martin Audio', 'MLA Mini grid', 7, 540, 450, { maxBoxes: 16, picks: 1, pickHoles: 11, holePitchMm: 25, stackMax: 4 }),
  B('ma-wpm-bump', 'Martin Audio', 'WPM grid', 10, 620, 500, { maxBoxes: 16, picks: 2, pickSpanM: 0.35, stackMax: 4 }),
  // Adamson
  B('adamson-s7-bump', 'Adamson', 'S7 frame', 9, 690, 520, { maxBoxes: 16, picks: 2, pickSpanM: 0.35, stackMax: 4 }),
  // NEXO
  B('nexo-stm-bump', 'NEXO', 'STM bumper', 64, 1040, 900, { maxBoxes: 24, picks: 2, pickSpanM: 0.7 }),
  B('nexo-m10-bump', 'NEXO', 'GEO M10 bumper', 15, 640, 520, { maxBoxes: 16, picks: 2, pickSpanM: 0.38, stackMax: 4 }),
  B('nexo-m6-bump', 'NEXO', 'GEO M6 bumper', 7, 440, 400, { maxBoxes: 12, picks: 1, pickHoles: 9, holePitchMm: 25, stackMax: 4 }),
  // RCF
  B('rcf-hdl30-bump', 'RCF', 'FLY BAR HDL 30', 25, 1050, 700, { maxBoxes: 16, picks: 2, pickSpanM: 0.5, stackMax: 4 }),
  B('rcf-hdl20-bump', 'RCF', 'FLY BAR HDL 20', 14, 720, 600, { maxBoxes: 16, picks: 2, pickSpanM: 0.4, stackMax: 4 }),
  // Coda
  B('coda-airay-bump', 'Coda Audio', 'AiRAY flying frame', 45, 1100, 850, { maxBoxes: 24, picks: 2, pickSpanM: 0.65 }),
  B('coda-nray-bump', 'Coda Audio', 'N-RAY/ViRAY frame', 18, 800, 600, { maxBoxes: 16, picks: 2, pickSpanM: 0.45, stackMax: 4 }),
  // EV
  B('ev-x1-bump', 'Electro-Voice', 'X1 grid', 44, 1100, 850, { maxBoxes: 18, picks: 2, pickSpanM: 0.6 }),
  B('ev-x2-bump', 'Electro-Voice', 'X2 grid', 52, 1180, 900, { maxBoxes: 24, picks: 2, pickSpanM: 0.65 }),
  // Outline / F1 / Alcons
  B('outline-gto-bump', 'Outline', 'GTO bumper', 90, 1420, 1100, { maxBoxes: 24, picks: 2, pickSpanM: 0.85 }),
  B('outline-gtoc-bump', 'Outline', 'GTO C-12 bumper', 50, 1170, 900, { maxBoxes: 24, picks: 2, pickSpanM: 0.7 }),
  B('outline-mantas-bump', 'Outline', 'Mantas bumper', 18, 820, 600, { maxBoxes: 16, picks: 2, pickSpanM: 0.45 }),
  B('f1-vero-bump', 'Funktion-One', 'Vero flying frame', 80, 1250, 1000, { maxBoxes: 12, picks: 2, pickSpanM: 0.8 }),
  B('alcons-lr28-bump', 'Alcons Audio', 'LR28 frame', 35, 1060, 750, { maxBoxes: 24, picks: 2, pickSpanM: 0.6 })
]

/** Rigging limits for the frames in the original built-in list (library/builtin.ts). */
export const BUILTIN_BUMPER_RIG: Record<string, BumperRig> = {
  'la-k1-bump': { maxBoxes: 16, maxBoxesExt: 24, extName: 'K1-BAR', extKg: 15, picks: 2, pickSpanM: 0.8, wllKg: 2500, notes: 'K1-SB can hang above K1 in the same frame' },
  'la-k2-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.75, pickHoles: 21, holePitchMm: 25, wllKg: 1800, notes: 'with K2-BAR pull-back for steep sites' },
  'la-kara-bump': { maxBoxes: 24, maxBoxesExt: 24, extName: 'M-BAR', extKg: 10, picks: 2, pickSpanM: 0.5, pickHoles: 18, holePitchMm: 25, stackMax: 4 },
  'db-gsl-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.8, notes: 'SL-GSUB can hang in the same frame' },
  'db-v-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.6, pickHoles: 20, holePitchMm: 25 },
  'db-y-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.45, stackMax: 4 },
  'meyer-panther-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.8 },
  'meyer-leo-bump': { maxBoxes: 20, picks: 2, pickSpanM: 0.8 },
  'meyer-leopard-bump': { maxBoxes: 18, picks: 2, pickSpanM: 0.55, stackMax: 4 },
  'jbl-a12-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.7 },
  'ma-wpl-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.7 },
  'adamson-e-bump': { maxBoxes: 24, picks: 2, pickSpanM: 0.75 },
  'adamson-s-bump': { maxBoxes: 18, picks: 2, pickSpanM: 0.55, stackMax: 4 }
}

/** Rigging description per family for the original built-in boxes. */
export const BUILTIN_RIGGING: Record<string, string> = {
  'la-k1': COMP, 'la-k2': COMP, 'la-k3': COMP, 'la-kara2': COMP, 'la-kiva2': COMP,
  'db-gsl8': COMP, 'db-ksl8': COMP, 'db-v8': COMP, 'db-y8': COMP,
  'meyer-panther': COMP, 'meyer-leo': 'GuideALinks', 'meyer-lyon': 'GuideALinks', 'meyer-leopard': 'GuideALinks',
  'jbl-vtxa12': COMP, 'jbl-vtxa8': COMP, 'ma-wpl': COMP, 'ma-wpc': COMP,
  'adamson-e15': COMP, 'adamson-s10': COMP, 'nexo-geo-m12': TENS, 'rcf-hdl50': COMP
}
