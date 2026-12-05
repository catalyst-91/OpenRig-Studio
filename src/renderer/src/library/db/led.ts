import { ledRigSpecs } from '../specRegistry'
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
  bendStep?: number
  curve?: [number, number] // curve range in degrees (concave, convex)
  powerConn?: string
  dataConn?: string
  approx?: boolean
  sourceUrl?: string
  installationOnly?: boolean
}

export interface LedProcessor {
  id: string
  family: ProcFamily
  name: string
  ports: number // 1G outputs (or equivalents)
  port8: number // pixels per 1G port at 8-bit, 60 Hz
  bitFactor: Record<8 | 10 | 12, number> // capacity multiplier per bit depth
  notes?: string
  extenderTrunks?: number
  extenderRequired?: boolean
  supportedDepths?: (8 | 10 | 12)[]
  maxPixels?: Partial<Record<8 | 10 | 12, number>>
  maxOutput?: { w: number; h: number }
  maxFps?: number
  narrowPortWidth?: number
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
  referenceOnly?: boolean
}

/** Pixels-per-port at 8-bit/60 Hz and how 10/12-bit reduce it. Indicative figures from processor manuals. */
export const LED_PROCESSORS: LedProcessor[] = [
  { id: 'brompton-sx40', family: 'brompton', name: 'Brompton Tessera SX40 (via XD)', extenderTrunks: 4, extenderRequired: true, ports: 40, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 }, notes: '4 × 10G trunk → 1G ports on XD units' },
  { id: 'brompton-s8', family: 'brompton', name: 'Brompton Tessera S8', ports: 8, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 } },
  { id: 'brompton-s4', family: 'brompton', name: 'Brompton Tessera S4', ports: 4, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.5 } },
  { id: 'novastar-mx40', family: 'novastar', name: 'NovaStar MX40 Pro', extenderTrunks: 2, ports: 20, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'novastar-mctrl4k', family: 'novastar', name: 'NovaStar MCTRL4K', extenderTrunks: 2, ports: 16, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'novastar-vx1000', family: 'novastar', name: 'NovaStar VX1000', extenderTrunks: 1, ports: 10, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'novastar-ku20', family: 'novastar', name: 'NovaStar KU20', ports: 6, port8: 659722,
    bitFactor: { 8: 1, 10: 1, 12: 1 }, supportedDepths: [8], maxPixels: { 8: 3900000 },
    maxOutput: { w: 4096, h: 4096 }, maxFps: 120, narrowPortWidth: 128,
    notes: 'Standard firmware supports 8-bit output. NovaStar documents a separate 10-bit customization.' },
  { id: 'novastar-mctrl600', family: 'novastar', name: 'NovaStar MCTRL600', ports: 4, port8: 650000,
    bitFactor: { 8: 1, 10: 0.5, 12: 0.5 }, maxPixels: { 8: 2304000, 10: 1296000, 12: 1296000 },
    maxOutput: { w: 3840, h: 2560 }, maxFps: 60,
    notes: 'Four RJ45 outputs. High-bit-depth input is limited to 1440 × 900 at 60 Hz; per-port derating is a planning estimate.' },
  { id: 'colorlight-z6', family: 'colorlight', name: 'Colorlight Z6 Pro', extenderTrunks: 2, extenderRequired: true, ports: 20, port8: 655360, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } },
  { id: 'megapixel-helios', family: 'megapixel', name: 'Megapixel HELIOS (1G receivers)', ports: 16, port8: 525000, bitFactor: { 8: 1, 10: 0.75, 12: 0.6 } },
  { id: 'generic-1g', family: 'generic', name: 'Generic 1G port', ports: 8, port8: 650000, bitFactor: { 8: 1, 10: 0.5, 12: 0.5 } }
]
export interface LedExtender {
  id: string
  name: string
  family: ProcFamily
  outputs: number
  source: string
  reducedOutputs?: number
}

export const LED_EXTENDERS: LedExtender[] = [
  { id: 'novastar-cvt10', name: 'NovaStar CVT10', family: 'novastar', outputs: 10, reducedOutputs: 8, source: 'https://shop.absen.com/products/convertor' },
  { id: 'novastar-cvt10-pro', name: 'NovaStar CVT10 Pro', family: 'novastar', outputs: 10, reducedOutputs: 8, source: 'https://www.novastar.tech/tpl/CVT10_PRO.html' },
  { id: 'brompton-xd', name: 'Brompton Tessera XD', family: 'brompton', outputs: 10, source: 'https://www.bromptontech.com/product/xd/' },
  { id: 'colorlight-h10fn', name: 'Colorlight H10FN', family: 'colorlight', outputs: 10, source: 'https://download.colorlightinside.com/H10FN-Specification%C2%A0V1.5.pdf' }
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

const ABSEN_PL_SPEC = 'https://www.usabsen.com/wp-content/uploads/2025/02/PL-V2-Spec-NA1-PL-V2-Spec-NA1.pdf'

type CabinetRow = [w: number, h: number, kg: number, pxW: number, pxH: number]
function eventPixels(series: string, model: string, pitch: number, maxWm2: number, avgWm2: number,
  type: LedType, path: string, rows: CabinetRow[], installationOnly = false): LedPanel[] {
  return rows.map(([wmm, hmm, kg, pxW, pxH]) => {
    const w = wmm / 1000, h = hmm / 1000
    return {
      id: 'eventpixels-' + model.toLowerCase().replace('.', '') + '-' + wmm + 'x' + hmm,
      maker: 'Event Pixels', series, name: `${model} (${wmm} × ${hmm})`, pitch, w, h, kg, pxW, pxH, type,
      maxW: Math.round(maxWm2 * w * h * 100) / 100, avgW: Math.round(avgWm2 * w * h * 100) / 100,
      sourceUrl: 'https://eventpixels.com.au/' + path, installationOnly, approx: true
    }
  })
}

const eventFpl = (model: string, pitch: number, power: [number, number], pixels: [short: number, square: number, long: number]) =>
  eventPixels('FPL', model, pitch, ...power, 'outdoor', 'collections/fpl-series', [
    [750, 500, 16, pixels[1], pixels[0]], [750, 750, 23, pixels[1], pixels[1]],
    [1000, 500, 20, pixels[2], pixels[0]], [1000, 750, 27, pixels[2], pixels[1]]
  ], true)

export const LED_DB: LedPanel[] = [
  // Manufacturer cabinet dimensions, resolution, weight and power. Accessory limits are separate.
  ...([
    ['roe-jet26', 'Jet 2.6', 1, 2.604, 192, 384, 10.3, 280, 140, 12, 6],
    ['roe-jet31', 'Jet 3.1', 1, 3.125, 160, 320, 10.3, 280, 140, 12, 6],
    ['roe-jet39', 'Jet 3.9', 1, 3.91, 128, 256, 10.3, 290, 145, 12, 6],
    ['roe-jet26-half', 'Jet 2.6 Half', 0.5, 2.604, 192, 192, 5.8, 140, 70, 24, 12],
    ['roe-jet31-half', 'Jet 3.1 Half', 0.5, 3.125, 160, 160, 5.8, 140, 70, 24, 12],
    ['roe-jet39-half', 'Jet 3.9 Half', 0.5, 3.91, 128, 128, 5.8, 145, 72.5, 24, 12]
  ] as const).map(([id, name, h, pitch, pxW, pxH, kg, maxW, avgW, maxHigh, stackMax]): LedPanel => ({
    id, name, maker: 'ROE Visual', series: 'Jet', type: 'touring', w: 0.5, h, pitch, pxW, pxH, kg, maxW, avgW,
    maxHigh, stackMax, curve: [-5, 5], approx: true
  })),
  ...([
    ['infiled-gx2-i19-mini', 'Indoor 1.95 Mini', 0.5, 1.95, 256, 256, 8.09, 130, 43, 'fine-pitch'],
    ['infiled-gx2-i19', 'Indoor 1.95', 1, 1.95, 256, 512, 13.98, 260, 87, 'fine-pitch'],
    ['infiled-gx2-i25-mini', 'Indoor 2.5 Mini', 0.5, 2.5, 200, 200, 8.2, 150, 50, 'touring'],
    ['infiled-gx2-i25', 'Indoor 2.5', 1, 2.5, 200, 400, 14.2, 300, 100, 'touring'],
    ['infiled-gx2-i29-mini', 'Indoor 2.97 Mini', 0.5, 2.97, 168, 168, 8.12, 150, 50, 'touring'],
    ['infiled-gx2-i29', 'Indoor 2.97', 1, 2.97, 168, 336, 14.06, 300, 100, 'touring'],
    ['infiled-gx2-o39-mini', 'Outdoor 3.91 Mini', 0.5, 3.91, 128, 128, 7.66, 170, 57, 'outdoor'],
    ['infiled-gx2-o39', 'Outdoor 3.91', 1, 3.91, 128, 256, 13.12, 340, 113, 'outdoor']
  ] as const).map(([id, model, h, pitch, pxW, pxH, kg, maxW, avgW, type]): LedPanel => ({
    id, name: `GXmk2 ${model}`, maker: 'INFiLED', series: 'GXmk2', type, w: 0.5, h, pitch, pxW, pxH, kg, maxW, avgW, approx: true
  })),
  ...([
    ['digiled-max3950', 'MAX3950o', 3.951, 243],
    ['digiled-max5710', 'MAX5710o', 5.714, 168],
    ['digiled-max6670', 'MAX6670o', 6.667, 144],
    ['digiled-max8000', 'MAX8000o', 8, 120],
    ['digiled-max10', 'MAX10o', 10.667, 90]
  ] as const).map(([id, model, pitch, pixels]): LedPanel => ({
    id, name: `digiTILE ${model}`, maker: 'digiLED', series: 'digiTILE MAX', type: 'outdoor',
    w: 0.96, h: 0.96, pitch, pxW: pixels, pxH: pixels,
    kg: 38 * 0.96 ** 2, maxW: 629 * 0.96 ** 2, avgW: 189 * 0.96 ** 2, approx: true
  })),

  // YES TECH MG7S Pro: size and resolution per cabinet. Max power includes the stated +15% tolerance.
  ...([
    ['yes-mg7s-pro-39-hb', 'P03JUFU08', 3.9, 128, 6, 750, 280],
    ['yes-mg7s-pro-39', 'P03JUFU11', 3.9, 128, 5.9, 550, 180],
    ['yes-mg7s-pro-48-hb', 'P04UFQ07', 4.8, 104, 5.8, 650, 210],
    ['yes-mg7s-pro-48', 'P04UFQ13', 4.8, 104, 5.8, 550, 210]
  ] as const).map(([id, model, pitch, pixels, kg, max, avg]): LedPanel => ({
    id, name: `MG7S Pro ${model}`, maker: 'YES TECH', series: 'MG7S Pro', type: 'outdoor',
    w: 0.5, h: 0.5, pitch, pxW: pixels, pxH: pixels, kg, maxW: Math.ceil(max * 0.25 * 1.15), avgW: avg * 0.25, approx: true
  })),

  // ---- Generic ----
  P('generic-500', 'Generic', 'Indoor', '500 × 500 indoor 2.6', 500, 500, 2.6, 180, 60, 8, 'touring', 'generic', 20, 20),
  P('generic-500x1000', 'Generic', 'Outdoor', '500 × 1000 outdoor 3.9', 500, 1000, 3.9, 400, 135, 14, 'outdoor', 'generic', 8, 12),
  P('generic-500x1000-in', 'Generic', 'Indoor', '500 × 1000 indoor 3.9', 500, 1000, 3.9, 300, 100, 12.5, 'touring', 'generic', 10, 12),
  P('generic-pixel-strip', 'Generic', 'Pixel strips', '1 m RGB pixel strip', 1000, 25, 1000 / 60, 0, 0, 0, 'flex', 'generic', 1, 1, [], { pxW: 60, pxH: 1, powerConn: 'Enter strip power specification', dataConn: 'Pixel controller' }),
  P('generic-600x337', 'Generic', 'Fine pitch', '600 × 337.5 fine pitch 1.5', 600, 337.5, 1.5625, 120, 40, 7, 'fine-pitch', 'generic', 16, 0, [], { pxW: 384, pxH: 216 }),
  P('generic-floor-500', 'Generic', 'Floor', '500 × 500 floor 3.9', 500, 500, 3.9, 150, 50, 11, 'floor', 'generic', 16, 0),
  P('generic-mesh-1000', 'Generic', 'Mesh', '1000 × 1000 transparent 15.6', 1000, 1000, 15.625, 200, 70, 9, 'transparent', 'generic', 12, 20),

  // ROE Visual Ruby, Graphite and Carbon product brochures.
  ...([
    ['roe-rb12', 'Ruby', 'RB1.2', 0.5, 0.5, 1.25, 400, 400, 210, 105, 8.24, 'fine-pitch'],
    ['roe-rb15-standard', 'Ruby', 'RB1.5', 0.5, 0.5, 1.56, 320, 320, 210, 105, 8.16, 'fine-pitch'],
    ['roe-rb23', 'Ruby', 'RB2.3', 0.5, 0.5, 2.31, 216, 216, 180, 90, 8.16, 'fine-pitch'],
    ['roe-gp26', 'Graphite', 'GP2.6', 0.5, 1, 2.604, 192, 384, 320, 160, 9, 'touring'],
    ['roe-gp26-4in1', 'Graphite', 'GP2.6 4-in-1', 0.5, 1, 2.604, 192, 384, 250, 125, 8.6, 'touring'],
    ['roe-gp31', 'Graphite', 'GP3.1', 0.5, 1, 3.125, 160, 320, 320, 160, 9, 'touring'],
    ['roe-gp39', 'Graphite', 'GP3.9', 0.5, 1, 3.91, 128, 256, 320, 160, 9, 'touring'],
    ['roe-cb5-white', 'Carbon', 'CB5 White LED', 0.6, 1.2, 5.77, 104, 208, 500, 250, 13.85, 'outdoor'],
    ['roe-cb5-black-hb', 'Carbon', 'CB5 Black HB', 0.6, 1.2, 5.77, 104, 208, 650, 330, 13.85, 'outdoor']
  ] as const).map(([id, series, model, w, h, pitch, pxW, pxH, maxW, avgW, kg, type]): LedPanel => ({
    id, maker: 'ROE Visual', series, name: `${series} ${model}`,
    w, h, pitch, pxW, pxH, maxW, avgW, kg, type, approx: true
  })),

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
  // Absen NA specifications V20240914 (Pro) and V20240729 (Plus). Link-through per PL V2 manual.
  P('absen-pl29-pro-half', 'Absen', 'Polaris', 'PL2.9 Pro V2 Half (500 × 500)', 500, 500, 2.97, 152.5, 51, 8, 'outdoor', 'novastar', 14, 20,
    ['absen-hang-1', 'absen-hang-2', 'absen-ground'], { pxW: 168, pxH: 168, perPower120: 7, sourceUrl: ABSEN_PL_SPEC }),
  P('absen-pl29-pro-full', 'Absen', 'Polaris', 'PL2.9 Pro V2 Full (500 × 1000)', 500, 1000, 2.97, 305, 102, 13, 'outdoor', 'novastar', 7, 10,
    ['absen-hang-1', 'absen-hang-2', 'absen-ground'], { pxW: 168, pxH: 336, perPower120: 4, sourceUrl: ABSEN_PL_SPEC }),
  P('absen-pl29-plus-half', 'Absen', 'Polaris', 'PL2.9 Plus V2 Half (500 × 500)', 500, 500, 2.97, 140, 46.75, 7.8, 'touring', 'novastar', 24, 20,
    ['absen-hang-1', 'absen-hang-2', 'absen-ground'], { pxW: 168, pxH: 168, perPower120: 12, sourceUrl: ABSEN_PL_SPEC }),
  P('absen-pl29-plus-full', 'Absen', 'Polaris', 'PL2.9 Plus V2 Full (500 × 1000)', 500, 1000, 2.97, 280, 93.5, 12.5, 'touring', 'novastar', 12, 10,
    ['absen-hang-1', 'absen-hang-2', 'absen-ground'], { pxW: 168, pxH: 336, perPower120: 6, sourceUrl: ABSEN_PL_SPEC }),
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
  P('chauvet-f4', 'Chauvet Professional', 'F', 'F4 outdoor (500 × 1000)', 500, 1000, 4.8, 380, 125, 13, 'outdoor', 'novastar', 7, 12, ['chauvet-rb-f50', 'chauvet-f-ground']),
  P('chauvet-f4t', 'Chauvet Professional', 'F', 'F4T transparent', 500, 1000, 4.8, 220, 75, 7.5, 'transparent', 'novastar', 10, 14),
  P('adj-vs2', 'ADJ', 'VS', 'VS2 (500 × 500)', 500, 500, 2.5, 150, 50, 7.5, 'touring', 'novastar', 14, 12),

  // Cabinet specifications and hardware references from Absen, ROE Visual and INFiLED.
  ...([
    ['absen-fl25', 'FL2.5 (PL2.5 Pro V2)', 2.5, 200, 170, 57.5, 7],
    ['absen-fl26', 'FL2.6 (Flex V2)', 2.604, 192, 150, 50, 7],
    ['absen-fl29', 'FL2.9', 2.97, 168, 124.5, 41.5, 7],
    ['absen-saturn19c', 'Saturn SA1.9-C', 1.953, 256, 110, 36.5, 9],
    ['absen-saturn26c', 'Saturn SA2.6-C', 2.604, 192, 135, 45, 9]
  ] as const).map(([id, name, pitch, pixels, maxW, avgW, kg]): LedPanel => {
    const saturn = id.includes('saturn')
    return {
      id, name, maker: 'Absen', series: saturn ? 'Saturn-C' : 'Flex', w: .5, h: .5, pitch, pxW: pixels, pxH: pixels,
      maxW, avgW, kg, type: 'flex', proc: 'novastar', curve: saturn ? [-30, 30] : [-45, 45], bendStep: saturn ? 1.25 : undefined,
      maxHigh: saturn ? undefined : 2, rig: saturn ? ['absen-saturn-flex-hang', 'absen-saturn-flex-stack'] : ['absen-flex-block', 'absen-flex-stack'],
      sourceUrl: saturn ? 'https://www.absen.com/product/sa-c-series' : 'https://www.usabsen.com/wp-content/uploads/2024/04/-FL-Series-Cutsheet-NA-20240204.pdf',
      approx: true
    }
  }),
  { id: 'roe-ruby-c15f', maker: 'ROE Visual', series: 'Ruby-C', name: 'Ruby RB-C1.5F', type: 'flex', proc: 'megapixel',
    w: .5, h: .5, pitch: 1.5625, pxW: 320, pxH: 320, kg: 8.58, maxW: 140, avgW: 70, curve: [-20, 20], maxHigh: 20, stackMax: 12,
    rig: ['roe-ruby-c-hang', 'roe-ruby-c-stack'], sourceUrl: 'https://www.roevisual.com/us-en/products/ruby-c', approx: true },
  { id: 'infiled-xmk3-195', maker: 'INFiLED', series: 'Xmk3', name: 'Xmk3 1.95 M2', type: 'flex', proc: 'novastar',
    w: .5, h: .5, pitch: 1.953, pxW: 256, pxH: 256, kg: 7.7, maxW: 150, avgW: 50, curve: [-45, 45], maxHigh: 18, stackMax: 18,
    rig: ['infiled-xmk3-hang', 'infiled-xmk3-stack'], sourceUrl: 'https://www.infiled.com/products-infiled/il-rss-irx1-95m2mk3/', approx: true },

  // ---- Flex / creative ----
  P('roe-strip-flex', 'ROE Visual', 'Topaz', 'Topaz flexible 2.8', 480, 240, 2.8, 60, 20, 1.2, 'flex', 'brompton', 30, 0),
  P('generic-flex-320', 'Generic', 'Flex', 'Flexible module 320 × 160', 320, 160, 2.5, 30, 10, 0.4, 'flex', 'novastar', 40, 0),
  ...eventPixels('TUNA', 'TUNA2.6', 2.6, 665, 222, 'outdoor', 'collections/tuna-series-outdoor', [[500, 500, 7.6, 192, 192], [500, 1000, 12.8, 192, 384]]),
  ...eventPixels('TUNA', 'TUNA2.9', 2.97, 480, 160, 'outdoor', 'collections/tuna-series-outdoor', [[500, 500, 7.6, 168, 168]]),
  ...eventPixels('TUNA', 'TUNA3.9', 3.91, 720, 240, 'outdoor', 'collections/tuna-series-outdoor', [[500, 500, 7.6, 128, 128], [500, 1000, 12.8, 128, 256]]),
  ...eventFpl('FPL3.1', 3.125, [665, 222], [160, 240, 320]),
  ...eventFpl('FPL3.9', 3.90625, [750, 250], [128, 192, 256]),
  ...eventFpl('FPL4.8', 4.8077, [720, 240], [104, 156, 208]),
  ...eventPixels('FPK', 'FPK2', 2, 480, 160, 'fine-pitch', 'collections/indoor-installation',
    [[512, 576, 8, 256, 288], [768, 576, 12, 384, 288], [1024, 576, 15, 512, 288]], true),
  ...eventPixels('FPK', 'FPK2.6', 2.667, 480, 160, 'fine-pitch', 'collections/indoor-installation',
    [[512, 576, 8, 192, 216], [768, 576, 12, 288, 216], [1024, 576, 15, 384, 216]], true),
  ...eventPixels('FPX', 'FPX1.9', 1.953, 650, 217, 'fine-pitch', 'collections/indoor-installation',
    [[500, 250, 3, 256, 128], [500, 500, 6, 256, 256], [1000, 500, 18, 512, 256]], true),
  ...eventPixels('FPX', 'FPX2.4', 2.404, 650, 217, 'fine-pitch', 'collections/indoor-installation',
    [[500, 500, 6, 208, 208], [1000, 500, 18, 416, 208]], true),
  ...eventPixels('VD', 'VD3IP', 3, 1000, 600, 'touring', 'products/vd3ip', [[576, 576, 12.5, 192, 192]]),
  ...eventPixels('VD', 'VD2.6IP500MI', 2.604, 640, 200, 'touring', 'products/vd2-6ip500mi', [[500, 500, 7.1, 192, 192]]),
  ...eventPixels('VD', 'VD3.91IT500XC', 3.91, 600, 240, 'transparent', 'products/vd3-91it', [[500, 500, 4, 128, 64]]),
]

/** LED rigging and support hardware. Indicative weights and limits. */
export const LED_RIG: LedRigItem[] = [
  { id: 'absen-flex-block', name: 'Absen Flex independent hanging block', kind: 'hang-bar', wide: 1, kg: 0, maxHigh: 2, referenceOnly: true },
  { id: 'absen-flex-stack', name: 'Absen Flex stacking system with curve connections', kind: 'ground-stack', wide: 1, kg: 0, referenceOnly: true },
  { id: 'absen-saturn-flex-hang', name: 'Absen Saturn-C compatible hanging assembly', kind: 'hang-bar', wide: 1, kg: 0, referenceOnly: true },
  { id: 'absen-saturn-flex-stack', name: 'Absen Saturn-C compatible stacking assembly', kind: 'ground-stack', wide: 1, kg: 0, referenceOnly: true },
  { id: 'roe-ruby-c-hang', name: 'ROE Ruby-C hanging bar and curve connection plate', kind: 'hang-bar', wide: 1, kg: 0, referenceOnly: true },
  { id: 'roe-ruby-c-stack', name: 'ROE Ruby-C base bar, base truss and rear bridge', kind: 'ground-stack', wide: 1, kg: 0, referenceOnly: true },
  { id: 'infiled-xmk3-hang', name: 'INFiLED Xmk3 compatible hanging assembly', kind: 'hang-bar', wide: 1, kg: 0, referenceOnly: true },
  { id: 'infiled-xmk3-stack', name: 'INFiLED Xmk3 compatible stacking assembly', kind: 'ground-stack', wide: 1, kg: 0, referenceOnly: true },
  { id: 'chauvet-rb-f50', name: 'Chauvet RB-F50CM rig bar', kind: 'hang-bar', wide: 1, kg: 4, wllKg: 295, picks: 1, makers: ['Chauvet Professional'], notes: 'F-Series bar. Verify attachment configuration and panel orientation in the manufacturer manual.' },
  { id: 'chauvet-f-ground', name: 'Chauvet Ground Stack Kit', kind: 'ground-stack', wide: 4, kg: 79.4, maxHigh: 3, makers: ['Chauvet Professional'], notes: '3 m maximum stack, 2 m maximum width. Weight excludes ballast; use the manual for site-specific ballast.' },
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

export const findLedRig = (id?: string) => (id ? ledRigSpecs.get(id) : undefined) ?? LED_RIG.find((r) => r.id === id)
export const rigFor = (p: LedPanel) => (p.rig ?? []).map(findLedRig).filter((x): x is LedRigItem => !!x)
