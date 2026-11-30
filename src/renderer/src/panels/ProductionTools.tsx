import { AutoCable } from './AutoCable'
import { useMemo, useState } from 'react'
import { cableRun, CABLE_TYPES, captureDesign, gearName, pickList, switchDesign, variantMetrics, type CableRoute, type CableType, type StockItem } from '../engine/production'
import { caseLabels, crewSheets, crewTargets, labelSheets, LABEL_SIZES, pickListCsv, routeScheduleCsv } from '../export/productionReports'
import { compareRevision, takeRevision } from '../engine/revisions'
import { uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, MM, Num, Txt } from './ui'

function useFileExport() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const run = async (action: () => Promise<string | null>) => {
    setBusy(true)
    setMessage('')
    try { if (await action()) setMessage('File saved.') }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return { busy, message, run }
}

const saveCsv = (name: string, data: string) => window.api.saveFile(name + '.csv', [{ name: 'CSV', extensions: ['csv'] }], data)
const updateProduction = (fn: (p: NonNullable<Project['production']>) => void) =>
  useStore.getState().commit((p) => fn(p.production ??= {}))

export function CableRoutes() {
  const project = useStore((s) => s.project)
  const selectedId = useStore((s) => s.cableRoute)
  const set = useStore((s) => s.set)
  const save = useFileExport()
  const routes = project.production?.routes ?? []
  const route = routes.find((r) => r.id === selectedId) ?? routes[0]
  const change = (patch: Partial<CableRoute>) => updateProduction((p) => {
    const r = p.routes?.find((r) => r.id === route?.id)
    if (r) {
      Object.assign(r, patch)
      if (r.autoCable) r.autoCable.retained = true
    }
  })
  const result = route && cableRun(project, route)
  const addRoute = () => {
    const id = uid()
    const selected = useStore.getState().selection.map((key) => project.objects.find((o) => o.id === key)).filter((o) => !!o)
    updateProduction((p) => {
      const routes = p.routes ??= []
      let number = routes.length + 1
      while (routes.some((r) => r.name === 'C' + number)) number++
      routes.push({ id, name: 'C' + number, type: 'power', spec: '', from: selected[0]?.name ?? '', to: selected.at(-1)?.name ?? '',
        quantity: 1, slackM: 1, points: selected.map((o) => ({ objectId: o.id, pos: { ...o.pos } })) })
    })
    set({ cableRoute: id })
  }
  return <>
    <div className="btns">
      <button className="btn primary" onClick={addRoute}>New cable route</button>
      <button className="btn" disabled={!routes.length || save.busy} onClick={() => void save.run(() => saveCsv(project.name + '-cable-routes', routeScheduleCsv(project)))}>Route schedule CSV…</button>
    </div>
    <details className="section"><summary>Auto cable existing connections</summary><AutoCable /></details>
    {save.message && <p role="status">{save.message}</p>}
    {route && result && <>
      <Field label="Route"><select value={route.id} onChange={(e) => set({ cableRoute: e.target.value })}>
        {routes.map((r) => <option value={r.id} key={r.id}>{r.name} · {r.from} → {r.to}</option>)}
      </select></Field>
      <div className="production-fields">
        <Field label="Cable ID"><Txt value={route.name} onChange={(name) => change({ name })} /></Field>
        <Field label="Type"><select value={route.type} onChange={(e) => change({ type: e.target.value as CableType, stockM: undefined })}>
          {Object.entries(CABLE_TYPES).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
        </select></Field>
        <Field label="Cable spec"><Txt value={route.spec} placeholder="Connector or cable type" onChange={(spec) => change({ spec })} /></Field>
        <Field label="Quantity"><Num value={route.quantity} min={1} max={1000} onChange={(quantity) => change({ quantity: Math.round(quantity) })} /></Field>
        <Field label="From label"><Txt value={route.from} onChange={(from) => change({ from })} /></Field>
        <Field label="To label"><Txt value={route.to} onChange={(to) => change({ to })} /></Field>
        <Field label="Service slack"><Num value={route.slackM} unit="m" min={0} step={0.1} onChange={(slackM) => change({ slackM })} /></Field>
        <Field label="Run limit"><Num value={route.limitM ?? 0} unit="m" min={0} onChange={(v) => change({ limitM: v || undefined })} /></Field>
        <Field label="Stock sizes (m)" wide><Txt key={route.id + route.type} value={(route.stockM ?? CABLE_TYPES[route.type].stock).join(', ')} onChange={(v) =>
          change({ stockM: v.trim() ? v.split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0) : undefined })
        } /></Field>
      </div>
      <div className="btns">
        <button className="btn" onClick={() => set({ showTools: null, drawingCable: true, cableRoute: route.id, step: 'structural', placing: undefined, measure: false, camView: 'top' })}>Draw waypoints in 3D</button>
        <button className="btn" onClick={() => change({ points: [...route.points, { pos: { ...(result.points.at(-1) ?? { x: 0, y: 0, z: 0 }) } }] })}>Add waypoint</button>
        <button className="btn danger" onClick={() => updateProduction((p) => { p.routes = p.routes?.filter((r) => r.id !== route.id) })}>Remove route</button>
      </div>
      <p className="hint">Click an object to anchor a point, or click the floor and edit its height. Run limit 0 uses no limit. Enter the limit for your cable and system.</p>
      <div className="production-waypoints">
        {route.points.map((point, i) => {
          const obj = project.objects.find((o) => o.id === point.objectId)
          const patchPoint = (next: typeof point) => change({ points: route.points.map((p, j) => j === i ? next : p) })
          return <div key={i} className="row">
            <span>{i + 1}</span>
            <select aria-label={'Waypoint ' + (i + 1) + ' anchor'} value={point.objectId ?? ''} onChange={(e) =>
              patchPoint({ pos: { ...result.points[i] }, objectId: e.target.value || undefined })
            }>
              <option value="">Free point</option>
              {!obj && point.objectId && <option value={point.objectId}>Missing object</option>}
              {project.objects.filter((o) => o.kind !== 'focus').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {obj?.kind === 'truss' && obj.piece !== 'ring' && <select aria-label="Truss anchor" value={point.trussEnd ?? 'centre'} onChange={(e) =>
              patchPoint({ ...point, trussEnd: e.target.value === 'centre' ? undefined : e.target.value === '0' ? 0 : 1 })
            }><option value="centre">Centre</option><option value="0">End A</option><option value="1">End B</option></select>}
            {!point.objectId && <div className="xyz">{(['x', 'y', 'z'] as const).map((axis) =>
              <label key={axis}>{axis.toUpperCase()} <MM value={point.pos[axis]} onChange={(value) => patchPoint({ pos: { ...point.pos, [axis]: value } })} /></label>
            )}</div>}
            <button className="btn small" aria-label={'Remove waypoint ' + (i + 1)} onClick={() => change({ points: route.points.filter((_, j) => j !== i) })}>×</button>
          </div>
        })}
      </div>
      <p><strong>{result.routeM.toFixed(2)} m</strong> route · <strong>{result.requiredM.toFixed(2)} m</strong> including slack
        {result.stockM && !result.lostAnchor ? ' · Pull ' + route.quantity + ' × ' + result.stockM + ' m' : ''}</p>
      {!result.enoughPoints && <p className="warn">Add at least two distinct waypoints.</p>}
      {result.lostAnchor && <p className="bad">A waypoint is linked to a missing object.</p>}
      {result.overLimit && <p className="bad">The required length exceeds the configured run limit.</p>}
      {result.enoughPoints && !result.overLimit && !result.stockM && <p className="warn">No single stock cable fits this route and its limit.</p>}
    </>}
  </>
}

export function EquipmentPick() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const lines = useMemo(() => pickList(project, user), [project, user])
  const save = useFileExport()
  const [query, setQuery] = useState('')
  const change = (id: string, patch: Partial<StockItem>) => updateProduction((p) => {
    const stock = p.stock ??= {}
    stock[id] = { ...stock[id], ...patch }
  })
  return <>
    <div className="btns">
      <button className="btn" disabled={save.busy || !lines.length} onClick={() => void save.run(() => saveCsv(project.name + '-pick-list', pickListCsv(lines, false)))}>Pick list CSV…</button>
      <button className="btn" disabled={save.busy || !lines.some((r) => r.shortage)} onClick={() => void save.run(() => saveCsv(project.name + '-hire-shortages', pickListCsv(lines, true)))}>Hire shortages CSV…</button>
    </div>
    <Field label="Filter equipment"><input value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
    <Field label="Estimate currency"><Txt value={project.production?.currency ?? 'AUD'} onChange={(currency) => updateProduction((p) => { p.currency = currency })} /></Field>
    <p className="hint">Leave stock blank for items you haven’t counted. Enter a unit estimate for variant comparisons.</p>
    {save.message && <p role="status">{save.message}</p>}
    <div className="production-table"><table>
      <thead><tr><th>Equipment</th><th>Design</th><th>Spares</th><th>Stock</th><th>Hire</th><th>Unit estimate</th></tr></thead>
      <tbody>{lines.filter((r) => (r.group + ' ' + r.name).toLowerCase().includes(query.toLowerCase())).map((r) => (
        <tr key={r.id}><td>{r.name}<br /><small>{r.group}</small></td><td>{r.count}</td>
          <td><Num value={r.spare} min={0} onChange={(spare) => change(r.id, { spare: Math.round(spare) })} /></td>
          <td><LooseNumber value={r.available} label={r.name + ' stock'} commit={(available) => change(r.id, { available })} integer /></td>
          <td className={r.shortage ? 'warn' : ''}>{r.shortage ?? '—'}</td>
          <td><LooseNumber value={r.unitCost} label={r.name + ' unit estimate'} commit={(unitCost) => change(r.id, { unitCost })} /></td>
        </tr>))}</tbody>
    </table></div>
  </>
}

function LooseNumber({ value, label, commit, integer }: { value?: number; label: string; commit: (value?: number) => void; integer?: boolean }) {
  return <input key={value} type="number" min={0} step={integer ? 1 : 0.01} aria-label={label} placeholder="—"
    defaultValue={value ?? ''} onBlur={(e) => {
      const raw = e.target.value
      const n = Number(raw)
      if (!raw) commit(undefined)
      else if (Number.isFinite(n) && n >= 0) commit(integer ? Math.round(n) : n)
      else e.target.value = value?.toString() ?? ''
    }} />
}

export function Variants() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const commit = useStore((s) => s.commit)
  const [name, setName] = useState('')
  const [compareId, setCompareId] = useState('')
  const variants = project.variants ?? []
  const create = () => {
    if (!name.trim()) return
    const id = uid()
    commit((p) => {
      const versions = p.variants ??= []
      const previous = versions.find((v) => v.id === p.activeVariant)
      const design = captureDesign(p)
      if (previous) previous.design = design
      else versions.push({ id: uid(), name: 'Original layout', design })
      versions.push({ id, name: name.trim(), design: structuredClone(design) })
      p.activeVariant = id
    })
    setName('')
  }
  const designs = variants.map((v) => ({
    ...v, metrics: variantMetrics(v.id === project.activeVariant ? project : {
      ...v.design, production: { ...v.design.production, stock: project.production?.stock }
    }, user)
  }))
  const baseline = variants.find((v) => v.id === compareId && v.id !== project.activeVariant)
  const differences = baseline ? compareRevision(takeRevision(baseline.design, baseline.id, baseline.name), project) : []
  return <>
    <p className="hint">Duplicate the current layout as an editable variant. Switching variants keeps the layout, patch and routes for each. Stock and prices are shared.</p>
    <Field label="Variant name"><div className="row">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Reduced rig, alternate venue…" />
      <button className="btn primary" disabled={!name.trim()} onClick={create}>Create variant</button>
    </div></Field>
    {designs.length > 0 && <div className="production-table"><table>
      <thead><tr><th>Variant</th><th>Estimate ({project.production?.currency || 'AUD'})</th><th>Power</th><th>Flown</th><th>Patch</th><th /></tr></thead>
      <tbody>{designs.map((v) => <tr key={v.id}>
        <td>{v.name}</td><td>{v.metrics.knownCost.toFixed(2)}{v.metrics.unpriced > 0 && <small> · {v.metrics.unpriced} unpriced lines</small>}</td>
        <td>{v.metrics.powerKW.toFixed(2)} kW</td><td>{v.metrics.flownKg.toFixed(0)} kg</td>
        <td>{v.metrics.fixtures} fixtures · {v.metrics.universes} universes · {v.metrics.patchErrors} errors</td>
        <td>{v.id === project.activeVariant ? 'Current' : <button className="btn small" onClick={() => {
          commit((p) => switchDesign(p, v.id))
          useStore.getState().set({ selection: [], joinPrompt: null, ledSetup: null, ledSupportWall: null, cableRoute: null })
        }}>Switch</button>}</td>
      </tr>)}</tbody>
    </table></div>}
    {variants.length > 1 && <Field label="Compare current to"><select value={baseline?.id ?? ''} onChange={(e) => setCompareId(e.target.value)}>
      <option value="">Choose variant</option>
      {variants.filter((v) => v.id !== project.activeVariant).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
    </select></Field>}
    {baseline && <div className="list show-findings">
      {!differences.length && <p className="hint">No layout or patch differences.</p>}
      {differences.map((item) => <div className="li" key={item.id}><strong>{item.name}</strong>{item.changes.join(' · ')}</div>)}
    </div>}
  </>
}

export function CrewAndLabels() {
  const { project, selection, library } = useStore()
  const [mode, setMode] = useState<'crew' | 'labels'>('crew')
  const [onlySelected, setOnlySelected] = useState(false)
  const [qr, setQr] = useState(true)
  const [routes, setRoutes] = useState(false)
  const [size, setSize] = useState<keyof typeof LABEL_SIZES>('compact')
  const [caseName, setCaseName] = useState('')
  const [query, setQuery] = useState('')
  const save = useFileExport()
  const eligible = project.objects.filter((o) => ['fixture', 'speaker', 'hoist', 'truss'].includes(o.kind) || (o.kind === 'box' && (o.led || o.projection)))
  const labelIds = eligible.filter((o) => !onlySelected || selection.includes(o.id)).map((o) => o.id)
  const targetIds = crewTargets(project).filter((o) => !onlySelected || selection.includes(o.id)).map((o) => o.id)
  const labels = caseLabels(project, library.userSpeakers, labelIds, routes)
  const assign = (id: string, name: string) => updateProduction((p) => {
    const cases = p.cases ??= {}
    if (name.trim()) cases[id] = name.trim()
    else delete cases[id]
  })
  const pdf = () => save.run(() => mode === 'crew'
    ? window.api.savePdf(project.name + '-crew-installation.pdf', crewSheets(project, library.userSpeakers, targetIds), true, 'A4')
    : window.api.savePdf(project.name + '-case-labels.pdf', labelSheets(project, labels, size, qr), false, 'A4'))
  return <>
    <div className="seg"><button className={mode === 'crew' ? 'on' : ''} onClick={() => setMode('crew')}>Installation sheets</button>
      <button className={mode === 'labels' ? 'on' : ''} onClick={() => setMode('labels')}>Case & cable labels</button></div>
    <label className="chk"><input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> Selected objects only</label>
    {mode === 'crew' ? <p>{targetIds.length} installation targets. Each sheet includes a schematic, equipment IDs, connections and crew sign-off.</p> : <>
      <Field label="A4 label layout"><select value={size} onChange={(e) => setSize(e.target.value as keyof typeof LABEL_SIZES)}>
        {Object.entries(LABEL_SIZES).map(([key, value]) => <option key={key} value={key}>{value.title}</option>)}
      </select></Field>
      <label className="chk"><input type="checkbox" checked={routes} onChange={(e) => setRoutes(e.target.checked)} /> Include both ends of cable routes</label>
      <label className="chk"><input type="checkbox" checked={qr} onChange={(e) => setQr(e.target.checked)} /> Print offline QR codes</label>
      <p className="hint">Print the PDF at actual size. Identical case names group items into one label set. Blank case names print an individual equipment label.</p>
      <Field label="Case name"><div className="row"><input value={caseName} onChange={(e) => setCaseName(e.target.value)} />
        <button className="btn small" disabled={!caseName.trim() || !eligible.some((o) => selection.includes(o.id))} onClick={() =>
          updateProduction((p) => {
            const cases = p.cases ??= {}
            eligible.filter((o) => selection.includes(o.id)).forEach((o) => { cases[o.id] = caseName.trim() })
          })
        }>Assign to selection</button>
      </div></Field>
      <Field label="Find equipment"><input value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
      <div className="production-table"><table><thead><tr><th>Equipment</th><th>Case</th></tr></thead>
        <tbody>{eligible.filter((o) => labelIds.includes(o.id) && (o.name + ' ' + (o.kind === 'fixture' ? o.fid : '')).toLowerCase().includes(query.toLowerCase())).map((o) =>
          <tr key={o.id}><td>{o.kind === 'fixture' ? o.fid + ' · ' : ''}{o.name}</td><td>
            <Txt value={project.production?.cases?.[o.id] ?? ''} onChange={(value) => assign(o.id, value)} />
          </td></tr>
        )}</tbody>
      </table></div>
    </>}
    <button className="btn primary" disabled={save.busy || (mode === 'crew' ? !targetIds.length : !labels.length)} onClick={() => void pdf()}>
      {mode === 'crew' ? 'Save installation sheets PDF…' : 'Save labels PDF…'}
    </button>
    {save.message && <p role="status">{save.message}</p>}
  </>
}
