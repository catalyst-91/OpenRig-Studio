import { describe, expect, it } from 'vitest'
import { arrangeFixtures, connectedIds, moveRig, resizeRigSpan, rigConnections, spanAngles, spanRotation } from '../src/renderer/src/engine/rigLayout'
import { defaultChord } from '../src/renderer/src/engine/trussChords'
import { makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'
import { TRUSS_TYPES } from '../src/renderer/src/library/builtin'

const zero = { x: 0, y: 0, z: 0 }
function run() {
  const p = newProject()
  const a = makeTruss(TRUSS_TYPES[0].id, zero, 4, 'Main span')
  const b = makeTruss(a.typeId, { x: 4, y: 0, z: 0 }, 2, 'Extension')
  const f = makeFixture(p, Object.keys(p.fixtureTypes)[0], { x: 2, y: 0, z: 0 })
  f.trussMount = { trussId: a.id, chord: defaultChord(a)!.id, station: 2 }
  p.objects.push(a, b, f)
  return { p, a, b, f }
}

describe('connected rig layout', () => {
  it('tilts a joined span and its fixture around the chosen start', () => {
    const { p, a, b, f } = run()
    const angle = spanRotation(a, 40, 30)
    const next = moveRig(p, a, connectedIds(rigConnections(p, {}), a.id), zero, angle)
    const span = next.objects.find((o) => o.id === a.id) as typeof a
    expect(spanAngles(span).pitch).toBeCloseTo(30)
    expect(spanAngles(span).heading).toBeCloseTo(40)
    expect(next.objects.find((o) => o.id === b.id)?.pos.z).toBeCloseTo(2)
    expect(next.objects.find((o) => o.id === f.id)?.trussMount?.station).toBe(2)
    expect(p.objects.find((o) => o.id === b.id)?.pos.z).toBe(0)
  })

  it('grows the span, carrying the extension and proportionally re-spacing mounts', () => {
    const { p, a, b, f } = run()
    const next = resizeRigSpan(p, a, rigConnections(p, {}), 6)
    expect(next.objects.find((o) => o.id === b.id)?.pos.x).toBeCloseTo(6)
    expect(next.objects.find((o) => o.id === f.id)?.trussMount?.station).toBe(3)
    b.locked = true
    expect(() => resizeRigSpan(p, a, rigConnections(p, {}), 6)).toThrow('fixed support')
  })

  it('spaces and fans fixtures in chord order', () => {
    const { p, a, f } = run()
    const g = makeFixture(p, f.typeId, { x: 3, y: 0, z: 0 })
    p.objects.push(g)
    const draft = arrangeFixtures(p, a, [g.id, f.id], { chord: f.trussMount!.chord, inset: .5, fan: 60 })
    const first = draft.objects.find((o) => o.id === f.id)!
    const last = draft.objects.find((o) => o.id === g.id)!
    expect(first.trussMount?.station).toBe(.5)
    expect(last.trussMount?.station).toBe(3.5)
    expect(first.rot.z).toBeCloseTo(-30)
    expect(last.rot.z).toBeCloseTo(30)
  })
})
