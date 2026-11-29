import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { hasSpecUpdate, pinEquipment, previewSpecUpdate, specDifferences, specReviewRows } from '../src/renderer/src/engine/specReview'
import { ledBuild } from '../src/renderer/src/engine/led'
import { findSpeaker, findTruss, TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { fixtureForProject } from '../src/renderer/src/library/specRegistry'
import { makeArray, makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { FixtureType, SpeakerType } from '../src/renderer/src/lib/types'

const origin = { x: 0, y: 0, z: 6 }

describe('equipment specification review', () => {
  it('retains a truss definition through save and previews a catalogue correction', () => {
    const p = newProject()
    const truss = makeTruss(TRUSS_TYPES[0].id, origin, 4)
    truss.equipmentSpec = { kind: 'truss', truss: { ...TRUSS_TYPES[0], weightPerM: 9 } }
    p.objects.push(truss)
    const loaded = JSON.parse(JSON.stringify(p)) as typeof p
    pinEquipment(loaded)
    const restored = loaded.objects[0]
    if (restored.kind !== 'truss') throw new Error('Expected truss')
    expect(findTruss(restored.typeId).weightPerM).toBe(9)
    const [row] = specReviewRows(loaded, [], [])
    expect(hasSpecUpdate(row)).toBe(true)
    expect(specDifferences(row)).toContainEqual({ field: 'Truss · Weight (kg/m)', before: '9', after: String(TRUSS_TYPES[0].weightPerM) })
    const preview = previewSpecUpdate(loaded, row, [])!
    const after = preview.next.objects[0]
    if (after.kind !== 'truss') throw new Error('Expected truss')
    expect(findTruss(after.typeId).weightPerM).toBe(TRUSS_TYPES[0].weightPerM)
    expect(findTruss(restored.typeId).weightPerM).toBe(9)
  })

  it('pins the user speaker and its frame independently of later library edits', () => {
    const box: SpeakerType = { id: 'custom-box', maker: 'Custom', model: 'Array', kind: 'line-array', weightKg: 24, dims: { w: 1, h: .4, d: .4 }, bumperId: 'custom-frame' }
    const frame: SpeakerType = { ...box, id: 'custom-frame', model: 'Frame', kind: 'bumper', weightKg: 12, bumperId: undefined }
    const p = newProject()
    const a = makeArray(box.id, origin, 3, frame.weightKg)
    p.objects.push(a)
    pinEquipment(p, [box, frame])
    const version2 = [{ ...box, weightKg: 28 }, { ...frame, weightKg: 15 }]
    expect(findSpeaker(a.typeId, version2).weightKg).toBe(24)
    const [row] = specReviewRows(p, version2, [])
    const update = previewSpecUpdate(p, row, version2)
    expect(hasSpecUpdate(row)).toBe(true)
    expect(update?.next.objects[0]).toMatchObject({ bumperKg: 15 })
  })

  it('pins LED power and geometry and leaves panel overrides in place', () => {
    const p = newProject()
    const wall = makeBox('Wall', origin, { x: 3, y: .1, z: 2 }, 'screen')
    wall.led = { panelId: 'generic-500', maxW: 125 }
    p.objects.push(wall)
    pinEquipment(p)
    expect(wall.equipmentSpec?.kind).toBe('led')
    expect(wall.led.panelId).not.toBe('generic-500')
    expect(ledBuild(wall)?.maxPer).toBe(125)
    expect(analyse(p).totals.flownKg).toBeGreaterThanOrEqual(0)
  })

  it('versions GDTF imports and catches a new DMX overflow before accepting', () => {
    const p = newProject()
    const gdtf: FixtureType = { ...p.fixtureTypes['generic:spot'], id: 'rev-light', source: 'gdtf-file', gdtfGuid: 'aa00', modes: [{ name: 'Standard', footprint: 3 }] }
    p.fixtureTypes[gdtf.id] = gdtf
    const f = makeFixture(p, gdtf.id, origin, { address: 509 })
    p.objects.push(f)
    const incoming = { ...gdtf, modes: [{ name: 'Standard', footprint: 20 }] }
    expect(fixtureForProject(p.fixtureTypes, incoming).id).not.toBe(gdtf.id)
    const [row] = specReviewRows(p, [], [], incoming)
    expect(previewSpecUpdate(p, row, [])?.errors).not.toHaveLength(0)
    expect(p.fixtureTypes[gdtf.id].modes[0].footprint).toBe(3)
  })
})
