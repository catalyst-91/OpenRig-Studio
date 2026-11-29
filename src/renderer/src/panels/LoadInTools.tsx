import { analyse } from '../engine/analysis'
import { plotSvg } from '../export/plot'
import { useState } from 'react'
import { addDependency, DEPARTMENTS, setTaskDone, starterTasks, waitingFor, type Department, type LoadInTask } from '../engine/loadIn'
import { exportCrewView } from '../export/crewView'
import { uid, useStore } from '../lib/store'
import { Field, Txt } from './ui'

export function LoadInTools() {
  const { project, commit, selection, library } = useStore()
  const [department, setDepartment] = useState<Department | 'All'>('All')
  const [taskId, setTaskId] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const tasks = project.loadIn ?? []
  const active = tasks.find((t) => t.id === taskId)
  const activeObject = project.objects.find((o) => o.id === active?.objectId)
  const update = (change: Partial<LoadInTask>) => commit((p) => {
    const task = p.loadIn?.find((t) => t.id === taskId)
    if (task) Object.assign(task, change)
  })
  const save = async () => {
    setBusy(true)
    try {
      const path = await window.api.saveFile(project.name + '-crew.html', [{ name: 'Offline crew view', extensions: ['html'] }], exportCrewView(project, library.userSpeakers))
      if (path) setMessage('Crew view saved. Open the HTML file in a browser. Crew check-offs stay on that device.')
    } catch (error) { setMessage('Could not save crew view: ' + String(error)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="btns">
      <button className="btn" disabled={!!tasks.length} onClick={() => commit((p) => { if (!p.loadIn?.length) p.loadIn = starterTasks(p, uid) })}>Build starter sequence</button>
      <button className="btn" onClick={() => {
        const id = uid()
        const objectId = selection.length === 1 ? selection[0] : undefined
        commit((p) => { (p.loadIn ??= []).push({ id, title: 'New load-in check', department: department === 'All' ? 'Production' : department, objectId, after: [] }) })
        setTaskId(id)
      }}>Add check</button>
      <button className="btn primary" disabled={busy} onClick={() => void save()}>Save offline crew view…</button>
    </div>
    <Field label="Department"><select value={department} onChange={(e) => setDepartment(e.target.value as Department | 'All')}>
      <option>All</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
    </select></Field>
    <div className="list show-findings">
      {tasks.filter((t) => department === 'All' || department === t.department).map((t) => {
        const waiting = waitingFor(tasks, t)
        return <div key={t.id} className="row">
          <input type="checkbox" aria-label={'Check ' + t.title} checked={!!t.done} disabled={!t.done && !!waiting.length} onChange={(e) =>
            commit((p) => { if (p.loadIn) setTaskDone(p.loadIn, t.id, e.target.checked) })} />
          <button className={'btn small' + (t.id === taskId ? ' primary' : '')} onClick={() => setTaskId(t.id)}>
            {t.title}{waiting.length ? ' · waiting on ' + waiting.length : ''}</button>
        </div>
      })}
    </div>
    {active && <div className="section">
      <Field label="Check"><Txt value={active.title} onChange={(title) => update({ title })} /></Field>
      <Field label="Department"><select value={active.department} onChange={(e) => update({ department: e.target.value as Department })}>
        {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
      </select></Field>
      <Field label="Linked position"><select value={active.objectId ?? ''} onChange={(e) => update({ objectId: e.target.value || undefined })}>
        <option value="">Whole show</option>
        {project.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select></Field>
      <Field label="Build state"><select value={active.state ?? ''} onChange={(e) => update({ state: (e.target.value || undefined) as LoadInTask['state'] })}>
        <option value="">Choose build state</option><option value="floor">On the floor</option><option value="assembly">Partly built</option><option value="flown">Flown</option>
      </select></Field>
      {activeObject && <details><summary>Locate this step on the drawing</summary><div dangerouslySetInnerHTML={{ __html: plotSvg(project,
        analyse(project, library.userSpeakers), { kind: 'rigging', width: 850, height: 440,
          marks: [{ pos: activeObject.pos, name: activeObject.name }] }, library.userSpeakers) }} /></details>}
      <Field label="Temporary supports"><Txt value={active.temporarySupports ?? ''} onChange={(temporarySupports) => update({ temporarySupports })} /></Field>
      <Field label="Checks before moving"><Txt value={active.beforeLift ?? ''} onChange={(beforeLift) => update({ beforeLift })} /></Field>
      <Field label="Add prerequisite"><select value="" onChange={(e) => {
        const id = e.target.value
        if (!id) return
        const draft = structuredClone(tasks)
        if (!addDependency(draft, draft.find((t) => t.id === active.id)!, id)) {
          setMessage('That dependency would create a loop.')
          return
        }
        commit((p) => { p.loadIn = draft })
        setMessage('')
      }}>
        <option value="">Choose an earlier check</option>
        {tasks.filter((t) => t.id !== active.id && !active.after.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select></Field>
      {active.after.map((id) => <div className="row" key={id}><span>{tasks.find((t) => t.id === id)?.title ?? 'Missing prerequisite'}</span>
        <button className="btn small" onClick={() => update({ after: active.after.filter((x) => x !== id) })}>Remove link</button></div>)}
      <button className="btn small danger" onClick={() => {
        commit((p) => { p.loadIn = (p.loadIn ?? []).filter((t) => t.id !== active.id).map((t) => ({ ...t, after: t.after.filter((id) => id !== active.id) })) })
        setTaskId('')
      }}>Remove check</button>
    </div>}
    {message && <p role="status">{message}</p>}
  </>
}
