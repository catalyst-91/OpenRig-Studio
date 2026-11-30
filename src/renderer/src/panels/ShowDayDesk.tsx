import { ImagePickerButton } from './ImagePicker'
import { useMemo, useState } from 'react'
import { preflight } from '../engine/preflight'
import { analyse } from '../engine/analysis'
import { canModeObject, departments, departmentSignature, dependencies, dependencyImpact, objectDepartment, showModeDraft, sourceRows,
  type Department, type ShowDay, type ShowIssue, type ShowMode, type SourceRecord } from '../engine/showDay'
import { validateDraft } from '../engine/drafting'
import { fieldPdf, table } from '../export/fieldReports'
import { plotSvg } from '../export/plot'
import { uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, MM, Num } from './ui'

function write(change: (value: ShowDay) => void) {
  useStore.getState().commit((p) => change(p.showDay ??= {}))
}

function IssueBoard() {
  const { project, library, selection } = useStore()
  const issues = project.showDay?.issues ?? []
  const [title, setTitle] = useState('')
  const [department, setDepartment] = useState<Department>('Rigging')
  const [scope, setScope] = useState('active')
  const [source, setSource] = useState('')
  const findings = useMemo(() => preflight(project, library.userSpeakers).filter((f) => f.level !== 'info' && !f.reviewShowDay), [project, library.userSpeakers])
  const inputs = [
    ...findings.map((f) => ({ key: 'check:' + JSON.stringify([f.step, f.id, f.text]), title: f.text, detail: '', objectId: f.id, severity: f.level === 'error' ? 'blocker' as const : 'warning' as const,
      department: f.patchView === 'power' ? 'Power' as const : objectDepartment(project.objects.find((o) => o.id === f.id)), snapshotId: undefined })),
    ...((project.fieldWork?.markups ?? []).map((row) => ({ key: 'markup:' + row.id, title: 'Crew markup · ' + (project.objects.find((o) => o.id === row.objectId)?.name ?? 'Removed object'),
      detail: row.note, objectId: row.objectId, severity: 'warning' as const, department: objectDepartment(project.objects.find((o) => o.id === row.objectId)), snapshotId: undefined }))),
    ...((project.problemSnapshots ?? []).map((row) => ({ key: 'snapshot:' + row.id, title: row.title, detail: row.note, objectId: row.objectIds[0], severity: 'warning' as const,
      department: objectDepartment(project.objects.find((o) => o.id === row.objectIds[0])), snapshotId: row.id })))
  ].filter((row) => !issues.some((issue) => issue.source === row.key))
  const update = (id: string, values: Partial<ShowIssue>) => write((data) => {
    const row = data.issues?.find((item) => item.id === id)
    if (row) Object.assign(row, values)
  })
  const create = (draft: Omit<ShowIssue, 'id' | 'status' | 'owner'>) => {
    write((data) => { (data.issues ??= []).push({ ...draft, id: uid(), status: 'open', owner: '' }) })
    setTitle(''); setSource('')
  }
  return <section className="section"><h4>Show-day issue board</h4>
    <p>{issues.filter((item) => item.status !== 'resolved' && item.severity === 'blocker').length} open blockers · {issues.filter((item) => item.status !== 'resolved').length} active issues</p>
    <Field label="New issue"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Describe the issue" /></Field>
    <Field label="Department"><select value={department} onChange={(e) => setDepartment(e.target.value as Department)}>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
    <button className="btn" disabled={!title.trim()} onClick={() => create({ title: title.trim(), detail: '', department, objectId: selection[0], severity: 'warning' })}>Add issue</button>
    <Field label="Add from checks, crew markups or snapshots"><select value={source} onChange={(e) => setSource(e.target.value)}><option value="">Choose a finding or note</option>{inputs.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></Field>
    <button className="btn" disabled={!source} onClick={() => {
      const row = inputs.find((item) => item.key === source)
      if (row) { const { key, ...item } = row; create({ ...item, source: key }) }
    }}>Track selected finding</button>
    <Field label="Filter"><select value={scope} onChange={(e) => setScope(e.target.value)}><option value="active">Active</option><option value="resolved">Resolved</option><option value="all">All</option></select></Field>
    {issues.filter((issue) => scope === 'all' || (scope === 'resolved' ? issue.status === 'resolved' : issue.status !== 'resolved')).map((issue) => <article className="section" key={issue.id}>
      <h4>{issue.title}</h4>
      <div className="cols2">
        <Field label="Status"><select value={issue.status} onChange={(e) => update(issue.id, { status: e.target.value as ShowIssue['status'] })}><option value="open">Open</option><option value="working">In progress</option><option value="resolved">Resolved</option></select></Field>
        <Field label="Severity"><select value={issue.severity} onChange={(e) => update(issue.id, { severity: e.target.value as ShowIssue['severity'] })}><option value="warning">Warning</option><option value="blocker">Blocker</option></select></Field>
        <Field label="Department"><select value={issue.department} onChange={(e) => update(issue.id, { department: e.target.value as Department })}>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Owner"><input defaultValue={issue.owner} onBlur={(e) => { if (e.target.value !== issue.owner) update(issue.id, { owner: e.target.value.trim() }) }} /></Field>
      </div>
      <Field label="Notes and resolution"><textarea defaultValue={issue.detail} onBlur={(e) => { if (e.target.value !== issue.detail) update(issue.id, { detail: e.target.value }) }} /></Field>
      {issue.objectId && project.objects.some((o) => o.id === issue.objectId) && <button className="btn small" onClick={() => {
        const store = useStore.getState(); store.select([issue.objectId!]); store.set({ showTools: null, step: 'structural' }); store.frameSelection()
      }}>Show object</button>}
      {issue.snapshotId && <button className="btn small" onClick={() => useStore.getState().set({ showTools: 'problem-snapshots' })}>Open snapshots</button>}
    </article>)}
  </section>
}

function Approvals() {
  const p = useStore((s) => s.project)
  const [owner, setOwner] = useState('')
  const last = p.issues?.at(-1)
  const approvals = p.showDay?.approvals ?? []
  const runs = useMemo(() => departments.map((dept) => {
    const signature = departmentSignature(p, dept)
    const saved = [...approvals].reverse().find((row) => row.department === dept)
    const blockers = (p.showDay?.issues ?? []).filter((i) => i.department === dept && i.severity === 'blocker' && i.status !== 'resolved').length
    const changed = !!last?.departments && signature !== last.departments[dept]
    return { dept, signature, saved, blockers, changed }
  }), [p, approvals, last])
  return <section className="section"><h4>Department sign-off</h4>
    <p className="hint">{last?.departments ? 'Last issued revision ' + last.revision : 'Issue a show pack to establish a department baseline.'} Record the lead responsible for confirming each department.</p>
    <div className="btns"><button className="btn" onClick={() => useStore.getState().set({ showTools: 'issue' })}>Open issued packs…</button></div>
    <Field label="Signed by"><input value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
    {runs.map(({ dept, signature, saved, blockers, changed }) => {
      const signed = saved?.revision === last?.revision && saved?.signature === signature && !blockers && !changed
      return <article className="section" key={dept}><h4>{dept}</h4>
        <p>{blockers ? blockers + ' unresolved blockers' : changed ? 'Design changed since issue. Review and reissue.' : signed ? 'Signed for ' + last?.revision : saved ? 'Sign-off needs review' : 'Awaiting sign-off'}</p>
        {saved && <p>{saved.owner} · {saved.revision} · {new Date(saved.at).toLocaleString()}</p>}
        <button className="btn" disabled={!last?.departments || !owner.trim() || changed || !!blockers || signed} onClick={() => {
          if (!last) return
          write((data) => { (data.approvals ??= []).push({ department: dept, revision: last.revision, signature, owner: owner.trim(), at: new Date().toISOString() }) })
        }}>Sign off {dept}</button>
      </article>
    })}
  </section>
}

function StationSheets() {
  const p = useStore((s) => s.project)
  const selected = useStore((s) => s.selection[0])
  const [id, setId] = useState(selected ?? '')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const object = p.objects.find((o) => o.id === id)
  const graph = useMemo(() => dependencies(p), [p])
  const station = p.showDay?.stations?.[id] ?? { owner: '', startup: '', fallback: '' }
  const connections = graph.edges.filter((edge) => edge.from === id || edge.to === id).map((e) => [
    e.from === id ? 'Output' : 'Input', graph.nodes.get(e.from === id ? e.to : e.from) ?? '—',
    e.description, e.backup ? 'Backup' : 'Primary'
  ])
  const patch = object?.kind === 'fixture' && object.address ? object.universe + '.' + String(object.address).padStart(3, '0') : '—'
  const headers = ['Direction', 'Device or source', 'Port / circuit', 'Path']
  return <section className="section"><h4>Operator handoff sheets</h4>
    <Field label="Station or object"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a station</option>{p.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
    {object && <>
      <p>DMX patch · {patch}</p>
      {connections.map((row, i) => <p key={i}>{row.join(' · ')}</p>)}
      {(['owner', 'startup', 'fallback'] as const).map((key, i) => <Field key={id + key} label={['Operator', 'Startup order', 'Fallback actions'][i]}>
        <textarea maxLength={1000} defaultValue={station[key]} onBlur={(e) => {
          const value = e.target.value
          if (value !== station[key]) write((d) => { (d.stations ??= {})[id] = { ...(d.stations[id] ?? station), [key]: value } })
        }} /></Field>)}
      <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true); setStatus('')
        try {
          const latest = useStore.getState().project.showDay?.stations?.[id] ?? station
          const rows = connections.slice(0, 18)
          const pages = [{ title: 'Operator handoff · ' + object.name, body: table(['Operator', 'DMX patch', 'Startup order', 'Fallback actions'],
            [[latest.owner, patch, latest.startup, latest.fallback]]) + table(headers, rows) }]
          for (let i = 18; i < connections.length; i += 25) pages.push({ title: object.name + ' · additional connections', body: table(headers, connections.slice(i, i + 25)) })
          if (await window.api.savePdf(p.name + '-' + object.name + '-handoff.pdf', fieldPdf(p, pages), true, 'A4')) setStatus('Operator sheet saved.')
        } catch (e) { setStatus(String(e)) } finally { setBusy(false) }
      }}>Export operator sheet…</button>
    </>}
    {status && <p role="status">{status}</p>}
  </section>
}

function Dependencies() {
  const p = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const graph = useMemo(() => dependencies(p), [p])
  const roots = [...new Set(graph.edges.map((e) => e.from))]
  const [id, setId] = useState(roots.find((key) => selection.includes(key)) ?? roots[0] ?? '')
  const rows = useMemo(() => dependencyImpact(graph, id), [graph, id])
  return <section className="section"><h4>Dependency map</h4>
    <p className="hint">Trace downstream equipment using the power plan, signal links and assigned LED outputs. Shared upstream components can affect primary and backup paths.</p>
    <Field label="Trace from"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a source</option>
      {roots.map((key) => <option key={key} value={key}>{graph.nodes.get(key)}</option>)}</select></Field>
    {!rows.length && <p>No downstream devices drawn for this source.</p>}
    <div className="production-table"><table><thead><tr><th>Downstream</th><th>Modelled paths</th><th>Shared primary / backup upstream</th></tr></thead><tbody>
      {rows.map((row) => <tr key={row.id}><td>{row.name}</td><td>{[row.power && 'Power', row.primary && 'Primary signal', row.backup && 'Backup signal'].filter(Boolean).join(' · ') || 'Linked'}</td>
        <td className={row.shared.length ? 'warn' : ''}>{row.shared.join(', ') || '—'}</td></tr>)}
    </tbody></table></div>
    {graph.edges.some((edge) => edge.from === id) && <details><summary>Immediate connections</summary>{graph.edges.filter((edge) => edge.from === id).map((edge) => <p key={edge.id}>
      {graph.nodes.get(edge.to)} · {edge.description}{edge.backup && ' · backup'}</p>)}</details>}
  </section>
}

function Modes() {
  const { project, library, selection } = useStore()
  const modes = project.showDay?.modes ?? []
  const objects = project.objects.filter(canModeObject)
  const [name, setName] = useState('Rehearsal')
  const [id, setId] = useState(modes[0]?.id ?? '')
  const [objectId, setObject] = useState(objects.find((o) => selection.includes(o.id))?.id ?? objects[0]?.id ?? '')
  const [status, setStatus] = useState('')
  const [preview, setPreview] = useState<{ base: Project; modeId: string; plan: string; warnings: string[]; draft: Project }>()
  const mode = modes.find((item) => item.id === id)
  const object = objects.find((item) => item.id === objectId)
  const current = object && mode?.objects[object.id]
  const edit = (changes: Partial<ShowMode>) => {
    if (!mode) return
    write((data) => { data.modes = data.modes?.map((item) => item.id === mode.id ? { ...item, ...changes } : item) })
    setPreview(undefined)
  }
  return <section className="section"><h4>Show mode presets</h4>
    <p className="hint">Save scenery positions and screen content for rehearsals, doors, show and reset. Preview a mode before applying it to the drawing. Use its notes to record walkthrough checks.</p>
    <Field label="New mode name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
    <button className="btn" disabled={!name.trim() || !objects.length} onClick={() => {
      const item: ShowMode = { id: uid(), name: name.trim(), note: '', objects: Object.fromEntries(objects.map((o) => [o.id, { pos: o.pos, rot: o.rot, media: o.media }])) }
      write((data) => { (data.modes ??= []).push(item) })
      setId(item.id); setName(''); setPreview(undefined)
    }}>Capture current layout as mode</button>
    <Field label="Saved mode"><select value={id} onChange={(e) => { setId(e.target.value); setPreview(undefined) }}><option value="">Choose mode</option>{modes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {mode && <>
      <div className="btns">
        <button className="btn small" disabled={modes.indexOf(mode) <= 0} onClick={() => { setId(modes[modes.indexOf(mode) - 1].id); setPreview(undefined) }}>Previous mode</button>
        <button className="btn small" disabled={modes.indexOf(mode) >= modes.length - 1} onClick={() => { setId(modes[modes.indexOf(mode) + 1].id); setPreview(undefined) }}>Next mode</button>
      </div>
      <Field label="Walkthrough notes and checks"><textarea key={mode.id} defaultValue={mode.note} onBlur={(e) => { if (e.target.value !== mode.note) edit({ note: e.target.value }) }} /></Field>
      <Field label="Scene object"><select value={objectId} onChange={(e) => setObject(e.target.value)}><option value="">Choose object</option>{objects.map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}</select></Field>
      {object && (!current ? <button className="btn" onClick={() => edit({ objects: { ...mode.objects, [object.id]: { pos: object.pos, rot: object.rot, media: object.media } } })}>Add object to mode</button> :
        <div className="section">
          {!(object.trussMount || object.led || object.projection) && <div className="cols2">
            {(['x', 'y', 'z'] as const).map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={current.pos[axis]} onChange={(n) => edit({ objects: { ...mode.objects, [object.id]: { ...current, pos: { ...current.pos, [axis]: n } } } })} /></Field>)}
            <Field label="Plan rotation"><Num unit="°" value={current.rot.z} onChange={(z) => edit({ objects: { ...mode.objects, [object.id]: { ...current, rot: { ...current.rot, z } } } })} /></Field>
          </div>}
          {(object.role === 'screen' || object.projection || object.led) && <>
            <p>Screen content · {current.media?.label ?? current.media?.kind ?? 'None'}</p>
            <div className="btns"><ImagePickerButton label="Choose mode image…" onApply={({ url, name }) =>
              edit({ objects: { ...mode.objects, [object.id]: { ...current, media: { kind: 'image', imageData: url, label: name, brightness: current.media?.brightness ?? 1 } } } })} />
              <button className="btn small" onClick={() => edit({ objects: { ...mode.objects, [object.id]: { ...current, media: undefined } } })}>Clear mode content</button>
              <button className="btn small" onClick={() => edit({ objects: { ...mode.objects, [object.id]: { ...current, media: object.media } } })}>Use current source</button></div>
          </>}
          <button className="btn small" onClick={() => {
            const { [object.id]: _removed, ...remaining } = mode.objects
            edit({ objects: remaining })
          }}>Remove object from mode</button>
        </div>)}
      {Object.keys(mode.objects).filter((key) => !objects.some((o) => o.id === key)).map((key) => <div key={key} className="row">
        <span>{project.objects.find((o) => o.id === key)?.name ?? 'Removed object'} · unavailable in this preset</span>
        <button className="btn small" onClick={() => {
          const { [key]: _removed, ...remaining } = mode.objects
          edit({ objects: remaining })
        }}>Remove unavailable object</button>
      </div>)}
      <button className="btn" onClick={() => {
        setPreview(undefined); setStatus('')
        try {
          const draft = validateDraft(project, showModeDraft(project, mode))
          const analysis = analyse(draft, library.userSpeakers)
          const known = new Set(analyse(project, library.userSpeakers).warnings.map((item) => item.id + ':' + item.text))
          setPreview({ base: project, modeId: mode.id, draft, plan: plotSvg(draft, analysis, { kind: 'rigging', width: 960, height: 490, labels: true,
            marks: draft.objects.filter((o) => mode.objects[o.id]).map((o) => ({ id: o.id, pos: o.pos, name: o.name, state: 'changed' })) }, library.userSpeakers),
            warnings: analysis.warnings.filter((item) => item.level !== 'info' && !known.has(item.id + ':' + item.text)).map((item) => item.text) })
        } catch (e) { setStatus(String(e)) }
      }}>Preview mode</button>
      {preview?.modeId === mode.id && <>
        <div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: preview.plan }} />
        {preview.warnings.map((text, i) => <p className="warn" key={i}>{text}</p>)}
        <button className="btn primary" disabled={preview.base !== project} onClick={() => {
          if (useStore.getState().project !== preview.base) return
          useStore.getState().commit((p) => { p.objects = preview.draft.objects })
          setPreview(undefined); setStatus('Mode applied. Open the viewport to walk through this setup.')
        }}>Apply mode to drawing</button>
      </>}
      <button className="btn small" onClick={() => { write((d) => { d.modes = d.modes?.filter((item) => item.id !== mode.id) }); setId(''); setPreview(undefined) }}>Remove mode</button>
    </>}
    {status && <p role="status">{status}</p>}
  </section>
}

function Sources() {
  const p = useStore((s) => s.project)
  const selected = useStore((s) => s.selection[0])
  const [id, setId] = useState(selected ?? '')
  const [missing, setMissing] = useState(false)
  const rows = useMemo(() => sourceRows(p), [p])
  const row = rows.find((item) => item.id === id)
  return <section className="section"><h4>Equipment data provenance</h4>
    <p className="hint">Review the installed values and their origin before issuing. Record the manufacturer document, revision and any project overrides. Unknown critical fields stay visible after source review.</p>
    <Field label="Equipment"><select value={row?.id ?? ''} onChange={(e) => setId(e.target.value)}><option value="">Choose equipment</option>{rows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {row && <SourceEditor key={id} row={row} />}
    <label className="chk"><input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />Only show records needing review</label>
    <div className="production-table"><table><thead><tr><th>Equipment</th><th>Origin</th><th>Missing data or overrides</th></tr></thead><tbody>
      {rows.filter((row) => !missing || row.flags.length).map((item) => <tr key={item.id}>
        <td><button className="btn small" onClick={() => setId(item.id)}>{item.name}</button></td><td>{item.record?.source || item.legacy?.url || item.origin}</td><td>{item.flags.join(' · ') || 'Reviewed'}</td>
      </tr>)}
    </tbody></table></div>
  </section>
}

function SourceEditor({ row }: { row: ReturnType<typeof sourceRows>[number] }) {
  const [draft, setDraft] = useState<SourceRecord>(row.record ? { ...row.record, checked: row.verified } : { source: row.legacy?.url ?? row.origin, document: '', revision: row.legacy?.revision ?? '', values: '', checked: row.legacy?.verified ?? false })
  const [saved, setSaved] = useState(false)
  return <div className="section">
    {row.installed.length > 0 && <p>Installed values · {row.installed.join(' · ')}</p>}
    {(['source', 'document', 'revision', 'values'] as const).map((key, i) => <Field key={key} label={['Source or link', 'Manufacturer document / page', 'Document revision', 'Verified values and override reasons'][i]}>
      <input value={draft[key]} onChange={(e) => { setDraft({ ...draft, [key]: e.target.value, checked: false }); setSaved(false) }} />
    </Field>)}
    <label className="chk"><input type="checkbox" checked={draft.checked} onChange={(e) => { setDraft({ ...draft, checked: e.target.checked }); setSaved(false) }} />Reviewed against the recorded source</label>
    <button className="btn" disabled={!draft.source.trim() || (draft.checked && !draft.document.trim())} onClick={() => {
      write((d) => { (d.sources ??= {})[row.id] = { ...draft, fingerprint: row.fingerprint } }); setSaved(true)
    }}>Save equipment source</button>
    {saved && <p role="status">Source saved.</p>}
  </div>
}

const tabs = {
  issues: ['Issue board', IssueBoard], approvals: ['Sign-off', Approvals], stations: ['Operator sheets', StationSheets],
  dependencies: ['Dependencies', Dependencies], modes: ['Show modes', Modes], sources: ['Data sources', Sources]
} as const

export type ShowDayTab = keyof typeof tabs

export function ShowDayDesk() {
  const tab = useStore((s) => s.showDayTab) ?? 'issues'
  const setTab = (next: ShowDayTab) => useStore.getState().set({ showDayTab: next })
  const Panel = tabs[tab][1]
  return <><div className="btns">{(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => <button className={'btn small' + (tab === key ? ' primary' : '')} key={key} onClick={() => setTab(key)}>{tabs[key][0]}</button>)}</div><Panel /></>
}
