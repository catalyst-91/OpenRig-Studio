// Live link state that is not saved with the show: trackers arriving over PosiStageNet and the PSN send loop.
import { create } from 'zustand'
import type { Vec3 } from './types'
import { useStore } from './store'

export interface LiveTracker { id: number; name: string; pos: Vec3; at: number }
export interface CellLive { kg: number; t: number; peak: number; min: number }
export const useLive = create<{ trackers: LiveTracker[]; psnOut: boolean; cells: Record<string, CellLive>; cellLog: { t: number; id: string; kg: number }[]; cellsOn: boolean; cellsSim: boolean }>(() => ({ trackers: [], psnOut: false, cells: {}, cellLog: [], cellsOn: false, cellsSim: false }))

// ---------- load cells ----------
let cellUnsub: (() => void) | undefined
const lastLogged: Record<string, number> = {}
export function addCellReadings(list: { id: string; kg: number; t: number }[]) {
  if (!list.length) return
  const st = useLive.getState()
  const cells = { ...st.cells }
  const log = st.cellLog.length > 50000 ? st.cellLog.slice(-40000) : st.cellLog.slice()
  for (const r of list) {
    const was = cells[r.id]
    cells[r.id] = { kg: r.kg, t: r.t, peak: Math.max(was?.peak ?? -Infinity, r.kg), min: Math.min(was?.min ?? Infinity, r.kg) }
    if (r.t - (lastLogged[r.id] ?? 0) >= 1000) { log.push({ t: r.t, id: r.id, kg: r.kg }); lastLogged[r.id] = r.t } // one sample a second per cell
  }
  useLive.setState({ cells, cellLog: log })
}
export function listenCells(on: boolean) {
  cellUnsub?.(); cellUnsub = undefined
  useLive.setState({ cellsOn: on })
  if (on) cellUnsub = window.api.onCells(addCellReadings)
}
export function clearCells() { for (const k of Object.keys(lastLogged)) delete lastLogged[k]; useLive.setState({ cells: {}, cellLog: [] }) }

let unsub: (() => void) | undefined
export function listenPsn(on: boolean) {
  unsub?.(); unsub = undefined
  if (!on) { useLive.setState({ trackers: [] }); return }
  unsub = window.api.onPsnTrackers((list) => {
    const now = Date.now()
    useLive.setState({ trackers: list.map((t) => ({ id: t.id, name: t.name ?? `Tracker ${t.id}`, pos: { x: t.pos[0], y: -t.pos[2], z: t.pos[1] }, at: now })) })
  })
}

/** What goes out as PSN trackers: focus points and, when it exists, each performer at the current show time. */
export type TrackerSource = () => { id: number; name: string; pos: Vec3 }[]
const sources: TrackerSource[] = [() => useStore.getState().project.objects.filter((o) => o.kind === 'focus').map((o, i) => ({ id: 100 + i, name: o.name, pos: o.pos }))]
export function addTrackerSource(s: TrackerSource) { if (!sources.includes(s)) sources.push(s) }
export function psnTrackers() { return sources.flatMap((s) => s()) }

let timer: ReturnType<typeof setInterval> | undefined
export function sendPsn(on: boolean) {
  if (timer) clearInterval(timer)
  timer = undefined
  useLive.setState({ psnOut: on })
  if (!on) return
  timer = setInterval(() => {
    window.api.linkPsnSend(psnTrackers().map((t) => ({ id: t.id, name: t.name, pos: [t.pos.x, t.pos.z, -t.pos.y] as [number, number, number] })))
  }, 1000 / 30)
}

/** Rehearsal: readings that ramp up to the given loads over 20 s, with noise; `drift` reads heavier. Runs until stopped. */
let simTimer: ReturnType<typeof setInterval> | undefined
export function simulateCells(targets: { id: string; kg: number; drift?: boolean }[] | null) {
  if (simTimer) clearInterval(simTimer)
  simTimer = undefined
  useLive.setState({ cellsSim: !!targets })
  if (!targets) return
  const t0 = Date.now()
  simTimer = setInterval(() => {
    const t = Date.now(), k = Math.min(1, (t - t0) / 20000)
    addCellReadings(targets.map((c) => ({ id: c.id, kg: Math.max(0, c.kg * k * (c.drift ? 1 + 0.5 * k : 1) + (Math.random() - 0.5) * 8), t })))
  }, 250)
}
