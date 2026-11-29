import { ledSpecs } from './specRegistry'
// LED panel data for power and weight – the full list lives in library/db/led.ts.
// Indicative published-style figures: confirm against the manufacturer's current spec sheet.
import { LED_DB, type LedPanel } from './db/led'
export type { LedPanel } from './db/led'

export const LED_PANELS: LedPanel[] = LED_DB
export const findLedPanel = (id: string) => ledSpecs.get(id) ?? LED_PANELS.find((x) => x.id === id) ?? LED_PANELS[0]

/** Web search for a spec sheet (opens the user's browser; only the product name is sent). */
export const specSearchUrl = (maker: string, model: string) =>
  `https://duckduckgo.com/?q=${encodeURIComponent(`${maker} ${model} power consumption spec sheet`)}`
