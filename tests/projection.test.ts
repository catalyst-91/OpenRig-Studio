import { describe, expect, it } from 'vitest'
import { PROJECTORS } from '../src/renderer/src/library/db/projectors'
import { DEFAULT_PROJECTION, projectionPlan, projectionSurface } from '../src/renderer/src/engine/projection'
import { projectionReport } from '../src/renderer/src/export/projectionReport'
import { makeBox, newProject } from '../src/renderer/src/lib/store'

describe('projection planning', () => {
  it('checks throw range and offers other compatible lenses for the same model', () => {
    const plan = projectionPlan(6, 3.75, { ...DEFAULT_PROJECTION, distanceM: 8 })!
    expect(plan.ratio).toBeCloseTo(8 / 6)
    expect(plan.near).toBeCloseTo(6 * 1.72)
    expect(plan.fits).toBe(false)
    expect(plan.matching.map((lens) => lens.name)).toContain('ET-DLE150')
    expect(plan.maxImageW).toBeCloseTo(8 / 1.72)
  })

  it('accounts for each seam on a two-axis blend, including native raster dimensions', () => {
    const plan = projectionPlan(16.2, 6.75, {
      ...DEFAULT_PROJECTION, columns: 3, rows: 2, overlapX: 15, overlapY: 20
    })!
    expect(plan.tiles).toHaveLength(6)
    expect(plan.tileW).toBeCloseTo(6)
    expect(plan.tileH).toBeCloseTo(3.75)
    expect(plan.pitchX).toBeCloseTo(5.1)
    expect(plan.pitchY).toBeCloseTo(3)
    expect(plan.overlapX).toBeCloseTo(0.9)
    expect(plan.blendPxX).toBe(288)
    expect(plan.blendPxY).toBe(240)
    expect(plan.rasterWidth).toBe(5184)
    expect(plan.rasterHeight).toBe(2160)
    expect(plan.tiles[0]).toMatchObject({ x: -5.1, z: 1.5 })
  })

  it('covers an aspect mismatch and ignores overlap on single-projector axes', () => {
    const plan = projectionPlan(4, 3.75, DEFAULT_PROJECTION)!
    expect(plan.coverageW).toBeCloseTo(6)
    expect(plan.coverageH).toBeCloseTo(3.75)
    expect(plan.overlapX).toBe(0)
    expect(plan.overlapY).toBe(0)
  })

  it('handles custom fixed lenses and rejects reversed bounds', () => {
    const config = { ...DEFAULT_PROJECTION, model: 'custom', widthPx: 1920, heightPx: 1080, distanceM: 3,
      customLens: { name: 'Fixed', min: 0.5, max: 0.5 } }
    const plan = projectionPlan(6, 3.375, config)!
    expect(plan.selected.name).toBe('Fixed')
    expect(plan.fits).toBe(true)
    expect(plan.near).toBe(plan.far)
    expect(projectionPlan(6, 3.375, { ...config, customLens: { ...config.customLens, min: 0.8 } })).toBeUndefined()
  })

  it('exports an escaped screen name and flags an incompatible lens', () => {
    const p = newProject()
    const screen = makeBox('Stage <A>', { x: 0, y: 0, z: 2 }, { x: 6, y: 0.05, z: 3.75 }, 'screen')
    screen.projection = { ...DEFAULT_PROJECTION, distanceM: 8 }
    p.objects.push(screen)
    const report = projectionReport(p)
    expect(report).toContain('Stage &lt;A&gt;')
    expect(report).toContain('Out of range')
  })
})

describe('mapping surfaces', () => {
  const size = { x: 4, y: 2.5, z: 0.1 }

  it('uses tabletop depth for vertical projection and measures from the top face', () => {
    const surface = projectionSurface(size, { ...DEFAULT_PROJECTION, surface: 'top', rear: true, distanceM: 3, offsetV: 0.2 })
    expect(surface).toMatchObject({ width: 4, height: 2.5, face: -0.05, lens: -3.05, overhead: true, offsetV: 0.2 })
  })

  it('keeps legacy screen orientation and uses front projection for mapped walls', () => {
    expect(projectionSurface(size, { ...DEFAULT_PROJECTION, rear: true, distanceM: 3 }).lens).toBe(4.25)
    expect(projectionSurface(size, { ...DEFAULT_PROJECTION, rear: true, surface: 'front', distanceM: 3 }).lens).toBe(-4.25)
  })

  it('reports mapped set pieces as overhead targets and has valid catalog lens ranges', () => {
    const p = newProject()
    const table = makeBox('Table', { x: 0, y: 0, z: 1 }, size, 'set')
    table.projection = { ...DEFAULT_PROJECTION, surface: 'top' }
    p.objects.push(table)
    expect(projectionReport(p)).toContain('Table · Overhead')
    expect(new Set(PROJECTORS.map((projector) => projector.id)).size).toBe(PROJECTORS.length)
    expect(PROJECTORS.length).toBeGreaterThanOrEqual(20)
    for (const projector of PROJECTORS) {
      expect(projector.lenses.length).toBeGreaterThan(0)
      expect(projector.lenses.every((lens) => lens.min > 0 && lens.max >= lens.min)).toBe(true)
    }
  })
})
