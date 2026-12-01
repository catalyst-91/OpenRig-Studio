import { describe, expect, it } from 'vitest'
import { STAGE_CATEGORIES, STAGE_OBJECTS } from '../src/renderer/src/library/stageObjects'
import { readFurniture } from '../src/renderer/src/library/furniture'
import { colorToMix, mixToColor, hasMask } from '../src/renderer/src/library/gobos'
import { classOf } from '../src/renderer/src/engine/classes'
import { makeBox, makeTruss } from '../src/renderer/src/lib/store'

describe('stage object library', () => {
  it('has a large, valid, unique catalogue in every category', () => {
    expect(STAGE_OBJECTS.length).toBeGreaterThan(90)
    expect(new Set(STAGE_OBJECTS.map((o) => o.id)).size).toBe(STAGE_OBJECTS.length)
    for (const c of STAGE_CATEGORIES) expect(STAGE_OBJECTS.some((o) => o.cat === c)).toBe(true)
    for (const o of STAGE_OBJECTS) {
      expect(o.size.x * o.size.y * o.size.z).toBeGreaterThan(0)
      for (const p of o.parts) for (const k of ['x', 'y', 'z'] as const) {
        expect(Math.abs(p.pos[k])).toBeLessThanOrEqual(1)
        expect(p.size[k]).toBeGreaterThan(0)
      }
    }
  })
  it('round-trips presets with shapes and colours through the JSON reader', () => {
    const o = STAGE_OBJECTS.find((x) => x.name.startsWith('Drum kit'))!
    const back = readFurniture(JSON.parse(JSON.stringify({ name: o.name, size: o.size, parts: o.parts })))
    expect(back[0].parts.some((p) => p.shape === 'cyly' && p.color)).toBe(true)
  })
})

describe('classes and colour mixing', () => {
  it('derives classes from kind and allows overrides', () => {
    expect(classOf(makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 2))).toBe('rigging')
    const b = makeBox('Wall', { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, 'set')
    expect(classOf(b)).toBe('staging')
    b.cls = 'venue'
    expect(classOf(b)).toBe('venue')
  })
  it('mixes CMY subtractively and RGB additively', () => {
    expect(mixToColor({ mode: 'cmy', a: 1, b: 0, c: 0 })).toBe('#00ffff')
    expect(mixToColor({ mode: 'rgb', a: 1, b: 0, c: 0.5 })).toBe('#ff0080')
    expect(mixToColor(colorToMix('#3366cc', 'cmy'))).toBe('#3366cc')
    expect(hasMask({})).toBe(false)
    expect(hasMask({ gobo: 'dots' })).toBe(true)
  })
})
