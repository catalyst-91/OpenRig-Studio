import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { applySurvey, voltageDrop } from '../src/renderer/src/engine/fieldWork'
import { DEFAULT_PROJECTION } from '../src/renderer/src/engine/projection'
import { floatingProjectors, motorUpgrade } from '../src/renderer/src/engine/rigSuggestions'
import { rigPickPages } from '../src/renderer/src/export/fieldReports'
import { defaultRig } from '../src/renderer/src/library/hardware'
import { makeBox, makeHoist, newProject } from '../src/renderer/src/lib/store'

describe('production field checks', () => {
  it('offers a larger hoist only when the reviewed roof, chain and attachments can take it', () => {
    const p = newProject()
    const motor = makeHoist('h250-d8p', { x: 0, y: 0, z: 6 }, 'H1', 9)
    motor.rig = { ...defaultRig(motor), steelZ: 10 }
    motor.housePointId = 'A'
    const point = { id: 'A', label: 'HP1', x: 0, y: 0, selected: true, heightM: 10, maxKg: 600 }
    p.underlays.push({ id: 'u', name: 'Roof', kind: 'dxf', offset: { x: 0, y: 0 }, rotation: 0, z: 0, opacity: 1, visible: true, color: '#444', rigPoints: [point] })
    const load = makeBox('Load', { x: 0, y: 0, z: 5.5 }, { x: 1, y: 1, z: 1 }, 'load')
    load.weightKg = 265
    p.objects.push(motor, load)
    expect(motorUpgrade(p, analyse(p), motor)?.id).toBe('h500-d8p')
    expect(rigPickPages(p, [])[0].body).toContain('HP1')
    point.maxKg = 300
    expect(motorUpgrade(p, analyse(p), motor)).toBeUndefined()
    point.maxKg = 600
    motor.rig.roofItem = 'custom'
    expect(motorUpgrade(p, analyse(p), motor)).toBeUndefined()
  })

  it('finds floating lenses on an overhead target', () => {
    const p = newProject()
    const table = makeBox('Projection table', { x: 2, y: 3, z: 1 }, { x: 2, y: 1, z: .1 }, 'set')
    table.projection = { ...DEFAULT_PROJECTION, surface: 'top', distanceM: 3 }
    p.objects.push(table)
    const [projector] = floatingProjectors(p, table)
    expect(projector.pos.z).toBeGreaterThan(4)
    expect(analyse(p).warnings.some((w) => w.text.includes('floating projector'))).toBe(true)
    const material = makeBox('Supported projector', projector.pos, { x: .48, y: .4, z: .22 }, 'load')
    material.projectorSource = { id: table.id, index: 0 }
    p.objects.push(material)
    expect(floatingProjectors(p, table, { [material.id]: 'support' })).toHaveLength(0)
  })

  it('keeps measurements separate until applied and estimates resistive feed drop', () => {
    const p = newProject()
    const object = makeBox('Deck', { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })
    const record = { id: 's', objectId: object.id, pos: { x: 1, y: 0, z: .5 }, note: '', at: '' }
    p.objects.push(object)
    p.fieldWork = { surveys: [record] }
    expect(object.pos.x).toBe(0)
    expect(applySurvey(p, record)).toBe(true)
    expect(object.pos.x).toBe(1)
    expect(voltageDrop({ connector: 'test', areaMm2: 2.5, lengthM: 30, phaseMode: 'single' }, 16)).toBeCloseTo(9.1008)
  })
})
