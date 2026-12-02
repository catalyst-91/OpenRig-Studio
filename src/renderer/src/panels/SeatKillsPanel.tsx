// Seat kills and accessible seating: what comes off sale and why, restricted-view seats, wheelchair
// spaces with companions, and the box-office manifest.
import { useMemo, useState } from 'react'
import { boxOfficeCsv, fohBoxes, KILL_DEFAULTS, seatKills, STATUS_COLOURS, STATUS_LABEL, type SeatKillResult, type SeatKillSettings, type SeatOverride, type SeatStatus } from '../engine/seatKills'
import { sightTargets } from '../engine/sightlines'
import { fieldPdf, table } from '../export/fieldReports'
import { useStore } from '../lib/store'
import type { BoxObj, Project } from '../lib/types'
import { lookFrom } from './Sightlines'
import { Field, Num } from './ui'

/** Plan of the seats coloured by status, for the PDF. */
function seatPlanSvg(p: Project, r: SeatKillResult): string {
  const byId = new Map(p.objects.map((o) => [o.id, o]))
  const pts = r.seats.map((v) => ({ v, o: byId.get(v.id) as BoxObj })).filter((x) => x.o)
  if (!pts.length) return ''
  const xs = pts.map((x) => x.o.pos.x), ys = pts.map((x) => x.o.pos.y)
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1
  const W = 1000, s = Math.min(W / (x1 - x0), 620 / (y1 - y0)), H = (y1 - y0) * s
  const dots = pts.map(({ v, o }) => `<circle cx="${((o.pos.x - x0) * s).toFixed(1)}" cy="${((y1 - o.pos.y) * s).toFixed(1)}" r="${Math.max(2, 0.22 * s).toFixed(1)}" fill="${STATUS_COLOURS[v.status]}"><title>${v.section} ${v.row}${v.seat}</title></circle>`).join('')
  const key = (Object.keys(STATUS_LABEL) as SeatStatus[]).map((k, i) => `<circle cx="${12 + i * 150}" cy="${H + 18}" r="6" fill="${STATUS_COLOURS[k]}"/><text x="${22 + i * 150}" y="${H + 22}" font-size="12">${STATUS_LABEL[k]}</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 34}" viewBox="0 0 ${W} ${H + 34}" font-family="sans-serif"><text x="${W / 2}" y="12" font-size="11" text-anchor="middle" fill="#666">Stage this way</text>${dots}${key}</svg>`
}

export function SeatKillsPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const selection = useStore((s) => s.selection)
  const set = useStore((s) => s.set)
  const speakers = useStore((s) => s.library.userSpeakers)
  const k: SeatKillSettings = { ...KILL_DEFAULTS, ...(project.seatKills ?? {}) }
  const put = (patch: Partial<SeatKillSettings>) => commit((p) => { p.seatKills = { ...KILL_DEFAULTS, ...(p.seatKills ?? {}), ...patch } })
  const [result, setResult] = useState<SeatKillResult | null>(null)
  const [filter, setFilter] = useState<SeatStatus | ''>('')
  const [status, setStatus] = useState('')
  const targets = useMemo(() => sightTargets(project), [project])
  const foh = useMemo(() => fohBoxes(project, k.foh), [project, k.foh])
  const boxes = project.objects.filter((o): o is BoxObj => o.kind === 'box' && !o.seatingSection && !o.furnitureParts?.length && !o.venueMarker)

  const run = () => {
    const r = seatKills(project, k, speakers)
    setResult(r)
    set({ sightShade: undefined, killShade: Object.fromEntries(r.seats.map((v) => [v.id, v.status])) })
  }
  const selSeats = selection.filter((id) => project.objects.some((o) => o.id === id && o.kind === 'box' && (o.seatingSection || o.furnitureParts?.length || o.venueMarker?.kind === 'chair')))
  const mark = (o: SeatOverride | 'clear' | 'wheelchair' | 'not-wheelchair') => {
    commit((p) => {
      const cur = { ...KILL_DEFAULTS, ...(p.seatKills ?? {}) }
      const overrides = { ...cur.overrides }
      let wheelchair = [...cur.wheelchair]
      for (const id of selSeats) {
        if (o === 'wheelchair') { if (!wheelchair.includes(id)) wheelchair.push(id); delete overrides[id] }
        else if (o === 'not-wheelchair') wheelchair = wheelchair.filter((w) => w !== id)
        else if (o === 'clear') delete overrides[id]
        else overrides[id] = o
      }
      p.seatKills = { ...cur, overrides, wheelchair }
    })
    setTimeout(run, 0)
  }
  const saveCsv = async () => {
    if (!result) return
    try { const f = await window.api.saveFile(`${project.name} - Box office seats.csv`, [{ name: 'CSV', extensions: ['csv'] }], boxOfficeCsv(result)); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const savePdf = async () => {
    if (!result) return
    const off = result.seats.filter((v) => v.status !== 'open')
    const pages = [
      { title: 'Seat kills · summary', body: table(['Section', 'Seats', 'On sale', 'Restricted', 'Kills', 'Holds', 'Wheelchair', 'Companion'], result.sections.map((x) => [x.section, x.total, x.sellable, x.restricted, x.kill, x.hold, x.wheelchair, x.companion])) + seatPlanSvg(project, result) },
      ...(result.wheelchair.length ? [{ title: 'Accessible seating', body: table(['Space', 'View (seated in front)', 'View (standing in front)', 'Companion', 'Seats removed', 'Notes'], result.wheelchair.map((w) => [w.label, `${Math.round(w.overSeated * 100)}%`, w.overStanding === undefined ? '—' : `${Math.round(w.overStanding * 100)}%`, w.companions.join(', ') || '—', w.removed.join(', ') || '—', w.notes.join('; ') || 'OK'])) }] : []),
      { title: 'Seat kills · list', body: table(['Section', 'Row', 'Seat', 'Status', 'Reason'], off.map((v) => [v.section, v.row, v.seat, STATUS_LABEL[v.status], v.reasons.join('; ')])) }
    ]
    try { const f = await window.api.savePdf(`${project.name} - Seat kills.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const rows = (result?.seats ?? []).filter((v) => filter ? v.status === filter : v.status !== 'open').slice(0, 300)
  const totals = result ? (Object.keys(STATUS_LABEL) as SeatStatus[]).map((s) => [s, result.seats.filter((v) => v.status === s).length] as const) : []

  return (
    <section className="section">
      <h4>Seat kills & accessible seating</h4>
      <p className="hint">Takes seats off sale where there is no view, at camera positions and in low camera shots, inside special-effects safety distances and under the FOH riser. Partly blocked or poor-angle seats sell as restricted view. Wheelchair spaces are checked for a view over the people in front, seated and standing, and get companion seats beside them. Rows are lettered from the front and seats numbered from house left.</p>
      <Field label="Audience watch"><select multiple value={k.targets} onChange={(e) => put({ targets: [...e.target.selectedOptions].map((o) => o.value) })} style={{ height: Math.min(90, 22 + targets.length * 18) }}>
        {targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.kind === 'screen' ? 'screen' : 'stage'})</option>)}
      </select></Field>
      <p className="hint">None picked: every screen, or the stage when there are no screens.</p>
      <Field label="Partly blocked seats"><select value={k.killOn} onChange={(e) => put({ killOn: e.target.value as SeatKillSettings['killOn'] })}><option value="blocked">Sell as restricted view</option><option value="partial">Kill</option></select></Field>
      <Field label="Camera clear radius"><Num value={k.cameraClearM} unit="m" step={0.1} min={0} onChange={(cameraClearM) => put({ cameraClearM })} /></Field>
      <label className="chk"><input type="checkbox" checked={k.cameraShots} onChange={(e) => put({ cameraShots: e.target.checked })} /> Kill seats whose heads cut into a camera's shot</label>
      <label className="chk"><input type="checkbox" checked={k.sfx} onChange={(e) => put({ sfx: e.target.checked })} /> Kill seats inside special-effects safety distances</label>
      <Field label="FOH and positions"><select multiple value={k.foh} onChange={(e) => put({ foh: [...e.target.selectedOptions].map((o) => o.value) })} style={{ height: 70 }}>
        {boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></Field>
      <p className="hint">{k.foh.length ? '' : 'None picked: found by name ("FOH", "mix position", "control riser"). '}{foh.length ? `Using ${foh.map((b) => b.name).join(', ')}.` : 'No FOH position found.'}</p>
      <Field label="FOH margin"><Num value={k.fohMarginM} unit="m" step={0.1} min={0} onChange={(fohMarginM) => put({ fohMarginM })} /></Field>

      <h4>Wheelchair spaces</h4>
      <Field label="Eye height in chair"><Num value={k.wheelchairEyeM} unit="m" step={0.05} onChange={(wheelchairEyeM) => put({ wheelchairEyeM })} /></Field>
      <Field label="Space width"><Num value={k.wheelchairWidthM} unit="m" step={0.05} onChange={(wheelchairWidthM) => put({ wheelchairWidthM })} /></Field>
      <Field label="Companions each"><Num value={k.companions} step={1} min={0} max={3} onChange={(companions) => put({ companions: Math.round(companions) })} /></Field>
      <label className="chk"><input type="checkbox" checked={k.standingFront} onChange={(e) => put({ standingFront: e.target.checked })} /> People in front may stand (check views over standing heads)</label>

      <h4>Selected seats ({selSeats.length})</h4>
      <div className="btns">
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('wheelchair')}>Wheelchair space</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('not-wheelchair')}>Not wheelchair</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('kill')}>Kill</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('hold')}>Hold</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('restricted')}>Restricted</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('open')}>On sale</button>
        <button className="btn" disabled={!selSeats.length} onClick={() => mark('clear')}>Clear hand setting</button>
      </div>
      <p className="hint">Select seats in the view (drag a box to take a block), then mark them. Hand settings override the checks.</p>

      <div className="btns"><button className="btn primary" onClick={run}>Work out kills</button>
        <button className="btn" disabled={!result} onClick={() => void saveCsv()}>Box-office CSV…</button>
        <button className="btn" disabled={!result} onClick={() => void savePdf()}>Seat kills PDF…</button></div>
      {status && <p role="status">{status}</p>}

      {result && <>
        <div className="btns">{totals.filter(([, n]) => n).map(([s, n]) => <button key={s} className={`btn small${filter === s ? ' primary' : ''}`} onClick={() => setFilter(filter === s ? '' : s)}>
          <span className="sight-dot" style={{ background: STATUS_COLOURS[s] }} />{STATUS_LABEL[s]} · {n}</button>)}</div>
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Section</th><th>Seats</th><th>On sale</th><th>Restricted</th><th>Kills</th><th>Holds</th><th>Wheelchair</th></tr></thead>
          <tbody>{result.sections.map((x) => <tr key={x.section}><td>{x.section}</td><td>{x.total}</td><td>{x.sellable}</td><td>{x.restricted}</td><td>{x.kill}</td><td>{x.hold}</td><td>{x.wheelchair}{x.companion ? ` + ${x.companion}` : ''}</td></tr>)}</tbody>
        </table></div>
        {result.wheelchair.map((w) => <p key={w.id} style={{ color: w.ok ? 'var(--ok)' : 'var(--warn)' }}>
          <b>Wheelchair {w.label}</b>: {Math.round(w.overSeated * 100)}% view over seated people{w.overStanding !== undefined ? `, ${Math.round(w.overStanding * 100)}% over standing` : ''}.
          {w.companions.length ? ` Companion ${w.companions.join(', ')}.` : ''}{w.removed.length ? ` Removes ${w.removed.join(', ')}.` : ''} {w.notes.join(' ')}
        </p>)}
        {!result.seats.length && <p className="hint">No seats in the show. Add seating from Drafting, or import a venue drawing with chairs.</p>}
        {rows.length > 0 && <div className="production-table"><table className="grid-table">
          <thead><tr><th>Seat</th><th>Status</th><th>Why</th><th></th></tr></thead>
          <tbody>{rows.map((v) => <tr key={v.id}>
            <td>{v.section} {v.row}{v.seat}</td>
            <td><span className="sight-dot" style={{ background: STATUS_COLOURS[v.status] }} />{STATUS_LABEL[v.status]}</td>
            <td>{v.reasons.join('; ')}</td>
            <td><button className="btn small" onClick={() => { const o = project.objects.find((x) => x.id === v.id) as BoxObj; const t = targets[0]?.centre ?? { x: 0, y: 4, z: 2 }; set({ selection: [v.id] }); lookFrom({ x: o.pos.x, y: o.pos.y, z: o.pos.z - o.size.z / 2 + (v.status === 'wheelchair' ? k.wheelchairEyeM : 1.15) }, t) }}>View</button></td>
          </tr>)}</tbody>
        </table></div>}
      </>}
    </section>
  )
}
