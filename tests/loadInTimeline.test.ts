import { describe, expect, it } from 'vitest'
import { buildStateAt, schedule, timedSequence, trussGroups, type CrewCall } from '../src/renderer/src/engine/loadInTimeline'
import type { LoadInTask } from '../src/renderer/src/engine/loadIn'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

let n = 0
const id = () => 'id' + ++n

function rig() {
  const p = newProject()
  const a = makeTruss('global-f34', { x: -3, y: 0, z: 7 }, 3), b = makeTruss('global-f34', { x: 0, y: 0, z: 7 }, 3)
  const lone = makeTruss('global-f34', { x: -3, y: 6, z: 7 }, 3)
  const ft = Object.keys(p.fixtureTypes)[0]
  const f1 = makeFixture(p, ft, { x: -2, y: 0, z: 6.8 }), f2 = makeFixture(p, ft, { x: 1, y: 0, z: 6.8 })
  const h1 = { ...makeHoist('h500', { x: -2.5, y: 0, z: 7.2 }), supportTrussId: a.id }, h2 = { ...makeHoist('h500', { x: 2.5, y: 0, z: 7.2 }), supportTrussId: b.id }
  p.objects.push(a, b, lone, f1, f2, h1, h2)
  return { p, a, b, lone, f1, f2 }
}

describe('load-in timeline', () => {
  it('groups truss that joins end to end and builds assemble, hang, lift tasks', () => {
    const { p, a, b, lone } = rig()
    const groups = trussGroups(p)
    expect(groups.length).toBe(2)
    expect(groups.find((g) => g.includes(a))).toContain(b)
    expect(groups.find((g) => g.includes(lone))!.length).toBe(1)
    const tasks = timedSequence(p, id)
    const lift = tasks.find((t) => t.lift && t.objectIds!.includes(a.id))!
    const hang = tasks.find((t) => t.department === 'Lighting' && t.title.startsWith('Hang'))!
    expect(lift.after).toContain(hang.id)
    expect(tasks.every((t) => t.minutes! > 0 && t.crew! > 0)).toBe(true)
  })

  it('waits for crew capacity and flags work past the call', () => {
    const tasks: LoadInTask[] = [
      { id: 'a', title: 'A', department: 'Rigging', after: [], minutes: 60, crew: 4 },
      { id: 'b', title: 'B', department: 'Rigging', after: [], minutes: 60, crew: 4 },
      { id: 'c', title: 'C', department: 'Lighting', after: ['a'], minutes: 30, crew: 2 }
    ]
    const calls: CrewCall[] = [{ id: 'r', department: 'Rigging', start: 480, end: 600, people: 6 }, { id: 'l', department: 'Lighting', start: 600, end: 720, people: 2 }]
    const s = schedule(tasks, calls, 480)
    expect(s.a.start).toBe(480)
    expect(s.b.start).toBe(540) // only 6 riggers: B waits for A
    expect(s.c.start).toBe(600) // lighting call starts at 10:00
    expect(Object.values(s).every((x) => !x.issues.length)).toBe(true)
    const short = schedule(tasks, [{ ...calls[0], people: 3 }, calls[1]], 480)
    expect(short.a.issues.join()).toMatch(/largest Rigging call has 3/)
  })

  it('hides objects until their task starts and keeps truss on the floor until the lift', () => {
    const { p, a, f1 } = rig()
    const tasks = timedSequence(p, id)
    const s = schedule(tasks, [], 480)
    const lift = tasks.find((t) => t.lift && t.objectIds!.includes(a.id))!
    const assemble = tasks.find((t) => t.title.startsWith('Assemble') && t.objectIds!.includes(a.id))!
    expect(buildStateAt(p, tasks, s, 480).hidden.has(a.id)).toBe(true)
    const during = buildStateAt(p, tasks, s, s[assemble.id].end)
    expect(during.hidden.has(a.id)).toBe(false)
    expect(during.lowered.get(a.id)).toBeGreaterThan(5)
    expect(during.lowered.get(f1.id) ?? 0).toBeGreaterThanOrEqual(0)
    const after = buildStateAt(p, tasks, s, s[lift.id].end)
    expect(after.lowered.has(a.id)).toBe(false)
  })
})
