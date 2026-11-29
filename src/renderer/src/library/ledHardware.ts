import type { LedRigItem, LedRigKind } from './db/led'

export const LED_MOUNTS: Record<'flown' | 'ground' | 'floor', LedRigKind[]> = {
  flown: ['hang-bar', 'flying-frame'], ground: ['ground-stack'], floor: ['floor-frame']
}

export function readLedHardware(text: string): LedRigItem {
  const data = JSON.parse(text)
  const item: Partial<LedRigItem> | undefined = data?.hardware
  if (data?.format !== 'openrig-led-hardware' || data.version !== 1 || !item
    || typeof item.id !== 'string' || !item.id.startsWith('custom:')
    || typeof item.name !== 'string' || !item.name.trim()
    || !Object.values(LED_MOUNTS).flat().includes(item.kind as LedRigKind)
    || !Number.isInteger(item.wide) || item.wide! < 1
    || !Number.isFinite(item.kg) || item.kg! < 0
    || (item.picks !== undefined && item.picks !== 1 && item.picks !== 2)
    || (item.wllKg !== undefined && (!Number.isFinite(item.wllKg) || item.wllKg <= 0))
    || (item.maxHigh !== undefined && (!Number.isInteger(item.maxHigh) || item.maxHigh <= 0))) {
    throw new Error('Invalid OpenRig LED hardware file.')
  }
  return {
    id: item.id, name: item.name.trim(), kind: item.kind!, wide: item.wide!, kg: item.kg!,
    picks: item.picks, wllKg: item.wllKg, maxHigh: item.maxHigh,
    notes: typeof item.notes === 'string' ? item.notes : undefined
  }
}

export function writeLedHardware(item: LedRigItem) {
  return JSON.stringify({ format: 'openrig-led-hardware', version: 1, hardware: item }, null, 2)
}
