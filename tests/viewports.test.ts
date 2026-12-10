import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import type { DrawingSheet, SheetItem } from '../src/renderer/src/engine/drawingSheets'
import { preflight } from '../src/renderer/src/engine/preflight'
import { anchorPosition, cutOutlines, dimensionValue, inSection, nearestAnchor, sectionRange, sheetProblems, sheetUnitMm, splitSheets, viewFrame, type SectionCut, type ViewMark } from '../src/renderer/src/engine/viewports'
import { drawingSheetSvg } from '../src/renderer/src/export/drawingSheet'
import { exportDXF } from '../src/renderer/src/export/dxf'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'
import type { Project } from '../src/renderer/src/lib/types'

const view = (extra: Partial<SheetItem> = {}): SheetItem => ({ id: 'v', kind: 'view', plot: 'rigging', x: 0, y: 0, w: 800, h: 500, title: 'Plan', ...extra })
function show() {
  const p = newProject()
  const t = makeTruss('prolyte-h30v', { x: -5, y: 2, z: 6 }, 10, 'LX1')
  const deck = makeBox('Deck', { x: 0, y: 3, z: .5 }, { x: 8, y: 6, z: 1 })
  p.objects = [t, makeHoist('h500', { x: -4, y: 2, z: 6.3 }, 'H1'), makeHoist('h500', { x: 4, y: 2, z: 6.3 }, 'H2'), deck]
  return { p, t, deck }
}
const sheets = (p: Project, ...items: SheetItem[]): DrawingSheet => { const s = { id: 's', name: 'Sheet', items }; p.drafting = { ...p.drafting, sheets: [s] }; return s }

describe('sheet viewports', () => {
  it('holds the printed scale whatever the title block or paper', () => {
    const { p } = show()
    for (const paper of ['A3', 'A4'] as const) for (const template of ['standard', 'strip', 'sidebar'] as const) {
      p.titleBlock.template = template; p.drafting = { paper }
      const f = viewFrame(p, view({ scale: 50 }))
      const [a] = f.toSheet({ x: 0, y: 0, z: 0 }), [b] = f.toSheet({ x: 5, y: 0, z: 0 })
      expect((b - a) * sheetUnitMm(p)).toBeCloseTo(100, 6) // 5 m at 1:50
    }
  })
  it('updates dimensions when objects move and reports the ones that lost their object', () => {
    const { p, t } = show()
    const marks: ViewMark[] = [
      { id: 'a', kind: 'dimension', from: { objectId: t.id, at: 'start' }, to: { objectId: p.objects[1].id, at: 'point' }, offset: 20 },
      { id: 'b', kind: 'dimension', axis: 'vertical', from: { at: 'point' }, to: { objectId: t.id, at: 'end' }, offset: 20 },
      { id: 'c', kind: 'callout', from: { objectId: t.id, at: 'centre' }, offset: 0, text: 'Trim <here>' }]
    const s = sheets(p, view({ marks }))
    expect([dimensionValue(p, marks[0], 'plan'), dimensionValue(p, marks[1], 'plan'), dimensionValue(p, marks[1], 'front')]).toEqual([1000, 2000, 6000])
    p.objects[1].pos.x = -3.25
    const svg = drawingSheetSvg(p, analyse(p), s, [])
    expect(svg).toContain('>1,750<'); expect(svg).toContain('Trim &lt;here&gt;')
    expect(exportDXF(p, [])).toContain('DIMENSIONS')
    expect(sheetProblems(p)).toEqual([])
    p.objects = p.objects.filter((o) => o.id !== t.id)
    expect(drawingSheetSvg(p, analyse(p), s, [])).toContain('Dimension has lost its object')
    expect(preflight(p, []).some((f) => f.reviewSheets && /3 dimensions or labels/.test(f.text))).toBe(true)
  })
  it('snaps a click to the nearest object point, in a mirrored view too', () => {
    const { p, t } = show()
    for (const item of [view(), view({ plot: 'front', flip: true })]) {
      const [x, y] = viewFrame(p, item).toSheet(anchorPosition(p, { objectId: t.id, at: 'end' })!)
      expect(nearestAnchor(p, item, x + 2, y - 2)).toEqual({ objectId: t.id, at: 'end' })
      expect(nearestAnchor(p, item, 5, 495)).toBeUndefined()
      const f = viewFrame(p, item), back = f.fromSheet(x, y)
      expect(back[0]).toBeCloseTo(5); expect(back[1]).toBeCloseTo(item.plot === 'front' ? 6 : 2)
    }
  })
  it('keeps each view to its own layers and classes', () => {
    const { p, deck } = show()
    p.layers.find((l) => l.name === deck.layer)!.visible = false
    const ids = (item: SheetItem) => viewFrame(p, item).project.objects.map((o) => o.name)
    expect(ids(view())).not.toContain('Deck') // follows the 3D view
    expect(ids(view({ ownVisibility: true }))).toContain('Deck')
    expect(ids(view({ ownVisibility: true, hideClasses: ['rigging'] }))).toEqual(['Deck'])
    expect(ids(view({ ownVisibility: true, hideLayers: ['Truss'] }))).toEqual(['H1', 'H2', 'Deck'])
    expect(p.layers.find((l) => l.name === deck.layer)!.visible).toBe(false)
  })
  it('cuts a section at the right place and looks the right way', () => {
    const { p, t, deck } = show()
    const cut = (s: Partial<SectionCut>): SectionCut => ({ id: 'c', name: 'A', axis: 'y', at: 1, ...s })
    expect(sectionRange(cut({ depth: 2 }))).toEqual([1, 3])
    expect(sectionRange(cut({ depth: 2, flip: true }))).toEqual([-1, 1])
    expect(sectionRange(cut({ axis: 'x', depth: 2 }))).toEqual([-1, 1])
    expect(sectionRange(cut({ axis: 'z' }))).toEqual([-Infinity, 1])
    expect([inSection(t, cut({})), inSection(t, cut({ flip: true })), inSection(t, cut({ axis: 'z', at: 3 })), inSection(deck, cut({ axis: 'z', at: 3 }))]).toEqual([true, false, false, true])
    const [outline] = cutOutlines(deck, cut({}))
    expect([Math.min(...outline.map((q) => q[0])), Math.max(...outline.map((q) => q[0])), Math.max(...outline.map((q) => q[1]))]).toEqual([-4, 4, 1])
    deck.rot.z = 90 // now 6 m wide across the stage
    const turned = cutOutlines(deck, cut({}))[0]
    expect(Math.max(...turned.map((q) => q[0]))).toBeCloseTo(3)
    p.drafting = { sections: [cut({})] }
    const s = sheets(p, view({ sectionId: 'c' }), view({ id: 'w' }))
    expect(viewFrame(p, s.items[0]).kind).toBe('front')
    const svg = drawingSheetSvg(p, analyse(p), s, [])
    expect(svg.match(/stroke-dasharray="14 4 3 4"/g)).toHaveLength(1) // on the plan, not on the section itself
    p.drafting!.sections = []
    expect(sheetProblems(p).map((x) => x.text).join()).toContain('section cut was removed')
  })
  it('spreads an area over sheets with overlap and no gaps', () => {
    const { p } = show()
    let n = 0
    const area = { name: 'Arena', plane: 'plan' as const, x0: -20, x1: 20, y0: -15, y1: 15 }
    const { areas, sheets } = splitSheets(p, area, 50, 'rigging', () => 'i' + ++n)
    expect(sheets.length).toBe(areas.length); expect(sheets.length).toBeGreaterThan(3)
    p.drafting = { areas, sheets }
    expect(sheetProblems(p)).toEqual([]) // every part fits its frame
    for (let x = -20; x <= 20; x += .5) for (let y = -15; y <= 15; y += .5)
      expect(areas.some((a) => x >= a.x0 - 1e-6 && x <= a.x1 + 1e-6 && y >= a.y0 - 1e-6 && y <= a.y1 + 1e-6), x + ',' + y).toBe(true)
    expect(() => splitSheets(p, area, 10, 'rigging', () => 'x')).toThrow('24 sheets')
  })
  it('prints at a fixed size on its own paper, with the scale in the title block', () => {
    const { p, t } = show()
    sheets(p, view({ scale: 50, marks: [{ id: 'a', kind: 'callout', from: { objectId: t.id, at: 'centre' }, offset: 0 }] }))
    const html = buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])
    expect(html).toContain('class="sheet-exact"'); expect(html).toContain('1:50 @ A3')
    expect(buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [], [], 'A4')).not.toContain('class="sheet-exact"')
    t.hideFromPaperwork = true
    expect(buildPdfHtml(p, analyse(p), ['custom-drawings'], {}, [])).not.toContain('lost its object')
  })
})
