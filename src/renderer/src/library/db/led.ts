// LED panel, processor and LED rigging database.
// Figures are indicative values gathered from public spec sheets. Panel power, weight, data and
// power-linking limits change between revisions: always confirm against the manufacturer's current
// manual before a wall is built, flown or powered.

export type LedType = 'touring' | 'fine-pitch' | 'outdoor' | 'curved' | 'floor' | 'transparent' | 'flex'
export type ProcFamily = 'brompton' | 'novastar' | 'colorlight' | 'megapixel' | 'generic'

export interface LedPanel {
  id: string
  maker: string
  series?: string
  name: string
  w: number // m
  h: number // m
  pitch: number // mm
  pxW: number
  pxH: number
  maxW: number // W per panel at full white
  avgW: number // W per panel, typical content
  kg: number
  type?: LedType
  proc?: ProcFamily // usual processing platform
  perPower230?: number // max panels on one power link-through at 230 V (manufacturer)
  perPower120?: number // same at 120 V
  perData?: number // max panels per data chain regardless of pixels (receiver limit), if stated
  maxHigh?: number // max panels hung from one hanging bar
  stackMax?: number // max panels ground-stacked with the standard frame
  rig?: string[] // compatible rigging items (LED_RIG ids)
  curve?: [number, number] // curve range in degrees (concave, convex)
  powerConn?: string
  dataConn?: string
  approx?: boolean
}

export interface LedProcessor {
  id: string
  family: ProcFamily
  name: string
  ports: number // 1G outputs (or equivalents)
  port8: number // pixels per 1G port at 8-bit, 60 Hz
  bitFactor: Record<8 | 10 | 12, number> // capacity multiplier per bit depth
  notes?: string
}

export type LedRigKind = 'hang-bar' | 'ground-stack' | 'flying-frame' | 'curve' | 'floor-frame' | 'rear-brace' | 'safety'
export interface LedRigItem {
  id: string
  name: string
  kind: LedRigKind
  wide: number // panels wide one item covers (0 = per wall)
  kg: number
  wllKg?: number
  picks?: 1 | 2 // hanging points per bar
  maxHigh?: number // panels high this item allows
  makers?: string[] // empty = generic
  notes?: string
}

/** Pixels-per-port at 8-bit/60 Hz and how 10/12-bit reduce it. Indicative figures from processor manuals. */
export const LED_PROCESSORS: LedProcessor[] = [
  { id: 'brompton-sx40', family: 'brompton', name: 'Brompton Tessera SX40 (via XD)', ports: 40, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 }, notes: '4 × 10G trunk → 1G ports on XD units' },
  { id: 'brompton-s8', family: 'brompton', name: 'Brompton Tessera S8', ports: 8, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 } },
  { id: 'brompton-s4', family: 'brompton', name: 'Brompton Tessera S4', ports: 4, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 } },
  { id: 'novastar-mx40', family: 'novastar', name: 'NovaStar MX40 Pro', ports: 20, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'novastar-mctrl4k', family: 'novastar', name: 'NovaStar MCTRL4K', ports: 16, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'novastar-vx1000', family: 'novastar', name: 'NovaStar VX1000', ports: 10, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'colorlight-z6', family: 'colorlight', name: 'Colorlight Z6 Pro', ports: 20, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'megapixel-helios', family: 'megapixel', name: 'Megapixel HELIOS (1G receivers)', ports: 16, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.6 } },
  { id: 'generic-1g', family: 'generic', name: 'Generic 1G port', ports: 8, port8: 650000, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } }
]
export const defaultProcessor = (f?: ProcFamily) => LED_PROCESSORS.find((p) => p.family === (f ?? 'generic')) ?? LED_PROCESSORS[LED_PROCESSORS.length - 1]
export const findProcessor = (id?: string) => LED_PROCESSORS.find((p) => p.id === id)

/** Pixel capacity of one data port. */
export function portCapacity(proc: LedProcessor, bitDepth: 8 | 10 | 12 = 8, fps = 60) {
  return Math.floor((proc.port8 * (proc.bitFactor[bitDepth] ?? 1) * 60) / Math.max(24, fps))
}

const G = ['generic-hang-1', 'generic-hang-2', 'generic-ground', 'safety-sling', 'rear-brace']

const P = (
  id: string, maker: string, series: string, name: string, wmm: number, hmm: number, pitch: number,
  maxW: number, avgW: number, kg: number, type: LedType, proc: ProcFamily, perPower230: number, maxHigh: number,
  rig: string[] = [], o: Partial<LedPanel> = {}
): LedPanel => ({
  id, maker, series, name, w: wmm / 1000, h: hmm / 1000, pitch,
  pxW: o.pxW ?? Math.round(wmm / pitch), pxH: o.pxH ?? Math.round(hmm / pitch),
  maxW, avgW, kg, type, proc, perPower230, perPower120: o.perPower120 ?? Math.max(1, Math.floor(perPower230 * 0.5)),
  maxHigh, rig: [...rig, ...G], approx: true, powerConn: o.powerConn ?? 'powerCON TRUE1', dataConn: o.dataConn ?? 'etherCON', ...o
})

export const LED_DB: LedPanel[] = [
  // ---- Generic ----
  P('generic-500', 'Generic', 'Indoor', '500 × 500 indoor 2.6', 500, 500, 2.6, 180, 60, 8, 'touring', 'generic', 20, 20),
  P('generic-500x1000', 'Generic', 'Outdoor', '500 × 1000 outdoor 3.9', 500, 1000, 3.9, 400, 135, 14, 'outdoor', 'generic', 8, 12),
  P('generic-500x1000-in', 'Generic', 'Indoor', '500 × 1000 indoor 3.9', 500, 1000, 3.9, 300, 100, 12.5, 'touring', 'generic', 10, 12),
  P('generic-600x337', 'Generic', 'Fine pitch', '600 × 337.5 fine pitch 1.5', 600, 337.5, 1.5625, 120, 40, 7, 'fine-pitch', 'generic', 16, 0, [], { pxW: 384, pxH: 216 }),
  P('generic-floor-500', 'Generic', 'Floor', '500 × 500 floor 3.9', 500, 500, 3.9, 150, 50, 11, 'floor', 'generic', 16, 0),
  P('generic-mesh-1000', 'Generic', 'Mesh', '1000 × 1000 transparent 15.6', 1000, 1000, 15.625, 200, 70, 9, 'transparent', 'generic', 12, 20),

  // ---- ROE Visual ----
  P('roe-bp2v2', 'ROE Visual', 'Black Pearl', 'Black Pearl BP2V2', 500, 500, 2.84, 190, 65, 9.35, 'touring', 'brompton', 12, 20, ['roe-hang-1', 'roe-hang-2', 'roe-ground', 'roe-curve'], { curve: [-10, 10], perPower120: 6 }),
  P('roe-bp2v2-1000', 'ROE Visual', 'Black Pearl', 'Black Pearl BP2V2 (500 × 1000)', 500, 1000, 2.84, 360, 125, 16.9, 'touring', 'brompton', 6, 12, ['roe-hang-1', 'roe-hang-2', 'roe-ground', 'roe-curve'], { curve: [-10, 10], perPower120: 3 }),
  P('roe-bp3', 'ROE Visual', 'Black Pearl', 'Black Pearl BP3', 500, 500, 3.47, 160, 55, 8.9, 'touring', 'brompton', 14, 20, ['roe-hang-1', 'roe-hang-2', 'roe-ground', 'roe-curve']),
  P('roe-cb3', 'ROE Visual', 'Carbon', 'Carbon CB3', 600, 1200, 3.75, 480, 160, 13.5, 'outdoor', 'brompton', 6, 20, ['roe-cb-hang', 'roe-ground']),
  P('roe-cb5', 'ROE Visual', 'Carbon', 'Carbon CB5 MKII', 600, 1200, 5.77, 430, 150, 14.5, 'outdoor', 'brompton', 6, 20, ['roe-cb-hang', 'roe-ground']),
  P('roe-cb8', 'ROE Visual', 'Carbon', 'Carbon CB8', 600, 1200, 8.3, 380, 130, 12.5, 'transparent', 'brompton', 7, 24, ['roe-cb-hang']),
  // ROE Vanish brochures: keep the original ID for saved projects using the V8T.
  ...([
    ['roe-vanish-v8', 'V8T', 1, 1, 112, 112, 480, 240, 18.20, 'outdoor'],
    ['roe-vanish-v8t-h', 'V8T-H', 1, 0.5, 112, 56, 260, 130, 11.22, 'outdoor'],
    ['roe-vanish-v8t-v', 'V8T-V', 0.5, 1, 56, 112, 260, 130, 14.56, 'outdoor'],
    ['roe-vanish-v5s-mkii', 'V5S MKII', 1, 1, 176, 176, 440, 220, 10.9, 'transparent'],
    ['roe-vanish-v8s-mkii', 'V8S MKII', 1, 1, 112, 112, 460, 230, 9.6, 'transparent']
  ] as const).map(([id, model, w, h, pxW, pxH, maxW, avgW, kg, type]): LedPanel => ({
    id, maker: 'ROE Visual', series: 'Vanish', name: `Vanish ${model}`,
    w, h, pxW, pxH, pitch: pxW === 176 ? 5.6 : 8.9, maxW, avgW, kg, type, approx: true
  })),
  P('roe-dm2', 'ROE Visual', 'Diamond', 'Diamond DM2.6', 500, 500, 2.6, 200, 70, 9.4, 'touring', 'brompton', 12, 20, ['roe-hang-1', 'roe-hang-2', 'roe-ground', 'roe-curve']),
  P('roe-rb2', 'ROE Visual', 'Ruby', 'Ruby RB2.3B', 600, 337.5, 2.3, 130, 45, 7.2, 'fine-pitch', 'brompton', 16, 16, ['roe-hang-1', 'roe-ground'], { pxW: 260, pxH: 146 }),
  P('roe-rb15', 'ROE Visual', 'Ruby', 'Ruby RB1.5F', 600, 337.5, 1.5625, 140, 50, 7.5, 'fine-pitch', 'brompton', 14, 16, ['roe-hang-1', 'roe-ground'], { pxW: 384, pxH: 216 }),
  P('roe-bm4', 'ROE Visual', 'Black Marble', 'Black Marble BM4 (floor)', 500, 500, 4.76, 160, 55, 11.5, 'floor', 'brompton', 14, 0, ['floor-frame']),

  // ---- Absen ----
  P('absen-pl25', 'Absen', 'Polaris', 'PL2.5 Pro V2', 500, 500, 2.5, 160, 55, 7.5, 'touring', 'novastar', 14, 20, ['absen-hang-1', 'absen-hang-2', 'absen-ground', 'absen-curve'], { curve: [-10, 10] }),
  P('absen-pl39', 'Absen', 'Polaris', 'PL3.9 Pro V2 (500 × 1000)', 500, 1000, 3.9, 300, 100, 13, 'touring', 'novastar', 8, 14, ['absen-hang-1', 'absen-hang-2', 'absen-ground', 'absen-curve']),
  P('absen-ju26', 'Absen', 'JU', 'JU2.6 Lite', 500, 500, 2.6, 180, 60, 7.2, 'touring', 'novastar', 14, 16, ['absen-hang-1', 'absen-ground']),
  P('absen-a27', 'Absen', 'Acclaim', 'A27 Plus', 600, 337.5, 2.7, 135, 45, 6.8, 'fine-pitch', 'novastar', 16, 12, ['absen-hang-1', 'absen-ground']),
  P('absen-x5', 'Absen', 'X', 'X5 outdoor', 500, 1000, 5.2, 450, 150, 12.5, 'outdoor', 'novastar', 7, 14, ['absen-hang-1', 'absen-hang-2', 'absen-ground']),
  P('absen-n-floor', 'Absen', 'NX', 'NX3.9 floor', 500, 500, 3.9, 150, 50, 10.5, 'floor', 'novastar', 16, 0, ['floor-frame']),

  // ---- INFiLED ----
  P('infiled-er26', 'INFiLED', 'ER', 'ER2.6', 500, 500, 2.6, 190, 65, 7.8, 'touring', 'brompton', 12, 20, ['infiled-hang-1', 'infiled-hang-2', 'infiled-ground', 'infiled-curve']),
  P('infiled-er39', 'INFiLED', 'ER', 'ER3.9 (500 × 1000)', 500, 1000, 3.9, 320, 110, 13.5, 'touring', 'brompton', 7, 14, ['infiled-hang-1', 'infiled-hang-2', 'infiled-ground']),
  P('infiled-db19', 'INFiLED', 'DB', 'DB1.9', 500, 500, 1.95, 200, 70, 8.2, 'fine-pitch', 'brompton', 12, 16, ['infiled-hang-1', 'infiled-ground']),
  P('infiled-ar39', 'INFiLED', 'AR', 'AR3.9 outdoor', 500, 1000, 3.9, 420, 140, 13.8, 'outdoor', 'brompton', 7, 14, ['infiled-hang-1', 'infiled-hang-2', 'infiled-ground']),
  P('infiled-x', 'INFiLED', 'X', 'X1.9 (XR)', 500, 500, 1.95, 220, 75, 8.5, 'fine-pitch', 'brompton', 12, 16, ['infiled-hang-1', 'infiled-ground']),

  // ---- Unilumin ----
  P('unilumin-upad', 'Unilumin', 'Upad', 'Upad IV 2.6', 500, 500, 2.6, 170, 60, 7.5, 'touring', 'novastar', 14, 20, ['unilumin-hang-1', 'unilumin-hang-2', 'unilumin-ground']),
  P('unilumin-upad39', 'Unilumin', 'Upad', 'Upad IV 3.9 (500 × 1000)', 500, 1000, 3.9, 310, 105, 13, 'touring', 'novastar', 8, 14, ['unilumin-hang-1', 'unilumin-hang-2', 'unilumin-ground']),
  P('unilumin-urm', 'Unilumin', 'URM', 'URM III 1.9', 500, 500, 1.9, 180, 60, 8, 'fine-pitch', 'novastar', 12, 16, ['unilumin-hang-1', 'unilumin-ground']),
  P('unilumin-uslim', 'Unilumin', 'Uslim', 'Uslim III 1.5', 600, 337.5, 1.5625, 125, 40, 6.5, 'fine-pitch', 'novastar', 16, 0, [], { pxW: 384, pxH: 216 }),

  // ---- Leyard / Vanguard ----
  P('leyard-cle', 'Leyard', 'CLE', 'CLE2.6', 500, 500, 2.6, 175, 60, 8, 'touring', 'novastar', 14, 20, ['generic-hang-1']),
  P('vanguard-vxr', 'Leyard / Vanguard', 'VX', 'VX2.6', 500, 500, 2.6, 180, 60, 8.5, 'touring', 'megapixel', 12, 20),

  // ---- Glux / Desay / AOTO / Liantronics ----
  P('glux-g39', 'Glux', 'Spark', 'Spark 3.9', 500, 1000, 3.9, 300, 100, 12, 'touring', 'novastar', 8, 14),
  P('glux-p26', 'Glux', 'Spark', 'Spark 2.6', 500, 500, 2.6, 160, 55, 7.5, 'touring', 'novastar', 14, 20),
  P('desay-a26', 'Desay', 'Rental', 'A2.6 rental', 500, 500, 2.6, 170, 60, 7.8, 'touring', 'novastar', 14, 18),
  P('aoto-rm26', 'AOTO', 'RM', 'RM2.6', 500, 500, 2.6, 185, 62, 7.9, 'touring', 'novastar', 14, 18),
  P('lian-m', 'Liantronics', 'M', 'M2.6', 500, 500, 2.6, 175, 58, 7.4, 'touring', 'novastar', 14, 18),

  // ---- Chauvet / ADJ / Elation (touring video) ----
  P('chauvet-f2', 'Chauvet Professional', 'F', 'F2 (500 × 500)', 500, 500, 2.6, 160, 55, 7.6, 'touring', 'novastar', 14, 16),
  P('chauvet-f4', 'Chauvet Professional', 'F', 'F4 outdoor (500 × 1000)', 500, 1000, 4.8, 380, 125, 13, 'outdoor', 'novastar', 7, 12),
  P('chauvet-f4t', 'Chauvet Professional', 'F', 'F4T transparent', 500, 1000, 4.8, 220, 75, 7.5, 'transparent', 'novastar', 10, 14),
  P('adj-vs2', 'ADJ', 'VS', 'VS2 (500 × 500)', 500, 500, 2.5, 150, 50, 7.5, 'touring', 'novastar', 14, 12),

  // ---- Flex / creative ----
  P('roe-strip-flex', 'ROE Visual', 'Topaz', 'Topaz flexible 2.8', 480, 240, 2.8, 60, 20, 1.2, 'flex', 'brompton', 30, 0),
  P('generic-flex-320', 'Generic', 'Flex', 'Flexible module 320 × 160', 320, 160, 2.5, 30, 10, 0.4, 'flex', 'novastar', 40, 0)
]

/** LED rigging and support hardware. Indicative weights and limits. */
export const LED_RIG: LedRigItem[] = [
  { id: 'generic-hang-1', name: 'Single hanging bar (1 panel)', kind: 'hang-bar', wide: 1, kg: 3, wllKg: 400, picks: 1, maxHigh: 20 },
  { id: 'generic-hang-2', name: 'Double hanging bar (2 panels)', kind: 'hang-bar', wide: 2, kg: 5.5, wllKg: 750, picks: 1, maxHigh: 20 },
  { id: 'generic-header-4', name: 'Header beam (4 panels, 2 picks)', kind: 'flying-frame', wide: 4, kg: 18, wllKg: 1500, picks: 2, maxHigh: 20 },
  { id: 'generic-ground', name: 'Ground stack base + rear bracing', kind: 'ground-stack', wide: 2, kg: 18, maxHigh: 8, notes: 'base frame + ballast; rear braces above 4 panels' },
  { id: 'rear-brace', name: 'Rear support brace', kind: 'rear-brace', wide: 2, kg: 6, notes: 'every 2 columns on ground stacks' },
  { id: 'safety-sling', name: 'Safety sling per bar', kind: 'safety', wide: 1, kg: 0.5 },
  { id: 'floor-frame', name: 'Floor support frame (adjustable feet)', kind: 'floor-frame', wide: 1, kg: 2.5, notes: 'per panel' },
  { id: 'roe-hang-1', name: 'ROE single hanging bar 500', kind: 'hang-bar', wide: 1, kg: 2.6, wllKg: 400, picks: 1, maxHigh: 20, makers: ['ROE Visual'] },
  { id: 'roe-hang-2', name: 'ROE double hanging bar 1000', kind: 'hang-bar', wide: 2, kg: 4.9, wllKg: 750, picks: 1, maxHigh: 20, makers: ['ROE Visual'] },
  { id: 'roe-cb-hang', name: 'ROE Carbon hanging bar 600 / 1200', kind: 'hang-bar', wide: 2, kg: 6.2, wllKg: 900, picks: 2, maxHigh: 24, makers: ['ROE Visual'] },
  { id: 'roe-ground', name: 'ROE ground-stack bar + outriggers', kind: 'ground-stack', wide: 2, kg: 14, maxHigh: 8, makers: ['ROE Visual'] },
  { id: 'roe-curve', name: 'ROE curve connectors (−10° / +10°)', kind: 'curve', wide: 1, kg: 0.4, makers: ['ROE Visual'] },
  { id: 'absen-hang-1', name: 'Absen single flying bar', kind: 'hang-bar', wide: 1, kg: 2.8, wllKg: 400, picks: 1, maxHigh: 20, makers: ['Absen'] },
  { id: 'absen-hang-2', name: 'Absen double flying bar', kind: 'hang-bar', wide: 2, kg: 5.2, wllKg: 700, picks: 1, maxHigh: 20, makers: ['Absen'] },
  { id: 'absen-ground', name: 'Absen stacking base', kind: 'ground-stack', wide: 2, kg: 15, maxHigh: 8, makers: ['Absen'] },
  { id: 'absen-curve', name: 'Absen curve locks', kind: 'curve', wide: 1, kg: 0.3, makers: ['Absen'] },
  { id: 'infiled-hang-1', name: 'INFiLED single hanging bar', kind: 'hang-bar', wide: 1, kg: 2.7, wllKg: 400, picks: 1, maxHigh: 20, makers: ['INFiLED'] },
  { id: 'infiled-hang-2', name: 'INFiLED double hanging bar', kind: 'hang-bar', wide: 2, kg: 5, wllKg: 700, picks: 1, maxHigh: 20, makers: ['INFiLED'] },
  { id: 'infiled-ground', name: 'INFiLED ground support', kind: 'ground-stack', wide: 2, kg: 16, maxHigh: 8, makers: ['INFiLED'] },
  { id: 'infiled-curve', name: 'INFiLED curve pieces', kind: 'curve', wide: 1, kg: 0.3, makers: ['INFiLED'] },
  { id: 'unilumin-hang-1', name: 'Unilumin single hanging bar', kind: 'hang-bar', wide: 1, kg: 2.7, wllKg: 400, picks: 1, maxHigh: 20, makers: ['Unilumin'] },
  { id: 'unilumin-hang-2', name: 'Unilumin double hanging bar', kind: 'hang-bar', wide: 2, kg: 5, wllKg: 700, picks: 1, maxHigh: 20, makers: ['Unilumin'] },
  { id: 'unilumin-ground', name: 'Unilumin stacking frame', kind: 'ground-stack', wide: 2, kg: 15, maxHigh: 8, makers: ['Unilumin'] }
]

export const findLedRig = (id?: string) => LED_RIG.find((r) => r.id === id)
export const rigFor = (p: LedPanel) => (p.rig ?? []).map(findLedRig).filter((x): x is LedRigItem => !!x)
