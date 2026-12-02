// Live hook loads from load cells against the plan: each cell is mapped to a motor, and its reading is
// compared with the planned hook load and the motor's rating. Off-plan readings usually mean a motor out of
// level, a load not where the drawing says, or a bridle sharing unevenly.
import type { Analysis } from './analysis'
import type { Project } from '../lib/types'

export interface LoadCellSettings { cells: { id: string; hoistId?: string }[]; tolPct: number; tolKg: number; udpPort: number }
export const defaultLoadCells = (): LoadCellSettings => ({ cells: [], tolPct: 20, tolKg: 50, udpPort: 9300 })

export interface CellCheck {
  cellId: string; hoistId?: string; hoist: string; kg?: number; ageS?: number; plannedKg?: number; capacityKg?: number
  diffKg?: number; diffPct?: number; status: 'ok' | 'warn' | 'alarm' | 'over' | 'stale' | 'unmapped' | 'waiting'; text: string
}

export function checkCells(p: Project, a: Analysis, readings: Record<string, { kg: number; t: number }>, now = Date.now()): CellCheck[] {
  const s = { ...defaultLoadCells(), ...(p.loadCells ?? {}) }
  const ids = [...new Set([...s.cells.map((c) => c.id), ...Object.keys(readings)])]
  return ids.map((cellId) => {
    const map = s.cells.find((c) => c.id === cellId)
    const h = map?.hoistId ? p.objects.find((o) => o.id === map.hoistId && o.kind === 'hoist') : undefined
    const r = readings[cellId]
    const res = h ? a.hoists[h.id] : undefined
    const base = { cellId, hoistId: h?.id, hoist: h?.name ?? '—', kg: r?.kg, ageS: r ? (now - r.t) / 1000 : undefined, plannedKg: res?.loadKg, capacityKg: res?.capacityKg }
    if (!h) return { ...base, status: 'unmapped' as const, text: 'Not linked to a motor.' }
    if (!r) return { ...base, status: 'waiting' as const, text: 'No reading yet.' }
    if (base.ageS! > 10) return { ...base, status: 'stale' as const, text: `No reading for ${base.ageS!.toFixed(0)} s: check the cell's battery and radio.` }
    if (res && res.capacityKg && r.kg > res.capacityKg) return { ...base, status: 'over' as const, diffKg: r.kg - res.loadKg, text: `Over the ${Math.round(res.capacityKg)} kg rating. Stop and land the load.` }
    const planned = res?.loadKg ?? 0
    const diffKg = r.kg - planned
    const diffPct = planned > 0 ? (diffKg / planned) * 100 : undefined
    const tol = Math.max(s.tolKg, (s.tolPct / 100) * planned)
    const status = Math.abs(diffKg) <= tol ? 'ok' : Math.abs(diffKg) <= 2 * tol ? 'warn' : 'alarm'
    const text = status === 'ok' ? 'On plan.' : `${diffKg > 0 ? 'Heavier' : 'Lighter'} than planned by ${Math.abs(diffKg).toFixed(0)} kg${diffPct !== undefined ? ` (${diffPct > 0 ? '+' : ''}${diffPct.toFixed(0)} %)` : ''}${diffKg > 0 ? ': check level and what hangs here.' : ': it may be slack, or its neighbours are carrying more.'}`
    return { ...base, diffKg, diffPct, status, text }
  })
}

/** Link cells to motors whose name matches the cell id ("H1" ↔ "H1", "Motor 1" ↔ "1"). */
export function autoMap(p: Project, cellIds: string[], existing: { id: string; hoistId?: string }[]) {
  const hoists = p.objects.filter((o) => o.kind === 'hoist')
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const num = (s: string) => /(\d+)\s*$/.exec(s)?.[1]
  return cellIds.map((id) => {
    const had = existing.find((c) => c.id === id)
    if (had?.hoistId) return had
    const h = hoists.find((o) => norm(o.name) === norm(id)) ?? hoists.find((o) => num(o.name) !== undefined && num(o.name) === num(id) && hoists.filter((x) => num(x.name) === num(id)).length === 1)
    return { id, hoistId: h?.id }
  })
}
