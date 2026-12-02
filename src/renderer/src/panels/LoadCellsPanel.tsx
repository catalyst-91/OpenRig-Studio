// Live load-cell monitoring: readings in, linked to motors, compared with the plan during the lift.
import { useEffect, useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { autoMap, checkCells, defaultLoadCells, type LoadCellSettings } from '../engine/loadCells'
import { fieldPdf, table } from '../export/fieldReports'
import { clearCells, listenCells, simulateCells, useLive } from '../lib/live'
import { useStore } from '../lib/store'
import { Field, Num } from './ui'

const COLOUR = { ok: 'var(--ok)', warn: 'var(--warn)', alarm: 'var(--bad)', over: 'var(--bad)', stale: 'var(--warn)', unmapped: undefined, waiting: undefined }

export function LoadCellsPanel() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const commit = useStore((s) => s.commit)
  const a = useMemo(() => analyse(project, user), [project, user])
  const cells = useLive((s) => s.cells)
  const log = useLive((s) => s.cellLog)
  const on = useLive((s) => s.cellsOn)
  const s: LoadCellSettings = { ...defaultLoadCells(), ...(project.loadCells ?? {}) }
  const put = (patch: Partial<LoadCellSettings>) => commit((p) => { p.loadCells = { ...defaultLoadCells(), ...(p.loadCells ?? {}), ...patch } })
  const [st, setSt] = useState<{ udpPort: number; file?: string; lastAgeS?: number }>({ udpPort: 0 })
  const [msg, setMsg] = useState('')
  const [now, setNow] = useState(Date.now())
  const simOn = useLive((s) => s.cellsSim)
  useEffect(() => { const t = setInterval(() => { setNow(Date.now()); void window.api.cellsStatus().then(setSt) }, 1000); return () => clearInterval(t) }, [])
  const rows = useMemo(() => checkCells(project, a, cells, now), [project, a, cells, now])
  const hoists = project.objects.filter((o) => o.kind === 'hoist' && o.typeId !== 'tower-gs')
  // unknown cells that start reporting are added to the list, linked by name where possible
  useEffect(() => {
    const unknown = Object.keys(cells).filter((id) => !s.cells.some((c) => c.id === id))
    if (unknown.length) put({ cells: [...s.cells, ...autoMap(project, unknown, s.cells)] })
  }, [Object.keys(cells).join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const startUdp = async () => { setMsg(''); try { listenCells(true); await window.api.cellsUdp(s.udpPort) } catch (e) { setMsg(`Could not listen on UDP ${s.udpPort}: ${(e as Error).message}`) } }
  const follow = async () => { setMsg(''); try { const r = await window.api.cellsFile(); if (r) listenCells(true) } catch (e) { setMsg((e as Error).message) } }
  const stopAll = async () => { await window.api.cellsUdpStop(); await window.api.cellsFileStop(); listenCells(false) }
  const simulate = () => {
    if (simOn) { simulateCells(null); return }
    // planned loads with noise, and one motor drifting heavier as if it were trimmed high
    const drift = hoists[Math.floor(hoists.length / 2)]?.id
    put({ cells: autoMap(project, hoists.map((h) => h.name), s.cells) })
    simulateCells(hoists.map((h) => ({ id: h.name, kg: a.hoists[h.id]?.loadKg ?? 0, drift: h.id === drift })))
  }
  const ids = [...new Set(log.map((l) => l.id))]
  const saveCsv = async () => {
    const body = 'time,cell,motor,kg\n' + log.map((l) => `${new Date(l.t).toISOString()},${l.id},${(rows.find((r) => r.cellId === l.id)?.hoist ?? '').replace(/,/g, ' ')},${l.kg.toFixed(1)}`).join('\n')
    const f = await window.api.saveFile(`${project.name} - load cell log.csv`, [{ name: 'CSV', extensions: ['csv'] }], body); if (f) setMsg('Saved ' + f)
  }
  const savePdf = async () => {
    const start = log[0]?.t, end = log[log.length - 1]?.t
    const t = table(['Cell', 'Motor', 'Planned', 'Last', 'Peak', 'Low', 'Rating', 'Result'], rows.map((r) => [r.cellId, r.hoist, r.plannedKg !== undefined ? `${Math.round(r.plannedKg)} kg` : '—', r.kg !== undefined ? `${Math.round(r.kg)} kg` : '—', cells[r.cellId] ? `${Math.round(cells[r.cellId].peak)} kg` : '—', cells[r.cellId] ? `${Math.round(cells[r.cellId].min)} kg` : '—', r.capacityKg ? `${Math.round(r.capacityKg)} kg` : '—', r.text]))
    const body = `<p>Recorded ${start ? new Date(start).toLocaleString() : '—'} to ${end ? new Date(end).toLocaleTimeString() : '—'}. Tolerance ±${s.tolPct} % or ±${s.tolKg} kg, whichever is larger.</p>` + t + '<p>Measured hook loads against the planned working loads. Peak readings include dynamic effects during the lift.</p>'
    try { const f = await window.api.savePdf(`${project.name} - Lift report.pdf`, fieldPdf(project, [{ title: 'Load-cell lift report', body }]), true, 'A4'); if (f) setMsg('Saved ' + f) } catch (e) { setMsg((e as Error).message) }
  }
  const bad = rows.filter((r) => r.status === 'alarm' || r.status === 'over')
  return (
    <section className="section">
      <h4>Live load cells</h4>
      <p className="hint">Hook loads from wireless load cells, compared with each motor's planned load and rating while you lift. The readings show above the motors in 3D. Load-cell systems send readings in different ways, so OpenRig accepts three: text lines or JSON over UDP ("H1 812", "H1,0.81 t"), OSC (<code>/loadcell/H1 812</code>), or the CSV log that the system's own software writes, followed as it grows. Cells named like the motors link automatically.</p>
      <div className="btns">
        <Num value={s.udpPort} unit="UDP port" step={1} min={1024} max={65535} onChange={(udpPort) => put({ udpPort })} />
        <button className="btn primary" disabled={!!st.udpPort} onClick={() => void startUdp()}>Listen on UDP / OSC</button>
        <button className="btn" onClick={() => void follow()}>Follow a CSV log…</button>
        {(st.udpPort || st.file || on) && <button className="btn" onClick={() => void stopAll()}>Stop</button>}
        <button className="btn" onClick={simulate}>{simOn ? 'Stop simulation' : 'Simulate a lift'}</button>
      </div>
      <p className="hint">{st.udpPort ? `Listening on UDP ${st.udpPort}. ` : ''}{st.file ? `Following ${st.file}. ` : ''}{st.lastAgeS !== undefined ? `Last reading ${st.lastAgeS.toFixed(0)} s ago.` : on ? 'Waiting for readings…' : 'Not connected.'}</p>
      {msg && <p role="status" style={{ color: /^Saved/.test(msg) ? undefined : 'var(--warn)' }}>{msg}</p>}
      {bad.length > 0 && <p style={{ color: 'var(--bad)', fontWeight: 600 }}>{bad.map((r) => `${r.hoist}: ${r.text}`).join(' ')}</p>}
      <div className="production-table"><table className="grid-table">
        <thead><tr><th>Cell</th><th>Motor</th><th>Reading</th><th>Planned</th><th>Diff</th><th>Peak</th><th>Result</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.cellId} style={{ color: COLOUR[r.status] }}>
          <td>{r.cellId}</td>
          <td><select value={r.hoistId ?? ''} onChange={(e) => put({ cells: [...s.cells.filter((c) => c.id !== r.cellId), { id: r.cellId, hoistId: e.target.value || undefined }] })}>
            <option value="">—</option>{hoists.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select></td>
          <td>{r.kg !== undefined ? `${Math.round(r.kg)} kg` : '—'}</td><td>{r.plannedKg !== undefined ? `${Math.round(r.plannedKg)} kg` : '—'}</td>
          <td>{r.diffKg !== undefined ? `${r.diffKg > 0 ? '+' : ''}${Math.round(r.diffKg)} kg` : ''}</td><td>{cells[r.cellId] ? `${Math.round(cells[r.cellId].peak)} kg` : ''}</td>
          <td>{r.text}</td>
        </tr>)}</tbody>
      </table></div>
      {!rows.length && <p className="hint">No cells yet. Start listening or follow a log, or add cells by name below.</p>}
      <div className="btns">
        <button className="btn" onClick={() => put({ cells: autoMap(project, hoists.map((h) => h.name), s.cells) })}>Add a cell for every motor</button>
        <button className="btn" onClick={() => put({ cells: autoMap(project, s.cells.map((c) => c.id), s.cells.map((c) => ({ id: c.id }))) })}>Re-link by name</button>
      </div>
      <h4>Tolerance</h4>
      <Field label="Off plan by more than"><Num value={s.tolPct} unit="%" step={5} min={1} onChange={(tolPct) => put({ tolPct })} /></Field>
      <Field label="or more than"><Num value={s.tolKg} unit="kg" step={10} min={0} onChange={(tolKg) => put({ tolKg })} /></Field>
      <p className="hint">Amber beyond the tolerance, red beyond twice it or over the motor's rating.</p>
      <div className="btns">
        <button className="btn" disabled={!log.length} onClick={() => void savePdf()}>Lift report PDF…</button>
        <button className="btn" disabled={!log.length} onClick={() => void saveCsv()}>Save log (CSV)…</button>
        <button className="btn" disabled={!ids.length} onClick={clearCells}>Clear readings</button>
      </div>
    </section>
  )
}
