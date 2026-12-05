import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { advanceRoomHaze, isAirEffect, ROOM_HAZE_DEFAULTS, roomHazeRate } from '../engine/sfx'
import { effectFixture } from '../engine/effectPatch'
import { liveEffectOn } from '../lib/effectDmx'
import { classVisible } from '../engine/classes'
import { previewEffectOn } from '../lib/autoViz'
import { useRoomHaze } from '../lib/roomHaze'
import { useShowFrame } from '../lib/showPlayback'
import { useStore } from '../lib/store'

export function RoomHaze() {
  const project = useStore((s) => s.project)
  const units = useMemo(() => project.objects.flatMap((o) => {
    if (o.kind !== 'box' || !o.sfx || !isAirEffect(o.sfx.kind) || !classVisible(project, o) ||
      project.layers.some((layer) => layer.name === o.layer && layer.visible === false)) return []
    const patch = o.sfx.triggerChannel ? effectFixture(project, o.id) : undefined
    return [{ box: o, effect: o.sfx, patch, type: patch && project.fixtureTypes[patch.typeId] }]
  }), [project])
  const state = useRef({ value: 0, reset: -1, projectEpoch: -1, since: new Map<string, number>() })
  useEffect(() => {
    state.current.value = useRoomHaze.getState().density
  }, [])
  useFrame((_, delta) => {
    const sample = state.current
    const { reset, projectEpoch, density } = useRoomHaze.getState()
    if (reset !== sample.reset) {
      sample.value = density
      sample.reset = reset
    }
    if (projectEpoch !== sample.projectEpoch) {
      sample.projectEpoch = projectEpoch
      sample.since.clear()
    }
    if (!units.length && sample.value === 0) return
    const frame = useShowFrame.getState().state
    const dt = Math.min(.25, delta)
    let rate = 0
    const active = new Set<string>()
    for (const { box, effect, patch, type } of units) {
      const { id } = box
      if (!(liveEffectOn(box, patch, type) ?? previewEffectOn(id, effect, frame))) continue
      const elapsed = sample.since.get(id) ?? 0
      const emitting = effect.kind === 'co2' ? Math.max(0, Math.min(dt, (effect.burst ?? 2) - elapsed)) : dt
      rate += dt > 0 ? roomHazeRate(effect, elapsed) * emitting / dt : 0
      active.add(id)
      sample.since.set(id, elapsed + dt)
    }
    for (const id of sample.since.keys()) if (!active.has(id)) sample.since.delete(id)
    sample.value = advanceRoomHaze(sample.value, dt, rate, project.settings.roomHaze ?? ROOM_HAZE_DEFAULTS)
    const next = Math.round(sample.value * 100) / 100
    if (next !== density) useRoomHaze.setState({ density: next })
  })
  return null
}
