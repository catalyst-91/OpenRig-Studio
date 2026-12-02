// Live link state that is not saved with the show: trackers arriving over PosiStageNet and the PSN send loop.
import { create } from 'zustand'
import type { Vec3 } from './types'
import { useStore } from './store'

export interface LiveTracker { id: number; name: string; pos: Vec3; at: number }
export const useLive = create<{ trackers: LiveTracker[]; psnOut: boolean }>(() => ({ trackers: [], psnOut: false }))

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
