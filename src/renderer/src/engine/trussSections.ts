// Parametric truss: break a run length into the stock sections a hire shop carries.
export const STOCK_LENGTHS = [4, 3, 2.5, 2, 1.5, 1, 0.75, 0.5, 0.25]

export interface SectionBreakdown {
  sections: number[] // stock lengths in build order (longest first)
  spacer: number // remainder that needs a spacer / custom piece (m)
  joints: number // couplers between sections
}

/** Greedy longest-first breakdown, at most one spacer. */
export function breakdown(length: number, stock = STOCK_LENGTHS): SectionBreakdown {
  const sorted = [...stock].sort((a, b) => b - a)
  const sections: number[] = []
  let rest = Math.round(length * 1000) / 1000
  for (const s of sorted) while (rest >= s - 0.0005) { sections.push(s); rest = Math.round((rest - s) * 1000) / 1000 }
  const spacer = rest > 0.0005 ? rest : 0
  return { sections, spacer, joints: Math.max(0, sections.length + (spacer ? 1 : 0) - 1) }
}

export function breakdownText(length: number, stock = STOCK_LENGTHS): string {
  const b = breakdown(length, stock)
  const counts = new Map<number, number>()
  for (const s of b.sections) counts.set(s, (counts.get(s) ?? 0) + 1)
  const parts = [...counts].map(([s, n]) => `${n} × ${s} m`)
  if (b.spacer) parts.push(`${Math.round(b.spacer * 1000)} mm spacer`)
  return parts.join(' + ') || 'none'
}

/** Station of each joint between sections, from the truss start (m). */
export function jointStations(length: number, stock = STOCK_LENGTHS): number[] {
  const b = breakdown(length, stock)
  const out: number[] = []
  let s = 0
  for (const piece of b.sections) { s += piece; if (s < length - 0.001) out.push(s) }
  return out
}
