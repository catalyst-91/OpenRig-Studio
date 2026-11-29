import { useMemo, useRef, useState } from 'react'
import { analyse } from '../engine/analysis'
import { SHEET_SIZE, sheetPresets, type DrawingSheet, type SheetItem } from '../engine/drawingSheets'
import { drawingSheetSvg } from '../export/drawingSheet'
import { uid, useStore } from '../lib/store'
import { Field, Num } from './ui'

const kinds = ['view', 'note', 'dimension', 'callout'] as const
const plots = ['lighting', 'rigging', 'audio', 'front', 'side', 'camera'] as const
const fit = (item: SheetItem): SheetItem => {
  const w = Math.round(Math.max(30, Math.min(SHEET_SIZE.w, item.w)))
  const h = Math.round(Math.max(24, Math.min(SHEET_SIZE.h, item.h)))
  return { ...item, w, h, x: Math.round(Math.max(0, Math.min(SHEET_SIZE.w - w, item.x))), y: Math.round(Math.max(0, Math.min(SHEET_SIZE.h - h, item.y))) }
}

export function DrawingSheets() {
  const p = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const speakers = useStore((s) => s.library.userSpeakers)
  const sheets = p.drafting?.sheets ?? []
  const [sheetId, setSheet] = useState('')
  const [itemId, setItem] = useState('')
  const [delta, setDelta] = useState<{ x: number; y: number }>()
  const [status, setStatus] = useState('')
  const drag = useRef<{ id: string; x: number; y: number; scale: number; moved: boolean }>(null)
  const sheet = sheets.find((item) => item.id === sheetId) ?? sheets[0]
  const active = sheet?.items.find((item) => item.id === itemId)
  const analysis = useMemo(() => analyse(p, speakers), [p, speakers])
  const save = (next: DrawingSheet[]) => useStore.getState().commit((p) => {
    p.drafting = { ...p.drafting, sheets: next }
  })
  const update = (next: DrawingSheet) => save(sheets.map((item) => item.id === next.id ? next : item))
  const add = (template?: Omit<DrawingSheet, 'id'>, reusable = false) => {
    const next = { id: uid(), name: template?.name ?? 'Drawing ' + (sheets.length + 1),
      items: template?.items.map((item) => ({ ...item, id: uid(), ...(reusable ? { detail: undefined, from: undefined, to: undefined } : {}) })) ?? [] }
    save([...sheets, next]); setSheet(next.id); setItem('')
  }
  const updateItem = (id: string, values: Partial<SheetItem>) => {
    if (sheet) update({ ...sheet, items: sheet.items.map((item) => item.id === id ? fit({ ...item, ...values }) : item) })
  }
  const preview = useMemo(() => {
    if (!sheet) return ''
    const draft = delta ? { ...sheet, items: sheet.items.map((item) => item.id === itemId ? fit({ ...item, x: item.x + delta.x, y: item.y + delta.y }) : item) } : sheet
    return drawingSheetSvg(p, analysis, draft, speakers)
  }, [sheet, delta, itemId, p, analysis, speakers])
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
    </div>
    {sheet && <>
      <Field label="Sheet"><select value={sheet.id} onChange={(e) => { setSheet(e.target.value); setItem('') }}>{sheets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      <Field label="Sheet name"><input key={sheet.id} defaultValue={sheet.name} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== sheet.name) update({ ...sheet, name: e.target.value.trim() }) }} /></Field>
      <div className="btns">{kinds.map((kind) => <button key={kind} className="btn small" onClick={() => {
        const item: SheetItem = { id: uid(), kind, plot: 'rigging', x: 20, y: 20, w: kind === 'view' ? 440 : 240, h: kind === 'view' ? 260 : 60, title: kind === 'view' ? 'Rigging plan' : kind === 'dimension' ? 'Dimension' : kind === 'note' ? 'Note' : 'Callout' }
        update({ ...sheet, items: [...sheet.items, item] }); setItem(item.id)
      }}>Add {kind}</button>)}</div>
      <div className="sheet-preview" onPointerDown={(e) => {
        const node = (e.target as Element).closest('[data-sheet-item]')
        const id = node?.getAttribute('data-sheet-item')
        const svg = e.currentTarget.querySelector('svg')
        const matrix = svg?.getScreenCTM()
        if (!id || !matrix?.a || e.button !== 0) return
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
        <div className="btns">{(['x', 'y', 'w', 'h'] as const).map((key, index) => <Field key={key} label={['Sheet X', 'Sheet Y', 'Width', 'Height'][index]}><Num value={active[key]} onChange={(n) => updateItem(active.id, { [key]: n })} /></Field>)}</div>
        {active.kind === 'view' ? <>
          <Field label="View"><select value={active.plot} onChange={(e) => updateItem(active.id, { plot: e.target.value as SheetItem['plot'], title: e.target.options[e.target.selectedIndex].text })}>{plots.map((plot) => <option key={plot}>{plot}</option>)}</select></Field>
          <Field label="View title"><input key={active.id + active.plot} defaultValue={active.title} onBlur={(e) => updateItem(active.id, { title: e.target.value })} /></Field>
          <div className="btns">
            <label className="chk"><input type="checkbox" checked={active.labels ?? true} onChange={(e) => updateItem(active.id, { labels: e.target.checked })} />Labels</label>
            <label className="chk"><input type="checkbox" checked={!!active.legend} onChange={(e) => updateItem(active.id, { legend: e.target.checked })} />Legend</label>
            <button className="btn small" disabled={!selection.length} onClick={() => updateItem(active.id, { detail: [...selection] })}>Use current selection as detail</button>
            {active.detail?.length ? <button className="btn small" onClick={() => updateItem(active.id, { detail: undefined })}>Show whole plan</button> : null}
          </div>
        </> : active.kind === 'dimension' ? (['from', 'to'] as const).map((key) => <Field key={key} label={key === 'from' ? 'From object' : 'To object'}><select value={active[key] ?? ''} onChange={(e) => updateItem(active.id, { [key]: e.target.value })}><option value="">Choose object</option>{p.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>)
          : <Field label="Annotation"><textarea key={active.id} defaultValue={active.text} maxLength={350} onBlur={(e) => updateItem(active.id, { text: e.target.value })} /></Field>}
        <button className="btn small" onClick={() => update({ ...sheet, items: sheet.items.filter((item) => item.id !== active.id) })}>Remove element</button>
      </>}
      <div className="btns">
        <button className="btn" onClick={async () => {
          try { await window.api.libSave('drawing-layout', { name: sheet.name, items: sheet.items.map(({ from, to, detail, ...item }) => item) }); setStatus('Reusable layout saved.') }
          catch (e) { setStatus((e as Error).message) }
        }}>Save as reusable layout</button>
        <button className="btn" onClick={() => { save(sheets.filter((item) => item.id !== sheet.id)); setSheet(''); setItem('') }}>Remove sheet</button>
        <button className="btn primary" onClick={() => useStore.getState().set({ showTools: null, step: 'plot', showExport: true })}>Open PDF export</button>
      </div>
    </>}
    <p role="status">{status}</p>
  </section>
}
