import { stopBeatAudio } from './beatAudio'
import { create } from 'zustand'
import { AUTO_VIZ_DEFAULTS, type AutoVizOptions } from '../engine/autoViz'
import type { LiveLook } from './dmx'
import type { ShowState } from '../engine/showTimeline'
import type { SfxSettings } from '../engine/sfx'

export const useAutoViz = create<{
  running: boolean
  options: AutoVizOptions
  looks: Map<string, LiveLook>
  effects: Map<string, boolean>
}>(() => ({ running: false, options: AUTO_VIZ_DEFAULTS, looks: new Map(), effects: new Map() }))

export function stopAutoViz() {
  stopBeatAudio()
  useAutoViz.setState({ running: false, looks: new Map(), effects: new Map() })
}

export function previewEffectOn(id: string, effect: SfxSettings, timeline: ShowState | null) {
  if (timeline?.sfxDriven.has(id)) return timeline.sfxOn.has(id)
  return useAutoViz.getState().effects.get(id) ?? effect.on
}
