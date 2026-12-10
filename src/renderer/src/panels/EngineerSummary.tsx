// Printable engineer's summary: motor and truss figures, continuous runs, bridles and every assumption.
import { useMemo, useState } from 'react'
import { analyse, BASIS_LABEL } from '../engine/analysis'
import { motorFailure, solveFrame } from '../engine/frame3d'
import { assumptions, bridleChecks, solveChains } from '../engine/structural'
import { escField, fieldPdf, table } from '../export/fieldReports'
import { hoistOverviewPages, loadOverviewPages } from '../export/overviews'
import { plotSvg } from '../export/plot'
import { useStore } from '../lib/store'

const pct = (u: number) => Number.isFinite(u) ? Math.round(u * 100) + '%' : '—'
const kg = (v: number) => v.toFixed(0) + ' kg'

export function EngineerSummary() {
  const { project, library, set } = useStore()
  const a = useMemo(() => analyse(project, library.userSpeakers), [project, library.userSpeakers])
  const chains = useMemo(() => solveChains(project, a), [project, a])
  const bridles = useMemo(() => bridleChecks(project, a), [project, a])
  const [status, setStatus] = useState('')
  const hoistRows = project.objects.filter((o) => o.kind === 'hoist').map((h) => {
    const r = a.hoists[h.id]
    const worst = Math.max(r?.loadKg ?? 0, ...chains.flatMap((c) => c.share.filter((s) => s.id === h.id).map((s) => s.continuousKg)))
    return [h.name, h.kind === 'hoist' ? h.typeId : '', kg(r?.loadKg ?? 0), kg(worst), kg(r?.designKg ?? 0), kg(r?.capacityKg ?? 0), pct(r?.util ?? 0), kg(r?.buildingKg ?? 0)]
  })
  const trussRows = project.objects.filter((o) => o.kind === 'truss' && a.trusses[o.id]).map((t) => {
    const r = a.trusses[t.id]
    return [t.name, t.kind === 'truss' ? t.length.toFixed(2) + ' m' : '', r.supports.length, kg(r.selfKg + r.loads.reduce((s, l) => s + l.kg, 0)), BASIS_LABEL[r.basis], r.basis === 'chart' ? pct(r.chart!.util!) + ' of table' : r.basis === 'none' ? '—' : pct(r.utilMoment), r.basis === 'project' || r.basis === 'indicative' ? pct(r.utilShear) : '—', pct(r.utilDefl), r.beam.ok ? (r.beam.maxDeflection * 1000).toFixed(1) + ' mm' : r.beam.error ?? 'not solved']
  })
  const chainRows = chains.flatMap((c) => c.share.map((s) => [c.name, s.name, (s.s).toFixed(2) + ' m', s.simpleKg > 0 ? kg(s.simpleKg) : 'piece unstable', kg(s.continuousKg), s.simpleKg > 0 ? (s.continuousKg >= s.simpleKg ? '+' : '') + Math.round((s.continuousKg / s.simpleKg - 1) * 100) + '%' : '—']))
  const bridleRows = bridles.map((b) => [b.name, kg(b.loadKg), b.included.toFixed(0) + '°', b.legs.map((l) => l.angleFromVertical.toFixed(0) + '°').join(' / '), b.legs.map((l) => kg(l.tensionKg)).join(' / '), b.legs.map((l) => kg(l.horizontalKg)).join(' / '), b.issues.map((i) => i.text).join('; ') || 'OK'])
  const issues = [...a.warnings.filter((w) => w.level !== 'info').map((w) => w.text), ...chains.flatMap((c) => c.notes.map((n) => c.name + ': ' + n)), ...bridles.flatMap((b) => b.issues.map((i) => b.name + ': ' + i.text))]
  const list = assumptions(project)
  const save = async () => {
    try {
      const plan = plotSvg(project, a, { kind: 'rigging', width: 1100, height: 640 }, library.userSpeakers)
      const frame = solveFrame(project, a)
      const fails = frame.error ? [] : motorFailure(project, a)
      const framePages = frame.error ? [] : [
        { title: "Engineer's summary · 3D frame", body: '<p>Straight members, uprights and modelled joints solved together. Load cases: ' + escField(frame.cases.map((c) => c.name).join(', ')) + '.</p>' +
          '<h2>' + (frame.unresolved.length ? 'Estimate only: ' + frame.unresolved.length + ' unresolved' : frame.ok ? 'Within the entered limits' : 'Over a limit or incomplete') + '</h2>' +
          (frame.unresolved.length ? '<ul>' + frame.unresolved.map((u) => '<li>' + escField(u.text) + '</li>').join('') + '</ul>' : '') +
          '<h2>Load balance</h2>' + table(['Case', 'Applied down', 'Supported', 'Difference'], frame.balance.map((b) => [frame.cases.find((c) => c.id === b.caseId)?.name ?? '', kg(-b.appliedKg.z), kg(b.supportKg.z), b.residualKg.toFixed(1) + ' kg'])) +
          '<h2>Joints and supports</h2>' + table(['Connection', 'Modelled as', 'Still needed'], frame.links.map((l) => [escField(l.name), escField(l.model), escField(l.need ?? '—')])) +
          '<h2>Members</h2>' + table(['Member', 'Role', 'Rating from', 'Use', 'Worst case', 'Moment kNm', 'Shear kN', 'Axial kN', 'Axial allow kN', 'Sag / sway mm'], frame.members.map((m) => [m.name, m.role, BASIS_LABEL[m.basis], pct(m.util), frame.cases.find((c) => c.id === m.caseId)?.name ?? '', m.momentKNm.toFixed(2) + (m.basis === 'project' || m.basis === 'indicative' ? ' / ' + m.allowMomentKNm : ''), m.shearKN.toFixed(2) + (m.basis === 'project' || m.basis === 'indicative' ? ' / ' + m.allowShearKN : ''), m.axialKN.toFixed(1), m.allowAxialKN ? m.allowAxialKN.toFixed(0) : '—', m.deflectionMm.toFixed(1) + ' (' + m.deflectionLimitMm.toFixed(0) + ')'])) +
          (frame.warnings.length ? '<h2>Frame findings</h2><ul>' + frame.warnings.map((item) => '<li>' + escField(item.text) + '</li>').join('') + '</ul>' : '') +
          (frame.transfers?.length ? '<h2>Coupler vertical reactions</h2>' + table(['Connection', 'Peak service load', 'Limit'], frame.transfers.map((link) => [escField(link.name), kg(link.peakKg), kg(link.limitKg)])) : '') +
          '<h2>Reactions</h2>' + table(['Point', 'Kind', ...frame.cases.map((c) => c.name), 'Rating'], frame.reactions.map((r) => [r.name, r.kind === 'base' ? 'upright base' : 'motor', ...frame.cases.map((c) => r.byCase[c.id] ? kg(r.byCase[c.id].fz) + (r.byCase[c.id].fx || r.byCase[c.id].fy ? ' / ' + kg(Math.hypot(r.byCase[c.id].fx, r.byCase[c.id].fy)) + ' side' : '') : '—'), r.capacityKg ? kg(r.capacityKg) : '—'])) },
        ...(fails.length ? [{ title: "Engineer's summary · one motor failure", body: table(['Motor out', 'Result', 'Worst other motor', 'Worst truss'], fails.map((f) => [f.name, f.collapses ? 'No other load path' : f.worstHoist?.over || (f.worstMember?.util ?? 0) > 1 ? 'Overloads' : 'Holds', f.worstHoist ? f.worstHoist.name + ' ' + kg(f.worstHoist.kg) : '—', f.worstMember ? f.worstMember.name + ' ' + pct(f.worstMember.util) : '—'])) }] : [])
      ]
      const pages = [
        { title: "Engineer's summary · totals and assumptions", body: table(['Item', 'Value'], [['Flown weight', kg(a.totals.flownKg)], ['Ground-supported weight', kg(a.totals.groundKg)], ['Motors / points', a.totals.hoists], ['Fixtures', a.totals.fixtures]]) +
          '<h2>Assumptions</h2><ol>' + list.map((x) => '<li>' + escField(x) + '</li>').join('') + '</ol>' +
          (issues.length ? '<h2>Items to resolve</h2><ul>' + issues.map((x) => '<li>' + escField(x) + '</li>').join('') + '</ul>' : '<p>No errors or warnings.</p>') },
        { title: "Engineer's summary · rigging plan", body: plan },
        { title: "Engineer's summary · motors", body: table(['Motor', 'Type', 'Hook load (pieces)', 'Worst case incl. continuous', 'Design load', 'Capacity', 'Use', 'Load to structure'], hoistRows) },
        { title: "Engineer's summary · truss", body: table(['Truss', 'Length', 'Supports', 'Total load', 'Rating from', 'Bending', 'Shear', 'Deflection use', 'Max deflection'], trussRows) },
        ...(chainRows.length ? [{ title: "Engineer's summary · continuous runs", body: '<p>Each run is solved as one beam with rigid joints, compared with each piece simply supported on its own motors.</p>' + table(['Run', 'Motor', 'Position', 'Piece by piece', 'Continuous', 'Change'], chainRows) }] : []),
        ...(bridleRows.length ? [{ title: "Engineer's summary · bridles", body: table(['Bridle', 'Load', 'Included angle', 'Legs from vertical', 'Leg tension', 'Sideways pull', 'Checks'], bridleRows) }] : []),
        ...framePages
      ]
      const file = await window.api.savePdf(project.name + " - Engineer's summary.pdf", fieldPdf(project, pages), true, 'A3')
      if (file) setStatus('Saved ' + file)
    } catch (e) { setStatus((e as Error).message) }
  }
  const saveOverview = async (kind: 'hoist' | 'load') => {
    try {
      const pages = kind === 'hoist' ? hoistOverviewPages(project, a) : loadOverviewPages(project, a)
      const file = await window.api.savePdf(`${project.name} - ${kind === 'hoist' ? 'Hoist' : 'Load'} overview.pdf`, fieldPdf(project, pages), true, 'A3')
      if (file) setStatus('Saved ' + file)
    } catch (e) { setStatus((e as Error).message) }
  }
  const Table = ({ head, rows }: { head: string[]; rows: (string | number)[][] }) => <div className="production-table"><table className="grid-table"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
  return <section className="section"><h4>Engineer's summary</h4>
    <p className="hint">Motor and truss figures, continuous truss runs, bridle geometry and every assumption behind them, ready to send to the structural engineer or rigging supervisor.</p>
    <div className="btns"><button className="btn primary" onClick={() => void save()}>Save engineer's summary PDF…</button><button className="btn" onClick={() => void saveOverview('hoist')}>Hoist overview PDF…</button><button className="btn" onClick={() => void saveOverview('load')}>Load overview PDF…</button></div>
    {status && <p role="status">{status}</p>}
    <h4>Items to resolve ({issues.length})</h4>
    {issues.length ? <ul className="timeline-checks">{issues.slice(0, 40).map((x, i) => <li key={i} className="warn">{x}</li>)}</ul> : <p className="hint">No errors or warnings.</p>}
    {chains.length > 0 && <><h4>Continuous truss runs</h4>
      <p className="hint">Pieces joined end to end along one line are also solved as one stiff beam. A motor near the middle of a run usually takes more than the piece-by-piece figure, and a motor at a joint may take less.</p>
      <Table head={['Run', 'Motor', 'Position', 'Piece by piece', 'Continuous', 'Change']} rows={chainRows} />
      {chains.flatMap((c) => c.notes.map((n, i) => <p key={c.name + i} className="hint" style={{ color: '#e0b12c' }}>{c.name}: {n}</p>))}</>}
    {bridles.length > 0 && <><h4>Bridles</h4>
      <Table head={['Bridle', 'Load', 'Included angle', 'Legs from vertical', 'Leg tension', 'Sideways pull', 'Checks']} rows={bridleRows} /></>}
    <h4>Motors</h4>
    <Table head={['Motor', 'Type', 'Hook load', 'Worst case', 'Design', 'Capacity', 'Use', 'To structure']} rows={hoistRows} />
    <h4>Truss</h4>
    <Table head={['Truss', 'Length', 'Supports', 'Load', 'Rating from', 'Bending', 'Shear', 'Deflection', 'Max deflection']} rows={trussRows} />
    <h4>Assumptions</h4>
    <ol className="hint" style={{ paddingLeft: 18 }}>{list.map((x) => <li key={x}>{x}</li>)}</ol>
    <div className="btns"><button className="btn small" onClick={() => set({ showTools: 'preflight' })}>Open preflight</button></div>
  </section>
}
