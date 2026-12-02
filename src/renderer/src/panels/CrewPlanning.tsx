import { useEffect, useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { audienceSightlines, cableOrder, changeoverRows, commissioningRows, dependencyOrder, fitThrough, rebookChecks, rebookVenue, setoutRows, workDesign, type CrewPlanning as CrewData, type FitPoint, type LoadRoutePoint, type WorkState } from '../engine/crewPlanning'
import { changeImpact } from '../engine/showOperations'
import type { VenueTemplate } from '../engine/venueTemplates'
import { fieldPdf, mmCoords, table } from '../export/fieldReports'
import { layeredReview } from '../export/layeredPdf'
import { plotSvg } from '../export/plot'
import { uid, useStore } from '../lib/store'
import { saveRestorePoint } from '../lib/restorePoints'
import type { Project, SceneObj, Vec3 } from '../lib/types'
import { Field, MM, Num } from './ui'

const axes = ['x', 'y', 'z'] as const
const zero = { x: 0, y: 0, z: 0 }
const mm = (n: number) => Math.round(n * 1000) + ' mm'
function write(change: (crew: CrewData) => void) {
  useStore.getState().commit((p) => change(p.crewPlanning ??= {}))
}
function Vector({ title, value, change }: { title: string; value: Vec3; change: (pos: Vec3) => void }) {
  return <fieldset><legend>{title}</legend><div className="btns">{axes.map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={value[axis]} onChange={(n) => change({ ...value, [axis]: n })} /></Field>)}</div></fieldset>
}
function Grid({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return <div className="production-table"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
}
export function ExportPdf({ project, title, headers, rows, plot }: { project: Project; title: string; headers: string[]; rows: (string | number)[][]; plot?: string }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  return <><button className="btn" disabled={busy || !rows.length} onClick={async () => {
    setBusy(true)
    try {
      const pages = rows.reduce<(typeof rows)[]>((out, row, index) => {
        if (index % 26 === 0) out.push([])
        out.at(-1)!.push(row)
        return out
      }, [])
      const sheets = pages.map((page, index) => ({ title: title + (pages.length > 1 ? ' · ' + (index + 1) : ''), body: table(headers, page) }))
      if (plot) sheets.unshift({ title: title + ' · plan', body: plot })
      const file = await window.api.savePdf(project.name + ' - ' + title + '.pdf', fieldPdf(project, sheets), true, 'A3')
      if (file) setStatus('Saved ' + file)
    } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
  }}>Export {title.toLowerCase()} PDF…</button><p role="status">{status}</p></>
}

function Setout() {
  const { project, selection, library } = useStore()
  const setup = project.crewPlanning?.setout ?? { origin: project.fieldWork?.datum ?? zero, baseline: { x: (project.fieldWork?.datum?.x ?? 0) + 5, y: project.fieldWork?.datum?.y ?? 0, z: project.fieldWork?.datum?.z ?? 0 }, tolerance: .01, readings: {} }
  const change = (update: Partial<typeof setup>) => write((p) => { p.setout = { ...setup, ...update } })
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [target, setTarget] = useState('')
  const objects = selectedOnly ? project.objects.filter((o) => selection.includes(o.id)) : project.objects.filter((o) => o.kind === 'truss' || o.kind === 'hoist' || o.kind === 'focus')
  let rows: ReturnType<typeof setoutRows> = []
  let error = ''
  try { rows = setoutRows(setup, objects) } catch (e) { error = (e as Error).message }
  const current = rows.find((row) => row.id === target)
  const headers = ['Point', 'Along A→B', 'Left of A→B', 'Height from A', 'From A', 'From B', 'Measured error']
  const records = rows.map((r, i) => [(i + 3) + '. ' + r.name, mm(r.along), mm(r.left), mm(r.height), mm(r.fromA), mm(r.fromB), r.error == null ? '—' : mm(r.error) + (r.outside ? ' · outside tolerance' : '')])
  const diagram = (p: Project) => plotSvg(p, analyse(p, library.userSpeakers), { kind: 'rigging', width: 1200, height: 520, labels: true, underlays: true,
    marks: [{ name: 'A', pos: setup.origin }, { name: 'B', pos: setup.baseline }, ...rows.map((r) => ({ name: r.name, pos: r.pos }))] }, library.userSpeakers)
  return <><h4>Set-out and stakeout</h4><p className="hint">Use two fixed floor reference points. Along and left offsets and diagonal distances are horizontal. Height is relative to datum A.</p>
    <div className="cols2"><Vector title="Datum A" value={setup.origin} change={(origin) => change({ origin })} /><Vector title="Baseline B" value={setup.baseline} change={(baseline) => change({ baseline })} /></div>
    <Field label="Measured tolerance"><MM value={setup.tolerance} onChange={(tolerance) => change({ tolerance: Math.max(0, tolerance) })} /></Field>
    <label className="chk"><input type="checkbox" checked={selectedOnly} onChange={(e) => setSelectedOnly(e.target.checked)} />Use selected objects instead of truss, hoists and focus points</label>
    {error && <p className="warn">{error}</p>}
    <Grid headers={headers} rows={records} />
    <Field label="Record field measurement"><select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose point</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
    {current && <><Vector title="Measured stage XYZ" value={setup.readings[current.id]?.pos ?? current.pos} change={(pos) => change({ readings: { ...setup.readings, [current.id]: { pos } } })} />
      <div className="btns"><button className="btn" onClick={() => change({ readings: { ...setup.readings, [current.id]: { pos: current.pos } } })}>Record planned coordinates as verified</button>
      <button className="btn" onClick={() => { const { [current.id]: _removed, ...readings } = setup.readings; change({ readings }) }}>Clear reading</button></div></>}
    <ExportPdf project={project} title="Set-out sheet" headers={headers} rows={records} plot={rows.length ? diagram(project) : undefined} />
    {rows.length > 0 && <p className="hint">Plan markers 1 and 2 identify datums A and B.</p>}
  </>
}

function Changeover() {
  const p = useStore((s) => s.project)
  const [from, setFrom] = useState('current')
  const [to, setTo] = useState('')
  const [stay, setStay] = useState(false)
  const [status, setStatus] = useState('')
  const [taskId, setTask] = useState('')
  const [afterId, setAfter] = useState('')
  const variants = (p.variants ?? []).map((v) => ({ id: 'variant:' + v.id, name: v.name, objects: v.id === p.activeVariant ? p.objects : v.design.objects }))
  const states = (p.crewPlanning?.workStates ?? []).map((s) => ({ id: 'state:' + s.id, name: s.name, objects: workDesign(p, s).objects }))
  const designs = [{ id: 'current', name: 'Current drawing', objects: p.objects }, ...variants, ...states]
  const source = designs.find((d) => d.id === from), end = designs.find((d) => d.id === to)
  const key = from + '→' + to
  const dependencies = p.crewPlanning?.changeovers?.[key] ?? {}
  const rows = source && end && from !== to ? changeoverRows(source.objects, end.objects) : []
  const ids = rows.filter((r) => r.action !== 'Stay').map((r) => r.id)
  const order = dependencyOrder(ids, dependencies)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const ordered = [...order.map((id) => byId.get(id)!), ...(stay ? rows.filter((r) => r.action === 'Stay') : [])]
  const headers = ['Order', 'Department', 'Action', 'Object', 'From', 'To', 'After']
  const records = ordered.map((r, i) => [r.action === 'Stay' ? '—' : i + 1, r.department, r.action + (r.action === 'Move' && r.changed ? ' + reconfigure' : ''), r.name,
    r.from ? mmCoords(r.from) : '—', r.to ? mmCoords(r.to) : '—', (dependencies[r.id] ?? []).map((id) => byId.get(id)?.name).filter(Boolean).join(', ')])
  return <><h4>Changeover planner</h4><p className="hint">Compare saved variants or temporary states. Objects are matched by their project ID. Add prerequisites to define the work order.</p>
    <div className="cols2">{([[from, setFrom, 'From'], [to, setTo, 'To']] as const).map(([value, set, title]) =>
      <Field key={title} label={title}><select value={value} onChange={(e) => { set(e.target.value); setTask(''); setAfter('') }}><option value="">Choose layout</option>
        {designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>)}</div>
    <label className="chk"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} /> Include equipment that stays</label>
    <Grid headers={headers} rows={records} />
    {ids.length > 1 && <div className="btns">
      {([[taskId, setTask, 'Task'], [afterId, setAfter, 'Must happen after']] as const).map(([value, set, title]) =>
        <Field key={title} label={title}><select value={value} onChange={(e) => set(e.target.value)}><option value="">Choose item</option>{ids.map((id) => <option key={id} value={id}>{byId.get(id)?.name}</option>)}</select></Field>)}
      <button className="btn" disabled={!taskId || !afterId || taskId === afterId} onClick={() => {
        const next = { ...dependencies, [taskId]: [...new Set([...(dependencies[taskId] ?? []), afterId])] }
        try { dependencyOrder(ids, next); write((crew) => { (crew.changeovers ??= {})[key] = next }); setStatus('Dependency saved.') }
        catch (e) { setStatus((e as Error).message) }
      }}>Add prerequisite</button>
      <button className="btn" disabled={!taskId || !dependencies[taskId]?.length} onClick={() => write((crew) => { delete crew.changeovers?.[key]?.[taskId] })}>Clear task prerequisites</button>
    </div>}
    <ExportPdf project={p} title="Changeover plan" headers={headers} rows={records} /><p role="status">{status}</p>
  </>
}

function Commissioning() {
  const p = useStore((s) => s.project)
  const [filter, setFilter] = useState('')
  const [active, setActive] = useState('')
  const [owner, setOwner] = useState('')
  const [assignedTo, setAssignedTo] = useState('')
  const [pendingOnly, setPendingOnly] = useState(false)
  const [note, setNote] = useState('')
  const all = useMemo(() => commissioningRows(p), [p])
  const rows = all.filter((r) => !filter || filter === r.group)
  const current = rows.find((r) => r.id === active)
  const evalStatus = (r: typeof rows[number]) => {
    const entry = p.crewPlanning?.commissioning?.[r.id]
    return entry ? entry.source !== r.fingerprint ? 'Recheck' : entry.result === 'pass' ? 'Passed' : 'Issue' : 'Pending'
  }
  const queue = rows.filter((r) => !pendingOnly || evalStatus(r) !== 'Passed')
  const nextCheck = (next?: typeof rows[number]) => {
    if (!next) { setActive(''); setNote(''); setAssignedTo(''); return }
    const record = p.crewPlanning?.commissioning?.[next.id]
    setActive(next.id); setNote(record?.note ?? ''); setAssignedTo(record?.assignedTo ?? '')
  }
  const cursor = queue.findIndex((r) => r.id === active)
  const headers = ['Department', 'Equipment', 'Check', 'Status', 'Checked by', 'Follow-up', 'Notes']
  const records = rows.map((r) => [r.group, r.name, r.expected, evalStatus(r), p.crewPlanning?.commissioning?.[r.id]?.owner ?? '', p.crewPlanning?.commissioning?.[r.id]?.assignedTo ?? '', p.crewPlanning?.commissioning?.[r.id]?.note ?? ''])
  return <><h4>Commissioning test run</h4>
    <p className="hint">Work through the test steps on site. Record the observed result and assign follow-up for issues.</p>
    <label className="chk"><input type="checkbox" checked={pendingOnly} onChange={(e) => { setPendingOnly(e.target.checked); nextCheck() }} />Skip passed checks</label>
    <div className="btns"><button className="btn" disabled={!queue.length} onClick={() => nextCheck(queue[0])}>Start test run</button>
      <button className="btn" disabled={cursor <= 0} onClick={() => nextCheck(queue[cursor - 1])}>Previous</button>
      <button className="btn" disabled={cursor + 1 >= queue.length} onClick={() => nextCheck(queue[cursor + 1])}>Next check</button></div>
    {current && <p>Step {cursor < 0 ? '—' : cursor + 1} of {queue.length} · {current.name} · {current.expected}</p>}
    <Field label="Department"><select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All departments</option>{[...new Set(all.map((r) => r.group))].map((group) => <option key={group}>{group}</option>)}</select></Field>
    <Grid headers={headers} rows={records} />
    <Field label="Check to record"><select value={active} onChange={(e) => nextCheck(rows.find((row) => row.id === e.target.value))}><option value="">Choose check</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.expected}</option>)}</select></Field>
    {current && <><Field label="Checked by"><input value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
      <Field label="Follow-up assigned to"><input value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} /></Field>
      <Field label="Notes or unresolved action"><textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="btns">{(['pass', 'issue'] as const).map((result) => <button key={result} className="btn" disabled={!owner.trim() || (result === 'issue' && !note.trim())} onClick={() => {
        write((crew) => { (crew.commissioning ??= {})[current.id] = { result, owner: owner.trim(), note: note.trim(),
          assignedTo: result === 'issue' ? assignedTo.trim() : undefined, at: new Date().toISOString(), source: current.fingerprint } })
        nextCheck(queue[cursor + 1])
      }}>{result === 'pass' ? 'Record pass & advance' : 'Record issue & advance'}</button>)}</div></>}
    <ExportPdf project={p} title="Commissioning checklist" headers={headers} rows={records} />
  </>
}

function CableTakeoff() {
  const p = useStore((s) => s.project)
  const [routeId, setRoute] = useState('')
  const [status, setStatus] = useState('')
  const order = useMemo(() => cableOrder(p), [p])
  const item = p.crewCableEnds?.[routeId] ?? { from: '', to: '', adapters: '' }
  const headers = ['Route', 'Run', 'Vertical travel', 'Service loop', 'Required', 'Stock length', 'Qty', 'Connectors']
  const records = order.routes.map((r) => [r.name, mm(r.routeM), mm(r.verticalM), mm(r.serviceM), mm(r.requiredM), r.lostAnchor ? 'Missing anchor' : r.overLimit ? 'Over limit' : r.stockM ? r.stockM + ' m' : 'Review', r.quantity, r.connectorCounts.join(' → ')])
  return <><h4>Cable length takeoff</h4><p className="hint">Lengths follow the routed points in 3D. Add vertical drops to the route and service loops to its slack allowance. End types and adapters are counted when entered below.</p>
    <Grid headers={headers} rows={records} />
    <Field label="Route ends"><select value={routeId} onChange={(e) => setRoute(e.target.value)}><option value="">Choose route</option>{order.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
    {routeId && (['from', 'to', 'adapters'] as const).map((key, i) => <Field key={key} label={['From connector', 'To connector', 'Adapters per cable (comma separated)'][i]}>
      <input key={routeId + key} defaultValue={item[key]} onBlur={(e) => {
        const value = e.target.value.trim()
        useStore.getState().commit((draft) => { (draft.crewCableEnds ??= {})[routeId] = { ...item, [key]: value } })
      }} /></Field>)}
    <Grid headers={['Order item', 'Quantity']} rows={order.stock.map((item) => [item.name, item.quantity])} />
    <div className="btns">
      <button className="btn" onClick={() => useStore.getState().set({ showTools: 'cables' })}>Edit cable routes…</button>
      <button className="btn primary" disabled={!order.stock.length} onClick={async () => {
        const quote = (value: string) => '"' + (/^[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
        const csv = 'Item,Quantity\r\n' + order.stock.map((item) => quote(item.name) + ',' + item.quantity).join('\r\n')
        try {
          const file = await window.api.saveFile(p.name + ' - cable order.csv', [{ name: 'Cable order', extensions: ['csv'] }], csv)
          if (file) setStatus('Saved ' + file)
        } catch (e) { setStatus((e as Error).message) }
      }}>Export cable order CSV…</button>
    </div>
    <ExportPdf project={p} title="Cable takeoff" headers={headers} rows={records} /><p role="status">{status}</p>
  </>
}

function LayeredDrawings() {
  const { project, library } = useStore()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  return <><h4>Layered review PDF</h4><p className="hint">The A3 review drawing has real PDF layers. Use the Layers panel in a compatible PDF reader to toggle the venue reference and show departments. Use the individual plot sheets for scaled printing.</p>
    <div className="btns">
      <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true); setStatus('')
        try {
          const data = await layeredReview(project, library.userSpeakers)
          const file = await window.api.saveFile(project.name + ' - layered review.pdf', [{ name: 'Layered review', extensions: ['pdf'] }], data)
          if (file) setStatus('Saved ' + file)
        } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
      }}>{busy ? 'Rendering layers…' : 'Export layered review PDF…'}</button>
      <button className="btn" onClick={() => useStore.getState().set({ showTools: null, step: 'plot', showExport: true })}>Open department sheet export…</button>
    </div><p role="status">{status}</p>
  </>
}

function Rebooking() {
  const { project, library } = useStore()
  const [templates, setTemplates] = useState<VenueTemplate[]>([])
  const [id, setId] = useState('')
  const [source, setSource] = useState(project.fieldWork?.datum ?? zero)
  const [target, setTarget] = useState(zero)
  const [yaw, setYaw] = useState(0)
  const [addStage, setStage] = useState(false)
  const [useHouse, setHouse] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ source: Project; result: Project }>()
  const template = templates.find((item) => item.id === id)
  useEffect(() => {
    let live = true
    void window.api.libLoad('venue-templates').then((data) => { if (live && Array.isArray(data)) setTemplates(data) })
      .catch(() => { if (live) setStatus('Could not read the venue templates.') })
    return () => { live = false }
  }, [])
  const result = preview?.source === project ? preview.result : undefined
  const impact = useMemo(() => result ? changeImpact(project, result, library.userSpeakers) : [], [result, project, library.userSpeakers])
  const checks = useMemo(() => result ? rebookChecks(result, library.userSpeakers) : [], [result, library.userSpeakers])
  const layoutReview = useMemo(() => {
    if (!result) return []
    const previous = new Map(project.objects.map((o) => [o.id, o]))
    const trim = result.objects.flatMap((o) => {
      const old = previous.get(o.id)
      return o.kind === 'truss' && old?.kind === 'truss' && Math.abs(o.pos.z - old.pos.z) > .001
        ? [['Trim', o.name, mm(old.pos.z) + ' → ' + mm(o.pos.z)]] : []
    })
    const screens = result.objects.filter((o) => o.kind === 'box' && o.role === 'screen').slice(0, 12)
    const sightlines = screens.map((o) => {
      const old = previous.get(o.id)
      const from = old ? audienceSightlines(project, old.pos, old.id, 1.15) : []
      const to = audienceSightlines(result, o.pos, o.id, 1.15)
      const report = (rows: typeof to) => rows.length ? rows.filter((r) => r.blocked).length + '/' + rows.length + ' obstructed' : 'No audience samples'
      return ['Sightlines', o.name, report(from) + ' → ' + report(to)]
    })
    const routes = (result.production?.routes ?? []).map((r) => ['Cable routes', r.name, 'Review path, vertical drops and venue endpoints.'])
    return [...trim, ...sightlines, ...routes]
  }, [project, result])
  return <><h4>Venue rebooking</h4><p className="hint">Make a new copy against a saved venue template. Existing show equipment moves as a group. Old venue drawings, roof assignments, house circuits and survey records are cleared from the copy.</p>
    <Field label="Destination venue"><select value={id} onChange={(e) => {
      const venue = templates.find((item) => item.id === e.target.value)
      setId(e.target.value); setTarget(venue?.datum ?? zero); setPreview(undefined)
    }}><option value="">Choose venue template</option>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {!templates.length && <button className="btn" onClick={() => useStore.getState().set({ showTools: null, showVenueTemplates: true })}>Open venue templates…</button>}
    <div className="cols2">
      <Vector title="Original stage datum" value={source} change={(pos) => { setSource(pos); setPreview(undefined) }} />
      <Vector title="Destination stage datum" value={target} change={(pos) => { setTarget(pos); setPreview(undefined) }} />
    </div>
    <Field label="Rotation about datum"><Num value={yaw} unit="°" onChange={(value) => { setYaw(value); setPreview(undefined) }} /></Field>
    <label className="chk"><input type="checkbox" checked={addStage} onChange={(e) => { setStage(e.target.checked); setPreview(undefined) }} />Add venue template stage pieces to the carried show design</label>
    <label className="chk"><input type="checkbox" checked={useHouse} onChange={(e) => { setHouse(e.target.checked); setPreview(undefined) }} />Use destination house circuit list and voltage</label>
    <button className="btn" disabled={!template} onClick={() => {
      if (!template) return
      setPreview({ source: project, result: rebookVenue(project, template, source, target, yaw, uid, addStage, useHouse) })
    }}>Review venue move</button>
    {result && <>
      <div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: plotSvg(result, analyse(result, library.userSpeakers), { kind: 'rigging', width: 960, height: 450, labels: true, underlays: true }, library.userSpeakers) }} />
      <Grid headers={['Area', 'Item', 'Review']} rows={[
        ...layoutReview,
        ...impact.map((row) => [row.section, row.name, row.detail]),
        ...checks.filter((text) => !impact.some((row) => row.detail === text)).map((text) => ['Checks', 'Destination', text])
      ]} />
      <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true)
        try {
          await saveRestorePoint(project, 'Before venue rebooking')
          const store = useStore.getState()
          if (store.project !== project) throw new Error('The source changed. Review the move again.')
          store.loadProject(result)
          store.set({ dirty: true, showTools: null, step: 'venue', status: 'Opened rebooked copy. Verify the destination on site before issuing.' })
        } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
      }}>Open rebooked copy</button>
    </>}
    <p role="status">{status}</p>
  </>
}

function LoadRoute() {
  const project = useStore((s) => s.project)
  const speakers = useStore((s) => s.library.userSpeakers)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const setup = project.crewPlanning?.clearance ?? { size: { x: 1, y: .8, z: 1.2 }, allowance: .05, points: [] }
  const path = setup.route ?? []
  const fits = fitThrough(setup.size, setup.allowance, setup.points)
  const analysis = useMemo(() => analyse(project, speakers), [project, speakers])
  const draw = (width: number, height: number) => plotSvg(project, analysis, {
    kind: 'rigging', width, height, labels: false, legend: false, underlays: true, route: path.map((p) => p.pos),
    marks: path.map((p, i) => ({ id: p.id, name: 'Waypoint ' + (i + 1), pos: p.pos, state: 'added' }))
  }, speakers)
  const update = (route: LoadRoutePoint[]) => write((crew) => { crew.clearance = { ...setup, route } })
  const move = (i: number, direction: number) => {
    const next = [...path]
    const [item] = next.splice(i, 1)
    next.splice(i + direction, 0, item)
    update(next)
  }
  const total = path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.pos.x - path[i].pos.x, p.pos.y - path[i].pos.y), 0)
  const fitLabel = (point: LoadRoutePoint) => {
    const result = fits.find((f) => f.id === point.checkpointId)
    if (!result) return point.checkpointId ? 'Missing checkpoint' : 'No checkpoint linked'
    return (result.fits ? 'Fits envelope' : 'Does not fit') + ' · width ' + mm(result.widthMargin) +
      ' · height ' + mm(result.heightMargin) + ' · depth ' + (result.depthMargin === undefined ? 'unchecked' : mm(result.depthMargin))
  }
  return <><h4>Load-in route</h4>
    <p className="hint">Import and scale a venue plan, then click along the route from the truck to the stage. Link waypoints to fit-through checks for doors, turns and lifts.</p>
    <div className="btns"><button className="btn" onClick={() => useStore.getState().set({ crewTab: 'fit' })}>Edit fit-through checks…</button>
      <button className="btn" disabled={!path.length} onClick={() => update(path.slice(0, -1))}>Remove last waypoint</button>
      <button className="btn primary" disabled={path.length < 2 || busy} onClick={async () => {
        setBusy(true); setStatus('')
        try {
          const records = path.map((p, i) => [i + 1, mm(p.pos.x), mm(p.pos.y), fits.find((f) => f.id === p.checkpointId)?.name ?? '—', fitLabel(p)])
          const headers = ['Waypoint', 'X', 'Y', 'Checkpoint', 'Clearance result']
          const details = table(headers, records)
          const pages = [{title: 'Load-in route', body: '<p>Plan length ' + total.toFixed(2) + ' m. Check fit and the path on site.</p>' + draw(1200, 550) + (records.length <= 10 ? details : '')}]
          for (let i = 0; records.length > 10 && i < records.length; i += 25)
            pages.push({title: 'Load-in route · checkpoints ' + (i + 1) + '–' + Math.min(i + 25, records.length), body: table(headers, records.slice(i, i + 25)) })
          const saved = await window.api.savePdf(project.name + '-load-in-route.pdf', fieldPdf(project, pages), true, 'A3')
          if (saved) setStatus('Load-in route sheet saved.')
        } catch (e) { setStatus(String(e)) } finally { setBusy(false) }
      }}>Export route sheet…</button></div>
    <p>{path.length} waypoints · {total.toFixed(2)} m in plan</p>
    <div className="sheet-preview survey-preview" style={{ cursor: 'crosshair' }} onClick={(e) => {
      const svg = e.currentTarget.querySelector('svg')
      const matrix = svg?.getScreenCTM()
      if (!svg || !matrix) return
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
      const scale = Number(svg.dataset.plotScale)
      const x = (pt.x - Number(svg.dataset.plotX0)) / scale
      const y = (Number(svg.dataset.plotY0) - pt.y) / scale
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      update([...path, { id: uid(), pos: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, z: 0 } }])
    }} dangerouslySetInnerHTML={{ __html: draw(920, 515) }} />
    {path.map((p, i) => <div className="section" key={p.id}><strong>{i + 1} · X {mm(p.pos.x)}, Y {mm(p.pos.y)}</strong>
      <Field label={'Checkpoint at waypoint ' + (i + 1)}><select value={p.checkpointId ?? ''} onChange={(e) => update(path.map((item) => item.id === p.id ? { ...item, checkpointId: e.target.value || undefined } : item))}>
        <option value="">No checkpoint</option>{p.checkpointId && !fits.some((f) => f.id === p.checkpointId) && <option value={p.checkpointId}>Missing checkpoint</option>}
        {fits.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
      <p>{fitLabel(p)}</p>
      <div className="btns"><button className="btn small" disabled={i === 0} onClick={() => move(i, -1)}>Move earlier</button>
        <button className="btn small" disabled={i === path.length - 1} onClick={() => move(i, 1)}>Move later</button>
        <button className="btn small" onClick={() => update(path.filter((item) => item.id !== p.id))}>Remove</button></div>
    </div>)}
    {status && <p role="status">{status}</p>}
  </>
}

function FitChecks() {
  const { project, selection } = useStore()
  const setup = project.crewPlanning?.clearance ?? { size: { x: 1, y: .8, z: 1.2 }, allowance: .05, points: [] }
  const [id, setId] = useState('')
  const change = (next: Partial<typeof setup>) => write((crew) => { crew.clearance = { ...setup, ...next } })
  const point = setup.points.find((item) => item.id === id)
  const update = (next: Partial<FitPoint>) => change({ points: setup.points.map((item) => item.id === id ? { ...item, ...next } : item) })
  const selected = project.objects.find((o) => o.id === selection[0])
  const rows = fitThrough(setup.size, setup.allowance, setup.points)
  const headers = ['Checkpoint', 'Width needed', 'Height needed', 'Depth needed', 'Width spare', 'Height spare', 'Depth spare', 'Result']
  const records = rows.map((r) => [r.name, mm(r.widthNeeded), mm(r.heightNeeded), mm(r.depthNeeded), mm(r.widthMargin), mm(r.heightMargin), r.depthMargin === undefined ? 'Not checked' : mm(r.depthMargin), r.fits ? 'Fits envelope' : 'Does not fit'])
  return <><h4>Fit-through checks</h4><button className="btn" onClick={() => useStore.getState().set({ crewTab: 'route' })}>Draw load-in route…</button>
    <p className="hint">Enter the smallest clear width and height along the loading path. Measure door hardware, ramps and lift openings. A turn uses a conservative full-rotation envelope. Check unusual shapes and multi-part turns on site.</p>
    <Vector title="Load dimensions · width X, depth Y, height Z" value={setup.size} change={(size) => { if (Object.values(size).every((n) => n > 0)) change({ size }) }} />
    {selected?.kind === 'box' && <button className="btn" onClick={() => change({ size: selected.size })}>Use selected object dimensions</button>}
    <Field label="Clearance each side"><MM value={setup.allowance} onChange={(allowance) => change({ allowance: Math.max(0, allowance) })} /></Field>
    <Grid headers={headers} rows={records} />
    <div className="btns"><button className="btn" onClick={() => {
      const item = { id: uid(), name: 'Checkpoint ' + (setup.points.length + 1), width: 1.2, height: 2.1, pitch: 0, yaw: 0, turn: false }
      change({ points: [...setup.points, item] }); setId(item.id)
    }}>Add checkpoint</button>
      <Field label="Edit checkpoint"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose checkpoint</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field></div>
    {point && <>
      <Field label="Checkpoint name"><input key={id} defaultValue={point.name} onBlur={(e) => update({ name: e.target.value.trim() || point.name })} /></Field>
      <div className="cols2">{(['width', 'height'] as const).map((key) => <Field label={'Clear ' + key} key={key}><MM value={point[key]} onChange={(n) => update({ [key]: Math.max(n, 0) })} /></Field>)}
      <Field label="Clear depth (0 skips)"><MM value={point.depth ?? 0} onChange={(n) => update({ depth: n > 0 ? n : undefined })} /></Field>
      <Field label="Ramp pitch"><Num unit="°" value={point.pitch} onChange={(pitch) => update({ pitch })} /></Field>
      <Field label="Angle through opening"><Num unit="°" value={point.yaw} disabled={point.turn} onChange={(yaw) => update({ yaw })} /></Field></div>
      <label className="chk"><input type="checkbox" checked={point.turn} onChange={(e) => update({ turn: e.target.checked })} />Check full turn at this checkpoint</label>
      <button className="btn" onClick={() => { change({ points: setup.points.filter((item) => item.id !== id) }); setId('') }}>Remove checkpoint</button>
    </>}
    <ExportPdf project={project} title="Fit-through checks" headers={headers} rows={records} />
  </>
}

function Sightlines() {
  const { project, library } = useStore()
  const [target, setTarget] = useState<Vec3>({ x: 0, y: 2, z: 1.6 })
  const [targetId, setId] = useState('')
  const [eye, setEye] = useState(1.15)
  const [blockedOnly, setBlocked] = useState(true)
  const [page, setPage] = useState(0)
  const all = useMemo(() => audienceSightlines(project, target, targetId || undefined, eye), [project, target, targetId, eye])
  const rows = all.filter((row) => !blockedOnly || row.blocked)
  const summary = new Map<string, { total: number; blocked: number }>()
  all.forEach((r) => {
    const item = summary.get(r.section) ?? { total: 0, blocked: 0 }
    item.total++; item.blocked += Number(r.blocked); summary.set(r.section, item)
  })
  const headers = ['Section', 'Seat or sample', 'Eye position', 'Sightline']
  const records = rows.map((r) => [r.section, r.name, mmCoords(r.eye), r.blocker ? 'Blocked by ' + r.blocker : 'Clear to target'])
  const marks = [{ name: 'Target', pos: target }, ...all.filter((r) => r.blocked).slice(0, 100).map((r) => ({ name: r.name, pos: r.eye, from: target, state: 'removed' as const }))]
  const diagram = plotSvg(project, analyse(project, library.userSpeakers), { kind: 'rigging', width: 1200, height: 520, labels: false, marks }, library.userSpeakers)
  return <><h4>Audience sightlines</h4><p className="hint">Checks the line from seated eye height to a target. Uses generated seats, or nine sample positions per audience zone when no seats exist. Obstructions are approximated by object bounds.</p>
    <Field label="Stage or screen target"><select value={targetId} onChange={(e) => {
      const o = project.objects.find((o) => o.id === e.target.value)
      setId(e.target.value); setPage(0)
      if (o) setTarget(o.kind === 'box' && o.role === 'deck' ? { ...o.pos, z: o.pos.z + o.size.z / 2 + 1.6 } : o.pos)
    }}><option value="">Manual target</option>{project.objects.filter((o) => o.kind === 'focus' || (o.kind === 'box' && (o.role === 'deck' || o.role === 'screen' || o.led))).map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}</select></Field>
    <Vector title="Target XYZ" value={target} change={(pos) => { setTarget(pos); setPage(0) }} />
    <Field label="Seated eye above floor"><MM value={eye} onChange={(height) => { setEye(Math.max(0, height)); setPage(0) }} /></Field>
    <Grid headers={['Section', 'Checked', 'Obstructed']} rows={[...summary].map(([section, info]) => [section, info.total, info.blocked])} />
    {!all.length && <p>Generate seating or add an audience zone to check sightlines.</p>}
    {!!all.length && <details><summary>Preview obstructed sightlines</summary><div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: diagram }} /></details>}
    <div className="btns">
      <label className="chk"><input type="checkbox" checked={blockedOnly} onChange={(e) => { setBlocked(e.target.checked); setPage(0) }} /> Show obstructed only</label>
      <button className="btn" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      <button className="btn" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
    </div>
    <Grid headers={headers} rows={records.slice(page * 50, (page + 1) * 50)} />
    <ExportPdf project={project} title="Audience sightlines" headers={headers} rows={records} plot={diagram} />
  </>
}

function WorkStates() {
  const { project, library, selection } = useStore()
  const states = project.crewPlanning?.workStates ?? []
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [loadId, setLoad] = useState(selection[0] ?? '')
  const state = states.find((s) => s.id === id) ?? states[0]
  const stateIndex = states.findIndex((item) => item.id === state?.id)
  const moveStage = (offset: number) => {
    const position = stateIndex + offset
    if (stateIndex < 0 || position < 0 || position >= states.length) return
    const order = [...states]
    ;[order[stateIndex], order[position]] = [order[position], order[stateIndex]]
    write((crew) => { crew.workStates = order })
  }
  const draft = useMemo(() => state && workDesign(project, state), [project, state])
  const object = project.objects.find((o) => o.id === loadId)
  const edited = object && (state?.overrides[object.id] ?? object)
  const save = (state: WorkState) => write((crew) => { crew.workStates = states.map((item) => item.id === state.id ? state : item) })
  const override = (changes: Partial<SceneObj>) => {
    if (!state || !edited) return
    save({ ...state, overrides: { ...state.overrides, [edited.id]: { ...edited, ...changes } as SceneObj } })
  }
  const a = useMemo(() => draft && analyse(draft, library.userSpeakers), [draft, library.userSpeakers])
  const routeOptions = (item: WorkState) => {
    const points = item.showRoute ? project.crewPlanning?.clearance?.route ?? [] : []
    return { route: points.map((p) => p.pos), marks: points.map((p, i) => ({ id: p.id, pos: p.pos, name: 'Waypoint ' + (i + 1), state: 'added' as const })) }
  }
  const drawState = (design: Project, analysis: ReturnType<typeof analyse>, item: WorkState) => plotSvg(design, analysis, {
    kind: item.view ?? 'front', width: 1200, height: 460, labels: true, underlays: true, ...routeOptions(item)
  }, library.userSpeakers)
  const plot = draft && a && state ? drawState(draft, a, state) : undefined
  const [status, setStatus] = useState('')
  const [exporting, setExporting] = useState(false)
  const headers = ['State', 'Finding']
  const records = state ? [[state.name, state.instructions || 'No stage instructions entered.'],
    ...Object.values(state.overrides).map((o) => ['Override', o.name + ' · ' + mmCoords(o.pos)]),
    ...state.omitted.map((id) => ['Omitted', project.objects.find((o) => o.id === id)?.name ?? id]),
    ...(a?.warnings ?? []).map((w) => [w.level, w.text])] : []
  return <><h4>Build and strike views</h4><p className="hint">Give load-in, setup and strike their own positions and support configurations. Each state runs the drawing’s checks independently. Have the sequence and temporary supports verified on site.</p>
    <div className="btns"><input aria-label="Work state name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Truss at working height" />
      <button className="btn" disabled={!name.trim()} onClick={() => {
        const next = { id: uid(), name: name.trim(), instructions: '', phase: 'build' as const, overrides: {}, omitted: [] }
        write((crew) => { crew.workStates = [...states, next] }); setId(next.id); setName('')
      }}>Add work state</button></div>
    {state && <>
      <Field label="State"><select value={state.id} onChange={(e) => setId(e.target.value)}>{states.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.name}</option>)}</select></Field>
      <div className="btns"><button className="btn" disabled={stateIndex <= 0} onClick={() => moveStage(-1)}>Move stage earlier</button>
        <button className="btn" disabled={stateIndex >= states.length - 1} onClick={() => moveStage(1)}>Move stage later</button></div>
      <Field label="Phase"><select value={state.phase ?? 'build'} onChange={(e) => save({ ...state, phase: e.target.value === 'strike' ? 'strike' : 'build' })}>
        <option value="build">Build</option><option value="strike">Strike</option></select></Field>
      <Field label="Drawing view"><select value={state.view ?? 'front'} onChange={(e) => save({ ...state, view: e.target.value as WorkState['view'] })}>
        <option value="rigging">Plan</option><option value="front">Front</option><option value="side">Side</option></select></Field>
      <label className="chk"><input type="checkbox" checked={!!state.showRoute} onChange={(e) => save({ ...state, showRoute: e.target.checked, view: e.target.checked ? 'rigging' : state.view })} />Include the load-in route</label>
      <button className="btn" disabled={exporting} onClick={async () => {
        setExporting(true); setStatus('')
        try {
          const pages = states.map((item, i) => {
            const design = workDesign(project, item)
            const analysis = analyse(design, library.userSpeakers)
            return { title: (item.phase === 'strike' ? 'Strike' : 'Build') + ' · ' + (i + 1) + ' · ' + item.name,
              body: drawState(design, analysis, item) + table(['Crew instructions', 'Checks'], [[item.instructions || '—',
                analysis.warnings.filter((w) => w.level !== 'info').length + ' findings · Review checks for this state in OpenRig']]) }
          })
          if (await window.api.savePdf(project.name + '-build-strike.pdf', fieldPdf(project, pages), true, 'A3')) setStatus('Build and strike pack saved.')
        } catch (e) { setStatus(String(e)) } finally { setExporting(false) }
      }}>Export all stages…</button>
      {status && <p role="status">{status}</p>}
      <Field label="Sequence instructions"><textarea key={state.id} defaultValue={state.instructions} onBlur={(e) => save({ ...state, instructions: e.target.value })} /></Field>
      <Field label="Equipment override"><select value={loadId} onChange={(e) => setLoad(e.target.value)}><option value="">Choose object</option>{project.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      {edited && <>
        <label className="chk"><input type="checkbox" checked={state.omitted.includes(edited.id)} onChange={(e) => save({ ...state,
          omitted: e.target.checked ? [...state.omitted, edited.id] : state.omitted.filter((id) => id !== edited.id) })} /> Omit from this state</label>
        {!state.omitted.includes(edited.id) && <>
          {edited.trussMount ? <p className="hint">This item follows its mounted truss. Edit the truss to move both.</p> : <Vector title="Position in this state" value={edited.pos} change={(pos) => override({ pos })} />}
          {edited.kind === 'hoist' && <>
            <Field label="Support"><select value={edited.suspension} onChange={(e) => override({ suspension: e.target.value as typeof edited.suspension, ...(e.target.value === 'ground' ? { housePointId: undefined } : {}) })}>
              <option value="direct">Direct roof support</option><option value="bridle2">Bridle</option><option value="ground">Ground support</option></select></Field>
            <Field label="Supports truss"><select value={edited.supportTrussId ?? ''} onChange={(e) => override({ supportTrussId: e.target.value || undefined })}><option value="">Automatic</option>
              {project.objects.filter((o) => o.kind === 'truss' && !state.omitted.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          </>}
        </>}
        {state.overrides[edited.id] && <button className="btn" onClick={() => { const { [edited.id]: _removed, ...overrides } = state.overrides; save({ ...state, overrides }) }}>Clear object override</button>}
      </>}
      {plot && <div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: plot }} />}
      <Grid headers={headers} rows={records} />
      <ExportPdf project={project} title={state.name + ' work state'} headers={headers} rows={records} plot={plot} />
      <button className="btn" onClick={() => { write((crew) => { crew.workStates = states.filter((item) => item.id !== state.id) }); setId('') }}>Remove work state</button>
    </>}
  </>
}

const tools = { setout: ['Set-out', Setout], changeover: ['Changeover', Changeover], commissioning: ['Commissioning', Commissioning],
  takeoff: ['Cable takeoff', CableTakeoff], layers: ['Layered PDF', LayeredDrawings], rebook: ['Venue rebooking', Rebooking],
  route: ['Load-in route', LoadRoute], fit: ['Fit-through', FitChecks], sightlines: ['Sightlines', Sightlines], stages: ['Build & strike', WorkStates] } as const
export type CrewTab = keyof typeof tools

export function CrewPlanning() {
  const tab = useStore((s) => s.crewTab) ?? 'setout'
  const Panel = tools[tab][1]
  return <section className="section"><div className="btns">{(Object.keys(tools) as CrewTab[]).map((id) =>
    <button key={id} className={'btn small' + (id === tab ? ' primary' : '')} onClick={() => useStore.getState().set({ crewTab: id })}>{tools[id][0]}</button>)}</div><Panel key={tab} /></section>
}
