import { resolveHandoverPaths } from '../engine/handoverPaths'
import { useEffect, useMemo, useState } from 'react'
import { changeImpact, moveDraft, captureAssembly, insertAssembly, failureOptions, simulateFailure, same, type Assembly, type Failure, type Impact } from '../engine/showOperations'
import { compareProjects, mergedProject, readProject } from '../engine/projectMerge'
import { Field, MM, Txt } from './ui'
import { fieldPdf, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import type { Project, Vec3 } from '../lib/types'

const zero = { x: 0, y: 0, z: 0 }
const axes = ['x', 'y', 'z'] as const

function Coordinates({ value, change }: { value: Vec3; change: (value: Vec3) => void }) {
  return <>{axes.map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={value[axis]} onChange={(n) => change({ ...value, [axis]: n })} /></Field>)}</>
}

const heads = ['Department / check', 'Item', 'Result']
function ImpactRows({ rows }: { rows: Impact[] }) {
  return rows.length ? <div className="production-table" dangerouslySetInnerHTML={{ __html: table(heads, rows.map((row) => [row.section, row.name, row.detail])) }} /> :
    <p className="hint">No affected items found under the current model.</p>
}
async function exportRows(project: Project, title: string, rows: Impact[]) {
  return window.api.savePdf(project.name + '-' + title.toLowerCase().replaceAll(' ', '-') + '.pdf',
    fieldPdf(project, [{ title, body: table(heads, rows.map((row) => [row.section, row.name, row.detail])) }]), true, 'A4')
}

export function ChangeImpact() {
  const { project, selection, library, commit } = useStore()
  const [delta, setDelta] = useState<Vec3>(zero)
  const [source, setSource] = useState<Project>()
  const [message, notify] = useState('')
  const candidate = useMemo(() => source ?? moveDraft(project, selection, delta), [source, project, selection, delta])
  const rows = useMemo(() => changeImpact(project, candidate, library.userSpeakers), [project, candidate, library.userSpeakers])
  const moved = useMemo(() => !same(project.objects, candidate.objects), [project.objects, candidate.objects])
  const choose = async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'OpenRig project', extensions: ['orig', 'json'] }])
      if (file) {
        const design = readProject(new TextDecoder().decode(file.data))
        resolveHandoverPaths(design, file.path)
        setSource(design); notify('Comparing ' + file.name)
      }
    } catch (error) { notify(String(error)) }
  }
  return <>
    <p>Preview the impact of moving the current selection, or compare against another saved design. Chord-mounted loads follow selected trusses.</p>
    <div className="btns"><button className="btn" onClick={() => void choose()}>Compare alternate design…</button>
      {source && <button className="btn" onClick={() => { setSource(undefined); notify('') }}>Return to move preview</button>}</div>
    {!source && <><p>{selection.length} objects selected</p><Coordinates value={delta} change={setDelta} /></>}
    <ImpactRows rows={rows} />
    <div className="btns">
      {!source && <button className="btn primary" disabled={!moved} onClick={() => {
        if (rows.some((row) => row.section === 'Checks' && row.detail.includes('interfere'))) { notify('Resolve the fixture clearance before applying this move.'); return }
        commit((p) => { p.objects = candidate.objects })
        setDelta(zero); notify('Moved the selection. The change can be undone.')
      }}>Apply move</button>}
      <button className="btn" disabled={!rows.length} onClick={() => void exportRows(project, 'Change impact', rows).catch((error) => notify(String(error)))}>Export impact sheet…</button>
    </div>
    {message && <p role="status">{message}</p>}
  </>
}

export function FailureDrills() {
  const project = useStore((s) => s.project)
  const [failure, setFailure] = useState<Failure>({ devices: [], power: [], led: [] })
  const [message, notify] = useState('')
  const options = useMemo(() => failureOptions(project), [project])
  const rows = useMemo(() => simulateFailure(project, failure), [project, failure])
  const devices = project.objects.filter((o) => project.preview?.signals?.some((link) => link.from === o.id || link.to === o.id))
  const toggle = (field: keyof Failure, value: string, active: boolean) => setFailure((old) => ({
    ...old, [field]: active ? [...old[field], value] : old[field].filter((item) => item !== value)
  }))
  return <>
    <p>Select equipment or a supply to take out of service in this simulation. The patch and design stay as issued.</p>
    <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 20 }}>
      {([
        ['devices', 'Signal devices', devices.map((o) => ({ id: o.id, name: o.name }))],
        ['power', 'Power supplies', options.power.map((name) => ({ id: name, name }))],
        ['led', 'LED controllers & extenders', options.led]
      ] as const).map(([field, title, items]) => <div className="section" key={field}>
        <h4>{title}</h4>
        {!items.length && <p className="hint">No assigned equipment.</p>}
        {items.map((item) => <label className="chk" key={item.id}><input type="checkbox" checked={failure[field].includes(item.id)}
          onChange={(e) => toggle(field, item.id, e.target.checked)} /> {item.name}</label>)}
      </div>)}
    </div>
    <ImpactRows rows={rows} />
    <div className="btns">
      <button className="btn" onClick={() => setFailure({ devices: [], power: [], led: [] })}>Reset drill</button>
      <button className="btn" disabled={!rows.length} onClick={() => void exportRows(project, 'Failure drill', rows).catch((error) => notify(String(error)))}>Export drill sheet…</button>
    </div>
    {message && <p role="status">{message}</p>}
  </>
}

export function Assemblies() {
  const { project, selection, commit, set, library } = useStore()
  const [saved, setSaved] = useState<Assembly[]>([])
  const [id, choose] = useState('')
  const [name, rename] = useState('')
  const [at, move] = useState<Vec3>(zero)
  const [message, notify] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let live = true
    void window.api.libLoad('show-assemblies').then((data) => { if (live && Array.isArray(data)) setSaved(data) })
      .catch((error) => { if (live) notify(String(error)) }).finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [])
  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      const assembly = captureAssembly(project, selection, name.trim(), uid(), library.userSpeakers)
      const next = [...saved, assembly]
      await window.api.libSave('show-assemblies', next)
      setSaved(next); choose(assembly.id); notify('Saved ' + assembly.name + ' on this machine.')
    } catch (error) { notify(String(error)) }
    finally { setBusy(false) }
  }
  const assembly = saved.find((item) => item.id === id)
  const insert = () => {
    if (!assembly) return
    try {
      const draft = structuredClone(project)
      const ids = insertAssembly(draft, assembly, at, uid)
      if (assembly.speakers?.some((speaker) => library.userSpeakers.some((s) => s.id === speaker.id && !same(s, speaker))))
        throw new Error('A local speaker profile differs from a profile in this assembly.')
      const merged = [...new Map([...library.userSpeakers, ...(assembly.speakers ?? [])].map((speaker) => [speaker.id, speaker])).values()]
      commit((p) => Object.assign(p, draft))
      set({ selection: ids, library: { ...library, userSpeakers: merged }, showTools: null, step: 'venue' })
      useStore.getState().frameSelection()
    } catch (error) { notify(String(error)) }
  }
  return <>
    <p>Save a selection as a reusable rig. Internal links and relative positions are carried into the new design. Patch addresses and roof assignments are cleared for the new show.</p>
    <Field label="Assembly name"><Txt value={name} onChange={rename} /></Field>
    <button className="btn" disabled={busy || !name.trim() || !selection.length} onClick={() => void save()}>Save {selection.length} selected objects</button>
    <Field label="Saved assembly"><select value={id} onChange={(e) => choose(e.target.value)}><option value="">Choose assembly</option>
      {saved.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.objects.length} objects</option>)}</select></Field>
    {assembly && <><p>The first saved object will be placed at these coordinates.</p><Coordinates value={at} change={move} />
      <button className="btn primary" onClick={insert}>Insert assembly</button></>}
    {message && <p role="status">{message}</p>}
  </>
}

export function SharedMerge() {
  const { project, commit, library } = useStore()
  const [other, setOther] = useState<Project>()
  const [base, setBase] = useState<Project>()
  const [picked, pick] = useState<string[]>([])
  const [department, filter] = useState('')
  const [message, notify] = useState('')
  const rows = useMemo(() => other ? compareProjects(project, other, base) : [], [project, other, base])
  const shown = rows.filter((row) => !department || row.group === department)
  const selected = rows.filter((row) => picked.includes(row.id))
  const load = async (common: boolean) => {
    try {
      const [file] = await window.api.openFiles([{ name: 'OpenRig project', extensions: ['orig', 'json'] }])
      if (!file) return
      const data = readProject(new TextDecoder().decode(file.data))
      resolveHandoverPaths(data, file.path)
      if (common) setBase(data)
      else setOther(data)
      pick([])
      notify('')
    } catch (error) { notify(String(error)) }
  }
  return <>
    <p>Open the other copy and, when available, the common original. With an original, edits made independently in both copies are marked as conflicts.</p>
    <div className="btns"><button className="btn" onClick={() => void load(false)}>Open incoming show…</button>
      <button className="btn" onClick={() => void load(true)}>Open common original…</button>
      {base && <button className="btn small" onClick={() => { setBase(undefined); pick([]) }}>Remove original</button>}</div>
    {other && <>
      <p>Incoming {other.name || 'Untitled'} · {rows.length} differences · {rows.filter((r) => r.conflict).length} need review</p>
      <Field label="Department"><select value={department} onChange={(e) => filter(e.target.value)}><option value="">All departments</option>
        {['Lighting', 'Audio', 'Rigging', 'Video', 'Venue', 'Power'].map((name) => <option key={name}>{name}</option>)}</select></Field>
      <button className="btn small" onClick={() => pick([...new Set([...picked, ...shown.filter((r) => !r.conflict && r.incoming).map((r) => r.id)])])}>Select non-conflicting additions and updates</button>
      <div className="list show-findings">{shown.map((row) => <details className="section" key={row.id}>
        <summary>{row.group} · {row.name} · {row.conflict ? 'Review conflict' : row.incoming ? row.before ? 'Update' : 'Add' : 'Remove'}</summary>
        <label className="chk"><input type="checkbox" checked={picked.includes(row.id)} onChange={(e) =>
          pick(e.target.checked ? [...picked, row.id] : picked.filter((id) => id !== row.id))} /> {row.incoming ? 'Accept incoming version' : 'Accept deletion'}</label>
        <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>{JSON.stringify({
          current: row.before && 'point' in row.before ? row.before.point : row.before,
          incoming: row.incoming && 'point' in row.incoming ? row.incoming.point : row.incoming
        }, null, 2)}</pre>
      </details>)}</div>
      <button className="btn" disabled={!selected.length} onClick={() => {
        try {
          const draft = mergedProject(project, other, selected)
          void exportRows(project, 'Merge impact', changeImpact(project, draft, library.userSpeakers)).catch((error) => notify(String(error)))
        } catch (error) { notify(String(error)) }
      }}>Export selected changes impact…</button>
      <button className="btn primary" disabled={!selected.length} onClick={() => {
        try {
          const draft = mergedProject(project, other, selected)
          commit((p) => Object.assign(p, draft))
          notify('Applied ' + selected.length + ' selected changes. The merge can be undone.')
          pick([])
        } catch (error) { notify(String(error)) }
      }}>Apply {selected.length} selected changes</button>
    </>}
    {message && <p role="status">{message}</p>}
  </>
}
