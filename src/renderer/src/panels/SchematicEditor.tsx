import { useRef, useState, type PointerEvent } from 'react'
import { SHEET, type SchematicNode, type SchematicPage } from '../engine/schematic'
import { editedSchematicReport, schematicSvg } from '../export/schematicPage'
import { fieldPdf } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import { Field, Num, Txt } from './ui'

export function SchematicEditor() {
  const { project, commit } = useStore()
  const pages = project.preview?.schematics ?? []
  const [pageId, setPage] = useState('')
  const [objectId, choose] = useState('')
  const [selected, select] = useState('')
  const [draft, setDraft] = useState<SchematicNode>()
  const [message, notify] = useState('')
  const dragging = useRef<{ startX: number; startY: number; scaleX: number; scaleY: number; initial: SchematicNode; latest: SchematicNode } | undefined>(undefined)
  const page = pages.find((item) => item.id === pageId) ?? pages[0]
  const node = page?.nodes.find((item) => item.id === selected)
  const change = (update: (p: SchematicPage) => void) => commit((p) => {
    const sheet = p.preview?.schematics?.find((s) => s.id === page?.id)
    if (sheet) update(sheet)
  })
  const coordinate = (value: number, axis: 'x' | 'y') => Math.max(axis === 'x' ? 120 : 24, Math.min(
    axis === 'x' ? SHEET.width - SHEET.nodeW - 120 : SHEET.height - SHEET.nodeH - 10, Math.round(value)))
  const add = () => {
    if (!page || !objectId || page.nodes.some((item) => item.objectId === objectId)) return
    const id = uid(), position = page.nodes.length
    change((s) => s.nodes.push({ id, objectId, x: coordinate(145 + position % 4 * 178, 'x'), y: coordinate(50 + Math.floor(position % 32 / 4) * 63, 'y') }))
    select(id)
  }
  const pointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !page) return
    const target = (event.target as Element).closest('[data-node]')
    const initial = page.nodes.find((item) => item.id === target?.getAttribute('data-node'))
    const bounds = event.currentTarget.querySelector('svg')?.getBoundingClientRect()
    if (!initial || !bounds?.width || !bounds.height) return
    event.currentTarget.setPointerCapture(event.pointerId)
    select(initial.id)
    dragging.current = { initial, latest: initial, startX: event.clientX, startY: event.clientY, scaleX: SHEET.width / bounds.width, scaleY: SHEET.height / bounds.height }
  }
  const update = (changeNode: Partial<SchematicNode>) => change((p) => {
    const existing = p.nodes.find((item) => item.id === selected)
    if (existing) Object.assign(existing, changeNode)
  })
  return <details className="section" open>
    <summary>Editable schematic sheets</summary>
    <div className="btns">
      <button className="btn" onClick={() => {
        const id = uid()
        commit((p) => { ((p.preview ??= {}).schematics ??= []).push({ id, title: 'Signal sheet ' + (pages.length + 1), kind: '', nodes: [] }) })
        setPage(id); select('')
      }}>New schematic sheet</button>
      <button className="btn primary" disabled={!pages.length} onClick={async () => {
        try {
          await window.api.savePdf(project.name + '-schematics.pdf', fieldPdf(project, pages.map((sheet) => ({
            title: sheet.title, body: editedSchematicReport(project, sheet)
          }))), true, 'A3')
        } catch (error) { notify(String(error)) }
      }}>Export arranged sheets…</button>
    </div>
    {page && <>
      <Field label="Sheet"><select value={page.id} onChange={(e) => { setPage(e.target.value); select('') }}>
        {pages.map((sheet) => <option key={sheet.id} value={sheet.id}>{sheet.title}</option>)}
      </select></Field>
      <Field label="Page title"><Txt value={page.title} onChange={(title) => change((sheet) => { sheet.title = title })} /></Field>
      <Field label="Signals"><select value={page.kind} onChange={(e) => change((sheet) => { sheet.kind = e.target.value })}>
        <option value="">All signals</option>{[...new Set((project.preview?.signals ?? []).map((link) => link.kind))].map((kind) => <option key={kind}>{kind}</option>)}
      </select></Field>
      <div className="row"><select aria-label="Equipment block" value={objectId} onChange={(e) => choose(e.target.value)}>
        <option value="">Choose equipment</option>{project.objects.filter((o) => o.kind !== 'focus').map((item) =>
          <option key={item.id} value={item.id}>{item.name}</option>)}
      </select><button className="btn" disabled={!objectId || page.nodes.some((n) => n.objectId === objectId)} onClick={add}>Add device block</button></div>
      <p className="hint">Drag blocks to arrange the sheet. Blocks with the same rack name are grouped. Signals linked to a block on another sheet show that sheet’s title.</p>
      <div onPointerDown={pointer} onPointerMove={(e) => {
        const drag = dragging.current
        if (!drag) return
        drag.latest = { ...drag.initial, x: coordinate(drag.initial.x + (e.clientX - drag.startX) * drag.scaleX, 'x'),
          y: coordinate(drag.initial.y + (e.clientY - drag.startY) * drag.scaleY, 'y') }
        setDraft(drag.latest)
      }} onPointerUp={() => {
        const latest = dragging.current?.latest
        dragging.current = undefined; setDraft(undefined)
        if (latest) change((sheet) => { sheet.nodes = sheet.nodes.map((item) => item.id === latest.id ? latest : item) })
      }} onPointerCancel={() => { dragging.current = undefined; setDraft(undefined) }}
        dangerouslySetInnerHTML={{ __html: schematicSvg(project, draft ? { ...page, nodes: page.nodes.map((n) => n.id === draft.id ? draft : n) } : page) }} />
      <Field label="Edit block"><select value={selected} onChange={(e) => select(e.target.value)}><option value="">Choose block</option>
        {page.nodes.map((item) => <option key={item.id} value={item.id}>{project.objects.find((o) => o.id === item.objectId)?.name ?? 'Missing object'}</option>)}</select></Field>
      {node && <><Field label="Rack / group"><Txt value={node.rack ?? ''} onChange={(rack) => update({ rack })} /></Field>
        <Field label="Sheet X"><Num value={node.x} onChange={(x) => update({ x: coordinate(x, 'x') })} /></Field>
        <Field label="Sheet Y"><Num value={node.y} onChange={(y) => update({ y: coordinate(y, 'y') })} /></Field>
        <button className="btn small" onClick={() => change((s) => { s.nodes = s.nodes.filter((item) => item.id !== selected) })}>Remove block</button>
      </>}
      <button className="btn small" onClick={() => { commit((p) => { p.preview!.schematics = p.preview?.schematics?.filter((s) => s.id !== page.id) }); setPage(''); select('') }}>Remove sheet</button>
    </>}
    {message && <p role="status">{message}</p>}
  </details>
}
