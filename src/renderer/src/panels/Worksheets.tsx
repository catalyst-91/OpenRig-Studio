import { useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { SHEET_SIZE, type DraftingData } from '../engine/drawingSheets'
import { buildWorksheet, canEdit, editWorksheet, fieldLabel, fieldsFor, FILTERS, LABEL_SOURCE, LEGEND_PRESETS, sheetContext, SOURCES, WORKSHEET_PRESETS, worksheetCsv, type FieldId, type LabelLegend, type LegendSlot, type Worksheet, type WorksheetFilter, type WorksheetSource } from '../engine/worksheets'
import { uid, useStore } from '../lib/store'
import { Field, Txt } from './ui'

const PAGE = 100
const write = (fn: (d: DraftingData) => void) => useStore.getState().commit((p) => { fn(p.drafting ??= {}) })
const FieldSelect = ({ source, value, none, label, onChange }: { source: WorksheetSource; value?: FieldId; none?: string; label: string; onChange: (id?: FieldId) => void }) =>
  <select aria-label={label} value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as FieldId | undefined)}>{none && <option value="">{none}</option>}{fieldsFor(source, useStore.getState().project).map((id) => <option key={id} value={id}>{fieldLabel(id)}</option>)}</select>

function Setup({ w }: { w: Worksheet }) {
  const set = (patch: Partial<Worksheet>) => write((d) => { d.worksheets = d.worksheets?.map((x) => x.id === w.id ? { ...x, ...patch } : x) })
  const filters = w.filters ?? [], setFilter = (i: number, patch: Partial<WorksheetFilter>) => set({ filters: filters.map((f, n) => n === i ? { ...f, ...patch } : f) })
  const move = (i: number, by: number) => { const columns = [...w.columns]; [columns[i], columns[i + by]] = [columns[i + by], columns[i]]; set({ columns }) }
  return <div className="sheet-cols"><div>
    <Field label="Name"><Txt value={w.name} onChange={(name) => name.trim() && set({ name: name.trim() })} /></Field>
    <Field label="Records"><select value={w.source} onChange={(e) => {
      const source = e.target.value as WorksheetSource, fields = fieldsFor(source, useStore.getState().project), keep = (id?: FieldId) => id && fields.includes(id) ? id : undefined
      set({ source, columns: w.columns.some(keep) ? w.columns.filter(keep) : fields.slice(0, 4), editable: w.editable.filter((id) => keep(id) && canEdit(id, source)), filters: filters.filter((f) => keep(f.field)), groupBy: keep(w.groupBy), sort: keep(w.sort) })
    }}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
    <Field label="Group by"><FieldSelect label="Group by" source={w.source} value={w.groupBy} none="No groups" onChange={(groupBy) => set({ groupBy })} /></Field>
    <Field label="Sort by"><div className="row"><FieldSelect label="Sort by" source={w.source} value={w.sort} none="Drawing order" onChange={(sort) => set({ sort })} /><label className="chk"><input type="checkbox" checked={!!w.descending} onChange={(e) => set({ descending: e.target.checked || undefined })} />Reverse</label></div></Field>
    <label className="chk"><input type="checkbox" checked={!!w.totals} onChange={(e) => set({ totals: e.target.checked })} />Show totals</label>
    <h4>Filters</h4>
    {filters.map((f, i) => <div key={i} className="ws-filter"><FieldSelect label="Filter field" source={w.source} value={f.field} onChange={(field) => field && setFilter(i, { field })} />
      <select aria-label="Filter test" value={f.op} onChange={(e) => setFilter(i, { op: e.target.value as WorksheetFilter['op'] })}>{Object.entries(FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {f.op !== 'blank' && f.op !== 'filled' ? <Txt value={f.value} onChange={(value) => setFilter(i, { value })} /> : <span />}
      <button className="btn small" aria-label="Remove filter" onClick={() => set({ filters: filters.filter((_, n) => n !== i) })}>✕</button></div>)}
    <button className="btn small" onClick={() => set({ filters: [...filters, { field: fieldsFor(w.source)[0], op: 'contains', value: '' }] })}>Add filter</button>
  </div><div>
    <h4>Columns</h4>
    <table className="draft-table ws-columns"><thead><tr><th>Field</th><th>Can edit here</th><th /></tr></thead><tbody>{w.columns.map((id, i) => <tr key={id}><td>{fieldLabel(id)}</td>
      <td>{canEdit(id, w.source) ? <input type="checkbox" aria-label={'Allow editing ' + fieldLabel(id)} checked={w.editable.includes(id)} onChange={(e) => set({ editable: e.target.checked ? [...w.editable, id] : w.editable.filter((x) => x !== id) })} /> : <span className="hint">Calculated</span>}</td>
      <td><div className="btns"><button className="btn small" aria-label="Move left" disabled={!i} onClick={() => move(i, -1)}>↑</button><button className="btn small" aria-label="Move right" disabled={i === w.columns.length - 1} onClick={() => move(i, 1)}>↓</button><button className="btn small" aria-label="Remove column" disabled={w.columns.length === 1} onClick={() => set({ columns: w.columns.filter((x) => x !== id), editable: w.editable.filter((x) => x !== id) })}>✕</button></div></td></tr>)}</tbody></table>
    <select aria-label="Add a column" value="" onChange={(e) => set({ columns: [...w.columns, e.target.value as FieldId] })}><option value="">Add a column…</option>{fieldsFor(w.source, useStore.getState().project).filter((id) => !w.columns.includes(id)).map((id) => <option key={id} value={id}>{fieldLabel(id)}</option>)}</select>
  </div></div>
}

function Table({ w }: { w: Worksheet }) {
  const p = useStore((s) => s.project), speakers = useStore((s) => s.library.userSpeakers)
  const [start, setStart] = useState(0), [message, setMessage] = useState('')
  const built = useMemo(() => buildWorksheet(sheetContext(p, analyse(p, speakers), speakers), w), [p, speakers, w])
  const rows = built.groups.flatMap((g) => g.rows.map((r, i) => ({ r, g, first: i === 0, last: i === g.rows.length - 1 }))), at = start < rows.length ? start : 0
  const edit = (row: string, id: FieldId, value: string) => {
    try {
      const s = useStore.getState(), draft = editWorksheet(s.project, w, row, id, value)
      s.commit((next) => { next.objects = draft.objects; next.production = draft.production }); setMessage('')
    } catch (e) { setMessage((e as Error).message) }
  }
  const totals = (cells: string[], label: string) => w.totals && cells.some(Boolean) && <tr className="ws-total">{cells.map((c, i) => <td key={i}>{c || (i ? '' : label)}</td>)}</tr>
  return <>
    <div className="btns"><span>{built.count} {built.count === 1 ? 'record' : 'records'}</span>
      {rows.length > PAGE && <><button className="btn small" disabled={!at} onClick={() => setStart(at - PAGE)}>Previous</button><button className="btn small" disabled={at + PAGE >= rows.length} onClick={() => setStart(at + PAGE)}>Next</button><span>{at + 1}–{Math.min(at + PAGE, rows.length)}</span></>}
      <button className="btn small" disabled={!rows.length} onClick={async () => {
        try { if (await window.api.saveFile(p.name + ' - ' + w.name + '.csv', [{ name: 'CSV', extensions: ['csv'] }], worksheetCsv(built, !!w.groupBy))) setMessage('Saved ' + w.name + '.') } catch (e) { setMessage((e as Error).message) }
      }}>Export CSV…</button>
      <button className="btn small" onClick={() => {
        write((d) => { (d.sheets ??= []).push({ id: uid(), name: w.name, items: [{ id: uid(), kind: 'worksheet', worksheetId: w.id, title: w.name, x: 10, y: 10, w: SHEET_SIZE.w - 20, h: SHEET_SIZE.h - 20 }] }) })
        setMessage('Added a drawing sheet with this table.')
      }}>Put on a new sheet</button></div>
    <p role="status" className="sheet-status">{message}</p>
    <div className="draft-scroll"><table className="draft-table"><thead><tr>{built.columns.map((id) => <th key={id}>{fieldLabel(id)}</th>)}</tr></thead>
      <tbody>{rows.slice(at, at + PAGE).flatMap(({ r, g, first, last }, n) => [
        g.name && (first || !n) && <tr key={'g' + g.name} className="ws-group"><td colSpan={built.columns.length}>{g.name} · {g.rows.length}</td></tr>,
        <tr key={r.id}>{built.columns.map((id, i) => { const value = String(r.values[i] ?? ''); return <td key={id}>{w.editable.includes(id) && canEdit(id, w.source)
          ? <input type="text" key={value} aria-label={fieldLabel(id)} defaultValue={value} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} onBlur={(e) => { const entered = e.target.value; if (entered !== value) { e.target.value = value; edit(r.id, id, entered) } }} /> : r.cells[i]}</td> })}</tr>,
        g.name && last && <TotalRow key={'t' + g.name} row={totals(g.totals, 'Subtotal')} />
      ])}</tbody>{at + PAGE >= rows.length && <tfoot>{totals(built.totals, 'Total')}</tfoot>}</table></div>
  </>
}
const TotalRow = ({ row }: { row: React.ReactNode }) => <>{row}</>

const TARGETS = { fixture: 'Lighting fixtures', hoist: 'Motors', truss: 'Truss' } as const
function Legends() {
  const legends = useStore((s) => s.project.drafting?.legends) ?? []
  const set = (id: string, patch: Partial<LabelLegend>) => write((d) => { d.legends = d.legends?.map((l) => l.id === id ? { ...l, ...patch } : l) })
  return <section className="section"><h4>Label legends</h4>
    <p className="hint">A legend sets what is printed beside each symbol. Choose it on any plan or elevation in Drawing sheets.</p>
    {legends.map((l) => { const slot = (i: number, patch: Partial<LegendSlot>) => set(l.id, { slots: l.slots.map((s, n) => n === i ? { ...s, ...patch } : s) }); return <details key={l.id} className="section"><summary>{l.name} · {TARGETS[l.target]}</summary>
      <Field label="Name"><Txt value={l.name} onChange={(name) => name.trim() && set(l.id, { name: name.trim() })} /></Field>
      {l.slots.map((s, i) => <div key={i} className="ws-filter"><FieldSelect label="Label field" source={LABEL_SOURCE[l.target]} value={s.field} onChange={(field) => field && slot(i, { field })} />
        <select aria-label="Label place" value={s.place} onChange={(e) => slot(i, { place: e.target.value as LegendSlot['place'] })}><option value="above">Above</option><option value="below">Below</option><option value="left">Left</option><option value="right">Right</option></select>
        <select aria-label="Label outline" value={s.shape} onChange={(e) => slot(i, { shape: e.target.value as LegendSlot['shape'] })}><option value="none">No outline</option><option value="circle">Circle</option><option value="box">Box</option></select>
        <button className="btn small" aria-label="Remove label field" onClick={() => set(l.id, { slots: l.slots.filter((_, n) => n !== i) })}>✕</button></div>)}
      <div className="btns"><button className="btn small" onClick={() => set(l.id, { slots: [...l.slots, { field: 'name', place: 'below', shape: 'none' }] })}>Add field</button>
        <button className="btn small" onClick={() => write((d) => { d.legends = d.legends?.filter((x) => x.id !== l.id) })}>Remove legend</button></div>
    </details> })}
    <div className="btns">{LEGEND_PRESETS.map((preset) => <button key={preset.name} className="btn small" onClick={() => write((d) => { (d.legends ??= []).push({ ...structuredClone(preset), id: uid() }) })}>Add {preset.name.toLowerCase().replace(/^id/, 'ID')} ({TARGETS[preset.target].toLowerCase()})</button>)}</div>
  </section>
}

export function Worksheets() {
  const drafting = useStore((s) => s.project.drafting), list = drafting?.worksheets ?? []
  const [id, setId] = useState(''), [message, setMessage] = useState('')
  const w = list.find((x) => x.id === id) ?? list[0]
  return <><section className="section"><h4>Worksheets</h4>
    <p className="hint">Worksheets read the model, so moves, patch changes and renumbering show up here and on every sheet that uses them.</p>
    <div className="btns">{WORKSHEET_PRESETS.map((preset) => <button key={preset.name} className="btn" onClick={() => { const next = { ...structuredClone(preset), id: uid() }; write((d) => { (d.worksheets ??= []).push(next) }); setId(next.id) }}>{preset.name}</button>)}</div>
    <div className="btns">
      <button className="btn small" disabled={!list.length && !drafting?.legends?.length} onClick={async () => { try { await window.api.libSave('worksheets', { worksheets: list, legends: drafting?.legends ?? [] }); setMessage('Saved. Other shows can add these.') } catch (e) { setMessage((e as Error).message) } }}>Save all for other shows</button>
      <button className="btn small" onClick={async () => {
        try {
          const saved = await window.api.libLoad('worksheets') as Pick<DraftingData, 'worksheets' | 'legends'> | null
          const fresh = <T extends { id: string }>(from: T[] | undefined, have: T[] | undefined) => (Array.isArray(from) ? from : []).filter((x) => !have?.some((y) => y.id === x.id))
          const worksheets = fresh(saved?.worksheets, drafting?.worksheets), legends = fresh(saved?.legends, drafting?.legends)
          if (!worksheets.length && !legends.length) return setMessage('Nothing new to add.')
          write((d) => { d.worksheets = [...d.worksheets ?? [], ...worksheets]; d.legends = [...d.legends ?? [], ...legends] }); setMessage('Added ' + worksheets.length + ' worksheets and ' + legends.length + ' legends.')
        } catch (e) { setMessage((e as Error).message) }
      }}>Add saved</button><span role="status">{message}</span></div>
    {w && <><Field label="Worksheet"><div className="row"><select value={w.id} onChange={(e) => setId(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <button className="btn small" onClick={() => write((d) => { d.worksheets = d.worksheets?.filter((x) => x.id !== w.id) })}>Remove</button></div></Field>
      <Table key={w.id} w={w} /><details className="section"><summary>Columns, filters and groups</summary><Setup w={w} /></details></>}
  </section><Legends /></>
}
