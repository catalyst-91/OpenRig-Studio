import { describe, expect, it } from 'vitest'
import { boxOfficeCsv, rowLetter, seatKills } from '../src/renderer/src/engine/seatKills'
import { FURNITURE } from '../src/renderer/src/library/furniture'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { BoxObj, Project } from '../src/renderer/src/lib/types'

const chair = FURNITURE.find((f) => f.name === 'Chair')!
/** 10 rows × 12 seats facing the stage, rows from y = −2 back at 0.9 m, seats 0.55 m apart; raked 0.15 m a row */
function venue(rake = 0.15): Project {
  const p = newProject()
  p.objects.push(makeBox('Stage', { x: 0, y: 4, z: 0.6 }, { x: 10, y: 6, z: 1.2 }, 'deck'))
  for (let r = 0; r < 10; r++) for (let i = 0; i < 12; i++) {
    const o = makeBox(`Stalls chair ${r * 12 + i + 1}`, { x: -3.025 + i * 0.55, y: -2 - r * 0.9, z: r * rake + chair.size.z / 2 }, chair.size, 'set', '#394b62', 'Seating')
    o.seatingSection = 'Stalls'; o.furnitureParts = chair.parts
    p.objects.push(o)
  }
  return p
}
const seatAt = (p: Project, row: number, i: number) => p.objects.filter((o) => (o as BoxObj).seatingSection)[row * 12 + i].id

describe('seat kills', () => {
  it('numbers rows from the front and seats from house left', () => {
    const p = venue()
    const r = seatKills(p)
    const v = r.seats.find((s) => s.id === seatAt(p, 0, 0))!
    expect([v.row, v.seat]).toEqual(['A', 1])
    expect(r.seats.find((s) => s.id === seatAt(p, 9, 11))).toMatchObject({ row: 'K', seat: 12 })
    expect(rowLetter(24)).toBe('AA')
    expect(r.sections[0]).toMatchObject({ section: 'Stalls', total: 120 })
  })

  it('kills seats behind a column, under FOH, at a camera and near a flame', () => {
    const p = venue()
    p.objects.push(makeBox('Column', { x: -2.5, y: -4.5, z: 3 }, { x: 0.6, y: 0.6, z: 6 }, 'set'))
    p.objects.push(makeBox('FOH riser', { x: 1.5, y: -9, z: 1.5 }, { x: 2, y: 1.6, z: 0.4 }, 'set'))
    const flame = makeBox('Flame SL', { x: 3, y: 1.6, z: 1.4 }, { x: 0.4, y: 0.4, z: 0.4 }, 'set')
    flame.sfx = { kind: 'flame', on: true, height: 4 } as never
    p.objects.push(flame)
    p.cameras = [{ id: 'c1', name: 'Cam 3', pos: { x: -0.5, y: -6.5, z: 1.9 }, target: { x: 0, y: 4, z: 2 }, sensor: 's35', focalMm: 50, fps: 50, shutterDeg: 180 }]
    const r = seatKills(p, { killOn: 'partial' })
    const why = (row: number, i: number) => r.seats.find((s) => s.id === seatAt(p, row, i))!
    expect(r.seats.some((s) => s.status === 'kill' && s.reasons.some((t) => t.includes('Column')))).toBe(true)
    expect(why(7, 8).status).toBe('kill')
    expect(why(7, 8).reasons.join()).toMatch(/FOH riser/)
    expect(r.seats.some((s) => s.reasons.some((t) => t.includes('camera position: Cam 3')))).toBe(true)
    expect(r.seats.some((s) => s.reasons.some((t) => t.includes('Flame SL')))).toBe(true)
    expect(why(9, 0).status).toBe('open')
    const csv = boxOfficeCsv(r)
    expect(csv.split('\n')[0]).toBe('Section,Row,Seat,Status,Reason,Object')
    expect(csv.split('\n').length).toBe(122)
  })

  it('checks wheelchair spaces over standing heads and gives a companion seat', () => {
    const flat = venue(0)
    const back = seatAt(flat, 6, 0)
    const r = seatKills(flat, { wheelchair: [back], standingFront: true })
    const w = r.wheelchair[0]
    expect(r.seats.find((s) => s.id === back)!.status).toBe('wheelchair')
    expect(w.companions).toEqual(['G2'])
    expect(w.overStanding!).toBeLessThan(0.7)
    expect(w.ok).toBe(false)
    // the front row sees over nobody
    const front = seatAt(flat, 0, 5)
    const r2 = seatKills(flat, { wheelchair: [front] })
    expect(r2.wheelchair[0].overStanding).toBe(1)
    expect(r2.wheelchair[0].removed.length).toBe(1)
    expect(r2.seats.filter((s) => s.status === 'companion').length).toBe(1)
  })
})
