import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { captureAssembly, insertAssembly } from '../src/renderer/src/engine/showOperations'
import { compareItems, insertionPoint, matches, newSymbol, outlineFromBody, placeSymbol, placedShapes, readResources, saveSymbol, symbolPoint, writeResources, type SymbolDef } from '../src/renderer/src/engine/symbols'
import { anchorPosition, dimensionValue, inSection } from '../src/renderer/src/engine/viewports'
import { buildWorksheet, editWorksheet, fieldsFor, sheetContext, type Worksheet } from '../src/renderer/src/engine/worksheets'
import { exportDXF } from '../src/renderer/src/export/dxf'
import { plotSvg } from '../src/renderer/src/export/plot'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { Project } from '../src/renderer/src/lib/types'

const def = (over: Partial<SymbolDef> = {}): SymbolDef => ({ ...newSymbol('sym1', 'Dimmer rack'), tags: 'power distro', parts: [{ shape: 'box', pos: { x: 1, y: .5, z: 1 }, size: { x: 2, y: 1, z: 2 } }],
  views: { plan: [{ kind: 'line', points: [[0, 0], [2, 0], [2, 1]] }, { kind: 'text', x: 1, y: .5, h: .2, text: 'DIM <1>' }], front: [{ kind: 'circle', x: .5, y: 1, r: .25 }], side: [{ kind: 'line', points: [[0, 0], [1, 2]] }] },
  points: [{ name: 'Inlet', pos: { x: 2, y: 0, z: .5 } }], records: [{ name: 'Asset no', value: 'TBC' }], ...over })
const place = (p: Project, s = def(), at = { x: 3, y: 4, z: 0 }) => placeSymbol(p, s, makeBox('x', at, { x: 1, y: 1, z: 1 }, 'set'), at)
const close = (a: object | undefined, b: object) => { for (const [k, v] of Object.entries(b)) expect((a as Record<string, number>)[k], k).toBeCloseTo(v as number, 6) }

describe('symbols', () => {
  it('places by the insertion point and keeps 2D and 3D separate', () => {
    const p = newProject(), o = place(p)
    close(insertionPoint(o), { x: 3, y: 4, z: 0 }); close(o.pos, { x: 4, y: 4.5, z: 1 }); close(o.size, { x: 2, y: 1, z: 2 })
    close(symbolPoint(o, 'Inlet'), { x: 5, y: 4, z: .5 })
    const svg = plotSvg(p, analyse(p), { kind: 'rigging', width: 800, height: 600, labels: false })
    expect(svg).toContain('data-symbol="sym1"'); expect(svg).toContain('DIM &lt;1&gt;')
    expect(exportDXF(p, [])).toContain('SYMBOLS')
    expect(outlineFromBody(def(), 'side')).toEqual([{ kind: 'line', closed: true, points: [[0, 0], [1, 0], [1, 2], [0, 2]] }])
  })
  it('draws the right face in elevations as the symbol turns', () => {
    const p = newProject(), o = place(p), first = (plane: 'front' | 'side') => { const d = placedShapes(p, o, plane); return d && [d.shapes[0].kind, d.map([1, 0])[0]] }
    expect([first('front'), first('side')]).toEqual([['circle', 4], ['line', 5]])
    const turnTo = (z: number) => { o.rot.z = z; const s = p.drafting!.symbols![0]; o.pos = { x: 3, y: 4, z: 0 }; o.symbol = undefined; saveSymbol(p, s); o.symbol = undefined; o.pos = { x: 3, y: 4, z: 0 }; p.objects = []; placeSymbol(p, s, o, { x: 3, y: 4, z: 0 }) }
    turnTo(90)
    const f = first('front')!, s = first('side')!
    expect([f[0], s[0]]).toEqual(['line', 'circle']); expect(f[1]).toBeCloseTo(2); expect(s[1]).toBeCloseTo(5)
    close(symbolPoint(o, 'Inlet'), { x: 3, y: 6, z: .5 })
    turnTo(180); expect(first('front')![1]).toBeCloseTo(2)
    turnTo(30); expect([first('front'), first('side')]).toEqual([undefined, undefined])
  })
  it('updates every placed copy without moving its insertion point or own records', () => {
    const p = newProject(), a = place(p), b = place(p, def(), { x: -3, y: 1, z: 0 })
    a.symbol!.records['Asset no'] = 'D-14'
    const next = def({ parts: [{ shape: 'cyl', pos: { x: 0, y: 0, z: .5 }, size: { x: 1, y: 1, z: 1 } }], records: [{ name: 'Asset no', value: 'TBC' }, { name: 'Owner', value: 'Hire' }], weightKg: 80 })
    expect(saveSymbol(p, next)).toBe(2)
    close(insertionPoint(a), { x: 3, y: 4, z: 0 }); close(insertionPoint(b), { x: -3, y: 1, z: 0 }); close(a.size, { x: 1, y: 1, z: 1 })
    expect([a.symbol!.records, a.weightKg, a.furnitureParts![0].shape]).toEqual([{ 'Asset no': 'D-14', Owner: 'Hire' }, 80, 'cyl'])
    b.weightKg = 95 // weighed on site
    saveSymbol(p, { ...next, weightKg: 82 })
    expect([a.weightKg, b.weightKg]).toEqual([82, 95])
  })
  it('flags a hung symbol with no weight', () => {
    const p = newProject(), o = place(p)
    o.role = 'load'
    expect(analyse(p).warnings.some((w) => w.id === o.id && w.level === 'error' && /weight is not entered/.test(w.text))).toBe(true)
  })
  it('dimensions to attachment points and shows records in worksheets', () => {
    const p = newProject(), o = place(p)
    expect(dimensionValue(p, { id: 'm', kind: 'dimension', from: { at: 'point' }, to: { objectId: o.id, at: 'a:Inlet' }, axis: 'horizontal', offset: 0 }, 'plan')).toBe(5000)
    expect(anchorPosition(p, { objectId: o.id, at: 'a:Gone' })).toBeUndefined()
    expect(inSection(o, { id: 's', name: 'A', axis: 'x', at: 2, flip: true })).toBe(true)
    expect(fieldsFor('equipment', p)).toContain('record:Asset no')
    const w: Worksheet = { id: 'w', name: 'w', source: 'equipment', columns: ['name', 'record:Asset no'], editable: ['record:Asset no'] }
    expect(buildWorksheet(sheetContext(p, analyse(p)), w).groups[0].rows[0].cells).toEqual(['Dimmer rack', 'TBC'])
    const next = editWorksheet(p, w, o.id, 'record:Asset no', 'D-2').objects[0]
    expect(next.kind === 'box' && next.symbol!.records).toEqual({ 'Asset no': 'D-2' })
    expect(() => editWorksheet(p, { ...w, editable: ['record:constructor'] }, o.id, 'record:constructor', 'x')).toThrow('not a record field')
  })
  it('carries symbols in assemblies and follows the destination show', () => {
    const p = newProject(), o = place(p), a = captureAssembly(p, [o.id], 'Dimmer city', 'a1')
    const q = newProject(); let n = 0
    insertAssembly(q, a, { x: 0, y: 0, z: 1 }, () => 'n' + ++n)
    expect(q.drafting!.symbols!.map((s) => s.id)).toEqual(['sym1'])
    const r = newProject(); saveSymbol(r, def({ color: '#112233' })); insertAssembly(r, a, { x: 0, y: 0, z: 1 }, () => 'n' + ++n)
    expect(r.objects[0].kind === 'box' && r.objects[0].color).toBe('#112233')
  })
  it('round-trips a resource file and refuses bad ones', () => {
    const p = newProject(), o = place(p), a = captureAssembly(p, [o.id], 'Dimmer city', 'a1'), file = readResources(writeResources([def()], [a]))
    expect(compareItems(file.symbols, [def()])[0].state).toBe('same')
    expect(compareItems(file.symbols, [def({ name: 'Other' })])[0].state).toBe('changed')
    expect(compareItems(file.assemblies, [])[0].state).toBe('new')
    const bad = (s: object) => () => readResources(JSON.stringify({ format: 'openrig-resources', version: 1, symbols: [{ ...def(), ...s }] }))
    expect(bad({ views: { plan: [{ kind: 'circle', x: '<img onerror=1>', y: 0, r: 1 }] } })).toThrow('range')
    expect(bad({ id: '"><svg' })).toThrow('no name or ID')
    expect(bad({ parts: [{ shape: 'box', pos: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 1, z: 1 } }] })).toThrow('range')
    expect(readResources(JSON.stringify({ format: 'openrig-resources', version: 1, symbols: [{ ...def(), color: 'url(x)' }] })).symbols[0].color).toBe('#8a8f98')
    expect(() => readResources('{}')).toThrow('not an OpenRig'); expect(() => readResources('{"format":"openrig-resources","version":2}')).toThrow('newer version')
    expect([matches('rack POWER', 'Dimmer rack', 'power distro'), matches('rack audio', 'Dimmer rack')]).toEqual([true, false])
  })
})
