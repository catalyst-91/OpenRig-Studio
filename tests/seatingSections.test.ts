import { describe, expect, it } from 'vitest'
import { layoutSection, newSection, reflowSeating, segDist } from '../src/renderer/src/engine/seatingSections'
import { makeBox, newProject, useStore } from '../src/renderer/src/lib/store'
import type { BoxObj, Project } from '../src/renderer/src/lib/types'

const room = [{ x: -15, y: -20 }, { x: 15, y: -20 }, { x: 15, y: 4 }, { x: -15, y: 4 }]
function hall(): Project {
  const p = newProject()
  p.objects.push(makeBox('Dance floor', { x: 0, y: -6, z: 0.02 }, { x: 8, y: 8, z: 0.04 }, 'deck'))
  return p
}
const tables = (p: Project, id: string) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.seatingGroup === id && !o.furnitureParts)
const chairs = (p: Project, id: string) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.seatingGroup === id && !!o.furnitureParts)

describe('seating sections', () => {
  it('fills the boundary with tables and chairs, clear of the dance floor', () => {
    const p = hall()
    const s = newSection(room, 'Gala', 'sec1')
    p.seatingSections = [s]
    reflowSeating(p)
    const t = tables(p, 'sec1')
    expect(t.length).toBeGreaterThan(30)
    expect(chairs(p, 'sec1').length).toBe(t.length * 10)
    expect(s.count!.chairs).toBe(t.length * 10)
    // every table at least its chairs plus the clearance from the dance floor's edge
    const reach = 1.83 / 2 + 0.55 + 0.9
    for (const o of t) expect(Math.max(Math.abs(o.pos.x) - 4, Math.abs(o.pos.y + 6) - 4, 0) > 0 ? Math.hypot(Math.max(Math.abs(o.pos.x) - 4, 0), Math.max(Math.abs(o.pos.y + 6) - 4, 0)) : 0).toBeGreaterThanOrEqual(reach - 1e-6)
    // chairs sit at the table
    const c = chairs(p, 'sec1')[0]
    expect(t.some((o) => o.id === c.seatsAt)).toBe(true)
  })

  it('keeps aisles clear and re-flows when an aisle is added', () => {
    const p = hall()
    const s = newSection(room, 'Gala', 'sec1')
    p.seatingSections = [s]
    reflowSeating(p)
    const before = tables(p, 'sec1').length
    s.aisles.push({ id: 'a1', a: { x: -15, y: -14 }, b: { x: 15, y: -14 }, width: 2 })
    reflowSeating(p)
    const after = tables(p, 'sec1')
    expect(after.length).toBeLessThan(before)
    for (const o of after) expect(segDist(o.pos, { x: -15, y: -14 }, { x: 15, y: -14 })).toBeGreaterThanOrEqual(1.83 / 2 + 0.55 + 1 - 1e-6)
  })

  it('turns the grid and faces theatre rows towards the stage', () => {
    const p = hall()
    const s = { ...newSection(room, 'Rows', 'sec2', 'theatre'), angle: 0 }
    const lay = layoutSection(p, s)
    expect(lay.chairs).toBeGreaterThan(400)
    expect(lay.places.every((q) => q.yaw === 180)).toBe(true)
    const turned = layoutSection(p, { ...s, angle: 45 })
    expect(turned.places[0].yaw).toBe(225)
  })

  it('re-flows inside the same undo step when the dance floor moves', () => {
    const p = hall()
    p.seatingSections = [newSection(room, 'Gala', 'sec1')]
    useStore.getState().loadProject(p)
    useStore.getState().commit(() => {})
    const st = useStore.getState()
    const n0 = tables(st.project, 'sec1').length
    expect(n0).toBeGreaterThan(0)
    const floor = st.project.objects.find((o) => o.name === 'Dance floor')!
    st.updateObj(floor.id, { size: { x: 14, y: 12, z: 0.04 } } as never)
    const n1 = tables(useStore.getState().project, 'sec1').length
    expect(n1).toBeLessThan(n0)
    useStore.getState().undo()
    expect(tables(useStore.getState().project, 'sec1').length).toBe(n0)
  })
})
