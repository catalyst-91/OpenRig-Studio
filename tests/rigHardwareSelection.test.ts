import { describe, expect, it } from 'vitest'
import { applyJoint, findJoints, triangularCornerLines, trussAxis } from '../src/renderer/src/engine/joints'
import { analyse } from '../src/renderer/src/engine/analysis'
import { positionCoupler, rigConnections } from '../src/renderer/src/engine/rigLayout'
import { checkShackles, couplerCrossing, findCouplerCrossings, inspectCoupler, occupiedCouplerStation, type TrussCoupler } from '../src/renderer/src/engine/rigHardwareSelection'
import { chordPosition, defaultChord, syncChordMounts, triangleRoll } from '../src/renderer/src/engine/trussChords'
import { TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { makeFixture, makeTruss, newProject, useStore } from '../src/renderer/src/lib/store'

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
  it('finds a swivel fit near an oblique crossing and ignores disjoint runs', () => {
    const project = newProject()
    const type = TRUSS_TYPES.find((t) => Math.abs(t.chordD - .05) < .001 && !t.layoutOnly)!
    const a = makeTruss(type.id, { x: 0, y: 0, z: 5 }, 3)
    const b = makeTruss(type.id, { x: .6, y: -.8, z: 5.4 }, 3)
    b.rot.z = 55
    project.objects.push(a, b)
    const crossing = couplerCrossing(a, b)!
    expect(crossing.kind).toBe('swivel')
    const joint: TrussCoupler = { ...crossing, id: 'crossing', centresMm: 110 }
    expect(inspectCoupler(positionCoupler(project, joint, {}), joint).issues).toEqual([])
    expect(couplerCrossing(a, { ...b, pos: { ...b.pos, y: 8 } })).toBeUndefined()
  })

  it('reverses the apex of a sloping triangle without changing its span axis', () => {
    const type = TRUSS_TYPES.find((t) => t.shape === 'tri')!
    const truss = makeTruss(type.id, { x: 0, y: 0, z: 5 }, 3)
    truss.rot = { x: 0, y: 20, z: 38 }
    const mount = { trussId: truss.id, station: 1, chord: 'top' }
    const up = { ...truss, rot: triangleRoll(truss, true)! }
    const down = { ...truss, rot: triangleRoll(truss, false)! }
    const axis = trussAxis(truss)
    expect(trussAxis(down).x).toBeCloseTo(axis.x)
    expect(trussAxis(down).y).toBeCloseTo(axis.y)
    expect(trussAxis(down).z).toBeCloseTo(axis.z)
    expect(chordPosition(up, mount)!.z).toBeGreaterThan(chordPosition(down, mount)!.z)
  })

  it('offers a triangular corner for perpendicular triangular runs and connects the layout', () => {
    const project = newProject()
    const tri = TRUSS_TYPES.find((type) => type.shape === 'tri')!
    const first = makeTruss(tri.id, { x: 0, y: 0, z: 5 }, 2)
    const second = makeTruss(tri.id, { x: 2.1, y: .1, z: 5 }, 2)
    second.rot.z = 90
    project.objects.push(first, second)
    const candidate = findJoints(project, second.id)[0]
    expect(candidate.triangular).toBe(true)
    expect(findJoints({ ...project, objects: [first, { ...second, rot: { ...second.rot, z: 75 } }] }, second.id)[0].triangular).toBe(false)
    const corner = applyJoint(project, candidate, [], () => 'triangle', true)!
    expect(triangularCornerLines(corner)).toHaveLength(5)
    expect(first.length).toBe(2)
    expect(second.length).toBe(2)
    expect(rigConnections(project, {}).get(corner.id)).toEqual(new Set([first.id, second.id]))
    expect(analyse(project).warnings.some((warning) => warning.id === corner.id && warning.text.includes('layout-only corner'))).toBe(true)
  })

  it('offers and applies a triangle corner on the automatic path with normal drafting gaps and angular tolerances', () => {
    const project = newProject()
    const tri = TRUSS_TYPES.find(({ shape }) => shape === 'tri')!
    const first = makeTruss(tri.id, { x: 0, y: 0, z: 5 }, 2)
    const second = makeTruss(tri.id, { x: 2.65, y: .1, z: 5 }, 2)
    second.rot.z = 88
    project.objects.push(first, second)
    const store = useStore.getState()
    store.loadProject(project)
    store.checkJoins(second.id)
    const candidate = useStore.getState().joinPrompt!
    expect(candidate?.triangular).toBe(true)
    store.joinTrusses(candidate, true, true)
    const joined = useStore.getState().project
    const corner = joined.objects.find((object) => object.kind === 'truss' && object.triCorner)!
    expect(corner).toBeDefined()
    expect(rigConnections(joined, {}).get(corner.id)).toEqual(new Set([first.id, second.id]))
    store.checkJoins(second.id)
    expect(useStore.getState().joinPrompt).toBeNull()
  })

  it('detects an upright crossing when only the placed run is selected', () => {
    const project = newProject()
    const upright = makeTruss('global-f34', { x: 0, y: .12, z: 0 }, 5)
    upright.rot.y = -90
    const horizontal = makeTruss('global-f34', { x: -1.5, y: -.12, z: 4 }, 3)
    project.objects.push(horizontal, upright)
    const suggestions = findCouplerCrossings(project, [horizontal.id], () => true)
    expect(suggestions).toHaveLength(1)
    const { first, second, crossing } = suggestions[0]
    expect(first.id).toBe(upright.id)
    expect(second.id).toBe(horizontal.id)
    expect(crossing.kind).toBe('fixed')
    expect(findCouplerCrossings(project, [], () => true)).toHaveLength(1)
    expect(findCouplerCrossings(project, [], (t) => t.id !== upright.id)).toHaveLength(0)
    expect(couplerCrossing(horizontal, { ...upright, pos: { ...upright.pos, y: 2 } })).toBeUndefined()
    project.trussCouplers = [{ id: 'saved', kind: crossing.kind, a: crossing.a, b: crossing.b }]
    const next = findCouplerCrossings(project, [horizontal.id], () => true)[0].crossing
    expect(occupiedCouplerStation(project.trussCouplers, next.a)).toBe(false)
    expect(occupiedCouplerStation(project.trussCouplers, next.b)).toBe(false)
    expect(occupiedCouplerStation(project.trussCouplers, crossing.a)).toBe(true)
    expect(occupiedCouplerStation(project.trussCouplers, { ...crossing.a, station: 0 })).toBe(false)
  })

  it('keeps both chords and both ends of a ladder truss independently available', () => {
    const stations = ['top', 'bottom'].flatMap((chord) =>
      [0.06, 2.94].map((station) => ({ trussId: 'ladder', chord, station })))
    const joints: TrussCoupler[] = []
    for (const [i, station] of stations.entries()) {
      expect(occupiedCouplerStation(joints, station)).toBe(false)
      joints.push({ id: String(i), kind: 'fixed', a: station,
        b: { trussId: i < 2 ? 'other-upper' : 'other-lower', chord: 'top', station: i } })
    }
    for (const station of stations) expect(occupiedCouplerStation(joints, station)).toBe(true)
  })

  it('fits a corner by changing the moving run length and records custom make-up', () => {
    const project = newProject()
    const a = makeTruss('global-f34', { x: 0, y: 0, z: 5 }, 3)
    const b = makeTruss('global-f34', { x: 3.145, y: -1.9, z: 5 }, 2)
    b.rot.z = 90
    project.objects.push(a, b)
    const j = findJoints(project, b.id)[0]
    expect(j.kb).toBe(1)
    const corner = applyJoint(project, j, [], () => 'corner', false, true)
    expect(corner).toBeTruthy()
    expect(b.length).toBeCloseTo(1.755)
    expect(b.customLength).toBe(true)
    expect(b.pos.y).toBe(-1.9)
  })

  it('places a top-mounted fixture above the chord and assigns an O clamp', () => {
    const project = newProject()
    const truss = makeTruss('global-f34', { x: 0, y: 0, z: 5 }, 3)
    const fixture = makeFixture(project, Object.keys(project.fixtureTypes)[0], truss.pos)
    fixture.trussMount = { trussId: truss.id, chord: 'top-near', station: 1, side: 'top' }
    project.objects.push(truss, fixture)
    syncChordMounts(project)
    expect(fixture.pos.z).toBeCloseTo(5.145)
    expect(fixture.clampType).toBe('half-coupler')
  })

})
