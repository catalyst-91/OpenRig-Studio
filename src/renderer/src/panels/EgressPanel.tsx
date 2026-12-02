// Crowd capacity and egress: exits, widths, clearing times and walking distances around the set.
import { useMemo, useState } from 'react'
import { defaultEgress, egress, egressSvg, type EgressSettings, type Exit } from '../engine/egress'
import { fieldPdf, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import { Field, Num, Txt } from './ui'

export function EgressPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const s: EgressSettings = { ...defaultEgress(), ...(project.egress ?? {}) }
  const r = useMemo(() => egress(project), [project])
  const svg = useMemo(() => egressSvg(r, s.maxTravelM, 760), [r, s.maxTravelM])
  const [status, setStatus] = useState('')
  const put = (patch: Partial<EgressSettings>) => commit((p) => { p.egress = { ...defaultEgress(), ...(p.egress ?? {}), ...patch } })
  const putExit = (id: string, patch: Partial<Exit>) => put({ exits: s.exits.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  const own = new Set(s.exits.map((e) => e.id))
  const addExit = () => {
    const a = project.settings.audio?.audience
    const n = s.exits.length + 1
    put({ exits: [...s.exits, { id: uid(), name: `Exit ${n}`, x: a ? (n % 2 ? a.x0 - 1 : a.x1 + 1) : 0, y: a ? a.y0 : -20, widthM: 2 }] })
  }
  const rows = r.exits.map((e) => [e.name, `${e.x.toFixed(1)}, ${e.y.toFixed(1)}`, `${e.widthM.toFixed(2)} m${e.stairs ? ' (stairs)' : ''}`, e.blockedBy ? `Blocked by ${e.blockedBy}` : String(e.assigned), e.blockedBy ? '—' : `${e.clearMin.toFixed(1)} min`])
  const save = async () => {
    const body = table(['', ''], [
      ['Occupants', `${r.occupants} (${r.occupantSource})`], ['Evacuation target', `${r.evacMin} min`],
      ['Exit width', `${r.totalWidthM.toFixed(1)} m in all, ${r.usableWidthM.toFixed(1)} m with the widest lost`], ['Width needed', `${r.neededWidthM.toFixed(1)} m at ${s.flowPerMMin} people per metre per minute`],
      ['Longest walk to an exit', `${r.travel.maxM.toFixed(0)} m (limit ${s.maxTravelM} m)`], ['Slowest exit', `${r.worstClearMin.toFixed(1)} min`]
    ]) + table(['Exit', 'Position', 'Width', 'People (nearest exit)', 'Clears in'], rows)
      + (r.notes.length ? '<h2>Notes</h2><ul>' + r.notes.map((n) => `<li>${n}</li>`).join('') + '</ul>' : '')
      + '<p>Planning figures only. The venue\'s fire strategy, the licence and the safety advisory group govern capacity and exits.</p>'
    const pages = [{ title: 'Crowd capacity and egress', body }, ...(svg ? [{ title: 'Walking distance to the nearest exit', body: svg + `<p>Green next to an exit, red at ${s.maxTravelM} m and beyond; grey is stage, set and other obstacles.</p>` }] : [])]
    try { const f = await window.api.savePdf(`${project.name} - Egress.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const ok = r.exits.length > 0 && r.usableWidthM >= r.neededWidthM && !r.travel.overLimit && r.worstClearMin <= r.evacMin && !r.exits.some((e) => e.blockedBy)
  return (
    <section className="section">
      <h4>Crowd capacity and egress</h4>
      <p className="hint">Checks the audience against the exits: total exit width with the widest exit lost, how long each exit takes to clear the people nearest to it, and the walking distance from every seat or standing spot to an exit around the stage, FOH, towers and set. Doors placed from a venue drawing count as exits automatically.</p>
      <div className="kv">
        <span>Occupants</span><span>{r.occupants} ({r.occupantSource})</span>
        <span>Exit width</span><span>{r.totalWidthM.toFixed(1)} m · {r.usableWidthM.toFixed(1)} m with the widest lost</span>
        <span>Needed</span><span>{r.neededWidthM.toFixed(1)} m to clear in {r.evacMin} min</span>
        <span>Longest walk</span><span>{r.travel.maxM.toFixed(0)} m</span>
        <span>Slowest exit</span><span>{r.worstClearMin.toFixed(1)} min</span>
      </div>
      <p style={{ color: ok ? 'var(--ok)' : 'var(--warn)' }}>{ok ? 'Exits, widths and travel distances are within the planning limits.' : 'See the notes below.'}</p>
      {r.notes.map((n, i) => <p key={i} className="hint" style={{ color: 'var(--warn)' }}>{n}</p>)}
      <h4>Exits</h4>
      <div className="production-table"><table className="grid-table">
        <thead><tr><th>Name</th><th>x</th><th>y</th><th>Clear width</th><th>Stairs</th><th>People</th><th>Clears in</th><th></th></tr></thead>
        <tbody>{r.exits.map((e) => own.has(e.id) ? <tr key={e.id} style={{ color: e.blockedBy ? 'var(--bad)' : undefined }}>
          <td><Txt value={e.name} onChange={(name) => putExit(e.id, { name })} /></td>
          <td><Num value={e.x} unit="m" step={0.5} onChange={(x) => putExit(e.id, { x })} /></td>
          <td><Num value={e.y} unit="m" step={0.5} onChange={(y) => putExit(e.id, { y })} /></td>
          <td><Num value={e.widthM} unit="m" step={0.1} min={0} onChange={(widthM) => putExit(e.id, { widthM })} /></td>
          <td><input type="checkbox" checked={!!e.stairs} onChange={(ev) => putExit(e.id, { stairs: ev.target.checked })} /></td>
          <td>{e.blockedBy ? `Blocked by ${e.blockedBy}` : e.assigned}</td><td>{e.blockedBy ? '—' : `${e.clearMin.toFixed(1)} min`}</td>
          <td><button className="btn small" onClick={() => put({ exits: s.exits.filter((x) => x.id !== e.id) })}>Remove</button></td>
        </tr> : <tr key={e.id} style={{ color: e.blockedBy ? 'var(--bad)' : undefined }}>
          <td>{e.name} (venue door)</td><td>{e.x.toFixed(1)}</td><td>{e.y.toFixed(1)}</td><td>{e.widthM.toFixed(2)} m</td><td></td>
          <td>{e.blockedBy ? `Blocked by ${e.blockedBy}` : e.assigned}</td><td>{e.blockedBy ? '—' : `${e.clearMin.toFixed(1)} min`}</td><td></td>
        </tr>)}</tbody>
      </table></div>
      <div className="btns"><button className="btn" onClick={addExit}>Add exit</button></div>
      <h4>Settings</h4>
      <Field label="Set capacity"><label className="chk"><input type="checkbox" checked={s.occupants !== undefined} onChange={(e) => put({ occupants: e.target.checked ? r.occupants : undefined })} /> Enter a capacity instead of counting seats</label></Field>
      {s.occupants !== undefined && <Field label="Capacity"><Num value={s.occupants} step={50} min={0} onChange={(occupants) => put({ occupants })} /></Field>}
      <Field label="Standing density"><Num value={s.standingPerM2} unit="per m²" step={0.25} min={0.25} max={4} onChange={(standingPerM2) => put({ standingPerM2 })} /></Field>
      <Field label="Evacuation time"><Num value={r.evacMin} unit="min" step={0.5} min={1} onChange={(evacMin) => put({ evacMin })} /></Field>
      <Field label="Max walk to exit"><Num value={s.maxTravelM} unit="m" step={5} min={5} onChange={(maxTravelM) => put({ maxTravelM })} /></Field>
      <Field label="Exit flow"><Num value={s.flowPerMMin} unit="per m/min" step={1} min={20} max={120} onChange={(flowPerMMin) => put({ flowPerMMin })} /></Field>
      {svg && <><h4>Walking distance</h4><div className="egress-plan" style={{ background: '#fff', borderRadius: 4, padding: 4, overflow: 'auto', maxHeight: 520 }} dangerouslySetInnerHTML={{ __html: svg }} /></>}
      <div className="btns"><button className="btn" onClick={() => void save()}>Egress PDF…</button></div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
