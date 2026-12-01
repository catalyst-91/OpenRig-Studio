import type { Phase } from './power'

export interface EvidenceText { text: string; x: number; y: number; w: number; h: number }
export interface RackOutlet { outlet: number; phase: Phase; reportedA?: number; loads: string[] }
export interface ScheduleRow { unit: number; universe?: number; address?: number; equipment?: string; position?: string; circuit?: string }
export interface VenueEvidence {
  kind: 'plan' | 'elevation' | 'fixture-schedule' | 'universe' | 'dmx' | 'distro' | 'load-report' | 'electrical'
  rack?: RackOutlet[]
  breakerA?: number
  schedule?: ScheduleRow[]
  universes?: { number?: number; purpose: string }[]
  cableCounts?: { sizeM: number; allocated?: number; spare?: number; total?: number }[]
  dimensionsM?: number[]
  ocr?: boolean
}
const middleY = (item: EvidenceText) => item.y + item.h / 2
const middleX = (item: EvidenceText) => item.x + item.w / 2
const numeric = (value: string) => /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : undefined

export function evidenceKind(filename: string, words: EvidenceText[] = []): VenueEvidence['kind'] {
  const title = filename + ' ' + words.filter((item) => item.y < .16).map((item) => item.text).join(' ')
  if (/load verification|load test|inspection (?:statement|report)|structural certification/i.test(title)) return 'load-report'
  if (/distro\s+patch|distribution\s+patch/i.test(title)) return 'distro'
  if (/fixture\s+schedule|instrument\s+schedule/i.test(title)) return 'fixture-schedule'
  if (/universe\s+layout|DMX Universes/i.test(title)) return 'universe'
  if (/DMX\s+layout/i.test(title)) return 'dmx'
  if (/\b(?:power\s*layout|electrical\s+services)\b/i.test(title)) return 'electrical'
  if (/\belevation\b/i.test(title)) return 'elevation'
  return 'plan'
}

export function readRackOutlets(text: EvidenceText[]) {
  const phaseLabels = text.flatMap((item) => {
    const phase = item.text.trim().match(/^Phase\s*([123])$/i)
    return phase ? [{ ...item, phase: ('L' + phase[1]) as Phase }] : []
  })
  const positions = text.flatMap((item) => {
    const number = item.text.trim().match(/^Outlet\s*(\d+)$/i)
    return number ? [{ ...item, outlet: Number(number[1]) }] : []
  }).sort((a, b) => middleY(a) - middleY(b))
  const totalHead = text.find((item) => /total\s+chl/i.test(item.text))
  const equipmentHead = text.find((item) => /^equipment$/i.test(item.text.trim()))
  const rows: RackOutlet[] = []
  for (const [i, item] of positions.entries()) {
    const y = middleY(item)
    const before = positions[i - 1], after = positions[i + 1]
    const step = after ? middleY(after) - y : before ? y - middleY(before) : .06
    const phase = phaseLabels.filter((p) => Math.abs(middleY(p) - y) < step * .48).sort((a, b) =>
      Math.abs(middleY(a) - y) - Math.abs(middleY(b) - y))[0]
    if (!phase || rows.some((r) => r.outlet === item.outlet)) continue
    const rowItems = text.filter((cell) => Math.abs(middleY(cell) - y) < step * .51)
    const total = totalHead && rowItems.find((cell) => numeric(cell.text) != null && Math.abs(middleX(cell) - middleX(totalHead)) < .04)
    const equipment = equipmentHead && rowItems.filter((cell) => Math.abs(middleX(cell) - middleX(equipmentHead)) < .14 &&
      cell.h < step * .27 && /[A-Za-z]/.test(cell.text) && !/^equipment$/i.test(cell.text))
    rows.push({ outlet: item.outlet, phase: phase.phase, reportedA: total && numeric(total.text), loads: equipment?.sort((a, b) => a.y - b.y).map((cell) => cell.text) ?? [] })
  }
  return rows.sort((a, b) => a.outlet - b.outlet)
}

export function readFixtureSchedule(text: EvidenceText[]): ScheduleRow[] {
  const heads = text.filter((item) => item.y < .28)
  const universe = heads.find((item) => /^univ[ec]rse$/i.test(item.text.trim()))
  const address = heads.find((item) => /^(?:dmx\s+)?addr[ec]ss$/i.test(item.text.trim()))
  const unit = heads.find((item) => /^(?:unit|unit number|fixture id)$/i.test(item.text.trim()))
  const equipment = heads.find((item) => /^(?:instr[un]ment|fixture type)/i.test(item.text.trim()))
  const position = heads.find((item) => /^position$/i.test(item.text.trim()))
  const circuit = heads.filter((item) => /^circuit(?: name)?$/i.test(item.text.trim())).sort((a, b) => a.x - b.x)[0]
  if (!universe || !address || !unit || Math.max(universe.y, address.y, unit.y) - Math.min(universe.y, address.y, unit.y) > .035 || !(unit.x < universe.x && universe.x < address.x)) return []
  const top = Math.max(universe.y, address.y, unit.y) + Math.max(universe.h, address.h, unit.h) * .7
  const numberBelow = (head: EvidenceText, span: number) => text.filter((item) =>
    item.y > top && numeric(item.text) !== undefined && Math.abs(middleX(item) - middleX(head)) < span)
  const units = numberBelow(unit, .035)
  const universes = numberBelow(universe, .023)
  const addresses = numberBelow(address, .023)
  return units.flatMap((item) => {
    const n = numeric(item.text)!
    if (!Number.isInteger(n) || n < 1) return []
    const inRow = (other: EvidenceText) => Math.abs(middleY(other) - middleY(item)) < Math.min(.005, Math.max(.0015, item.h * .65))
    const dataAt = (head: EvidenceText | undefined, tolerance: number) => head && text.find((other) => inRow(other) && Math.abs(middleX(other) - middleX(head)) < tolerance)?.text
    const u = numeric(universes.find(inRow)?.text ?? '')
    const a = numeric(addresses.find(inRow)?.text ?? '')
    return [{ unit: n, universe: u && Number.isInteger(u) ? u : undefined, address: a != null && a >= 1 && a <= 512 && Number.isInteger(a) ? a : undefined,
      equipment: dataAt(equipment, .09), position: dataAt(position, .042), circuit: dataAt(circuit, .03) }]
  }).sort((a, b) => a.unit - b.unit)
}

export function readUniverseTable(text: EvidenceText[]) {
  const numberHead = text.find((item) => /universe\s*#/i.test(item.text.trim()))
  const purpose = text.find((item) => /location\s*[\/Il|]\s*purpose/i.test(item.text.trim()))
  if (!numberHead || !purpose) return []
  const start = Math.min(numberHead.y, purpose.y)
  const purposes = text.filter((cell) => cell.y > start + .006 && cell.y < start + .24 && cell.x > purpose.x - .05 &&
    cell.x < purpose.x + .045 && cell.h < .023 && /[A-Za-z]{3}/.test(cell.text))
  return purposes.sort((a, b) => a.y - b.y).map((item) => {
    const number = text.find((cell) => numeric(cell.text) != null && Math.abs(middleX(cell) - middleX(numberHead)) < .034 &&
      Math.abs(middleY(cell) - middleY(item)) < .007)
    const n = number && numeric(number.text)
    return { number: n && Number.isInteger(n) ? n : undefined, purpose: item.text.trim() }
  })
}

export function readCableCounts(text: EvidenceText[]) {
  const combined = text.find((item) => /^allocated\s+spare$/i.test(item.text.trim()))
  const head = text.find((item) => /^allocated$/i.test(item.text.trim())) ??
    (combined && { ...combined, w: combined.w * .57 })
  const spare = text.find((item) => /^spare$/i.test(item.text.trim())) ??
    (combined && { ...combined, x: combined.x + combined.w * .68, w: combined.w * .32 })
  const total = text.find((item) => /^total$/i.test(item.text.trim()))
  if (!head) return []
  return text.flatMap((item) => {
    const label = item.text.match(/^DMX.*?(\d+(?:\.\d+)?)\s*m$/i)
    if (!label || item.y <= head.y || item.y - head.y > .27) return []
    const count = (column?: EvidenceText) => column && numeric(text.find((cell) =>
      Math.abs(middleY(cell) - middleY(item)) < .007 && Math.abs(middleX(cell) - middleX(column)) < .025 && numeric(cell.text) != null)?.text ?? '')
    return [{ sizeM: Number(label[1]), allocated: count(head), spare: count(spare), total: count(total) }]
  }).sort((a, b) => a.sizeM - b.sizeM)
}

export function parseVenueEvidence(name: string, text: EvidenceText[], ocr = false): VenueEvidence {
  const kind = evidenceKind(name, text)
  const rating = text.map((item) => item.text.match(/\b(\d+(?:\.\d+)?)\s*(?:amp|a)\s*\/\s*\d+\s*way\b/i)?.[1]).find(Boolean)
  const dimensionsM = kind === 'plan' ? [...new Set(text.flatMap(({ text }) => {
    const label = text.trim().match(/^(\d+(?:\.\d+)?)\s*(mm|m)$/i)
    if (!label) return []
    const metres = Number(label[1]) / (label[2].toLowerCase() === 'mm' ? 1000 : 1)
    return metres > 0 && metres <= 500 ? [metres] : []
  }))].slice(0, 24) : []
  return { kind, ...(dimensionsM.length ? { dimensionsM } : {}), ...(ocr ? { ocr } : {}),
    ...(kind === 'distro' ? { rack: readRackOutlets(text), breakerA: rating ? Number(rating) : undefined } : {}),
    ...(kind === 'fixture-schedule' ? { schedule: readFixtureSchedule(text) } : {}),
    ...(kind === 'universe' ? { universes: readUniverseTable(text) } : {}),
    ...(kind === 'dmx' ? { cableCounts: readCableCounts(text) } : {})
  }
}
