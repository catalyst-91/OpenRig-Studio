import { useMemo, useRef, useState } from 'react'
import { analyse } from '../engine/analysis'
import { CLASSES } from '../engine/classes'
import { SHEET_SIZE, sheetPresets, type DraftingData, type DrawingSheet, type SheetItem } from '../engine/drawingSheets'
import { ANCHOR_LABELS, anchorsOf, nearestAnchor, planeOf, SCALES, sheetPaper, sheetProblems, splitSheets, viewFrame, type Anchor, type Axis, type DrawingArea, type Paper, type SectionCut, type ViewMark } from '../engine/viewports'
import { buildWorksheet, continuationSheets, fieldLabel, fieldsFor, sheetContext, sourceOf, tableSlice, worksheetLines, type FieldId } from '../engine/worksheets'
import { drawingSheetSvg } from '../export/drawingSheet'
import { bounds } from '../export/plot'
import { uid, useStore } from '../lib/store'
import { PositionItem } from './PositionItem'
import { Field, MM, Num, Txt } from './ui'

const kinds = ['view', 'note'] as const
const PLOTS = { lighting: 'Lighting plan', rigging: 'Rigging plan', audio: 'Audio plan', camera: 'Camera plan', front: 'Front elevation', rear: 'Rear elevation', side: 'Elevation from stage left', 'side-flip': 'Elevation from stage right' } as const
const AXES: Record<Axis, string> = { z: 'Plan, looking down', y: 'Across the stage', x: 'Along the stage' }
const fit = (item: SheetItem): SheetItem => {
  const w = Math.round(Math.max(30, Math.min(SHEET_SIZE.w, item.w)))
  const h = Math.round(Math.max(24, Math.min(SHEET_SIZE.h, item.h)))
  return { ...item, w, h, x: Math.round(Math.max(0, Math.min(SHEET_SIZE.w - w, item.x))), y: Math.round(Math.max(0, Math.min(SHEET_SIZE.h - h, item.y))) }
}
const nextLetter = (sections: SectionCut[]) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('').find((c) => !sections.some((s) => s.name === c)) ?? 'S' + (sections.length + 1)
type Tool = { kind: 'dimension'; axis: NonNullable<ViewMark['axis']>; from?: Anchor } | { kind: 'callout' } | { kind: 'tag' } | { kind: 'area'; start?: [number, number] }

function AnchorField({ label, value, onChange }: { label: string; value?: Anchor; onChange: (a: Anchor) => void }) {
  const objects = useStore((s) => s.project.objects)
  const object = objects.find((o) => o.id === value?.objectId)
  const lost = !!value?.objectId && !object
  return <Field label={label}><div className="row">
    <select value={value?.objectId ?? ''} onChange={(e) => { const o = objects.find((x) => x.id === e.target.value); onChange(o ? { objectId: o.id, at: anchorsOf(o)[0] } : { at: 'point' }) }}>
      <option value="">Stage datum</option>{lost && <option value={value!.objectId}>Object removed</option>}{objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
    {object && <select aria-label={label + ' point'} value={value!.at} onChange={(e) => onChange({ objectId: object.id, at: e.target.value })}>{anchorsOf(object).map((at) => <option key={at} value={at}>{ANCHOR_LABELS[at] ?? at.slice(2)}</option>)}</select>}
  </div></Field>
}

function TagFields({ mark, set }: { mark: ViewMark; set: (fields: string[]) => void }) {
  const object = useStore((s) => s.project.objects.find((o) => o.id === mark.from.objectId))
  if (!object) return null
  const chosen = mark.fields ?? []
  return <div className="sheet-vis">{fieldsFor(sourceOf(object), useStore.getState().project).map((id) => <label key={id} className="chk"><input type="checkbox" checked={chosen.includes(id)} onChange={(e) => set(e.target.checked ? [...chosen, id] : chosen.filter((x) => x !== id))} />{fieldLabel(id)}</label>)}</div>
}

/** Settings for a table placed on a sheet */
function TableItem({ item, sheet, updateItem, write, onStatus }: { item: SheetItem; sheet: DrawingSheet; updateItem: (id: string, v: Partial<SheetItem>) => void; write: (fn: (d: DraftingData) => void) => void; onStatus: (s: string) => void }) {
  const p = useStore((s) => s.project), speakers = useStore((s) => s.library.userSpeakers)
  const worksheets = p.drafting?.worksheets ?? [], w = worksheets.find((x) => x.id === item.worksheetId)
  const slice = useMemo(() => w && tableSlice(p.drafting?.sheets ?? [], item, worksheetLines(buildWorksheet(sheetContext(p, analyse(p, speakers), speakers), w), w).length), [p, item, w, speakers])
  return <>
    <Field label="Worksheet"><select value={w?.id ?? ''} onChange={(e) => updateItem(item.id, { worksheetId: e.target.value, title: worksheets.find((x) => x.id === e.target.value)?.name, continues: undefined })}>{!w && <option value="">Choose a worksheet</option>}{worksheets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
    <Field label="Table title"><Txt value={item.title ?? ''} onChange={(title) => updateItem(item.id, { title })} /></Field>
    <div className="btns">
      {!!slice?.left && !slice.next && <button className="btn small primary" onClick={() => {
        const made = continuationSheets(item, slice.left, item.title || w!.name, uid)
        write((d) => { const all = d.sheets ?? [], at = all.findIndex((s) => s.id === sheet.id); d.sheets = [...all.slice(0, at + 1), ...made, ...all.slice(at + 1)] })
        onStatus('Added ' + made.length + (made.length === 1 ? ' sheet' : ' sheets') + ' for the remaining ' + slice.left + ' rows.')
      }}>Continue {slice.left} rows on new sheets</button>}
      <button className="btn small" onClick={() => useStore.getState().set({ showTools: 'worksheets' })}>Edit worksheets</button>
    </div>
  </>
}

function MarkList({ item, update }: { item: SheetItem; update: (marks: ViewMark[]) => void }) {
  const marks = item.marks ?? [], objects = useStore((s) => s.project.objects)
  const set = (id: string, patch: Partial<ViewMark>) => update(marks.map((m) => m.id === id ? { ...m, ...patch } : m))
  const name = (a?: Anchor) => a?.objectId ? objects.find((o) => o.id === a.objectId)?.name ?? 'Object removed' : 'Stage datum'
  return <>{marks.map((m) => <details key={m.id} className="section"><summary>{m.kind === 'dimension' ? name(m.from) + ' to ' + name(m.to) : (m.kind === 'tag' ? 'Data tag · ' : 'Label · ') + name(m.from)}</summary>
    <AnchorField label="From" value={m.from} onChange={(from) => set(m.id, { from })} />
    {m.kind === 'dimension' ? <>
      <AnchorField label="To" value={m.to} onChange={(to) => set(m.id, { to })} />
      <Field label="Measure"><select value={m.axis ?? 'aligned'} onChange={(e) => set(m.id, { axis: e.target.value as ViewMark['axis'] })}><option value="aligned">Straight between points</option><option value="horizontal">Horizontal only</option><option value="vertical">Vertical only</option></select></Field>
      <Field label="Line distance"><Num value={m.offset} onChange={(offset) => set(m.id, { offset })} /></Field>
      <Field label="Suffix"><Txt value={m.text ?? ''} onChange={(text) => set(m.id, { text })} /></Field>
    </> : <>
      {m.kind === 'tag' ? <TagFields mark={m} set={(fields) => set(m.id, { fields })} /> : <Field label="Text" wide><textarea key={m.id + m.text} defaultValue={m.text} placeholder="Uses the object name" maxLength={200} onBlur={(e) => set(m.id, { text: e.target.value })} /></Field>}
      <div className="row"><Field label="Right"><Num value={m.dx ?? 24} onChange={(dx) => set(m.id, { dx })} /></Field><Field label="Down"><Num value={m.dy ?? -24} onChange={(dy) => set(m.id, { dy })} /></Field></div>
    </>}
    <button className="btn small" onClick={() => update(marks.filter((x) => x.id !== m.id))}>Remove</button>
  </details>)}</>
}

function AreasAndSections({ write }: { write: (fn: (d: DraftingData) => void) => void }) {
  const p = useStore((s) => s.project)
  const areas = p.drafting?.areas ?? [], sections = p.drafting?.sections ?? []
  const patchArea = (id: string, patch: Partial<DrawingArea>) => write((d) => { d.areas = d.areas?.map((a) => a.id === id ? { ...a, ...patch } : a) })
  const patchSection = (id: string, patch: Partial<SectionCut>) => write((d) => { d.sections = d.sections?.map((s) => s.id === id ? { ...s, ...patch } : s) })
  return <>
    <details className="section"><summary>Named areas · {areas.length}</summary>
      <p className="hint">An area can be used by any number of views. Change it here and every view follows.</p>
      {areas.map((a) => <details key={a.id}><summary>{a.name} · {((a.x1 - a.x0)).toFixed(1)} × {(a.y1 - a.y0).toFixed(1)} m</summary>
        <Field label="Name"><Txt value={a.name} onChange={(name) => name.trim() && patchArea(a.id, { name: name.trim() })} /></Field>
        <div className="row"><Field label="Left"><MM value={a.x0} onChange={(x0) => x0 < a.x1 && patchArea(a.id, { x0 })} /></Field><Field label="Right"><MM value={a.x1} onChange={(x1) => x1 > a.x0 && patchArea(a.id, { x1 })} /></Field></div>
        <div className="row"><Field label="Bottom"><MM value={a.y0} onChange={(y0) => y0 < a.y1 && patchArea(a.id, { y0 })} /></Field><Field label="Top"><MM value={a.y1} onChange={(y1) => y1 > a.y0 && patchArea(a.id, { y1 })} /></Field></div>
        <button className="btn small" onClick={() => write((d) => { d.areas = d.areas?.filter((x) => x.id !== a.id) })}>Remove area</button>
      </details>)}
    </details>
    <details className="section"><summary>Section cuts · {sections.length}</summary>
      <p className="hint">A cut shows what lies beyond its line, up to the depth you set. Its line and letter appear on the other views.</p>
      {sections.map((s) => <details key={s.id}><summary>{s.name} · {AXES[s.axis]}</summary>
        <Field label="Letter"><Txt value={s.name} onChange={(name) => name.trim() && patchSection(s.id, { name: name.trim().slice(0, 3) })} /></Field>
        <Field label="Cut"><select value={s.axis} onChange={(e) => patchSection(s.id, { axis: e.target.value as Axis })}>{Object.entries(AXES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={s.axis === 'z' ? 'Height' : s.axis === 'y' ? 'Y position' : 'X position'}><MM value={s.at} onChange={(at) => patchSection(s.id, { at })} /></Field>
        <Field label="Depth shown"><MM value={s.depth ?? 0} onChange={(depth) => patchSection(s.id, { depth: depth > 0 ? depth : undefined })} /></Field>
        {!s.depth && <p className="hint">0 shows everything beyond the cut.</p>}
        {s.axis !== 'z' && <label className="chk"><input type="checkbox" checked={!!s.flip} onChange={(e) => patchSection(s.id, { flip: e.target.checked || undefined })} />{s.axis === 'y' ? 'Look downstage' : 'Look towards stage left'}</label>}
        <button className="btn small" onClick={() => write((d) => { d.sections = d.sections?.filter((x) => x.id !== s.id) })}>Remove cut</button>
      </details>)}
      <div className="btns">{(Object.keys(AXES) as Axis[]).map((axis) => <button key={axis} className="btn small" onClick={() => write((d) => {
        const b = bounds(p, 'front')
        ;(d.sections ??= []).push({ id: uid(), name: nextLetter(d.sections ?? []), axis, at: axis === 'z' ? Math.max(1, Math.round((b.maxY - 1.5) * 10) / 10) : 0 })
      })}>Add {axis === 'z' ? 'plan' : axis === 'y' ? 'cross' : 'long'} section</button>)}</div>
    </details>
  </>
}

export function DrawingSheets() {
  const p = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const speakers = useStore((s) => s.library.userSpeakers)
  const sheets = p.drafting?.sheets ?? []
  const [sheetId, setSheet] = useState('')
  const [itemId, setItem] = useState('')
  const [delta, setDelta] = useState<{ x: number; y: number }>()
  const [tool, setTool] = useState<Tool>()
  const [split, setSplit] = useState(50)
  const [status, setStatus] = useState('')
  const drag = useRef<{ id: string; x: number; y: number; scale: number; moved: boolean }>(null)
  const sheet = sheets.find((item) => item.id === sheetId) ?? sheets[0]
  const active = sheet?.items.find((item) => item.id === itemId)
  const analysis = useMemo(() => analyse(p, speakers), [p, speakers])
  const problems = useMemo(() => sheetProblems(p, speakers), [p, speakers])
  const write = (fn: (d: DraftingData) => void) => useStore.getState().commit((p) => { fn(p.drafting ??= {}) })
  const save = (next: DrawingSheet[]) => write((d) => { d.sheets = next })
  const update = (next: DrawingSheet) => save(sheets.map((item) => item.id === next.id ? next : item))
  type Layout = Omit<DrawingSheet, 'id'> & Pick<DraftingData, 'worksheets' | 'legends'>
  const add = (template?: Layout, reusable = false) => {
    const next = { id: uid(), name: template?.name ?? 'Drawing ' + (sheets.length + 1),
      items: template?.items.map((item) => ({ ...item, id: uid(), ...(reusable ? { detail: undefined, from: undefined, to: undefined, marks: undefined, areaId: undefined, sectionId: undefined, referenceIds: undefined, continues: undefined, trussId: undefined } : {}) })) ?? [] }
    write((d) => {
      d.sheets = [...sheets, next]
      // a saved layout brings the worksheets and legends it uses; ones already in this show are kept
      for (const w of template?.worksheets ?? []) if (!d.worksheets?.some((x) => x.id === w.id)) (d.worksheets ??= []).push(w)
      for (const l of template?.legends ?? []) if (!d.legends?.some((x) => x.id === l.id)) (d.legends ??= []).push(l)
    })
    setSheet(next.id); setItem('')
  }
  const updateItem = (id: string, values: Partial<SheetItem>) => {
    if (sheet) update({ ...sheet, items: sheet.items.map((item) => item.id === id ? fit({ ...item, ...values }) : item) })
  }
  const preview = useMemo(() => {
    if (!sheet) return ''
    const draft = delta ? { ...sheet, items: sheet.items.map((item) => item.id === itemId ? fit({ ...item, x: item.x + delta.x, y: item.y + delta.y }) : item) } : sheet
    return drawingSheetSvg(p, analysis, draft, speakers)
  }, [sheet, delta, itemId, p, analysis, speakers])
  const frame = useMemo(() => active?.kind === 'view' ? viewFrame(p, active, speakers) : undefined, [p, active, speakers])

  /** A click in a view while a tool is active. Returns false if the click belongs to dragging. */
  const pickAt = (item: SheetItem, x: number, y: number) => {
    if (!tool) return false
    if (item.kind !== 'view') { setStatus('Click inside a view.'); return true }
    setItem(item.id)
    if (tool.kind === 'area') {
      const f = viewFrame(p, item, speakers), at = f.fromSheet(x, y)
      if (!tool.start || active?.id !== item.id) { setTool({ kind: 'area', start: at }); setStatus('Click the opposite corner.'); return true }
      const [ax, ay] = tool.start, round = (n: number) => Math.round(n * 10) / 10
      const area = { id: uid(), name: 'Area ' + ((p.drafting?.areas?.length ?? 0) + 1), plane: f.plane, x0: round(Math.min(ax, at[0])), x1: round(Math.max(ax, at[0])), y0: round(Math.min(ay, at[1])), y1: round(Math.max(ay, at[1])) }
      if (area.x1 - area.x0 < .1 || area.y1 - area.y0 < .1) { setStatus('That area is too small. Click a corner further away.'); return true }
      write((d) => { (d.areas ??= []).push(area); d.sheets = d.sheets?.map((s) => s.id === sheet.id ? { ...s, items: s.items.map((i) => i.id === item.id ? { ...i, areaId: area.id, centre: undefined } : i) } : s) })
      setTool(undefined); setStatus(area.name + ' saved. Rename it under Named areas.')
      return true
    }
    const anchor = nearestAnchor(p, item, x, y, speakers)
    if (!anchor) { setStatus('No object point there. Click nearer a truss end, a motor, a fixture or the edge of a set piece.'); return true }
    if (tool.kind === 'callout') {
      updateItem(item.id, { marks: [...item.marks ?? [], { id: uid(), kind: 'callout', from: anchor, offset: 0, dx: 24, dy: -24 }] })
      setTool(undefined); setStatus('Label added. Edit its text below.')
    } else if (tool.kind === 'tag') {
      const object = p.objects.find((o) => o.id === anchor.objectId)
      if (!object) { setStatus('Click an object to tag it.'); return true }
      const fields: FieldId[] = object.kind === 'fixture' ? ['name', 'patchRange', 'watts'] : object.kind === 'hoist' ? ['name', 'load', 'roofLoad'] : object.kind === 'truss' ? ['name', 'length', 'z'] : ['name', 'z']
      updateItem(item.id, { marks: [...item.marks ?? [], { id: uid(), kind: 'tag', from: anchor, offset: 0, dx: 24, dy: -34, fields }] })
      setTool(undefined); setStatus('Data tag added. Choose its fields below.')
    } else if (!tool.from || active?.id !== item.id) { setTool({ ...tool, from: anchor }); setStatus('Click the second point.') }
    else if (tool.from.objectId === anchor.objectId && tool.from.at === anchor.at) setStatus('Choose a different second point.')
    else {
      updateItem(item.id, { marks: [...item.marks ?? [], { id: uid(), kind: 'dimension', axis: tool.axis, from: tool.from, to: anchor, offset: 22 }] })
      setTool({ kind: 'dimension', axis: tool.axis }); setStatus('Dimension added. Click two more points, or choose Done.')
    }
    return true
  }
  const start = (next: Tool) => { setTool(next); setStatus(next.kind === 'area' ? 'Click one corner of the area.' : next.kind === 'callout' || next.kind === 'tag' ? 'Click the object to label.' : 'Click the first point.') }

  return <section className="section"><h4>Drawing sheets</h4>
    <div className="btns">
      <button className="btn" onClick={() => add()}>Blank sheet</button>
      <button className="btn" onClick={() => add(sheetPresets[0])}>Plan, elevation and detail</button>
      <button className="btn" onClick={async () => {
        try {
          const preset = await window.api.libLoad('drawing-layout')
          if (preset && typeof preset.name === 'string' && Array.isArray(preset.items)) add(preset, true)
          else setStatus('Save a reusable sheet first.')
        } catch (e) { setStatus((e as Error).message) }
      }}>Add saved layout</button>
      <label className="sheet-paper">Paper <select aria-label="Paper for scales" value={sheetPaper(p)} onChange={(e) => write((d) => { d.paper = e.target.value as Paper })}><option>A3</option><option>A4</option></select></label>
    </div>
    {!!problems.length && <div className="btns" role="status">{problems.map((x, i) => <button key={i} className="btn small warn" onClick={() => { setSheet(x.sheetId); setItem(x.itemId) }}>{x.text}</button>)}</div>}
    {sheet && <>
      <div className="row"><Field label="Sheet"><select value={sheet.id} onChange={(e) => { setSheet(e.target.value); setItem(''); setTool(undefined) }}>{sheets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Sheet name"><input type="text" key={sheet.id} defaultValue={sheet.name} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== sheet.name) update({ ...sheet, name: e.target.value.trim() }) }} /></Field></div>
      <div className="btns">{kinds.map((kind) => <button key={kind} className="btn small" onClick={() => {
        const item: SheetItem = { id: uid(), kind, plot: 'rigging', x: 20, y: 20, w: kind === 'view' ? 440 : 240, h: kind === 'view' ? 260 : 60, title: kind === 'view' ? 'Rigging plan' : 'Note' }
        update({ ...sheet, items: [...sheet.items, item] }); setItem(item.id)
      }}>Add {kind}</button>)}
        <button className="btn small" disabled={!p.drafting?.worksheets?.length} title={p.drafting?.worksheets?.length ? undefined : 'Make a worksheet first, under Worksheets & labels'} onClick={() => {
          const w = p.drafting!.worksheets![0], item: SheetItem = { id: uid(), kind: 'worksheet', worksheetId: w.id, title: w.name, x: 20, y: 20, w: 620, h: 240 }
          update({ ...sheet, items: [...sheet.items, item] }); setItem(item.id)
        }}>Add table</button>
        <button className="btn small" disabled={!p.objects.some((o) => o.kind === 'truss' && o.piece !== 'cube')} onClick={() => {
          const trusses = p.objects.filter((o) => o.kind === 'truss' && o.piece !== 'cube'), t = trusses.find((o) => selection.includes(o.id)) ?? trusses[0]
          const item: SheetItem = { id: uid(), kind: 'position', trussId: t.id, title: t.name, x: 10, y: 10, w: SHEET_SIZE.w - 20, h: SHEET_SIZE.h - 20 }
          update({ ...sheet, items: [...sheet.items, item] }); setItem(item.id)
        }}>Add truss drawing</button>
        <span className="sheet-tools">{([['Dimension', { kind: 'dimension', axis: 'aligned' }], ['Horizontal', { kind: 'dimension', axis: 'horizontal' }], ['Vertical', { kind: 'dimension', axis: 'vertical' }], ['Label', { kind: 'callout' }], ['Data tag', { kind: 'tag' }], ['Draw area', { kind: 'area' }]] as [string, Tool][]).map(([label, next]) =>
          <button key={label} className={'btn small' + (tool && tool.kind === next.kind && (tool.kind !== 'dimension' || next.kind !== 'dimension' || tool.axis === next.axis) ? ' primary' : '')} disabled={!sheet.items.some((i) => i.kind === 'view')} onClick={() => start(next)}>{label}</button>)}
          {tool && <button className="btn small" onClick={() => { setTool(undefined); setStatus('') }}>Done</button>}</span>
      </div>
      <p role="status" className="sheet-status">{status}</p>
      <div className={'sheet-preview' + (tool ? ' picking' : '')} onPointerDown={(e) => {
        const node = (e.target as Element).closest('[data-sheet-item]')
        const id = node?.getAttribute('data-sheet-item')
        const svg = e.currentTarget.querySelector('svg')
        const matrix = svg?.getScreenCTM()
        const item = sheet.items.find((i) => i.id === id)
        if (!id || !item || !matrix?.a || e.button !== 0) return
        if (pickAt(item, (e.clientX - matrix.e) / matrix.a - item.x, (e.clientY - matrix.f) / matrix.d - item.y)) return
        drag.current = { id, x: e.clientX, y: e.clientY, scale: matrix.a, moved: false }
        setItem(id)
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={(e) => {
        const start = drag.current
        if (!start) return
        const x = (e.clientX - start.x) / start.scale, y = (e.clientY - start.y) / start.scale
        if (!start.moved && Math.hypot(x, y) < 2) return
        start.moved = true; setDelta({ x, y })
      }} onPointerUp={(e) => {
        const start = drag.current
        const item = sheet.items.find((item) => item.id === start?.id)
        if (start?.moved && item) updateItem(item.id, { x: item.x + (e.clientX - start.x) / start.scale, y: item.y + (e.clientY - start.y) / start.scale })
        drag.current = null; setDelta(undefined)
      }} onPointerCancel={() => { drag.current = null; setDelta(undefined) }} dangerouslySetInnerHTML={{ __html: preview }} />
      {!!sheet.items.length && <Field label="Element"><select value={active?.id ?? ''} onChange={(e) => setItem(e.target.value)}><option value="">Choose or drag an element</option>{sheet.items.map((item) => <option key={item.id} value={item.id}>{item.title || item.kind}</option>)}</select></Field>}
      {active && <>
        <div className="sheet-size">{(['x', 'y', 'w', 'h'] as const).map((key, index) => <Field key={key} label={['Sheet X', 'Sheet Y', 'Width', 'Height'][index]}><Num value={active[key]} onChange={(n) => updateItem(active.id, { [key]: n })} /></Field>)}</div>
        {active.kind === 'view' && frame ? <div className="sheet-cols"><div>
          <Field label="View"><select disabled={!!frame.section && frame.section.axis !== 'z'} value={active.flip && active.plot === 'front' ? 'rear' : active.flip && active.plot === 'side' ? 'side-flip' : active.plot} onChange={(e) => {
            const key = e.target.value as keyof typeof PLOTS
            const plot = key === 'rear' ? 'front' : key === 'side-flip' ? 'side' : key
            updateItem(active.id, { plot, flip: key === 'rear' || key === 'side-flip' || undefined, title: PLOTS[key], centre: undefined, ...(planeOf(plot) !== frame.plane ? { areaId: undefined } : {}) })
          }}>{Object.entries(PLOTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
          <Field label="View title"><input type="text" key={active.id + active.title} defaultValue={active.title} onBlur={(e) => { if (e.target.value !== active.title) updateItem(active.id, { title: e.target.value }) }} /></Field>
          <Field label="Scale"><select value={active.scale ?? ''} onChange={(e) => updateItem(active.id, { scale: Number(e.target.value) || undefined })}><option value="">Fit to frame</option>{[...new Set([...SCALES, ...(active.scale ? [active.scale] : [])])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>1:{s}</option>)}</select></Field>
          <Field label="Section cut"><select value={active.sectionId ?? ''} onChange={(e) => {
            const s = p.drafting?.sections?.find((x) => x.id === e.target.value)
            updateItem(active.id, { sectionId: s?.id, areaId: undefined, centre: undefined, title: s ? 'Section ' + s.name : active.title })
          }}><option value="">None</option>{p.drafting?.sections?.map((s) => <option key={s.id} value={s.id}>{s.name} · {AXES[s.axis]}</option>)}</select></Field>
          <Field label="Area"><select value={active.areaId ?? ''} onChange={(e) => updateItem(active.id, { areaId: e.target.value || undefined, centre: undefined })}><option value="">Whole drawing</option>{p.drafting?.areas?.filter((a) => a.plane === frame.plane).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          {active.scale && !frame.area && <div className="row"><Field label="Centre across"><MM value={frame.cx} onChange={(x) => updateItem(active.id, { centre: { x, y: frame.cy } })} /></Field><Field label="Centre up"><MM value={frame.cy} onChange={(y) => updateItem(active.id, { centre: { x: frame.cx, y } })} /></Field></div>}
          {frame.clipped && <div className="btns"><span className="warn">Larger than its frame at this scale.</span>
            {frame.need.w <= SHEET_SIZE.w && frame.need.h <= SHEET_SIZE.h && <button className="btn small" onClick={() => updateItem(active.id, { w: Math.max(active.w, frame.need.w), h: Math.max(active.h, frame.need.h) })}>Enlarge frame</button>}</div>}
          <div className="btns">
            <label className="chk"><input type="checkbox" checked={active.labels ?? true} onChange={(e) => updateItem(active.id, { labels: e.target.checked })} />Labels</label>
            <label className="chk"><input type="checkbox" checked={!!active.legend} onChange={(e) => updateItem(active.id, { legend: e.target.checked })} />Legend</label>
            <label className="chk"><input type="checkbox" checked={active.sectionMarks !== false} onChange={(e) => updateItem(active.id, { sectionMarks: e.target.checked })} />Section lines</label>
            <label className="chk"><input type="checkbox" disabled={frame.plane !== 'plan'} checked={!!active.references} onChange={(e) => updateItem(active.id, { references: e.target.checked })} />Venue drawing</label>
          </div>
          {(active.labels ?? true) && !!p.drafting?.legends?.length && <div className="btns"><span>Label legends</span>{p.drafting.legends.map((l) => <label key={l.id} className="chk"><input type="checkbox" checked={!!active.legendIds?.includes(l.id)} onChange={(e) => {
            const others = (active.legendIds ?? []).filter((id) => id !== l.id && p.drafting?.legends?.find((x) => x.id === id)?.target !== l.target)
            updateItem(active.id, { legendIds: e.target.checked ? [...others, l.id] : active.legendIds?.filter((id) => id !== l.id) })
          }} />{l.name}</label>)}</div>}
          <div className="btns">
            <button className="btn small" disabled={!selection.length} onClick={() => updateItem(active.id, { detail: [...selection] })}>Show only the selection</button>
            {active.detail?.length ? <button className="btn small" onClick={() => updateItem(active.id, { detail: undefined })}>Show everything</button> : null}
          </div>
        </div><div>
          <label className="chk"><input type="checkbox" checked={!!active.ownVisibility} onChange={(e) => updateItem(active.id, e.target.checked
            ? { ownVisibility: true, hideLayers: p.layers.filter((l) => !l.visible).map((l) => l.name), hideClasses: CLASSES.filter((c) => p.classes?.[c.id]?.visible === false).map((c) => c.id) }
            : { ownVisibility: undefined, hideLayers: undefined, hideClasses: undefined })} />Own layers and classes</label>
          {active.ownVisibility ? <div className="sheet-vis"><div><b>Classes</b>{CLASSES.map((c) => <label key={c.id} className="chk"><input type="checkbox" checked={!active.hideClasses?.includes(c.id)} onChange={(e) => updateItem(active.id, { hideClasses: e.target.checked ? active.hideClasses?.filter((x) => x !== c.id) : [...active.hideClasses ?? [], c.id] })} />{c.label}</label>)}</div>
            <div><b>Layers</b>{p.layers.map((l) => <label key={l.name} className="chk"><input type="checkbox" checked={!active.hideLayers?.includes(l.name)} onChange={(e) => updateItem(active.id, { hideLayers: e.target.checked ? active.hideLayers?.filter((x) => x !== l.name) : [...active.hideLayers ?? [], l.name] })} />{l.name}</label>)}</div></div>
            : <p className="hint">This view shows the same layers and classes as the 3D view.</p>}
          {!!active.marks?.length && <h4>Dimensions and labels</h4>}
          <MarkList item={active} update={(marks) => updateItem(active.id, { marks })} />
          <details className="section"><summary>Spread over several sheets</summary>
            <p className="hint">Makes as many sheets as the scale needs to cover {frame.area?.name ?? 'the whole drawing'}, with 1 m of overlap.</p>
            <div className="row"><select aria-label="Scale for split sheets" value={split} onChange={(e) => setSplit(Number(e.target.value))}>{SCALES.map((s) => <option key={s} value={s}>1:{s}</option>)}</select>
              <button className="btn small" disabled={!!frame.section || frame.flip} onClick={() => {
                try {
                  const b = bounds(frame.project, frame.kind)
                  const made = splitSheets(p, frame.area ?? { name: active.title || 'Plan', plane: frame.plane, x0: b.minX, x1: b.maxX, y0: b.minY, y1: b.maxY }, split, frame.kind, uid)
                  const look = { labels: active.labels, references: active.references, ownVisibility: active.ownVisibility, hideLayers: active.hideLayers, hideClasses: active.hideClasses }
                  write((d) => { d.areas = [...d.areas ?? [], ...made.areas]; d.sheets = [...d.sheets ?? [], ...made.sheets.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, ...look })) }))] })
                  setSheet(made.sheets[0].id); setItem(''); setStatus('Added ' + made.sheets.length + (made.sheets.length === 1 ? ' sheet.' : ' sheets.'))
                } catch (e) { setStatus((e as Error).message) }
              }}>Make sheets</button></div>
          </details>
        </div></div> : active.kind === 'position' ? <PositionItem key={active.id} item={active} updateItem={updateItem} onStatus={setStatus} /> : active.kind === 'worksheet' ? <TableItem item={active} sheet={sheet} updateItem={updateItem} write={write} onStatus={setStatus} /> : active.kind === 'dimension' ? (['from', 'to'] as const).map((key) => <Field key={key} label={key === 'from' ? 'From object' : 'To object'}><select value={active[key] ?? ''} onChange={(e) => updateItem(active.id, { [key]: e.target.value })}><option value="">Choose object</option>{p.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>)
          : <Field label="Annotation"><textarea key={active.id} defaultValue={active.text} maxLength={350} onBlur={(e) => updateItem(active.id, { text: e.target.value })} /></Field>}
        <button className="btn small" onClick={() => update({ ...sheet, items: sheet.items.filter((item) => item.id !== active.id) })}>Remove element</button>
      </>}
      <AreasAndSections write={write} />
      <div className="btns">
        <button className="btn" onClick={async () => {
          try { await window.api.libSave('drawing-layout', { name: sheet.name, items: sheet.items.map(({ from, to, detail, marks, areaId, sectionId, referenceIds, centre, continues, trussId, ...item }) => item),
            worksheets: p.drafting?.worksheets?.filter((w) => sheet.items.some((i) => i.worksheetId === w.id)), legends: p.drafting?.legends?.filter((l) => sheet.items.some((i) => i.legendIds?.includes(l.id))) }); setStatus('Reusable layout saved.') }
          catch (e) { setStatus((e as Error).message) }
        }}>Save as reusable layout</button>
        <button className="btn" onClick={() => { save(sheets.filter((item) => item.id !== sheet.id)); setSheet(''); setItem('') }}>Remove sheet</button>
        <button className="btn primary" onClick={() => useStore.getState().set({ showTools: null, step: 'plot', showExport: true })}>Open PDF export</button>
      </div>
    </>}
    {!sheet && <p className="hint">Add a sheet, then place views of the model on it. Views, dimensions and labels update when the model changes.</p>}
  </section>
}
