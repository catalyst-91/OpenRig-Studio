import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { applyCue, checkCue, cueSheetCsv, defaultMotorCues, motorsOf } from '../src/renderer/src/engine/motorCues'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

function rig() {
  const p = newProject()
  const t = makeTruss('global-f34', { x: -6, y: 4, z: 8 }, 12, 'Front truss')
  p.objects.push(makeBox('Stage', { x: 0, y: 4, z: 0.75 }, { x: 12, y: 8, z: 1.5 }, 'deck'), t)
  for (const x of [-5.5, 0, 5.5]) p.objects.push(makeHoist('h1000-d8p', { x, y: 4, z: 8.3 }, 'M' + (x + 6)))
  return { p, t }
}

describe('motor cues', () => {
  it('finds the motors, times the move and moves the rig', () => {
    const { p, t } = rig()
    const a = analyse(p)
    expect(motorsOf(p, a, t.id)).toHaveLength(3)
    const cue = { id: 'c', name: 'Out', speedMpm: 4, moves: [{ trussId: t.id, toZ: 10 }] }
    const r = checkCue(p, a, cue)
    expect(r.durationS).toBeCloseTo(30)
    expect(r.steps.length).toBe(10)
    expect(r.motors.every((m) => Math.abs(m.travelM - 2) < 1e-9)).toBe(true)
    const q = applyCue(p, a, cue)
    expect(q.objects.find((o) => o.id === t.id)!.pos.z).toBeCloseTo(10)
    expect(p.objects.find((o) => o.id === t.id)!.pos.z).toBe(8) // original untouched
    expect(cueSheetCsv([r]).split('\n')).toHaveLength(4)
  })
  it('flags a trim into the stage, and out-of-step strain grows with the start lag', () => {
    const { p, t } = rig()
    const a = analyse(p)
    const low = checkCue(p, a, { id: 'c', name: 'In', speedMpm: 4, moves: [{ trussId: t.id, toZ: 1.6 }] })
    expect(low.issues.some((i) => /over Stage/.test(i.text))).toBe(true)
    const cue = { id: 'c', name: 'Out', speedMpm: 8, moves: [{ trussId: t.id, toZ: 12 }] }
    const tight = checkCue(p, a, cue, { ...defaultMotorCues(), skewS: 0, speedTolPct: 0 })
    const loose = checkCue(p, a, cue, { ...defaultMotorCues(), skewS: 2, speedTolPct: 10 })
    expect(loose.worstHoistUtil).toBeGreaterThan(tight.worstHoistUtil)
  })
})
