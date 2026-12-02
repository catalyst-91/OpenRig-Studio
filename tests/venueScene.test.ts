import { describe, expect, it } from 'vitest'
import { newProject } from '../src/renderer/src/lib/store'
import { buildLectern, buildSeating, DEFAULT_STAGE_HEIGHT } from '../src/renderer/src/panels/venueScene'
import type { Underlay } from '../src/renderer/src/lib/types'
import type { VenueDrawingMark } from '../src/renderer/src/engine/venueDrawing'

const mark = (id: string, kind: VenueDrawingMark['kind'], x: number, y: number, extra: Partial<VenueDrawingMark> = {}) =>
  ({ id, kind, x, y, label: '', source: 'symbol', ...extra }) as VenueDrawingMark
const sheet = (marks: VenueDrawingMark[], stage = true): Underlay => ({
  id: 'u1', name: 'plan', offset: { x: 0, y: 0 }, rotation: 0,
  venueDrawing: { marks, scaleConfirmed: true, stage: stage ? { outline: [{ x: -6, y: 10 }, { x: 6, y: 10 }, { x: 6, y: 16 }, { x: -6, y: 16 }], source: 'detected' } : undefined }
}) as unknown as Underlay

describe('seating from a venue sheet', () => {
  it('builds chairs facing the stage in theatre rows and facing their table at a banquet', () => {
    const p = newProject()
    const u = sheet([mark('c1', 'chair', 0, 0), mark('t1', 'table', 10, -10, { width: 1.8 }), mark('c2', 'chair', 10, -11.2)])
    const r = buildSeating(p, u, u.venueDrawing!.marks)
    expect(r).toMatchObject({ chairs: 2, tables: 1, added: 3 })
    const c1 = p.objects.find((o) => o.kind === 'box' && o.venueMarker?.markId === 'c1')!
    const c2 = p.objects.find((o) => o.kind === 'box' && o.venueMarker?.markId === 'c2')!
    // front is −Y: rot.z = facing + 90. c1 faces +Y (the stage) → 180; c2 faces +Y (its table) → 180
    expect(Math.round(c1.rot.z)).toBe(180)
    expect(Math.round(c2.rot.z)).toBe(180)
    expect(buildSeating(p, u, u.venueDrawing!.marks).added).toBe(0)
  })
  it('sets chairs around round tables drawn without them, and small rounds become cocktail tables', () => {
    const p = newProject()
    const u = sheet([mark('t1', 'table', 0, 0, { width: 1.8 }), mark('k1', 'table', 5, 0, { width: 0.7 })])
    const r = buildSeating(p, u, u.venueDrawing!.marks, { fillTables: true })
    expect(r.chairs).toBe(10)
    expect(p.objects.some((o) => o.kind === 'box' && o.venueModel?.kind === 'cocktail-table')).toBe(true)
  })
  it('puts a lectern and presenter on a 600 mm stage facing the audience', () => {
    const p = newProject()
    const u = sheet([mark('c1', 'chair', 0, 0)])
    expect(buildLectern(p, u, DEFAULT_STAGE_HEIGHT).onStage).toBe(true)
    const lec = p.objects.find((o) => o.kind === 'box' && o.venueModel?.kind === 'lectern')!
    const man = p.objects.find((o) => o.kind === 'box' && o.venueModel?.kind === 'presenter')!
    expect(lec.kind === 'box' && lec.pos.z - lec.size.z / 2).toBeCloseTo(0.6)
    expect(man.pos.y).toBeGreaterThan(lec.pos.y) // behind it, upstage
    expect(Math.round(lec.rot.z)).toBe(0) // facing −Y, towards the seats
  })
})
