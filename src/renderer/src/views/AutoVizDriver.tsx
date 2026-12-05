import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { autoEffectOn, autoFixtureLook } from '../engine/autoViz'
import { isAirEffect } from '../engine/sfx'
import { useBeatAudio } from '../lib/beatAudio'
import { useAutoViz, stopAutoViz } from '../lib/autoViz'
import { channelMap, useDmx } from '../lib/dmx'
import { useShowPlay } from '../lib/showPlayback'
import type { FixtureObj, FixtureType, Project } from '../lib/types'
import { fixtureEmitters } from '../library/fixtureEmitters'

export function AutoVizDriver({ project, profiles }: { project: Project; profiles: Record<string, FixtureType | undefined> }) {
  const clock = useRef({ seconds: 0, beat: 0, sinceSample: 0 })
  const fixtures = useMemo(() => project.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && !o.effectFixtureFor)
    .sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x || a.fid - b.fid)
    .map((object, index) => {
      const type = profiles[object.typeId]
      const map = channelMap(type, object.mode)
      const channels = [map.roles, ...map.pixels.map(({ roles }) => roles)]
      return { object, index, cls: type?.cls,
        pan: channels.some((roles) => roles.pan != null),
        tilt: channels.some((roles) => roles.tilt != null),
        colour: channels.some((roles) => roles.red != null || roles.green != null || roles.blue != null || roles.amber != null) ||
          map.names.some((name) => /colou?r|cmy/i.test(name)),
        strobe: type?.cls === 'strobe' || map.names.some((name) => /strob|shutter.*rate/i.test(name)),
        pixels: Math.max(fixtureEmitters(type, object.mode).length, map.pixels.length) }
    }), [project.objects, profiles])
  const effects = useMemo(() => project.objects.flatMap((o) => o.kind === 'box' && o.sfx && isAirEffect(o.sfx.kind)
    ? [{ id: o.id, settings: o.sfx }] : []), [project.objects])

  useEffect(() => useAutoViz.subscribe((state, previous) => {
    if (state.running && !previous.running) clock.current = { seconds: 0, beat: 0, sinceSample: 1 }
  }), [])
  useFrame((_, delta) => {
    const { running, options } = useAutoViz.getState()
    if (!running) return
    const show = useShowPlay.getState()
    if (useDmx.getState().live || show.active || show.rendering) { stopAutoViz(); return }
    const timer = clock.current
    const dt = Math.min(.25, delta)
    timer.seconds += dt
    const audio = useBeatAudio.getState().lock
    const now = performance.now() / 1000
    const locked = audio && now - audio.at <= 2
    const bpm = locked ? audio.bpm : options.bpm
    let step = dt * bpm / 60
    if (locked) {
      const phase = timer.beat - (now - audio.at) * bpm / 60
      const error = Math.round(phase) - phase
      step += dt * Math.max(-.4, Math.min(.4, error * 2))
    }
    timer.beat += Math.max(0, step)
    const effective = { ...options, bpm }
    timer.sinceSample += dt
    if (timer.sinceSample < .05) return
    timer.sinceSample = 0
    useAutoViz.setState({
      looks: new Map(fixtures.map((fixture) => [fixture.object.id, autoFixtureLook(fixture, timer.beat, effective, timer.seconds)])),
      effects: new Map(effects.map(({ id, settings }, index) => [id, autoEffectOn(settings, timer.beat * 60 / bpm, effective, index)]))
    })
  })
  return null
}
