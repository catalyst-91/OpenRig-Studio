import { describe, expect, it } from 'vitest'
import { newProject, makeBox, uid } from '../src/renderer/src/lib/store'
import { chairCapacity, followTable, layoutChairs, setTableChairs, tableChairs } from '../src/renderer/src/engine/tableSeating'
import type { BoxObj } from '../src/renderer/src/lib/types'

const round = (x = 0, y = 0): BoxObj => { const t = makeBox('Table 1', { x, y, z: 0.38 }, { x: 1.8, y: 1.8, z: 0.76 }, 'set'); t.venueModel = { kind: 'round-table' }; return t }
const trestle = (): BoxObj => { const t = makeBox('Trestle', { x: 0, y: 0, z: 0.37 }, { x: 1.8, y: 0.75, z: 0.74 }, 'set'); t.venueModel = { kind: 'trestle-table' }; return t }
const stage = { x: 0, y: 20 }

describe('chairs round a table', () => {
  it('puts the first three on the far side from the stage, facing it across the table', () => {
    const s = layoutChairs(round(), 3, stage)
    expect(s).toHaveLength(3)
    for (const c of s) expect(c.y).toBeLessThan(-0.9)
    // the middle chair faces +Y (the table and the stage beyond): θ = 90 → rot 180
    expect(Math.round(((s[1].rotZ % 360) + 360) % 360)).toBe(180)
  })
  it('works round both sides and leaves the seat with its back to the stage for last', () => {
    const t = round(), max = chairCapacity(t)
    const nearStage = (n: number) => Math.max(...layoutChairs(t, n, stage).map((c) => c.y))
    expect(nearStage(6)).toBeLessThan(nearStage(max))
    expect(nearStage(max - 1)).toBeLessThan(1.2) // the stage-side spot is still free
    const full = layoutChairs(t, max, stage)
    for (const c of full) expect(Math.hypot(c.x, c.y)).toBeCloseTo(1.22, 1)
  })
  it('fills a trestle on the far side, then the ends, then the stage side', () => {
    const t = trestle(), max = chairCapacity(t)
    expect(max).toBe(8)
    expect(layoutChairs(t, 3, stage).every((c) => c.y < 0)).toBe(true)
    const five = layoutChairs(t, 5, stage)
    expect(five.slice(3).every((c) => Math.abs(c.y) < 0.01 && Math.abs(c.x) > 0.9)).toBe(true)
    expect(layoutChairs(t, 8, stage).slice(5).every((c) => c.y > 0)).toBe(true)
    expect(layoutChairs(t, 20, stage)).toHaveLength(8)
  })
  it('adds and removes chairs and carries grouped chairs when the table moves', () => {
    const p = newProject(), t = round()
    p.objects.push(makeBox('Stage', { x: 0, y: 20, z: 0.3 }, { x: 12, y: 6, z: 0.6 }, 'deck', '#333', 'Stage'), t)
    expect(setTableChairs(p, t, 8, uid)).toBe(8)
    expect(setTableChairs(p, t, 5, uid)).toBe(5)
    expect(tableChairs(p, t.id)).toHaveLength(5)
    expect(t.seating?.grouped).toBe(true)
    const before = { pos: { ...t.pos }, rot: { ...t.rot } }
    const c0 = { ...tableChairs(p, t.id)[0].pos }
    t.pos = { x: 3, y: 0, z: t.pos.z }; t.rot = { x: 0, y: 0, z: 90 }
    followTable(p, t, before)
    const c1 = tableChairs(p, t.id)[0].pos
    // turned 90° about the table and moved 3 m along X
    expect(c1.x).toBeCloseTo(3 - c0.y, 3)
    expect(c1.y).toBeCloseTo(c0.x, 3)
  })
})
