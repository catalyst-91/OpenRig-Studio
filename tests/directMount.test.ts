import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { unhungObjects } from '../src/renderer/src/engine/hang'
import { makeBox, makeTruss, newProject } from '../src/renderer/src/lib/store'
import { TRUSS_TYPES } from '../src/renderer/src/library/builtin'

describe('direct mounts', () => {
  it('counts a wall-mounted load once and checks the entered vertical limit', () => {
    const project = newProject()
    const box = makeBox('Projector', { x: 0, y: 0, z: 4 }, { x: .5, y: .5, z: .2 }, 'load')
    box.weightKg = 50
    box.directMount = { surface: 'wall', limitKg: 40, reference: 'W1' }
    project.objects.push(box)
    const result = analyse(project)
    expect(result.totals.flownKg).toBe(50)
    expect(result.directMounts?.[box.id]).toEqual({ surface: 'wall', kg: 50, limitKg: 40, reference: 'W1' })
    expect(result.warnings.some((warning) => warning.id === box.id && warning.level === 'error')).toBe(true)
    expect(unhungObjects(project, result)).toEqual([])
  })

  it('uses explicit direct truss support positions without requiring a hoist', () => {
    const project = newProject()
    const type = TRUSS_TYPES.find((type) => !type.layoutOnly)!
    const truss = makeTruss(type.id, { x: 0, y: 0, z: 5 }, 4)
    truss.directMount = { surface: 'ceiling', stations: [.25, 3.75], limitKg: 500 }
    project.objects.push(truss)
    const result = analyse(project)
    expect(result.trusses[truss.id].beam.ok).toBe(true)
    expect(result.trusses[truss.id].beam.reactions.map((reaction) => reaction.s)).toEqual([.25, 3.75])
    expect(result.totals.flownKg).toBeCloseTo(result.trusses[truss.id].selfKg)
  })
})
