// The whole rig solved as one 3D frame: utilisation including buckling, motor and base reactions per load
// case, the deflected shape in 3D, and a one-motor-failure check.
import { useMemo, useState } from 'react'
import { BASIS_LABEL, type Analysis } from '../engine/analysis'
import { DESIGN_CODES, motorFailure, outOfLevel, solveFrame, type FrameResult, type MotorFailure, type OutOfLevel } from '../engine/frame3d'
import { useStore } from '../lib/store'
import { Field, Num, Txt, Util, UtilBar } from './ui'

const kg = (v: number) => `${Math.round(v).toLocaleString('en-GB')} kg`

export function FrameCheck({ analysis }: { analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const select = useStore((s) => s.select)
  const showDeflected = useStore((s) => s.showDeflected)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  const showLinks = useStore((s) => s.showFrameLinks)
  const [level, setLevel] = useState<OutOfLevel[] | null>(null)
  const res: FrameResult = useMemo(() => solveFrame(project, analysis), [project, analysis])
  const [failures, setFailures] = useState<MotorFailure[] | null>(null)
  const [caseId, setCaseId] = useState('worst')
  const caseName = (id: string) => res.cases.find((c) => c.id === id)?.name ?? id
  const reactionKg = (r: FrameResult['reactions'][number]) => (caseId === 'worst' ? r.worstKg : r.byCase[caseId]?.fz ?? 0)
  return (
    <div className="section">
      <h4>3D frame check</h4>
      <p className="hint">Straight spans and uprights are solved together. Rated couplers transfer vertical load with rotation released. Review member ratings, corner restraints and base reactions separately.</p>
      <Field label="Design code"><select value={project.settings.designCode ?? 'working'} onChange={(e) => commit((p) => { p.settings.designCode = e.target.value as keyof typeof DESIGN_CODES })}>
        {Object.entries(DESIGN_CODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></Field>
      <p className="hint">{res.code === 'working' ? 'Unfactored loads against the manufacturer tables.' : res.code === 'ansi-e121' ? 'Allowable stress combinations: D + L, D + W, D + 0.75 L + 0.75 W and 0.6 D + W for uplift, against the working tables.' : 'Factored cases (1.35 G + 1.5 Q, 1.35 G + 1.05 Q + 1.5 W, 1.0 G + 1.5 W) against 1.5 × the working tables. Motors and deflection use the unfactored cases.'}</p>
      {res.error ? <p className="hint" style={{ color: 'var(--warn)' }}>{res.error}</p> : <>
        <div className={'frame-verdict ' + (res.ok && !res.unresolved.length ? 'ok' : 'blocked')} role="status">
          <b>{res.ok && !res.unresolved.length ? 'Within the entered limits' : res.unresolved.length ? 'Estimate only: ' + res.unresolved.length + ' item' + (res.unresolved.length === 1 ? '' : 's') + ' unresolved' : 'Over a limit or incomplete'}</b>
          <span>{res.ok && !res.unresolved.length ? 'Have a competent person review the references before use.' : 'This result cannot be used as approval.'}</span>
        </div>
        {res.unresolved.length > 0 && <details open><summary>Unresolved ({res.unresolved.length})</summary>
          {res.unresolved.map((u, i) => <button key={i} className="li" disabled={!u.id} onClick={() => u.id && select([u.id])}><span className="t"><span className="b" style={{ whiteSpace: 'normal' }}>{u.text}</span></span></button>)}
        </details>}
        <label className="chk"><input type="checkbox" checked={showLinks} onChange={(e) => set({ showFrameLinks: e.target.checked })} /> Mark joints, supports and missing ratings in 3D</label>
        <label className="chk"><input type="checkbox" checked={showDeflected} onChange={(e) => set({ showDeflected: e.target.checked })} /> Show deflected shape in 3D (exaggerated)</label>
        <p className="hint">{res.nodes} nodes · {res.cases.length} load case{res.cases.length === 1 ? '' : 's'}: {res.cases.map((c) => c.name).join(', ')}{res.cases.length === 1 ? '. Turn on weather for wind cases.' : ''}</p>
        {res.warnings.filter((w) => w.level !== 'info').slice(0, 12).map((w, i) => (
          <div key={i} className="li" onClick={() => w.id && select([w.id])}><div className="t"><div className="b" style={{ whiteSpace: 'normal', color: w.level === 'error' ? 'var(--bad)' : 'var(--warn)' }}>{w.text}</div></div></div>
        ))}
        <h4>Load balance</h4>
        <div className="production-table"><table className="grid-table"><thead><tr><th>Case</th><th>Applied</th><th>Held</th><th>Out by</th></tr></thead>
          <tbody>{res.balance.map((b) => <tr key={b.caseId} style={{ color: b.ok ? undefined : 'var(--bad)' }}><td>{caseName(b.caseId)}</td><td>{kg(-b.appliedKg.z)}</td><td>{kg(b.supportKg.z)}</td><td>{b.residualKg.toFixed(1)} kg</td></tr>)}</tbody></table></div>
        <h4>Joints and supports</h4>
        {res.links.map((link) => <div key={link.kind + link.id + link.name} className="frame-link">
          <div><b>{link.name}</b><span className={'pill ' + (link.resolved ? 'ok' : 'warn')}>{link.resolved ? link.kind === 'hoist' ? 'Modelled' : 'Reference held' : 'Unresolved'}</span></div>
          <p className="hint">{link.model}{link.need ? '. ' + link.need[0].toUpperCase() + link.need.slice(1) : ''}.</p>
          {link.key && <Field label="Connection reference"><Txt value={project.jointReferences?.[link.key] ?? ''} onChange={(v) => commit((p) => { (p.jointReferences ??= {})[link.key!] = v })} placeholder="Part and document" /></Field>}
        </div>)}
        <h4>Members</h4>
        {res.members.slice(0, 30).map((m) => (
          <div key={m.id} className="li" onClick={() => select([m.id])} title={`Worst in: ${caseName(m.caseId)}`}>
            <div className="t">
              <div className="a">{m.name} <span className="hint">{m.role === 'upright' ? 'upright' : 'span'}</span></div>
              {Number.isFinite(m.util) && <UtilBar u={m.util} />}
              <div className="b" style={{ whiteSpace: 'normal' }}>
                {BASIS_LABEL[m.basis]} · M {m.momentKNm.toFixed(2)}{m.basis === 'project' || m.basis === 'indicative' ? ' / ' + m.allowMomentKNm.toFixed(1) : ''} kNm · V {m.shearKN.toFixed(2)}{m.basis === 'project' || m.basis === 'indicative' ? ' / ' + m.allowShearKN.toFixed(1) : ''} kN
                {m.allowAxialKN ? ` · N ${m.axialKN.toFixed(1)} / ${m.allowAxialKN.toFixed(0)} kN` : ''}
                {` · ${m.role === 'upright' ? 'sway' : 'sag'} ${m.deflectionMm.toFixed(1)} mm (limit ${m.deflectionLimitMm.toFixed(0)})`}
              </div>
            </div>
            <Util u={m.util} />
          </div>
        ))}
        {!!res.transfers?.length && <>
          <h4>Coupler reactions</h4>
          {res.transfers.map((link) => <div key={link.id} className="row">
            <span>{link.name}</span><span>{kg(caseId === 'worst' ? link.peakKg : link.byCase[caseId] ?? 0)} / {kg(link.limitKg)}</span>
          </div>)}
        </>}
        <h4>Reactions</h4>
        {res.cases.length > 1 && (
          <select value={caseId} onChange={(e) => setCaseId(e.target.value)} style={{ marginBottom: 6 }}>
            <option value="worst">Worst case</option>
            {res.cases.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Point</th><th>Down</th><th>Sideways</th><th>Base moment</th><th>Rating</th></tr></thead>
          <tbody>{res.reactions.map((r) => {
            const c = caseId === 'worst' ? undefined : r.byCase[caseId]
            const side = c ? Math.hypot(c.fx, c.fy) : Math.max(0, ...Object.values(r.byCase).map((v) => Math.hypot(v.fx, v.fy)))
            const mom = c ? c.m : Math.max(0, ...Object.values(r.byCase).map((v) => v.m ?? 0))
            return (
              <tr key={r.id} onClick={() => select([r.id])} style={{ cursor: 'pointer', color: r.uplift ? 'var(--bad)' : undefined }}>
                <td>{r.name}</td><td>{kg(reactionKg(r))}{r.uplift ? ' (lifts)' : ''}</td><td>{kg(side)}</td>
                <td>{r.kind === 'base' && mom !== undefined ? `${mom.toFixed(0)} kg·m` : '—'}</td>
                <td>{r.capacityKg ? kg(r.capacityKg) : r.kind === 'base' ? 'floor' : '—'}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
        {res.guys.length > 0 && <><h4>Guy wires</h4>
          <div className="production-table"><table className="grid-table">
            <thead><tr><th>Guy</th><th>Tension</th><th>WLL</th><th>Anchor needs</th><th>Slack in</th></tr></thead>
            <tbody>{res.guys.map((gy) => (
              <tr key={gy.id} onClick={() => select([gy.upright])} style={{ cursor: 'pointer', color: gy.worstKg > gy.wllKg ? 'var(--bad)' : undefined }}>
                <td>{gy.name}</td><td>{kg(caseId === 'worst' ? gy.worstKg : gy.byCase[caseId] ?? 0)}</td><td>{kg(gy.wllKg)}</td>
                <td title="Ballast or ground anchor to hold the pull, with a 1.5 margin and 0.5 friction">{kg(gy.anchorKg)}</td>
                <td>{gy.slack.length === res.cases.length ? 'all cases' : gy.slack.length ? `${gy.slack.length} of ${res.cases.length} cases` : '—'}</td>
              </tr>
            ))}</tbody>
          </table></div></>}
        <h4>Hoists out of level</h4>
        <p className="hint">Trims each motor high by the tolerance in turn: it picks up load from its neighbours and bends the truss.</p>
        <Field label="Trim tolerance"><Num value={(project.settings.levelToleranceM ?? 0.05) * 1000} unit="mm" step={5} min={0} onChange={(v) => commit((p) => { p.settings.levelToleranceM = v / 1000 })} /></Field>
        <div className="btns"><button className="btn small" onClick={() => setLevel(outOfLevel(project, analysis))}>Run out-of-level check</button></div>
        {level && (level.length ? <div className="production-table"><table className="grid-table">
          <thead><tr><th>Motor high</th><th>Its load</th><th>Worst motor</th><th>Worst truss</th></tr></thead>
          <tbody>{level.map((l) => (
            <tr key={l.hoistId} onClick={() => select([l.hoistId])} style={{ cursor: 'pointer', color: l.worstHoist?.over || (l.worstMember?.util ?? 0) > 1 ? 'var(--bad)' : undefined }}>
              <td>{l.name}</td><td>{kg(l.baseKg)} → {kg(l.raisedKg)}</td>
              <td>{l.worstHoist ? `${l.worstHoist.name} ${kg(l.worstHoist.kg)}${l.worstHoist.capacityKg ? ` of ${kg(l.worstHoist.capacityKg)}` : ''}` : '—'}</td>
              <td>{l.worstMember ? `${l.worstMember.name} ${Math.round(l.worstMember.util * 100)}%` : l.unrated ? 'not rated' : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div> : <p className="hint">No motors carry truss in this rig: it stands on uprights.</p>)}
        <h4>One motor failure</h4>
        <p className="hint">Takes each motor out in turn (a failed motor or chain, or one left slack at trim) and solves again under self weight and loads.</p>
        <div className="btns"><button className="btn small" onClick={() => setFailures(motorFailure(project, analysis))}>Run motor failure check</button></div>
        {failures && (failures.length ? <div className="production-table"><table className="grid-table">
          <thead><tr><th>Motor out</th><th>Result</th><th>Worst other motor</th><th>Worst truss</th></tr></thead>
          <tbody>{failures.map((f) => (
            <tr key={f.hoistId} onClick={() => select([f.hoistId])} style={{ cursor: 'pointer', color: f.collapses || f.worstHoist?.over || (f.worstMember?.util ?? 0) > 1 ? 'var(--bad)' : undefined }}>
              <td>{f.name}</td>
              <td>{f.collapses ? 'No other load path: the truss drops' : f.worstHoist?.over || (f.worstMember?.util ?? 0) > 1 ? 'Overloads' : f.unrated ? 'Motors hold, truss not rated' : 'Holds'}</td>
              <td>{f.worstHoist ? `${f.worstHoist.name} ${kg(f.worstHoist.kg)}${f.worstHoist.capacityKg ? ` of ${kg(f.worstHoist.capacityKg)}` : ''}` : '—'}</td>
              <td>{f.worstMember ? `${f.worstMember.name} ${Math.round(f.worstMember.util * 100)}%` : f.unrated ? 'not rated' : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div> : <p className="hint">No motors carry truss in this rig: it stands on uprights.</p>)}
      </>}
    </div>
  )
}
