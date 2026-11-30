import { useState } from 'react'
import { analyse } from '../engine/analysis'
import { fieldPdf, table } from '../export/fieldReports'
import { plotSvg } from '../export/plot'
import { rasterSnapshot } from '../export/problemSnapshots'
import { uid, useStore } from '../lib/store'
import { captureViewport } from '../views/Viewport3D'
import { Field, MM } from './ui'

export function ProblemSnapshots() {
  const { project, library, selection, commit } = useStore()
  const [ids, setIds] = useState(selection)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [width, setWidth] = useState(8)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const objects = project.objects.filter((o) => ids.includes(o.id))
  const snapshots = project.problemSnapshots ?? []
  const capture = async (view: 'plan' | '3d') => {
    if (!objects.length || !title.trim()) return
    setBusy(true); setStatus('')
    try {
      const w = 1000, h = 625
      const scale = w / Math.max(.1, width)
      const centre = objects[0].pos
      const image = view === '3d' ? captureViewport() : await rasterSnapshot(plotSvg(project, analyse(project, library.userSpeakers), {
        kind: 'rigging', width: w, height: h, underlays: true, labels: true, registration: { scale, x0: w / 2 - centre.x * scale, y0: h / 2 + centre.y * scale },
        marks: objects.map((o) => ({ name: o.name, id: o.id, pos: o.pos, state: 'changed' }))
      }, library.userSpeakers))
      if (!image) throw new Error('Open the 3D view and frame the issue before capturing it.')
      if (useStore.getState().project !== project) throw new Error('The project changed while capturing the snapshot.')
      const labels = objects.map((o, i) => (i + 1) + '. ' + o.name + ' · X/Y/Z ' + [o.pos.x, o.pos.y, o.pos.z].map((n) => Math.round(n * 1000)).join(' / ') + ' mm')
      commit((p) => { (p.problemSnapshots ??= []).push({ id: uid(), title: title.trim(), note: note.trim(), objectIds: objects.map((o) => o.id), labels, image }) })
      setTitle(''); setNote(''); setStatus('Snapshot saved. It will appear in offline crew and client review exports.')
    } catch (error) { setStatus((error as Error).message) } finally { setBusy(false) }
  }
  return <section className="section"><h4>Problem snapshots</h4>
    <p className="hint">Select the affected objects. A cropped plan centres on the first linked object. For a 3D snapshot, frame the issue in the viewport before opening this tool. Add any clearance or measurement details for the reviewer.</p>
    <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160}/></Field>
    <Field label="Notes and measurements"><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={3000}/></Field>
    <details><summary>Linked objects ({objects.length})</summary>{project.objects.map((o) => <label className="chk" key={o.id}>
      <input type="checkbox" checked={ids.includes(o.id)} onChange={(e) => setIds(e.target.checked ? [...ids, o.id] : ids.filter((id) => id !== o.id))}/>{o.name}</label>)}</details>
    <Field label="Plan crop width"><MM value={width} onChange={setWidth}/></Field>
    <div className="btns">
      <button className="btn" disabled={busy || !title.trim() || !objects.length || !(width > 0)} onClick={() => void capture('plan')}>Capture cropped plan</button>
      <button className="btn" disabled={busy || !title.trim() || !objects.length} onClick={() => void capture('3d')}>Capture 3D view</button>
    </div>
    {snapshots.map((row) => <article className="section" key={row.id}><h4>{row.title}</h4><p>{row.note}</p>
      <img src={row.image} alt={row.title} style={{ width: '100%', maxWidth: 600 }} />
      <div className="btns"><button className="btn" onClick={async () => {
        try {
          if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(row.image)) throw new Error('Snapshot image is invalid.')
          const saved = await window.api.savePdf(project.name + '-issue-snapshot.pdf', fieldPdf(project, [{ title: row.title,
            body: '<img style="width:100%;max-height:400px;object-fit:contain" src="' + row.image + '"/>' + table(['Notes', 'Affected objects'], [[row.note, row.labels.join(' · ')]]) }]), true, 'A4')
          if (saved) setStatus('Snapshot sheet saved.')
        } catch (error) { setStatus(String(error)) }
      }}>Export snapshot sheet…</button>
        <button className="btn" onClick={() => commit((p) => { p.problemSnapshots = p.problemSnapshots?.filter((item) => item.id !== row.id) })}>Remove snapshot</button>
      </div>
    </article>)}
    {status && <p role="status">{status}</p>}
  </section>
}
