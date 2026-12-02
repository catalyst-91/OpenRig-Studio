// Tracking previz: performers, their paths on the show timeline, follow fixtures and coverage.
import { useEffect, useMemo, useState } from 'react'
import { performerAt, presetPath, trackingCoverage, type Performer } from '../engine/tracking'
import { addTrackerSource } from '../lib/live'
import { showTime } from '../lib/showPlayback'
import { uid, useStore } from '../lib/store'
import type { FixtureObj } from '../lib/types'
import { Field, Num } from './ui'

const COLORS = ['#e8a33a', '#3ab0e8', '#e85a8a', '#7ad65a', '#b68ae8']
// performers go out over PosiStageNet at the current show time (ids 1…)
addTrackerSource(() => (useStore.getState().project.performers ?? []).map((pf, i) => ({ id: pf.trackerId ?? i + 1, name: pf.name, pos: { ...performerAt(pf, showTime()), z: pf.heightM * 0.8 } })))

export function TrackingPanel() {
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const perfs = project.performers ?? []
  const [sel, setSel] = useState<string | undefined>(perfs[0]?.id)
  const [need, setNeed] = useState(2)
  const [tiltMax, setTiltMax] = useState(130)
  const pf = perfs.find((x) => x.id === sel) ?? perfs[0]
  const cov = useMemo(() => trackingCoverage(project, { need, tiltMax }), [project, need, tiltMax])
  useEffect(() => { if (!sel && perfs[0]) setSel(perfs[0].id) }, [sel, perfs])
  const edit = (patch: Partial<Performer>) => pf && commit((p) => { p.performers = (p.performers ?? []).map((x) => (x.id === pf.id ? { ...x, ...patch } : x)) })
  const decks = project.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  const stageW = decks.length ? Math.max(...decks.map((d) => (d.kind === 'box' ? d.size.x : 8))) : 10
  const stageD = decks.length ? Math.max(...decks.map((d) => (d.kind === 'box' ? d.size.y : 6))) : 8
  const add = () => {
    const np: Performer = { id: uid(), name: `Performer ${perfs.length + 1}`, color: COLORS[perfs.length % COLORS.length], heightM: 1.75, path: presetPath('cross', stageW * 0.8, stageD, 20), trackerId: perfs.length + 1 }
    commit((p) => { p.performers = [...(p.performers ?? []), np] })
    setSel(np.id)
  }
  const fixtures = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const selFix = selection.filter((id) => fixtures.some((f) => f.id === id))
  const keys = pf ? [...pf.path].sort((a, b) => a.t - b.t) : []
  return (
    <section className="section">
      <h4>Tracking</h4>
      <p className="hint">Performers move along keyed paths as the show timeline plays. Fixtures set to follow a performer aim at them every frame, as an automated tracking system or follow-spot would, and the coverage check shows where and when too few of them can reach.</p>
      <div className="btns">
        <button className="btn primary" onClick={add}>Add performer</button>
        {perfs.map((x) => <button key={x.id} className={'btn small' + (x.id === pf?.id ? ' primary' : '')} onClick={() => setSel(x.id)} style={{ borderLeft: `4px solid ${x.color}` }}>{x.name}</button>)}
      </div>
      {pf && <>
        <div className="btns">
          <input value={pf.name} onChange={(e) => edit({ name: e.target.value })} />
          <input type="color" value={pf.color} onChange={(e) => edit({ color: e.target.value })} />
          <Field label="Height"><Num value={pf.heightM} unit="m" step={0.05} min={0.5} onChange={(heightM) => edit({ heightM })} /></Field>
          <Field label="PSN id"><Num value={pf.trackerId ?? 1} step={1} min={1} onChange={(trackerId) => edit({ trackerId })} /></Field>
          <button className="btn" onClick={() => { commit((p) => { p.performers = (p.performers ?? []).filter((x) => x.id !== pf.id); for (const o of p.objects) if (o.kind === 'fixture' && o.follow === pf.id) o.follow = undefined }); setSel(undefined) }}>Delete</button>
        </div>
        <h4>Path</h4>
        <div className="btns">
          <button className="btn small" onClick={() => edit({ path: presetPath('cross', stageW * 0.8, stageD, 20) })}>Cross SR → SL</button>
          <button className="btn small" onClick={() => edit({ path: presetPath('downstage', stageW, stageD, 20) })}>Walk down to the lip</button>
          <button className="btn small" onClick={() => edit({ path: presetPath('circle', stageW, stageD, 30) })}>Circle</button>
          <button className="btn small" onClick={() => { const t = Math.round(showTime() * 10) / 10; const at = performerAt(pf, t); edit({ path: [...pf.path.filter((k) => Math.abs(k.t - t) > 0.05), { t, x: at.x, y: at.y }] }) }}>Add key at the playhead</button>
        </div>
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Time s</th><th>x m (stage left +)</th><th>y m (upstage +)</th><th></th></tr></thead>
          <tbody>{keys.map((k, i) => (
            <tr key={i}>
              <td><Num value={k.t} step={0.5} min={0} onChange={(t) => edit({ path: keys.map((x, j) => (j === i ? { ...x, t } : x)) })} /></td>
              <td><Num value={k.x} step={0.25} onChange={(x) => edit({ path: keys.map((q, j) => (j === i ? { ...q, x } : q)) })} /></td>
              <td><Num value={k.y} step={0.25} onChange={(y) => edit({ path: keys.map((q, j) => (j === i ? { ...q, y } : q)) })} /></td>
              <td><button className="btn small" onClick={() => edit({ path: keys.filter((_, j) => j !== i) })}>✕</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <h4>Follow fixtures</h4>
        <div className="btns">
          <button className="btn" disabled={!selFix.length} onClick={() => commit((p) => { for (const o of p.objects) if (o.kind === 'fixture' && selFix.includes(o.id)) o.follow = pf.id })}>Selected fixtures follow {pf.name} ({selFix.length})</button>
          <button className="btn" disabled={!selFix.length} onClick={() => commit((p) => { for (const o of p.objects) if (o.kind === 'fixture' && selFix.includes(o.id)) o.follow = undefined })}>Stop following</button>
        </div>
        <p className="hint">{fixtures.filter((f) => f.follow === pf.id).map((f) => f.name).join(', ') || 'No fixtures follow this performer yet. Select some moving lights in the view first.'}</p>
      </>}
      {perfs.length > 0 && <>
        <h4>Coverage</h4>
        <Field label="Fixtures needed"><Num value={need} step={1} min={1} onChange={setNeed} /></Field>
        <Field label="Tilt range ±"><Num value={tiltMax} unit="°" step={5} min={60} max={180} onChange={setTiltMax} /></Field>
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Performer</th><th>Followers</th><th>Covered</th><th>Fewest at once</th></tr></thead>
          <tbody>{cov.performers.map((x) => <tr key={x.id} style={{ color: x.coveredPct < 95 ? 'var(--warn)' : undefined }}><td>{x.name}</td><td>{x.followers}</td><td>{x.coveredPct.toFixed(0)} %</td><td>{x.minCount}</td></tr>)}</tbody>
        </table></div>
        {cov.gaps.length > 0 && <><h4>Dead spots</h4><ul className="hint">{cov.gaps.slice(0, 20).map((g, i) => <li key={i} style={{ color: 'var(--warn)' }}>{g.performer}, {g.from.toFixed(1)}–{g.to.toFixed(1)} s near {g.at.x.toFixed(1)}, {g.at.y.toFixed(1)} m: {g.count} fixture{g.count === 1 ? '' : 's'} ({g.why})</li>)}</ul></>}
        {cov.fixtures.length > 0 && <div className="production-table"><table className="grid-table">
          <thead><tr><th>Fixture</th><th>Reaches</th><th>Fastest pan</th><th>Fastest tilt</th></tr></thead>
          <tbody>{cov.fixtures.map((f) => <tr key={f.id} style={{ color: f.tooFast ? 'var(--warn)' : undefined }}><td>{f.name}</td><td>{f.reachPct.toFixed(0)} %</td><td>{f.maxPanSpeed.toFixed(0)} °/s</td><td>{f.maxTiltSpeed.toFixed(0)} °/s{f.tooFast ? ' (too fast for a smooth follow)' : ''}</td></tr>)}</tbody>
        </table></div>}
      </>}
      <p className="hint">Play the show timeline to watch the follow. Turn on PosiStageNet in Console link to send performers to a console or tracking system.</p>
    </section>
  )
}
