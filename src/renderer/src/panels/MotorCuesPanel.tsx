// Motor control cue plan: lifts as cues, checked through the move with motors out of step, and a cue sheet.
import { useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { applyCue, checkCue, cueSheetCsv, defaultMotorCues, motorsOf, type CueResult, type MotorCue, type MotorCueSettings } from '../engine/motorCues'
import { fieldPdf, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import type { Project, TrussObj } from '../lib/types'
import { Field, Num, Txt } from './ui'

const pct = (u: number) => `${Math.round(u * 100)} %`
const uCol = (u: number) => (u > 1 ? 'var(--bad)' : u > 0.85 ? 'var(--warn)' : 'var(--ok)')

export function MotorCuesPanel() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const selection = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const s: MotorCueSettings = { ...defaultMotorCues(), ...(project.motorCues ?? {}) }
  const put = (patch: Partial<MotorCueSettings>) => commit((p) => { p.motorCues = { ...defaultMotorCues(), ...(p.motorCues ?? {}), ...patch } })
  const putCue = (id: string, fn: (c: MotorCue) => MotorCue) => put({ cues: s.cues.map((c) => (c.id === id ? fn(c) : c)) })
  const [status, setStatus] = useState('')
  // each cue checked from where the previous one finished
  const { results, starts } = useMemo(() => {
    const results: CueResult[] = [], starts: Project[] = []
    let q = project, qa = analyse(project, user)
    for (const cue of s.cues) {
      starts.push(q)
      results.push(checkCue(q, qa, cue, s))
      q = applyCue(q, qa, cue); qa = analyse(q, user)
    }
    return { results, starts }
  }, [project, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const a0 = useMemo(() => analyse(project, user), [project, user])
  const trusses = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && motorsOf(project, a0, o.id).length > 0)
  const addCue = () => {
    const sel = trusses.filter((t) => selection.includes(t.id) || project.objects.some((o) => selection.includes(o.id) && a0.attached[o.id] === t.id))
    put({ cues: [...s.cues, { id: uid(), name: `Cue ${s.cues.length + 1}`, speedMpm: 4, moves: (sel.length ? sel : trusses.slice(0, 1)).map((t) => ({ trussId: t.id, toZ: Math.round((t.pos.z + 1) * 100) / 100 })) }] })
  }
  const goTo = (i: number) => commit((p) => {
    let q = p, qa = analyse(p, user)
    for (const cue of s.cues.slice(0, i + 1)) { q = applyCue(q, qa, cue); qa = analyse(q, user) }
    const byId = new Map(q.objects.map((o) => [o.id, o]))
    for (const o of p.objects) { const n = byId.get(o.id); if (n) o.pos = { ...n.pos } }
  })
  const saveCsv = async () => { const f = await window.api.saveFile(`${project.name} - motor cues.csv`, [{ name: 'CSV', extensions: ['csv'] }], cueSheetCsv(results)); if (f) setStatus('Saved ' + f) }
  const savePdf = async () => {
    const pages = results.map((r, i) => ({
      title: `Motor cue ${i + 1}: ${r.cue.name}`,
      body: `<p>${r.cue.speedMpm} m/min · ${r.durationS.toFixed(0)} s · worst motor ${pct(r.worstHoistUtil)} · worst truss ${pct(r.worstMemberUtil)} (with ${s.skewS} s start lag and ±${s.speedTolPct} % speed between motors)</p>`
        + table(['Motor', 'Truss', 'From', 'To', 'Travel', 'Time'], r.motors.map((m) => [m.name, m.truss, `${m.fromZ.toFixed(2)} m`, `${m.toZ.toFixed(2)} m`, `${m.travelM > 0 ? '↑' : '↓'} ${Math.abs(m.travelM).toFixed(2)} m`, `${m.timeS.toFixed(0)} s`]))
        + (r.issues.length ? '<h2>Checks</h2><ul>' + r.issues.map((x) => `<li>${x.level === 'error' ? '<b>Stop:</b> ' : ''}${x.text}</li>`).join('') + '</ul>' : '<p>No problems found through the move.</p>')
    }))
    try { const f = await window.api.savePdf(`${project.name} - Motor cues.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  return (
    <section className="section">
      <h4>Motor cues</h4>
      <p className="hint">Group lifts into cues: trusses to new trims at a speed. Each cue is checked from where the last one finished. Through the move, one motor in each pair is assumed to start late and run slow while its neighbour runs fast, and the frame is solved at each step, so overloads and slack chains show before the lift. Each trim is also checked against the chain fitted and the clearance to the stage below. Select trusses or what hangs on them, then add a cue.</p>
      {results.map((r, i) => {
        const c = r.cue
        const start = starts[i]
        return <div key={c.id} className="card" style={{ border: '1px solid var(--line, #3a4350)', borderRadius: 6, padding: 8, margin: '8px 0' }}>
          <div className="btns">
            <b>{i + 1}</b><Txt value={c.name} onChange={(name) => putCue(c.id, (x) => ({ ...x, name }))} />
            <Num value={c.speedMpm} unit="m/min" step={0.5} min={0.1} max={60} onChange={(speedMpm) => putCue(c.id, (x) => ({ ...x, speedMpm }))} />
            <label className="chk"><input type="checkbox" checked={!!c.inShow} onChange={(e) => putCue(c.id, (x) => ({ ...x, inShow: e.target.checked }))} /> In the show</label>
            <span>{r.durationS.toFixed(0)} s</span>
            <span style={{ color: uCol(r.worstHoistUtil) }}>Motors {pct(r.worstHoistUtil)}</span>
            <span style={{ color: uCol(r.worstMemberUtil) }}>Truss {pct(r.worstMemberUtil)}</span>
          </div>
          <table className="grid-table"><thead><tr><th>Truss</th><th>From</th><th>To</th><th>Motors</th><th></th></tr></thead><tbody>
            {c.moves.map((mv, j) => { const t = start.objects.find((o) => o.id === mv.trussId) as TrussObj | undefined; return <tr key={j}>
              <td><select value={mv.trussId} onChange={(e) => putCue(c.id, (x) => ({ ...x, moves: x.moves.map((m, k) => (k === j ? { ...m, trussId: e.target.value } : m)) }))}>{trusses.map((t2) => <option key={t2.id} value={t2.id}>{t2.name}</option>)}</select></td>
              <td>{t ? `${t.pos.z.toFixed(2)} m` : '—'}</td>
              <td><Num value={mv.toZ} unit="m" step={0.1} onChange={(toZ) => putCue(c.id, (x) => ({ ...x, moves: x.moves.map((m, k) => (k === j ? { ...m, toZ } : m)) }))} /></td>
              <td>{r.motors.filter((m) => m.truss === t?.name).map((m) => m.name).join(', ')}</td>
              <td><button className="btn small" onClick={() => putCue(c.id, (x) => ({ ...x, moves: x.moves.filter((_, k) => k !== j) }))}>✕</button></td>
            </tr> })}
          </tbody></table>
          {r.steps.length > 0 && <div title="Worst motor use through the move" style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 34, margin: '6px 0' }}>
            {r.steps.map((st, k) => <div key={k} title={`${st.t.toFixed(0)} s: ${st.worstHoist} ${pct(st.hoistUtil)}, ${st.worstMember} ${pct(st.memberUtil)}`} style={{ flex: 1, height: `${Math.min(100, Math.max(st.hoistUtil, st.memberUtil) * 100)}%`, background: uCol(Math.max(st.hoistUtil, st.memberUtil)), minHeight: 2 }} />)}
          </div>}
          {r.issues.map((x, k) => <p key={k} className="hint" style={{ color: x.level === 'error' ? 'var(--bad)' : 'var(--warn)' }}>{x.text}</p>)}
          {!r.issues.length && r.motors.length > 0 && <p className="hint" style={{ color: 'var(--ok)' }}>No problems found through the move.</p>}
          <div className="btns">
            <button className="btn small" onClick={() => { const unused = trusses.find((t) => !c.moves.some((m) => m.trussId === t.id)); if (unused) putCue(c.id, (x) => ({ ...x, moves: [...x.moves, { trussId: unused.id, toZ: unused.pos.z }] })) }}>Add truss</button>
            <button className="btn small" onClick={() => goTo(i)}>Move the rig to the end of this cue</button>
            <button className="btn small" disabled={i === 0} onClick={() => { const c2 = s.cues.slice(); [c2[i - 1], c2[i]] = [c2[i], c2[i - 1]]; put({ cues: c2 }) }}>Earlier</button>
            <button className="btn small" onClick={() => put({ cues: s.cues.filter((x) => x.id !== c.id) })}>Delete</button>
          </div>
        </div>
      })}
      {!trusses.length && <p className="hint">No flown truss yet: hang truss on motors first.</p>}
      <div className="btns"><button className="btn primary" disabled={!trusses.length} onClick={addCue}>Add cue</button></div>
      <h4>Assumptions</h4>
      <Field label="Start lag between motors"><Num value={s.skewS} unit="s" step={0.1} min={0} onChange={(skewS) => put({ skewS })} /></Field>
      <Field label="Speed difference"><Num value={s.speedTolPct} unit="± %" step={1} min={0} max={50} onChange={(speedTolPct) => put({ speedTolPct })} /></Field>
      <Field label="Clearance at trim"><Num value={s.clearanceM} unit="m" step={0.1} min={0} onChange={(clearanceM) => put({ clearanceM })} /></Field>
      <p className="hint">Fixed-speed motors are typically 4 m/min (some 8 or 16); variable-speed automation hoists run cues at the speed you set. The cue sheet lists each motor's travel, direction, speed and time for the motor controller or the operator.</p>
      <div className="btns">
        <button className="btn" disabled={!results.length} onClick={() => void savePdf()}>Cue sheet PDF…</button>
        <button className="btn" disabled={!results.length} onClick={() => void saveCsv()}>Cue sheet CSV…</button>
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
