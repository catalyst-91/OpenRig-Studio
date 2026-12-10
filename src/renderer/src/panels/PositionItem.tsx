import { useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { SHEET_SIZE, type SheetItem } from '../engine/drawingSheets'
import { flattenPosition, moveStation, numberPosition } from '../engine/rigPosition'
import { SCALES } from '../engine/viewports'
import { sheetContext } from '../engine/worksheets'
import { positionHeight } from '../export/positionSheet'
import { useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, MM, Num, Txt } from './ui'

/** Settings for a truss shop drawing, with the edits that write back to the model. */
export function PositionItem({ item, updateItem, onStatus }: { item: SheetItem; updateItem: (id: string, v: Partial<SheetItem>) => void; onStatus: (s: string) => void }) {
  const p = useStore((s) => s.project), speakers = useStore((s) => s.library.userSpeakers)
  const trusses = p.objects.filter((o) => o.kind === 'truss' && o.piece !== 'cube'), truss = trusses.find((t) => t.id === item.trussId)
  const context = useMemo(() => sheetContext(p, analyse(p, speakers), speakers), [p, speakers])
  const pos = useMemo(() => truss && flattenPosition(p, context.analysis, truss.id, !item.single), [p, context, truss, item.single])
  const need = useMemo(() => positionHeight(context, item), [context, item])
  const [from, setFrom] = useState<'left' | 'right'>('left'), [start, setStart] = useState(1), [name, setName] = useState('')
  const apply = (make: () => Project, done: string) => { try { const draft = make(); useStore.getState().commit((next) => { next.objects = draft.objects }); onStatus(done) } catch (e) { onStatus((e as Error).message) } }
  const mounted = pos?.items.filter((i) => i.mounted) ?? []
  return <div className="sheet-cols"><div>
    <Field label="Truss"><select value={truss?.id ?? ''} onChange={(e) => updateItem(item.id, { trussId: e.target.value, title: trusses.find((t) => t.id === e.target.value)?.name })}>{!truss && <option value="">Choose a truss</option>}{trusses.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
    <Field label="Drawing title"><Txt value={item.title ?? ''} onChange={(title) => updateItem(item.id, { title })} /></Field>
    <Field label="Scale"><select value={item.scale ?? ''} onChange={(e) => updateItem(item.id, { scale: Number(e.target.value) || undefined })}><option value="">Fit to frame</option>{SCALES.map((s) => <option key={s} value={s}>1:{s}</option>)}</select></Field>
    <div className="btns"><label className="chk"><input type="checkbox" checked={!item.single} onChange={(e) => updateItem(item.id, { single: !e.target.checked || undefined })} />Include joined trusses</label>
      <label className="chk"><input type="checkbox" checked={item.schedule !== false} onChange={(e) => updateItem(item.id, { schedule: e.target.checked })} />Station list</label></div>
    {!!p.drafting?.legends?.length && <div className="btns"><span>Label legends</span>{p.drafting.legends.map((l) => <label key={l.id} className="chk"><input type="checkbox" checked={!!item.legendIds?.includes(l.id)} onChange={(e) => updateItem(item.id, { legendIds: e.target.checked ? [...(item.legendIds ?? []).filter((id) => p.drafting?.legends?.find((x) => x.id === id)?.target !== l.target), l.id] : item.legendIds?.filter((id) => id !== l.id) })} />{l.name}</label>)}</div>}
    {need && need.full > item.h && <div className="btns"><span className="warn">{need.drawing > item.h ? 'The drawing is taller than its frame.' : 'The station list is longer than the frame.'}</span>
      {need.full <= SHEET_SIZE.h ? <button className="btn small" onClick={() => updateItem(item.id, { h: need.full })}>Enlarge frame</button> : need.drawing <= SHEET_SIZE.h && <button className="btn small" onClick={() => updateItem(item.id, { schedule: false, h: Math.max(item.h, need.drawing + 4) })}>Hide the list</button>}</div>}
  </div>{pos && <div>
    <h4>Number the lighting units</h4>
    <div className="row"><Field label="From"><select value={from} onChange={(e) => setFrom(e.target.value as 'left' | 'right')}><option value="left">Left of drawing</option><option value="right">Right of drawing</option></select></Field><Field label="First unit"><Num value={start} min={1} onChange={setStart} /></Field></div>
    <Field label="Position name"><Txt value={name} placeholder="Keep current names" onChange={setName} /></Field>
    <button className="btn small" onClick={() => apply(() => numberPosition(p, pos, { from, start, name }).draft, 'Units numbered. Plans, worksheets and exports use the new numbers.')}>Number units</button>
    {!!mounted.length && <details className="section"><summary>Move items along the truss · {mounted.length}</summary>
      <p className="hint">Stations are measured from the end marked 0. Changing one moves the item in 3D and updates its loads.</p>
      <div className="draft-scroll">{mounted.map((i) => <Field key={i.id} label={i.label + ' · ' + i.truss.name}><MM value={i.station} onChange={(s) => apply(() => moveStation(p, i.id, s), i.label + ' moved.')} /></Field>)}</div></details>}
  </div>}</div>
}
