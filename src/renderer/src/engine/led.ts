import { originalSpecId } from '../library/specRegistry'
// LED wall engine: resolution, data runs (pixels per port by bit depth / frame rate), power runs
// (manufacturer link-through limit and circuit rating), rigging bars and hang loads, weights.
// All limits are planning figures – the wall's own manuals and processor software have the final say.
import type { BoxObj, LedConfig, LedRun, Vec3 } from '../lib/types'
import { planLedPorts } from './ledPorts'
import { findLedPanel } from '../library/power'
import { defaultProcessor, findLedRig, findProcessor, portCapacity, rigFor, type LedPanel, type LedProcessor, type LedRigItem } from '../library/db/led'

export interface LedElec { voltage: number; circuitA: number; derate: number; pf: number }
export const DEFAULT_ELEC: LedElec = { voltage: 230, circuitA: 16, derate: 0.8, pf: 0.95 }

export interface RunCheck {
  run: LedRun
  count: number
  pixels: number
  watts: number
  amps: number
  util: number // fraction of the run limit used
  over: boolean
  jumps: number // consecutive panels that aren't neighbours (needs a longer jumper)
}
export interface HangPoint { local: number; world: Vec3; kg: number; bar: number; label: string }
export interface LedBuild {
  panel: LedPanel
  pw: number
  ph: number
  cols: number
  rows: number
  cells: number[] // active cell indices
  n: number
  resW: number
  resH: number
  pxPerPanel: number
  bitDepth: 8 | 10 | 12
  fps: number
  proc: LedProcessor
  portPx: number
  dataLimit: number
  dataWhy: string
  powerLimit: number
  powerWhy: string
  maxPer: number
  avgPer: number
  maxW: number
  avgW: number
  ampsMax: number
  ampsPerPhase: number
  dataRuns: RunCheck[]
  powerRuns: RunCheck[]
  dataAuto: boolean
  powerAuto: boolean
  unassignedData: number[]
  unassignedPower: number[]
  ports: number
  processors: number
  portPlan: ReturnType<typeof planLedPorts>
  mount: 'flown' | 'ground' | 'floor'
  rig?: LedRigItem
  rigOptions: LedRigItem[]
  bars: { from: number; to: number; kg: number }[]
  hang: HangPoint[]
  maxHigh?: number
  panelKg: number
  rigKg: number
  cableKg: number
  totalKg: number
  widthM: number
  heightM: number
  warnings: string[]
}

export const cellRC = (i: number, cols: number) => ({ r: Math.floor(i / cols), c: i % cols })
const adjacent = (a: number, b: number, cols: number) => {
  const A = cellRC(a, cols), B = cellRC(b, cols)
  return Math.abs(A.r - B.r) + Math.abs(A.c - B.c) === 1
}

/** Serpentine path through the active cells, by columns or rows, from a chosen corner. */
export function snakePath(cols: number, rows: number, active: Set<number>, by: 'col' | 'row' = 'col', start: 'tl' | 'bl' | 'tr' | 'br' = 'bl'): number[] {
  const out: number[] = []
  const fromRight = start === 'tr' || start === 'br'
  const fromBottom = start === 'bl' || start === 'br'
  if (by === 'col') {
    for (let k = 0; k < cols; k++) {
      const c = fromRight ? cols - 1 - k : k
      const down = (k % 2 === 0) !== fromBottom // first column runs away from the start corner
      for (let j = 0; j < rows; j++) {
        const r = down ? j : rows - 1 - j
        const i = r * cols + c
        if (active.has(i)) out.push(i)
      }
    }
  } else {
    for (let k = 0; k < rows; k++) {
      const r = fromBottom ? rows - 1 - k : k
      const right = (k % 2 === 0) !== fromRight
      for (let j = 0; j < cols; j++) {
        const c = right ? j : cols - 1 - j
        const i = r * cols + c
        if (active.has(i)) out.push(i)
      }
    }
  }
  return out
}

/** Split a path into runs of at most `limit`, keeping whole columns (or rows) together where it can. */
export function chunkRuns(path: number[], limit: number, line: number, prefix: string): LedRun[] {
  // keep whole columns/rows when that wastes little of the run; otherwise fill each run to its limit
  const aligned = limit >= line && line > 0 ? line * Math.floor(limit / line) : 0
  const size = aligned >= limit * 0.75 ? aligned : Math.max(1, limit)
  const runs: LedRun[] = []
  for (let i = 0, k = 1; i < path.length; i += size, k++) runs.push({ id: `${prefix}${k}`, name: `${prefix}${k}`, cells: path.slice(i, i + size) })
  return runs
}

export function autoRuns(b: Pick<LedBuild, 'cols' | 'rows' | 'cells' | 'mount'>, limit: number, kind: 'data' | 'power', by: 'col' | 'row' = 'col', start?: 'tl' | 'bl' | 'tr' | 'br') {
  const s = start ?? (b.mount === 'flown' ? 'tl' : 'bl')
  const path = snakePath(b.cols, b.rows, new Set(b.cells), by, s)
  return chunkRuns(path, limit, by === 'col' ? b.rows : b.cols, kind === 'data' ? 'D' : 'P')
}

export function ledGrid(o: BoxObj) {
  const led = o.led
  const panel = findLedPanel(led?.panelId ?? '')
  const pw = led?.panelW ?? panel.w, ph = led?.panelH ?? panel.h
  return { pw, ph, cols: Math.max(1, Math.round(o.size.x / pw)), rows: Math.max(1, Math.round(o.size.z / ph)) }
}

export function ledBend(o: BoxObj, cols = ledGrid(o).cols) {
  const panel = o.led && findLedPanel(o.led.panelId)
  if (panel?.type !== 'flex' || !panel.curve || !Number.isFinite(o.led?.bendDeg)) return 0
  return Math.max(panel.curve[0], -360 / cols, Math.min(panel.curve[1], 360 / cols, o.led!.bendDeg!))
}

export function ledArcPoint(x: number, depth: number, width: number, totalDeg: number): [number, number] {
  if (Math.abs(totalDeg) < 1e-6 || width <= 0) return [x, depth]
  const radius = width / (totalDeg * Math.PI / 180)
  const angle = x / radius
  return [(radius + depth) * Math.sin(angle), (radius + depth) * Math.cos(angle) - radius]
}

/** Keep whole cabinets whose centre lies within the chosen outline. */
export function ledOutlineMask(cols: number, rows: number, shape: 'rectangle' | 'triangle' | 'circle', width = cols, height = rows) {
  if (shape === 'rectangle') return []
  const hidden: number[] = []
  for (let i = 0; i < cols * rows; i++) {
    const x = (2 * (i % cols) + 1) / cols - 1
    const y = (2 * Math.floor(i / cols) + 1) / rows - 1
    const radius = Math.min(width, height)
    const outside = shape === 'triangle' ? Math.abs(x) > (y + 1) / 2 : Math.hypot(x * width, y * height) > radius
    if (outside) hidden.push(i)
  }
  return hidden
}

export function ledBuild(o: BoxObj, elec: LedElec = DEFAULT_ELEC): LedBuild | null {
  const led: LedConfig | undefined = o.led
  if (!led) return null
  const panel = findLedPanel(led.panelId)
  const { pw, ph, cols, rows } = ledGrid(o)
  const hidden = new Set(led.hidden ?? [])
  const cells: number[] = []
  for (let i = 0; i < cols * rows; i++) if (!hidden.has(i)) cells.push(i)
  const n = cells.length
  const warnings: string[] = []

  // pixels & data
  const strip = originalSpecId(panel.id) === 'generic-pixel-strip'
  const pxW = strip ? Math.max(1, Math.round(led.stripPixels ?? panel.pxW)) : Math.round(panel.pxW * (pw / panel.w))
  const pxH = strip ? 1 : Math.round(panel.pxH * (ph / panel.h))
  const pxPerPanel = pxW * pxH
  const bitDepth = led.bitDepth ?? 8
  const fps = led.fps ?? 60
  const proc = findProcessor(led.processorId) ?? defaultProcessor(panel.proc)
  const portPx = portCapacity(proc, bitDepth, fps)
  const byPx = Math.max(1, Math.floor(portPx / pxPerPanel))
  let dataLimit = byPx
  let dataWhy = `${portPx.toLocaleString('en-GB')} px per port (${proc.name}, ${bitDepth}-bit, ${fps} Hz) ÷ ${pxPerPanel.toLocaleString('en-GB')} px per panel`
  if (panel.perData && panel.perData < dataLimit) { dataLimit = panel.perData; dataWhy = `${panel.maker} limit of ${panel.perData} panels per data chain` }
  if (led.dataLimit) { dataLimit = led.dataLimit; dataWhy = 'set by hand' }

  // power
  const maxPer = led.maxW ?? panel.maxW, avgPer = led.avgW ?? panel.avgW
  const circuitW = elec.circuitA * elec.derate * elec.voltage * elec.pf
  const byCircuit = maxPer > 0 ? Math.max(1, Math.floor(circuitW / maxPer)) : Infinity
  if (strip && (!maxPer || !led.kg)) warnings.push(o.name + ': enter the measured maximum watts and strip weight before using the power or load totals.')
  const mfr = elec.voltage < 160 ? panel.perPower120 : panel.perPower230
  let powerLimit = byCircuit
  let powerWhy = `${elec.circuitA} A circuit × ${Math.round(elec.derate * 100)} % at ${elec.voltage} V ÷ ${maxPer} W per panel (max)`
  if (mfr && mfr < powerLimit) { powerLimit = mfr; powerWhy = `${panel.maker} link-through limit of ${mfr} panels at ${elec.voltage < 160 ? '110–120' : '230'} V (${panel.powerConn ?? 'power link'})` }
  if (led.powerLimit) { powerLimit = led.powerLimit; powerWhy = 'set by hand' }

  const bottom = o.pos.z - o.size.z / 2
  const mount = led.mount ?? (panel.type === 'floor' ? 'floor' : bottom > 0.3 ? 'flown' : 'ground')
  if (n !== cols * rows && mount !== 'floor') warnings.push(`${o.name}: irregular cabinet layout. Verify the cabinet connections and support frame with the manufacturer.`)
  if (!o.directMount && panel.installationOnly && mount === 'flown') warnings.push(`${o.name}: installation cabinet has no verified flying system in this catalogue.`)
  const base = { cols, rows, cells, mount } as const

  const check = (runs: LedRun[], kind: 'data' | 'power'): RunCheck[] =>
    runs.map((run) => {
      const valid = run.cells.filter((c) => !hidden.has(c) && Number.isInteger(c) && c >= 0 && c < cols * rows)
      const count = valid.length
      const pixels = count * pxPerPanel
      const watts = count * maxPer
      const amps = watts / (elec.voltage * elec.pf)
      const bounds = kind === 'data' && proc.narrowPortWidth && valid.length ? valid.reduce((range, cell) => {
        const { r, c } = cellRC(cell, cols)
        return { l: Math.min(range.l, c), r: Math.max(range.r, c), t: Math.min(range.t, r), b: Math.max(range.b, r) }
      }, { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity }) : null
      const padding = bounds ? Math.max(0, proc.narrowPortWidth! - (bounds.r - bounds.l + 1) * pxW) * (bounds.b - bounds.t + 1) * pxH : 0
      const util = kind === 'data' ? Math.max((pixels + padding) / portPx, panel.perData ? count / panel.perData : 0, led.dataLimit ? count / led.dataLimit : 0) : count / powerLimit
      let jumps = 0
      for (let i = 1; i < valid.length; i++) if (!adjacent(valid[i - 1], valid[i], cols)) jumps++
      return { run: { ...run, cells: valid }, count, pixels, watts, amps, util, over: util > 1 + 1e-9, jumps }
    })
  const dataAuto = led.dataRuns === undefined
  const powerAuto = led.powerRuns === undefined
  const dataRuns = check(dataAuto ? autoRuns(base, dataLimit, 'data') : led.dataRuns!, 'data')
  const powerRuns = check(powerAuto ? autoRuns(base, powerLimit, 'power') : led.powerRuns!, 'power')
  const used = (rs: RunCheck[]) => new Set(rs.flatMap((r) => r.run.cells))
  const ud = used(dataRuns), up = used(powerRuns)
  const unassignedData = cells.filter((c) => !ud.has(c))
  const unassignedPower = cells.filter((c) => !up.has(c))

  for (const r of dataRuns) if (r.over) warnings.push(`${o.name} data ${r.run.name}: ${r.count} panels / ${r.pixels.toLocaleString('en-GB')} px is ${Math.round(r.util * 100)} % of one port (max ${dataLimit} panels at ${bitDepth}-bit ${fps} Hz).`)
  for (const r of powerRuns) if (r.over) warnings.push(`${o.name} power ${r.run.name}: ${r.count} panels is over the ${powerLimit}-panel limit (${powerWhy}).`)
  for (const r of [...dataRuns, ...powerRuns]) if (r.jumps) warnings.push(`${o.name} ${r.run.name}: ${r.jumps} link${r.jumps > 1 ? 's' : ''} skip a panel – needs a longer jumper.`)
  if (unassignedData.length) warnings.push(`${o.name}: ${unassignedData.length} panel${unassignedData.length > 1 ? 's have' : ' has'} no data run.`)
  if (unassignedPower.length) warnings.push(`${o.name}: ${unassignedPower.length} panel${unassignedPower.length > 1 ? 's have' : ' has'} no power run.`)
  const dup = (rs: RunCheck[]) => { const seen = new Set<number>(); let d = 0; for (const r of rs) for (const c of r.run.cells) { if (seen.has(c)) d++; seen.add(c) } return d }
  if (dup(dataRuns)) warnings.push(`${o.name}: ${dup(dataRuns)} panel(s) are on two data runs.`)
  if (dup(powerRuns)) warnings.push(`${o.name}: ${dup(powerRuns)} panel(s) are on two power runs.`)
  if (bitDepth > 8 && proc.bitFactor[bitDepth] < 1) warnings.push(`${o.name}: ${bitDepth}-bit cuts port capacity to ${Math.round(proc.bitFactor[bitDepth] * 100)} % on ${proc.name}.`)

  const portPlan = planLedPorts(led, proc, dataRuns.map((check) => check.run), o.name)
  const { required: ports, processors } = portPlan
  warnings.push(...portPlan.warnings)

  if (proc.supportedDepths && !proc.supportedDepths.includes(bitDepth)) {
    warnings.push(`${o.name}: ${proc.name} does not support ${bitDepth}-bit on the standard profile.`)
  }
  if (proc.maxFps && fps > proc.maxFps) warnings.push(`${o.name}: ${fps} Hz exceeds the ${proc.name} planning limit of ${proc.maxFps} Hz.`)
  if (proc.maxOutput && (cols * pxW > proc.maxOutput.w || rows * pxH > proc.maxOutput.h)) {
    warnings.push(`${o.name}: the full canvas exceeds ${proc.name}'s dimensions. Split and map the canvas in the controller software.`)
  }
  const ratedPixels = proc.maxPixels?.[bitDepth]
  if (ratedPixels) {
    const pixelsByProcessor = new Map<number, number>()
    const byPort = new Map(portPlan.outputs.map((port) => [port.id, port.processor]))
    for (const run of dataRuns) {
      const primary = portPlan.routes[run.run.id]?.primary
      const processor = primary ? byPort.get(primary) : undefined
      if (processor) pixelsByProcessor.set(processor, (pixelsByProcessor.get(processor) ?? 0) + run.pixels)
    }
    const limit = Math.floor(ratedPixels * Math.min(1, 60 / fps))
    for (const [processor, pixels] of pixelsByProcessor) {
      if (pixels > limit) warnings.push(`${o.name}: processor ${processor} is over its total capacity (${pixels.toLocaleString()} / ${limit.toLocaleString()} pixels).`)
    }
  }

  // rigging
  const rigOptions = [...(panel.installationOnly && mount === 'flown' ? [] : rigFor(panel)), ...(led.customRig ? [led.customRig] : [])]
  const wantKind = mount === 'flown' ? ['hang-bar', 'flying-frame'] : mount === 'ground' ? ['ground-stack'] : ['floor-frame']
  const chosen = led.rigId === led.customRig?.id ? led.customRig : findLedRig(led.rigId)
  const rig = o.directMount ? undefined : chosen && wantKind.includes(chosen.kind) && (!panel.installationOnly || mount !== 'flown' || chosen === led.customRig) ? chosen : rigOptions.find((r) => wantKind.includes(r.kind))
  const bend = ledBend(o, cols)
  if (bend !== (led.bendDeg ?? 0)) warnings.push(`${o.name}: curve exceeds the panel or full-circle limit and was capped for the preview.`)
  if (rig?.referenceOnly) warnings.push(`${o.name}: ${rig.name} needs verified hardware weight and ratings. Enter them in Custom hardware.`)
  if (bend) warnings.push(`${o.name}: verify the curved support configuration and cabinet bend settings against the manufacturer's drawing.`)
  const panelKg = n * (led.kg ?? panel.kg)
  const cableKg = n * 0.35
  const bars: LedBuild['bars'] = []
  const hang: HangPoint[] = []
  let rigKg = Math.max(0, o.directMount?.ledHardwareKg ?? 0)
  const pKg = led.kg ?? panel.kg
  const colKg = (c: number) => cells.filter((i) => i % cols === c).length * (pKg + 0.35)
  if (rig?.notes) warnings.push(`${o.name}: ${rig.notes}`)
  if (!o.directMount && !rig && mount === 'ground') warnings.push(`${o.name}: no ground support hardware selected for ${panel.name}.`)
  if (rig?.id.startsWith('custom:') && mount === 'flown' && !rig.wllKg) warnings.push(`${o.name}: enter a verified WLL for custom flown hardware.`)
  const limits = [panel.maxHigh || Infinity, rig?.maxHigh || Infinity]
  const maxHigh = Math.min(...limits)
  if (rig && !rig.referenceOnly && (rig.kind === 'hang-bar' || rig.kind === 'flying-frame')) {
    const wide = Math.max(1, rig.wide)
    const top = o.pos.z + o.size.z / 2
    const c = Math.cos((o.rot.z * Math.PI) / 180), s = Math.sin((o.rot.z * Math.PI) / 180)
    for (let c0 = 0, b = 1; c0 < cols; c0 += wide, b++) {
      const c1 = Math.min(cols, c0 + wide)
      let kg = rig.kg + 0.5
      for (let k = c0; k < c1; k++) kg += colKg(k)
      bars.push({ from: c0, to: c1 - 1, kg })
      rigKg += rig.kg + 0.5
      const x0 = -cols * pw / 2 + c0 * pw, x1 = -cols * pw / 2 + c1 * pw
      const xs = rig.picks === 2 ? [x0 + (x1 - x0) * 0.25, x0 + (x1 - x0) * 0.75] : [(x0 + x1) / 2]
      for (const [j, x] of xs.entries()) {
        const [along, depth] = ledArcPoint(x * o.size.x / (cols * pw), 0, o.size.x, bend * cols)
        hang.push({ local: x, world: { x: o.pos.x + along * c - depth * s, y: o.pos.y + along * s + depth * c, z: top },
          kg: kg / xs.length, bar: b, label: `${o.name} bar ${b}${xs.length > 1 ? (j ? 'R' : 'L') : ''}` })
      }
      if (rig.wllKg && kg > rig.wllKg) warnings.push(`${o.name} bar ${b}: ${kg.toFixed(0)} kg is over the ${rig.name} WLL of ${rig.wllKg} kg.`)
    }
    if (rows > maxHigh) warnings.push(`${o.name}: ${rows} panels high – ${panel.name} on ${rig.name} is rated for ${maxHigh} high.`)
  } else if (rig && !rig.referenceOnly && rig.kind === 'ground-stack') {
    const nb = Math.ceil(cols / Math.max(1, rig.wide))
    rigKg = nb * rig.kg + (rows > 4 ? Math.ceil(cols / 2) * 6 : 0)
    const sm = Math.min(panel.stackMax ?? Infinity, rig.maxHigh ?? Infinity)
    if (rows > sm) warnings.push(`${o.name}: ${rows} panels ground-stacked – ${rig.name} allows ${sm}; fly it or add a rear structure.`)
  } else if (rig && rig.kind === 'floor-frame') {
    rigKg = n * rig.kg
  } else if (!o.directMount && mount === 'flown') {
    warnings.push(`${o.name}: no hanging load path for ${panel.name}. Select compatible hardware with verified ratings.`)
  }

  const maxW = n * maxPer, avgW = n * avgPer
  const ampsMax = maxW / (elec.voltage * elec.pf)
  return {
    panel, pw, ph, cols, rows, cells, n, resW: cols * pxW, resH: rows * pxH, pxPerPanel, bitDepth, fps, proc, portPx,
    dataLimit, dataWhy, powerLimit, powerWhy, maxPer, avgPer, maxW, avgW, ampsMax, ampsPerPhase: ampsMax / 3,
    dataRuns, powerRuns, dataAuto, powerAuto, unassignedData, unassignedPower, ports, processors, portPlan,
    mount, rig, rigOptions, bars, hang, maxHigh: isFinite(maxHigh) ? maxHigh : undefined,
    panelKg, rigKg, cableKg, totalKg: panelKg + rigKg + cableKg, widthM: cols * pw, heightM: rows * ph, warnings
  }
}

/** Copy the front-view grid, preserving cable order even when reflecting the columns. */
export function copyLedCabling(source: LedBuild, target: LedBuild, mirror: boolean): Partial<LedConfig> | null {
  if (source.rows !== target.rows || source.cols !== target.cols) return null
  const map = (cell: number) => {
    const { r, c } = cellRC(cell, source.cols)
    return r * source.cols + (mirror ? source.cols - 1 - c : c)
  }
  const active = new Set(source.cells)
  const hidden = Array.from({ length: source.cols * source.rows }, (_, cell) => cell).filter((cell) => !active.has(cell)).map(map)
  const copyRuns = (runs: RunCheck[]) => runs.map(({ run }) => ({ ...run, cells: run.cells.map(map) }))
  return { hidden, dataRuns: copyRuns(source.dataRuns), powerRuns: copyRuns(source.powerRuns), portRoutes: undefined }
}

/** Electrical settings from a project's power settings. */
export const elecOf = (power?: Partial<{ voltage: number; circuitA: number; derate: number; pf: number }>): LedElec => ({ ...DEFAULT_ELEC, ...(power ?? {}) } as LedElec)

/** Colour for run k (data blue/green family, power warm family). */
export const runColour = (kind: 'data' | 'power', k: number) => {
  const D = ['#3fb0dc', '#4cb782', '#a283e6', '#5aa0e8', '#2ec4b6', '#7bd389', '#8f9cf5', '#46c3e8']
  const P = ['#f2b632', '#e8762b', '#e25555', '#f08bb4', '#d9a441', '#ff9f6b', '#c96d6d', '#e6c35c']
  const a = kind === 'data' ? D : P
  return a[k % a.length]
}
