import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { alignedUnderlay } from '../src/renderer/src/engine/issueTools'
import { applyReference, diffLines, dxfLink, linkExisting, planUpdate, referenceClashes, wholeShift, type UpdateOptions } from '../src/renderer/src/engine/references'
import { plotSvg } from '../src/renderer/src/export/plot'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { Underlay } from '../src/renderer/src/lib/types'
import { dxfUnderlay, parseDxf } from '../src/renderer/src/library/underlay'

type Line = [string, number, number, number, number]
const ROOM: Line[] = [['WALLS', 0, 0, 20000, 0], ['WALLS', 20000, 0, 20000, 12000], ['WALLS', 20000, 12000, 0, 12000], ['WALLS', 0, 12000, 0, 0], ['COLUMNS', 5000, 6000, 5400, 6000], ['COLUMNS', 5400, 6000, 5400, 6400], ['NOTES', 100, 100, 900, 150]]
const POINTS: [string, number, number][] = [['RP 1', 4000, 4000], ['RP 2', 8000, 4000], ['RP 3', 12000, 4000]]
const dxf = (lines: Line[], points = POINTS, unit = 4) => parseDxf(['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', unit, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
  ...lines.flatMap(([l, a, b, c, d]) => ['0', 'LINE', '8', l, '10', a, '20', b, '11', c, '21', d]),
  ...points.flatMap(([t, x, y]) => ['0', 'TEXT', '8', 'RIG POINTS', '10', x, '20', y, '40', 200, '1', t]), '0', 'ENDSEC', '0', 'EOF'].join('\n'))
const read = (info: ReturnType<typeof dxf>, layers: string[], scale: number, origin: { x: number; y: number }) => dxfUnderlay(info, 'room.dxf', layers, scale, origin)
const PICKED = ['WALLS', 'COLUMNS', 'RIG POINTS']

function show() {
  const p = newProject(), info = dxf(ROOM), origin = { x: 10000, y: 0 }, u: Underlay = read(info, PICKED, info.unitScale, origin)
  u.link = { path: '/venue/room.dxf', name: 'room.dxf', hash: 'a', readAt: '', dxf: dxfLink(info, u.rigPoints!, PICKED, origin, info.unitScale, false) }
  u.offset = { x: 1.5, y: -2 }; u.rotation = 30
  for (const q of u.rigPoints!) Object.assign(q, { selected: true, heightM: 9, maxKg: 1000 })
  const hoist = makeHoist('h500', { x: 0, y: 0, z: 5 }); hoist.housePointId = u.rigPoints!.find((q) => q.label === 'RP 2')!.id; hoist.suspension = 'direct'
  p.underlays.push(u); p.objects.push(makeTruss('global-f34', { x: -3, y: 2, z: 5 }, 6), hoist, makeBox('Riser', { x: 0, y: 2, z: .5 }, { x: 2, y: 2, z: 1 }, 'set'))
  const update = (lines: Line[], points = POINTS, o: UpdateOptions = {}, unit = 4) => planUpdate(p, p.underlays[0], dxf(lines, points, unit), read, o)
  return { p, u, hoist, update }
}

describe('linked references', () => {
  it('reads the same file as no change, even after alignment', () => {
    const { p, u, update } = show()
    expect([update(ROOM).added, update(ROOM).removed, update(ROOM).changes, update(ROOM).shift]).toEqual([[], [], [], undefined])
    p.underlays[0] = alignedUnderlay(u, { scale: 1.02, rotation: 12, offset: { x: 3, y: 3 }, errors: [], rms: 0 } as never)
    const again = update(ROOM)
    expect([again.added.length, again.removed.length, again.changes]).toEqual([0, 0, []])
  })
  it('never moves or edits the rig', () => {
    const { p, u, hoist, update } = show(), before = JSON.stringify(p.objects), place = [u.offset, u.rotation, u.z]
    const wider: Line[] = [...ROOM.filter((l) => l[0] !== 'WALLS'), ['WALLS', -9000, -5000, 25000, -5000], ['DOORS', 1, 1, 900, 1]]
    const plan = update(wider, [['RP 1', 4000, 4000], ['RP 2', 8000, 4600], ['RP 9', 1000, 1000]])
    applyReference(p, { ...plan.next, offset: { x: 99, y: 99 }, rotation: 5 })
    expect(JSON.stringify(p.objects)).toBe(before)
    expect([p.underlays[0].offset, p.underlays[0].rotation, p.underlays[0].z]).toEqual(place)
    // unchanged linework is exactly where it was, whatever else grew
    expect(p.underlays[0].segments!.COLUMNS).toEqual(u.segments!.COLUMNS)
    expect(p.underlays[0].segments!.NOTES).toBeUndefined()
    expect(p.underlays[0].layersOn).toContain('DOORS')
    const points = p.underlays[0].rigPoints!, two = points.find((q) => q.id === hoist.housePointId)!
    expect([two.label, two.selected, two.maxKg]).toEqual(['RP 2', false, 1000]); expect(two.y).toBeCloseTo(4.6)
    expect(points.find((q) => q.label === 'RP 1')!.selected).toBe(true)
    expect(points.find((q) => q.label === 'RP 3')!.selected).toBe(false)
    expect(plan.changes.map((c) => [c.label, c.status, c.motors.length])).toEqual([['RP 2', 'moved', 1], ['RP 3', 'missing', 0], ['RP 9', 'new', 0]])
    expect(analyse(p).warnings.some((w) => w.id === hoist.id && w.level === 'error' && /no confirmed maximum load/.test(w.text))).toBe(true)
  })
  it('keeps the origin when the whole file is shifted or changes units', () => {
    const { u, update } = show(), by = (n: number, k = 1) => ROOM.map(([l, a, b, c, d]): Line => [l, (a + n) * k, (b - n) * k, (c + n) * k, (d - n) * k])
    const points = POINTS.map(([t, x, y]): [string, number, number] => [t, x + 2500, y - 2500])
    const kept = update(by(2500), points)
    expect(kept.shift!.x).toBeCloseTo(2.5); expect([kept.added.length, kept.removed.length, kept.changes.length]).toEqual([0, 0, 0])
    const let_ = update(by(2500), points, { keepInPlace: false })
    expect(let_.added.length).toBe(24); expect(let_.changes.every((c) => c.status === 'moved')).toBe(true)
    const metres = update(by(0, .001), POINTS.map(([t, x, y]) => [t, x / 1000, y / 1000]), {}, 6)
    expect([metres.unitsChanged, metres.added.length, metres.changes.length]).toEqual([true, 0, 0])
    expect(metres.next.segments!.WALLS[2]).toBeCloseTo(u.segments!.WALLS[2])
  })
  it('follows a renamed layer and lets someone map it', () => {
    const { p, update } = show(), renamed = ROOM.map(([l, ...r]): Line => [l === 'COLUMNS' ? 'A-COLS' : l, ...r])
    const plan = update(renamed)
    expect([plan.fresh, plan.lost, plan.map['A-COLS'], plan.map.NOTES, plan.added.length]).toEqual([['A-COLS'], ['COLUMNS'], 'COLUMNS', '', 0])
    expect(update(renamed, POINTS, { layers: { 'A-COLS': '' } }).removed.length).toBe(8)
    applyReference(p, plan.next)
    expect(update(renamed).fresh).toEqual([])
  })
  it('marks changes on drawings until hidden', () => {
    const { p, update } = show(), plan = update([...ROOM.slice(1), ['WALLS', 0, 500, 20000, 500]]), svg = () => plotSvg(p, analyse(p), { kind: 'rigging', width: 800, height: 500, underlays: true })
    applyReference(p, { ...plan.next, revision: { date: '', show: true, added: plan.added, removed: plan.removed } })
    expect(svg()).toContain('data-revision="added"'); expect(svg()).toContain('data-revision="removed"')
    p.underlays[0].revision!.show = false
    expect(svg()).not.toContain('data-revision')
  })
  it('links an older import by its linework and refuses another drawing', () => {
    const { u } = show(), old = { ...u, link: undefined }
    const link = linkExisting(old, dxf(ROOM), read)
    expect(link.origin.x).toBeCloseTo(10000); expect(link.points.map((q) => q.id).sort()).toEqual(u.rigPoints!.map((q) => q.id).sort())
    expect(() => linkExisting(old, dxf([['WALLS', 1, 2, 300, 400], ['WALLS', 5, 5, 70, 900]]), read)).toThrow('does not match')
  })
  it('matches reversed and repeated lines once each', () => {
    const d = diffLines([0, 0, 1, 0, 0, 0, 1, 0], [1, 0, 0, 0, 2, 2, 3, 3])
    expect([d.same, d.added, d.removed]).toEqual([1, [2, 2, 3, 3], [0, 0, 1, 0]])
    expect(wholeShift([0, 0, 1, 0, 1, 0, 1, 2, 1, 2, 0, 0], [9, 9, 4, 1, 3, 3, 8, 8, 1, 1, 2, 7])).toBeUndefined()
  })
  it('finds clashes by layer, height and change', () => {
    const p = newProject(), t = makeTruss('global-f34', { x: 0, y: 0, z: 6 }, 6), u = dxfUnderlay(dxf([]), 'x', [], 1, false)
    u.segments = { COLUMNS: [3, -.5, 3, .5], WALLS: [0, 5, 6, 5] }
    p.objects.push(t); p.underlays.push(u)
    expect(referenceClashes(p)).toEqual([])
    u.clash = { layers: ['COLUMNS', 'WALLS'], clearance: .3 }
    expect(referenceClashes(p).map((c) => [c.objectId, c.layer, c.gap, c.heightKnown, c.changed])).toEqual([[t.id, 'COLUMNS', 0, false, false]])
    u.revision = { date: '', show: true, added: [3, -.5, 3, .5], removed: [] }
    expect(referenceClashes(p)[0].changed).toBe(true)
    u.clash = { ...u.clash, from: 0, to: 4 }; expect(referenceClashes(p)).toEqual([])
    u.clash = { layers: ['WALLS'], clearance: 5 }; expect(referenceClashes(p)[0].gap).toBeGreaterThan(4.5)
    p.objects.push(makeBox('Riser', { x: 3, y: 5, z: .5 }, { x: 8, y: 2, z: 1 }, 'set')); u.clash.clearance = .1
    expect(referenceClashes(p).map((c) => [c.name, c.gap])).toEqual([['Riser', 0]])
  })
})
