import { describe, expect, it } from 'vitest'
import { aspect, cameraViewSvg, masterLayout, masterSvg, specCsv, wallMaps, wallTemplateSvg } from '../src/renderer/src/export/pixelMap'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { Project } from '../src/renderer/src/lib/types'

function show(): Project {
  const p = newProject()
  const wall = (name: string, x: number, w: number, h: number, z: number) => { const o = makeBox(name, { x, y: 6, z }, { x: w, y: 0.1, z: h }, 'screen'); o.led = { panelId: 'generic-500' } as never; p.objects.push(o); return o }
  wall('Centre', 0, 8, 4.5, 4); wall('IMAG L', -8, 3, 5, 5); wall('IMAG R', 8, 3, 5, 5)
  p.cameras = [{ id: 'c', name: 'Wide', pos: { x: 0, y: -25, z: 3 }, target: { x: 0, y: 6, z: 4 }, sensor: 's35', focalMm: 24, fps: 50, shutterDeg: 180 }]
  return p
}

describe('pixel maps', () => {
  it('names aspect ratios', () => {
    expect(aspect(1920, 1080)).toBe('16:9')
    expect(aspect(1152, 1920)).toBe('3:5')
  })
  it('lays walls out from the front without overlaps, and in a row', () => {
    const walls = wallMaps(show())
    expect(walls.map((w) => [w.w, w.h])).toEqual([[3072, 1728], [1152, 1920], [1152, 1920]])
    const size = masterLayout(walls, 'front')
    const byName = Object.fromEntries(walls.map((w) => [w.name, w]))
    expect(byName['IMAG L'].mx).toBe(0)
    expect(byName['Centre'].mx).toBeGreaterThan(byName["IMAG L"].mx + 1152)
    expect(byName['IMAG R'].mx).toBeGreaterThan(byName['Centre'].mx + 3072)
    // the IMAG tops are higher than the centre's: centre sits lower in the raster
    expect(byName['Centre'].my).toBeGreaterThan(0)
    expect(size.w).toBe(byName['IMAG R'].mx + 1152)
    for (const a of walls) for (const b of walls) if (a !== b) expect(a.mx + a.w <= b.mx || b.mx + b.w <= a.mx || a.my + a.h <= b.my || b.my + b.h <= a.my).toBe(true)
    const row = masterLayout(walls, 'row')
    expect(row).toEqual({ w: 1152 * 2 + 3072, h: 1920 })
  })
  it('draws templates, the master, camera views and the spec', () => {
    const p = show(), walls = wallMaps(p), size = masterLayout(walls)
    const t = wallTemplateSvg(walls[0])
    expect(t).toMatch(/width="3072" height="1728"/)
    expect(t).toContain('16:9')
    expect(masterSvg(walls, size)).toContain('IMAG R')
    const cam = cameraViewSvg(p, p.cameras![0], walls)
    expect((cam.match(/<polygon/g) ?? []).length).toBe(3)
    expect(specCsv(walls).split('\n')[1]).toMatch(/^Centre,3072,1728,16:9/)
  })
})
