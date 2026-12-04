import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { positionCoupler, rigConnections } from '../src/renderer/src/engine/rigLayout'
import { checkShackles, inspectCoupler, type TrussCoupler } from '../src/renderer/src/engine/rigHardwareSelection'
import { defaultChord } from '../src/renderer/src/engine/trussChords'
import { TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('rigging hardware selection', () => {
  it('uses the G-2130 angle bands and screens out oversize pins and unconfirmed pulls', () => {
    expect(checkShackles(600, 0, true)?.candidates[0]?.wllKg).toBe(750)
    expect(checkShackles(600, 45, true)?.candidates[0]?.adjustedKg).toBe(700)
    expect(checkShackles(600, 45.1, true)?.factor).toBe(.60)
    expect(checkShackles(600, 45, true, 10)?.candidates).toEqual([])
    expect(checkShackles(600, 45, false)).toBeNull()
    expect(checkShackles(600, 91, true)).toBeNull()
  })

  it('mates perpendicular chord stations without granting structural support', () => {
    const project = newProject()
    const type = TRUSS_TYPES.find((t) => Math.abs(t.chordD - .05) < .001 && !t.layoutOnly)!
    const a = makeTruss(type.id, { x: 0, y: 0, z: 5 }, 2, 'A')
    const b = makeTruss(type.id, { x: 1, y: -.9, z: 5.3 }, 2, 'B')
    b.rot.z = 90
    project.objects.push(a, b)
    const joint: TrussCoupler = {
      id: 'fixed', kind: 'fixed', centresMm: 110,
      a: { trussId: a.id, chord: defaultChord(a)!.id, station: 1 },
      b: { trussId: b.id, chord: defaultChord(b)!.id, station: 1 }
    }
    expect(inspectCoupler(project, joint).issues).not.toEqual([])
    const draft = positionCoupler(project, joint, {})
    const result = inspectCoupler(draft, joint)
    expect(result.issues).toEqual([])
    expect(result.angle).toBeCloseTo(90)
    expect(result.distance).toBeCloseTo(110)
    draft.trussCouplers = [joint]
    expect(rigConnections(draft, {}).get(a.id)?.has(b.id)).toBe(true)
    expect(analyse(draft).trusses[b.id].beam.ok).toBe(false)
  })
})
