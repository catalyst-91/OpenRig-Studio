import { HardwareSchedulePanel } from './HardwareSchedule'
import { hardwareSchedule } from '../engine/hardwareSchedule'
import { hardwareScheduleSheetCount } from '../export/hardwareSchedule'
import { connectionDetailCount } from '../export/connectionDetails'
import { stageBoxPages } from '../export/stageBoxPatch'
import { PaperworkImport } from './PaperworkImport'
import { attachmentPages } from '../lib/paperwork'
import { PreflightSummary } from './ShowTools'
import { useEffect, useMemo, useState } from 'react'
import { useStore, uid, defaultTitleBlock } from '../lib/store'
import type { TitleBlock, TitleCell, TitleField } from '../lib/types'
import type { Analysis } from '../engine/analysis'
import { hiddenPaperworkObjects, paperworkProject } from '../export/paperworkVisibility'
import { plotSvg, type PlotKind } from '../export/plot'
import { TITLE_FIELDS, titleBlockHtml, instrumentSchedule, hoistReport, trussReport, bridleReport, speakerReport, patchReport, weightSummary, powerSummary } from '../export/reports'
import { PAGES, buildPdfHtml, type PageId } from '../export/pdf'
import { projectionScreens } from '../export/projectionReport'
import { hasLedData } from '../export/ledReports'
import { sheetPaper } from '../engine/viewports'
import { captureViewport } from '../views/Viewport3D'
import { Field, Modal, Num, Txt } from './ui'

export function PlotSide() {
  const set = useStore((s) => s.set)
  return (
    <>
      <div className="btns">
        <button className="btn primary" onClick={() => set({ showExport: true })}>Export PDF set…</button>
        <button className="btn" onClick={() => set({ showTools: 'crew-planning', crewTab: 'layers' })}>Layered review PDF…</button>
        <button className="btn" onClick={() => set({ showTools: 'spec-review' })}>Equipment spec review…</button>
        <button className="btn" onClick={() => set({ showTools: 'issue' })}>Issue show pack…</button>
        <button className="btn" onClick={() => set({ showTools: 'scale' })}>Print-scale proof…</button>
        <button className="btn" onClick={() => set({ showTools: 'drawings' })}>Drawing sheets…</button>
        <button className="btn" onClick={() => set({ showTools: 'preflight' })}>Show paperwork tools…</button>
      </div>
      <PaperworkImport />
      <TitleBlockEditor />
    </>
  )
}

function TitleBlockEditor() {
  const tb = useStore((s) => s.project.titleBlock)
  const commit = useStore((s) => s.commit)
  const [cell, setCell] = useState<string | null>(null)
  const setTB = (fn: (t: TitleBlock) => void) => commit((p) => fn(p.titleBlock))
  const uploadLogo = async () => {
    const f = await window.api.openFiles([{ name: 'Logo', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp'] }])
    if (!f[0]) return
    const ext = f[0].name.split('.').pop()!.toLowerCase()
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    let bin = ''
    const bytes: Uint8Array = f[0].data
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    setTB((t) => (t.logo = `data:${mime};base64,${btoa(bin)}`))
  }
  const [tplName, setTplName] = useState('')
  const [saved, setSaved] = useState<Record<string, TitleBlock>>({})
  useEffect(() => {
    window.api.libLoad('titleblocks').then((x: Record<string, TitleBlock> | null) => setSaved(x ?? {}))
  }, [])
  const saveTemplate = async () => {
    const name = tplName.trim() || tb.values.company || 'My title block'
    const all = { ...saved, [name]: tb }
    await window.api.libSave('titleblocks', all)
    setSaved(all)
    useStore.getState().setStatus(`Saved title block template "${name}"`)
  }
  const loadTemplate = (name: string) => {
    if (saved[name]) setTB((t) => Object.assign(t, { ...saved[name], values: { ...saved[name].values, ...pickShow(t.values) } }))
  }
  const c = tb.custom
  const sel = c.cells.find((x) => x.id === cell)
  const setCellP = (patch: Partial<TitleCell>) => setTB((t) => { const x = t.custom.cells.find((k) => k.id === cell); if (x) Object.assign(x, patch) })
  return (
    <>
      <div className="section">
        <h4>Title block</h4>
        <Field label="Template">
          <select value={tb.template} onChange={(e) => setTB((t) => (t.template = e.target.value as TitleBlock['template']))}>
            <option value="standard">Standard (bottom)</option>
            <option value="strip">Compact strip</option>
            <option value="sidebar">Sidebar (right)</option>
            <option value="custom">Custom layout</option>
          </select>
        </Field>
        <div className="btns">
          <button className="btn small" onClick={uploadLogo}>{tb.logo ? 'Replace logo…' : 'Upload logo…'}</button>
          {tb.logo && <button className="btn small" onClick={() => setTB((t) => (t.logo = undefined))}>Remove logo</button>}
        </div>
        <Field label="Save as"><div className="row"><input type="text" placeholder="Template name" value={tplName} onChange={(e) => setTplName(e.target.value)} /><button className="btn small" style={{ flex: 'none' }} onClick={saveTemplate}>Save</button></div></Field>
        {Object.keys(saved).length > 0 && (
          <Field label="Load">
            <select value="" onChange={(e) => e.target.value && loadTemplate(e.target.value)}>
              <option value="">Saved templates…</option>
              {Object.keys(saved).map((n) => <option key={n}>{n}</option>)}
            </select>
          </Field>
        )}
        {tb.logo && <img src={tb.logo} style={{ maxWidth: 140, maxHeight: 50, background: '#fff', padding: 4, marginBottom: 6 }} />}
      </div>
      <div className="section">
        <h4>Details</h4>
        {TITLE_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <Txt value={tb.values[f.key] ?? ''} onChange={(v) => setTB((t) => (t.values[f.key] = v))} />
          </Field>
        ))}
      </div>
      {tb.template === 'custom' && (
        <div className="section">
          <h4>Custom layout</h4>
          <Field label="Grid"><div className="row"><Num value={c.cols} min={1} max={12} onChange={(cols) => setTB((t) => (t.custom.cols = cols))} /><Num value={c.rows} min={1} max={8} onChange={(rows) => setTB((t) => (t.custom.rows = rows))} /></div></Field>
          <Field label="Placement">
            <select value={c.placement} onChange={(e) => setTB((t) => (t.custom.placement = e.target.value as 'bottom' | 'right'))}>
              <option value="bottom">Bottom of sheet</option>
              <option value="right">Right side of sheet</option>
            </select>
          </Field>
          <div className="cellgrid" style={{ gridTemplateColumns: `repeat(${c.cols}, 1fr)`, gridTemplateRows: `repeat(${c.rows}, auto)` }}>
            {c.cells.map((x) => (
              <div key={x.id} className={cell === x.id ? 'on' : ''} style={{ gridColumn: `${x.col} / span ${x.colSpan}`, gridRow: `${x.row} / span ${x.rowSpan}` }} onClick={() => setCell(x.id)}>
                {x.field === 'logo' ? 'LOGO' : x.label || x.field}
              </div>
            ))}
          </div>
          <div className="btns">
            <button className="btn small" onClick={() => { const id = uid(); setTB((t) => t.custom.cells.push({ id, field: 'text', label: 'Label', text: '', col: 1, row: t.custom.rows, colSpan: 1, rowSpan: 1, size: 8 })); setCell(id) }}>Add cell</button>
            <button className="btn small" onClick={() => setTB((t) => (t.custom = defaultTitleBlock().custom))}>Reset layout</button>
          </div>
          {sel && (
            <div className="card">
              <Field label="Shows">
                <select value={sel.field ?? 'text'} onChange={(e) => setCellP({ field: e.target.value as TitleCell['field'] })}>
                  <option value="logo">Company logo</option>
                  <option value="text">Fixed text</option>
                  <option value="pageTitle">Drawing / page title</option>
                  <option value="sheet">Sheet number</option>
                  {TITLE_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </Field>
              <Field label="Label"><Txt value={sel.label} onChange={(label) => setCellP({ label })} /></Field>
              {sel.field === 'text' && <Field label="Text"><Txt value={sel.text ?? ''} onChange={(text) => setCellP({ text })} /></Field>}
              <Field label="Column / row"><div className="row"><Num value={sel.col} min={1} max={c.cols} onChange={(col) => setCellP({ col })} /><Num value={sel.row} min={1} max={c.rows} onChange={(row) => setCellP({ row })} /></div></Field>
              <Field label="Span cols / rows"><div className="row"><Num value={sel.colSpan} min={1} max={c.cols} onChange={(colSpan) => setCellP({ colSpan })} /><Num value={sel.rowSpan} min={1} max={c.rows} onChange={(rowSpan) => setCellP({ rowSpan })} /></div></Field>
              <Field label="Text size"><Num value={sel.size} unit="pt" min={5} max={24} onChange={(size) => setCellP({ size })} /></Field>
              <label className="chk"><input type="checkbox" checked={!!sel.bold} onChange={(e) => setCellP({ bold: e.target.checked })} /> Bold</label>
              <div className="btns"><button className="btn small danger" onClick={() => { setTB((t) => (t.custom.cells = t.custom.cells.filter((k) => k.id !== cell))); setCell(null) }}>Delete cell</button></div>
            </div>
          )}
        </div>
      )}
      <div className="section">
        <h4>Preview</h4>
        <div className="tb-preview" dangerouslySetInnerHTML={{ __html: titleBlockHtml(tb, 'Lighting Plot', '1 of 6') }} />
      </div>
    </>
  )
}

const pickShow = (v: TitleBlock['values']) => {
  const keep: TitleField[] = ['show', 'venue', 'address', 'client', 'date', 'loadInDate', 'revision', 'drawingNo']
  return Object.fromEntries(keep.filter((k) => v[k]).map((k) => [k, v[k]]))
}

// ---------------- center: drawings & paperwork ----------------
export function PlotCenter({ analysis }: { analysis: Analysis }) {
  const [tab, setTab] = useState<PlotKind | 'paperwork'>('lighting')
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const svg = useMemo(() => (tab === 'paperwork' ? '' : plotSvg(p, analysis, { kind: tab, width: 1400, height: 860, labels: true, legend: true }, user)), [p, analysis, tab, user])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <div className="viewbar">
        <div className="seg">
          {(['lighting', 'rigging', 'audio', 'front', 'side', 'paperwork'] as const).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{{ lighting: 'Lighting plot', rigging: 'Rigging plot', audio: 'Audio plan', front: 'Front elevation', side: 'Side elevation', paperwork: 'Paperwork' }[t]}</button>
          ))}
        </div>
      </div>
      {tab === 'paperwork' ? (
        <div className="doc-view">
          <HardwareSchedulePanel analysis={analysis} />
          {[
            ['Instrument schedule', instrumentSchedule(p)],
            ['Hoist & rig point report', hoistReport(p, analysis)],
            ['Truss structural report', trussReport(p, analysis)],
            ['Bridle & steel report', bridleReport(p, analysis)],
            ['Speaker array report', speakerReport(p, user)],
            ['DMX patch', patchReport(p)],
            ['Weight summary', weightSummary(p, analysis, user)],
            ['Power summary', powerSummary(p)]
          ].map(([t, html]) => (
            <div key={t} className="sheet"><h2>{t}</h2><div dangerouslySetInnerHTML={{ __html: html }} /></div>
          ))}
        </div>
      ) : (
        <div className="doc-view"><div className="sheet" style={{ padding: 0 }} dangerouslySetInnerHTML={{ __html: svg }} /></div>
      )}
    </div>
  )
}

// ---------------- PDF export modal ----------------
export function PdfExportModal({ analysis }: { analysis: Analysis }) {
  const set = useStore((s) => s.set)
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const [pages, setPages] = useState<Set<PageId>>(() => new Set<PageId>(p.drafting?.defaultPages ?? ['lighting', 'rigging', 'front', '3d-iso', 'schedule', 'hoists', 'truss', 'weights', 'hardware-schedule', ...(p.drafting?.sheets?.length ? ['custom-drawings'] as PageId[] : []), ...(hasLedData(p) ? (['led-build', 'led-data', 'led-power'] as PageId[]) : [])]))
  const attached = attachmentPages(p.paperwork)
  const [chosenAttachments, setChosenAttachments] = useState(() => new Set(attached.map((item) => item.id)))
  const included = attached.filter((item) => chosenAttachments.has(item.id))
  const [busy, setBusy] = useState(false)
  const [size, setSize] = useState<'A3' | 'A4'>(p.drafting?.sheets?.length ? sheetPaper(p) : 'A3')
  const toggle = (id: PageId) => setPages((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const groups = ['Drawings', '3D views', 'Paperwork'] as const
  const exclusions = useMemo(() => hiddenPaperworkObjects(p), [p])
  const printable = useMemo(() => paperworkProject(p, exclusions), [p, exclusions])
  const [objectSearch, setObjectSearch] = useState('')
  const led = hasLedData(printable)
  const stageOuts = stageBoxPages(printable).length
  const connectionSheets = connectionDetailCount(printable)
  const hardwareSheets = useMemo(() => hardwareScheduleSheetCount(hardwareSchedule(printable, analysis)), [printable, analysis])
  const available = (page: (typeof PAGES)[number]) => page.needs === 'hardware' ? hardwareSheets > 0 : page.needs === 'connections' ? connectionSheets > 0 : page.needs === 'custom-drawings' ? !!p.drafting?.sheets?.length : page.needs === 'led' ? led : page.needs === 'projection' ? projectionScreens(printable).length > 0 : page.needs === 'speaker' ? printable.objects.some((o) => o.kind === 'speaker') : page.needs === 'stagebox' ? stageOuts > 0 : true
  const count = [...pages].filter((id) => PAGES.some((page) => page.id === id && available(page))).reduce((sum, id) => sum + (id === 'custom-drawings' ? p.drafting?.sheets?.length ?? 0 : id === 'signal-schematic' ? p.preview?.schematics?.length || 1 : id === 'stagebox-outs' ? stageOuts : id === 'connection-details' ? connectionSheets : id === 'hardware-schedule' ? hardwareSheets : 1), included.length)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true)
    setError('')
    const st = useStore.getState()
    const prevView = st.camView
    try {
      const order = PAGES.filter((page) => available(page) && pages.has(page.id)).map((page) => page.id)
      const images: Partial<Record<PageId, string>> = {}
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      if (order.some((id) => id.startsWith('3d'))) {
        st.set({ paperworkCaptureIds: exclusions })
        await wait(150)
        if (pages.has('3d-current')) images['3d-current'] = captureViewport() ?? undefined
        for (const [id, v] of [['3d-iso', 'persp'], ['3d-front', 'front'], ['3d-top', 'top']] as const) {
          if (!pages.has(id)) continue
          st.set({ camView: v })
          await wait(450)
          images[id] = captureViewport() ?? undefined
        }
        st.set({ camView: prevView })
      }
      const html = buildPdfHtml(p, analysis, order, images, user, included, size)
      const out = await window.api.savePdf(`${p.name || 'Show'} – drawings.pdf`, html, true, size)
      if (out) st.set({ showExport: false, status: `Saved PDF: ${out}` })
    } catch (cause) {
      setError(`PDF export failed. ${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      st.set({ camView: prevView, paperworkCaptureIds: undefined })
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Export PDF set"
      onClose={() => set({ showExport: false })}
      footer={
        <>
          <span className="hint" style={{ margin: 0 }}>{count} page{count === 1 ? '' : 's'}. Each page gets the title block with its name and sheet number.</span>
          <div className="row" style={{ flex: 'none' }}>
            <select value={size} onChange={(e) => setSize(e.target.value as 'A3' | 'A4')} style={{ width: 150 }}><option value="A3">A3 landscape</option><option value="A4">A4 landscape</option></select>
            <button className="btn" onClick={() => set({ showExport: false })}>Cancel</button>
            <button className="btn primary" disabled={busy || !count} onClick={run}>{busy ? 'Building…' : 'Export PDF'}</button>
          </div>
        </>
      }
    >
      {error && <p className="bad" role="alert">{error}</p>}
      {pages.has('custom-drawings') && !!p.drafting?.sheets?.length && size !== sheetPaper(p) && <p className="warn">Your drawing sheets are scaled for {sheetPaper(p)}. On {size} they print at a different size and cannot be measured with a scale rule.</p>}
      <div className="cols3">
        <PreflightSummary compact />
        {groups.map((g) => (
          <div key={g}>
            <div className="row" style={{ marginBottom: 4 }}>
              <h4 style={{ margin: 0, fontSize: 11, color: 'var(--text-dim)', textTransform: 'uppercase' }}>{g}</h4>
              <button className="btn small" style={{ flex: 'none' }} onClick={() => setPages((s) => { const n = new Set(s); const ids = PAGES.filter((x) => x.group === g && available(x)).map((x) => x.id); const all = ids.every((i) => n.has(i)); ids.forEach((i) => (all ? n.delete(i) : n.add(i))); return n })}>All / none</button>
            </div>
            {PAGES.filter((x) => x.group === g && available(x)).map((x) => (
              <label key={x.id} className="chk"><input type="checkbox" checked={pages.has(x.id)} onChange={() => toggle(x.id)} /> {x.title}</label>
            ))}
            {g === 'Paperwork' && !led && <p className="hint">LED build, data and power cabling pages appear once a screen is built as an LED wall.</p>}
          </div>
        ))}
      </div>
      <details className="section">
        <summary>Objects in paperwork · {p.objects.filter((o) => o.hideFromPaperwork).length} excluded</summary>
        <input aria-label="Filter paperwork objects" placeholder="Find an object…" value={objectSearch} onChange={(event) => setObjectSearch(event.target.value)} />
        <div style={{ maxHeight: 200, overflowY: 'auto' }}>
          {p.objects.filter((o) => !(o.kind === 'fixture' && o.effectFixtureFor) && o.name.toLowerCase().includes(objectSearch.toLowerCase())).map((o) =>
            <label key={o.id} className="chk"><input type="checkbox" disabled={busy} checked={!o.hideFromPaperwork} onChange={(event) =>
              useStore.getState().updateObj(o.id, { hideFromPaperwork: !event.target.checked || undefined })} /> {o.name} <span className="hint">{o.layer}</span></label>)}
        </div>
      </details>
      {!!attached.length && <div className="section">
        <h4>Imported paperwork</h4>
        <button className="btn small" onClick={() => setChosenAttachments(included.length === attached.length ? new Set() : new Set(attached.map((item) => item.id)))}>All / none</button>
        {attached.map((item) => <label key={item.id} className="chk">
          <input type="checkbox" checked={chosenAttachments.has(item.id)} onChange={() => setChosenAttachments((ids) => {
            const next = new Set(ids)
            if (next.has(item.id)) next.delete(item.id)
            else next.add(item.id)
            return next
          })} /> {item.name}{item.total > 1 ? ' · page ' + item.page : ''}
        </label>)}
      </div>}
    </Modal>
  )
}
