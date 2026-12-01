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

describe('stage object 3D models', () => {
  it('builds every model within (or close to) its stated size', async () => {
    const THREE = await import('three')
    const { partGeometry, mergedParts } = await import('../src/renderer/src/views/partGeometry')
    const bad: string[] = []
    for (const o of STAGE_OBJECTS) {
      const box = new THREE.Box3()
      for (const part of o.parts) { const g = partGeometry(part, o.size); g.computeBoundingBox(); box.union(g.boundingBox!); g.dispose() }
      const tol = 0.12
      const halfs = { x: o.size.x / 2, y: o.size.y / 2 }
      if (box.min.x < -halfs.x - tol || box.max.x > halfs.x + tol || box.min.y < -halfs.y - tol || box.max.y > halfs.y + tol ||
        box.min.z < -o.size.z / 2 - 0.03 || box.max.z > o.size.z / 2 + 0.35) bad.push(`${o.name}: ${box.min.toArray().map((n) => n.toFixed(2))} → ${box.max.toArray().map((n) => n.toFixed(2))} vs ${o.size.x}×${o.size.y}×${o.size.z}`)
      expect(mergedParts({ furnitureParts: o.parts, size: o.size }).length).toBeGreaterThan(0)
    }
    expect(bad).toEqual([])
  })
  it('uses real 3D detail: shapes beyond boxes and many parts', () => {
    const shapes = new Set(STAGE_OBJECTS.flatMap((o) => o.parts.map((p) => p.shape ?? 'box')))
    for (const s of ['rbox', 'cyl', 'sph', 'cone', 'torus', 'capsule', 'hemi']) expect(shapes.has(s as never)).toBe(true)
    const avg = STAGE_OBJECTS.reduce((n, o) => n + o.parts.length, 0) / STAGE_OBJECTS.length
    expect(avg).toBeGreaterThan(12)
    expect(STAGE_OBJECTS.length).toBeGreaterThan(140)
  })
})
