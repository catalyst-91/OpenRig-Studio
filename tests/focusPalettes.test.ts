import { describe, expect, it } from 'vitest'
import { aimAngles, applyPalette, beamTarget, eosPaletteCommands, focusRows, ma3PaletteCommands, recordPalette } from '../src/renderer/src/engine/focusPalettes'
import { makeFixture, makeFocus, newProject } from '../src/renderer/src/lib/store'

function rig() {
  const p = newProject()
  const type = Object.keys(p.fixtureTypes)[0]
  const a = makeFixture(p, type, { x: -3, y: 4, z: 7 }, { fid: 101, position: 'LX1' })
  p.objects.push(a)
  const b = makeFixture(p, type, { x: 3, y: 4, z: 7 }, { fid: 102, position: 'LX1' })
  p.objects.push(b)
  const fp = makeFocus({ x: 0, y: 0, z: 1.6 }, 'DS centre')
  p.objects.push(fp)
  return { p, a, b, fp }
}

describe('focus palettes', () => {
  it('pan and tilt from a focus point land back on it', () => {
    const { p, a, fp } = rig()
    const aim = aimAngles(a, fp.pos)
    const at = beamTarget(p, { ...a, pan: aim.pan, tilt: aim.tilt, focusId: undefined }, { pan: aim.pan, tilt: aim.tilt, zoom: 20 })!
    // the ray continues past the focus point to the floor, along the same line
    const t = (a.pos.z - fp.pos.z) / a.pos.z
    expect(at.x).toBeCloseTo(a.pos.x + (fp.pos.x - a.pos.x) / t, 3)
    expect(at.y).toBeCloseTo(a.pos.y + (fp.pos.y - a.pos.y) / t, 3)
  })

  it('records, recalls and charts a palette', () => {
    const { p, a, b, fp } = rig()
    a.focusId = fp.id; a.zoom = 20
    b.pan = 0; b.tilt = 0; b.zoom = 30 // straight down
    const pal = recordPalette(p, 'DS centre')
    expect(pal.number).toBe(1)
    p.focusPalettes = [pal]
    a.focusId = undefined; a.pan = 90; b.tilt = 45
    applyPalette(p, pal)
    expect(a.focusId).toBe(fp.id); expect(b.tilt).toBe(0)
    const rows = focusRows(p, pal)
    const ra = rows.find((r) => r.fid === 101)!, rb = rows.find((r) => r.fid === 102)!
    expect(ra.target).toBe('DS centre')
    expect(ra.throwM).toBeCloseTo(Math.hypot(3, 4, 5.4), 3)
    expect(rb.target).toBe('Floor')
    expect(rb.throwM).toBeCloseTo(7, 3)
    expect(rb.beamM).toBeCloseTo(2 * 7 * Math.tan(15 * Math.PI / 180), 3)
    expect(ma3PaletteCommands(p, [pal])).toContain('Store Preset 2.1 "DS centre"')
    expect(eosPaletteCommands(p, [pal])).toContain('Record Focus Palette 1 Label DS centre Enter')
  })
})
