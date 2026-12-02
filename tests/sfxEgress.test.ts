import { describe, expect, it } from 'vitest'
import { egress, egressSvg } from '../src/renderer/src/engine/egress'
import { SFX_DEFAULTS } from '../src/renderer/src/engine/sfx'
import { sfxSafety } from '../src/renderer/src/engine/sfxSafety'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { AudioSettings, Project } from '../src/renderer/src/lib/types'

function venue(): Project {
  const p = newProject()
  p.settings.audio = { audience: { x0: -10, x1: 10, y0: -25, y1: -5 } } as AudioSettings
  return p
}
function effect(p: Project, kind: keyof typeof SFX_DEFAULTS, x: number, y: number, z = 0.25) {
  const b = makeBox(kind, { x, y, z }, { x: 0.5, y: 0.5, z: 0.5 }, 'set')
  b.sfx = { ...SFX_DEFAULTS[kind], on: true }
  p.objects.push(b)
  return b
}

describe('sfx safety', () => {
  it('flags a flame too close to the audience and clears one far upstage', () => {
    const p = venue()
    const near = effect(p, 'flame', 0, -3)
    const far = effect(p, 'flame', 0, 6)
    const r = sfxSafety(p)
    expect(r.find((f) => f.id === near.id)!.level).toBe('error')
    expect(r.find((f) => f.id === far.id)!.level).toBe('ok')
    expect(r.find((f) => f.id === far.id)!.nearestAudienceM).toBeCloseTo(11)
  })
  it('something over a flame breaks its clear column; custom zones override the default', () => {
    const p = venue()
    const fx = effect(p, 'flame', 0, 8)
    expect(sfxSafety(p).find((f) => f.id === fx.id)!.level).toBe('ok')
    const header = makeBox('Header', { x: 0, y: 8, z: 5 }, { x: 4, y: 0.5, z: 0.5 }, 'set')
    p.objects.push(header)
    const r1 = sfxSafety(p).find((f) => f.id === fx.id)!
    expect(r1.level).toBe('error'); expect(r1.clashes).toContain('Header')
    p.objects.pop()
    fx.sfxZone = { audienceM: 20 }
    expect(sfxSafety(p).find((f) => f.id === fx.id)!.level).toBe('error')
  })
  it('lasers aimed down into the audience fail; aimed up they pass', () => {
    const p = venue()
    const l = effect(p, 'laser', 0, 2, 4) // on a tower, head at 4.25 m
    l.sfx = { ...l.sfx!, tilt: -5 }
    expect(sfxSafety(p)[0].level).toBe('error')
    l.sfx = { ...l.sfx!, tilt: 15 }
    expect(sfxSafety(p)[0].level).toBe('ok')
  })
})

describe('egress', () => {
  it('needs exits and sizes width from the standing capacity', () => {
    const p = venue()
    let r = egress(p)
    expect(r.occupants).toBe(800) // 20 × 20 m at 2 per m²
    expect(r.notes.some((n) => /No exits/.test(n))).toBe(true)
    p.egress = { exits: [{ id: 'a', name: 'A', x: -11, y: -15, widthM: 3 }, { id: 'b', name: 'B', x: 11, y: -15, widthM: 3 }] }
    r = egress(p)
    expect(r.usableWidthM).toBe(3)
    expect(r.neededWidthM).toBeCloseTo(800 / (82 * 2))
    expect(r.exits[0].assigned + r.exits[1].assigned).toBeCloseTo(800, -1)
    expect(r.travel.maxM).toBeGreaterThan(9)
    expect(r.travel.maxM).toBeLessThan(25)
    expect(egressSvg(r, 45)).toContain('<svg')
  })
  it('an obstacle sitting on an exit blocks it and lengthens the walk', () => {
    const p = venue()
    p.egress = { exits: [{ id: 'a', name: 'A', x: -11, y: -15, widthM: 3 }, { id: 'b', name: 'B', x: 11, y: -15, widthM: 3 }] }
    const before = egress(p).travel.maxM
    p.objects.push(makeBox('FOH riser', { x: 11, y: -15, z: 0.5 }, { x: 3, y: 3, z: 1 }, 'set'))
    const r = egress(p)
    expect(r.exits.find((e) => e.id === 'b')!.blockedBy).toBe('FOH riser')
    expect(r.travel.maxM).toBeGreaterThan(before + 5)
    expect(r.notes.some((n) => /blocked/.test(n))).toBe(true)
  })
})
