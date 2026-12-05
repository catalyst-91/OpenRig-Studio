import type { LiveLook } from '../lib/dmx'
import type { FixtureObj, FixtureType } from '../lib/types'
import type { SfxSettings } from './sfx'

export interface AutoVizOptions {
  bpm: number
  beams: boolean
  colours: boolean
  strobes: boolean
  atmosphere: boolean
  co2: boolean
}
export const AUTO_VIZ_DEFAULTS: AutoVizOptions = {
  bpm: 100, beams: true, colours: true, strobes: false, atmosphere: true, co2: true
}

const palettes = [
  ['#4675ff', '#c163ff'], ['#ff6936', '#ffcb6b'], ['#21dcc4', '#2bb5ff'], ['#ff468e', '#917aff']
]

export interface AutoFixture {
  object: FixtureObj
  cls?: FixtureType['cls']
  pan: boolean
  tilt: boolean
  colour: boolean
  strobe: boolean
  pixels: number
  index: number
}

export function autoFixtureLook(f: AutoFixture, beat: number, options: AutoVizOptions, seconds = beat * 60 / options.bpm): LiveLook {
  const { object, cls, index } = f
  const section = Math.floor(beat / 8)
  const palette = palettes[section % palettes.length]
  const phase = beat * Math.PI / 4 + index * Math.PI / 3
  const accent = beat % 8 >= 6
  const flash = (seconds % .5) < .1
  const pulse = options.strobes && f.strobe && accent
  const colour = (offset: number) => options.colours && f.colour ? palette[(index + offset) % 2] : object.beamColor
  const intensity = cls === 'strobe' ? (pulse && flash ? .8 : 0)
    : pulse ? (flash ? .9 : .15)
      : cls === 'blinder' ? (beat % 8 > 7.25 ? .65 : 0) : .45 + .4 * Math.sin(phase) ** 2
  return {
    intensity, color: colour(0),
    pan: options.beams && f.pan ? object.pan + Math.sin(phase) * 48 : object.pan,
    tilt: options.beams && f.tilt ? Math.max(-80, Math.min(80, object.tilt + Math.cos(phase) * 24)) : object.tilt,
    pixels: f.pixels > 1 ? Array.from({ length: f.pixels }, (_, pixel) => ({
      intensity: intensity * (.55 + .45 * Math.sin(phase + pixel * .75) ** 2), color: colour(pixel)
    })) : undefined
  }
}

export function autoEffectOn(effect: SfxSettings, seconds: number, options: AutoVizOptions, index: number) {
  const period = 32 * 60 / options.bpm
  if (effect.kind === 'co2') {
    const start = period * .75
    return options.co2 && seconds % period >= start && seconds % period < start + Math.min(period * .2, effect.burst ?? 2)
  }
  if (!options.atmosphere) return false
  const at = (seconds + index * period / 4) % period
  if (effect.kind === 'haze') return at < period * .4
  if (effect.kind === 'fog' || effect.kind === 'low-fog') return at >= period * .45 && at < period * .63
  return false
}
