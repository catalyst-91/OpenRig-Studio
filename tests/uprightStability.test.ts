import { describe, expect, it } from 'vitest'
import { newProject, makeTruss, makeBox } from '../src/renderer/src/lib/store'
import { analyse } from '../src/renderer/src/engine/analysis'
import { STABILITY, uprightStability } from '../src/renderer/src/engine/uprightStability'

// a 5 m upright at the origin with a 2.5 m arm cantilevered towards downstage (−Y) carrying its own weight
function mast(armM: number, extraKg = 0) {
  const p = newProject()
  const up = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 5, 'Mast')
  up.rot = { x: 0, y: -90, z: 0 }
  p.objects.push(up)
  if (armM) {
    const arm = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 5 }, armM, 'Arm')
    arm.rot = { x: 0, y: 0, z: -90 }
    arm.extraKg = extraKg / armM
    p.objects.push(arm)
  }
  return { p, up }
}

describe('upright stability', () => {
  it('a bare upright only carries the notional sideways load and stands', () => {
    const { p, up } = mast(0)
    const r = uprightStability(p, analyse(p)).find((x) => x.id === up.id)!
    expect(r.ok).toBe(true)
    // 2.5 % of (self + plate) at 5 m against the self weight at 0.4 m
    const self = 5 * 5.4 + STABILITY.plateKg
    expect(r.factor).toBeCloseTo((self * 0.4) / (self * 0.025 * 5), 1)
  })
  it('a long cantilevered arm tips it towards the arm and asks for ballast behind', () => {
    const { p, up } = mast(3, 120)
    const r = uprightStability(p, analyse(p)).find((x) => x.id === up.id)!
    expect(r.ok).toBe(false)
    expect(r.tipDeg).toBe(270) // towards −Y, the arm
    expect(r.eccentric[0].offsetM).toBeCloseTo(1.5, 1)
    const out = r.options.find((o) => o.kind === 'outrigger')!
    expect(out.feasible).toBe(true)
    expect(out.at!.y).toBeGreaterThan(0) // ballast goes upstage, opposite the arm
    const plate = r.options.find((o) => o.kind === 'plate')!
    // ballast at a longer lever needs less weight
    expect(out.ballastKg!).toBeLessThan(plate.ballastKg!)
  })
  it('a wall close behind rules out the outrigger and offers a tie-back', () => {
    const { p, up } = mast(3, 120)
    p.objects.push(makeBox('Venue wall', { x: 0, y: 0.9, z: 2 }, { x: 10, y: 0.2, z: 4 }, 'set', '#888', 'Venue walls'))
    const r = uprightStability(p, analyse(p)).find((x) => x.id === up.id)!
    expect(r.clearBehindM).toBeCloseTo(0.8, 1)
    expect(r.options.find((o) => o.kind === 'outrigger')!.feasible).toBe(false)
    expect(r.options.some((o) => o.kind === 'tie-back')).toBe(true)
  })
  it('placed ballast is counted and makes it stable', () => {
    const { p, up } = mast(3, 120)
    const first = uprightStability(p, analyse(p)).find((x) => x.id === up.id)!
    const opt = first.options.find((o) => o.kind === 'outrigger')!
    const b = makeBox('Ballast', { x: opt.at!.x, y: opt.at!.y, z: 0.2 }, { x: 0.6, y: 0.6, z: 0.4 }, 'load', '#999', 'Ballast')
    b.weightKg = Math.ceil(opt.ballastKg! / 25) * 25
    b.ballastFor = up.id
    p.objects.push(b)
    const after = uprightStability(p, analyse(p)).find((x) => x.id === up.id)!
    expect(after.ok).toBe(true)
    expect(after.factor).toBeGreaterThanOrEqual(STABILITY.fos - 0.01)
  })
})
