// Generator sizing, fuel and the distribution tree with cable sizes and volt drop.
import { useMemo, useState } from 'react'
import { defaultGenerator, defaultGenPos, planGenerator, type GeneratorSettings } from '../engine/generator'
import { fieldPdf, table } from '../export/fieldReports'
import { useStore } from '../lib/store'
import { Field, Num } from './ui'

export function GeneratorPlanPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const gs: GeneratorSettings = { ...defaultGenerator(), ...(project.generator ?? {}) }
  const pos = gs.pos ?? defaultGenPos(project)
  const r = useMemo(() => planGenerator(project), [project])
  const [status, setStatus] = useState('')
  const put = (patch: Partial<GeneratorSettings>) => commit((p) => { p.generator = { ...(p.generator ?? {}), ...patch } })
  const feederRows = r.feeders.map((f) => [f.distro, `${f.supplyA} A`, `${f.amps.toFixed(0)} A`, `${f.lengthM} m`, `${f.cable} mm²`, `${f.dropPct.toFixed(1)} %`,
    f.worstCircuit ? `${f.worstCircuit.name}: ${f.worstCircuit.lengthM} m of ${f.worstCircuit.mm2} mm², ${f.worstCircuit.dropPct.toFixed(1)} %` : '—', `${f.totalDropPct.toFixed(1)} %`])
  const save = async () => {
    const body = table(['Item', 'Value'], [
      ['Show load', `${r.showKW.toFixed(1)} kW · ${r.showKVA.toFixed(1)} kVA at pf ${r.pf}`],
      ['Phase currents', `${r.phaseA.L1.toFixed(0)} / ${r.phaseA.L2.toFixed(0)} / ${r.phaseA.L3.toFixed(0)} A (${r.imbalancePct.toFixed(0)} % imbalance)`],
      ['Switch-mode share', `${Math.round(r.nonLinearShare * 100)} %`],
      ['Largest switch-on step', `${r.stepKVA.toFixed(1)} kVA`],
      ['Load-in load', `${r.loadInKW.toFixed(1)} kW, motor start ${r.motorStartKVA.toFixed(0)} kVA`],
      ['Required', `${r.requiredKVA.toFixed(0)} kVA`], ['Generator', r.arrangement], ['Show load on the set', `${r.loadPct.toFixed(0)} %`],
      ['Fuel', `${r.fuelLph.toFixed(1)} L/h in the show · ${r.fuelShowL.toFixed(0)} L show + ${r.fuelLoadInL.toFixed(0)} L load-in = ${r.fuelDayL.toFixed(0)} L a day`]
    ]) + (r.notes.length ? '<h2>Notes</h2><ul>' + r.notes.map((n) => `<li>${n}</li>`).join('') + '</ul>' : '')
    const pages = [{ title: 'Generator and power distribution', body }, { title: 'Feeders and volt drop', body: table(['Distro', 'Supply', 'Busiest phase', 'Feeder', 'Cable', 'Drop', 'Worst circuit', 'Total drop'], feederRows) }]
    try { const f = await window.api.savePdf(`${project.name} - Generator.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  return (
    <section className="section">
      <h4>Generator and power distribution</h4>
      <p className="hint">Sizes the generator from the patched load in Patch &amp; Power: running load, switch-on steps, switch-mode (harmonic) loads, chain-hoist starts at load-in and redundancy. Then sizes each distro's feeder and checks volt drop to the furthest load.</p>
      <div className="kv">
        <span>Show load</span><span>{r.showKW.toFixed(1)} kW · {r.showKVA.toFixed(1)} kVA</span>
        <span>Phases</span><span>{r.phaseA.L1.toFixed(0)} / {r.phaseA.L2.toFixed(0)} / {r.phaseA.L3.toFixed(0)} A ({r.imbalancePct.toFixed(0)} % imbalance)</span>
        <span>Switch-mode share</span><span>{Math.round(r.nonLinearShare * 100)} %</span>
        <span>Load-in</span><span>{r.loadInKW.toFixed(1)} kW · hoist start {r.motorStartKVA.toFixed(0)} kVA</span>
        <span>Required</span><span>{r.requiredKVA.toFixed(0)} kVA</span>
        <span><b>Generator</b></span><span><b>{r.arrangement}</b></span>
        <span>Show load on the set</span><span>{r.loadPct.toFixed(0)} %</span>
        <span>Fuel</span><span>{r.fuelLph.toFixed(1)} L/h · {r.fuelDayL.toFixed(0)} L for the day</span>
      </div>
      <p className="hint">{r.stepNote}</p>
      {r.notes.map((n, i) => <p key={i} className="hint" style={{ color: 'var(--warn)' }}>{n}</p>)}
      <h4>Settings</h4>
      <Field label="Redundancy"><select value={gs.redundancy} onChange={(e) => put({ redundancy: e.target.value as GeneratorSettings['redundancy'] })}>
        <option value="none">Single generator</option><option value="dual">Two sets, automatic changeover</option><option value="n+1">Two sets in sync (N+1)</option>
      </select></Field>
      <Field label="Show hours"><Num value={gs.showHours} step={0.5} min={0} onChange={(showHours) => put({ showHours })} /></Field>
      <Field label="Load-in hours"><Num value={gs.loadInHours} step={0.5} min={0} onChange={(loadInHours) => put({ loadInHours })} /></Field>
      <Field label="Max running load"><Num value={gs.maxLoad * 100} unit="%" step={5} min={40} max={100} onChange={(v) => put({ maxLoad: v / 100 })} /></Field>
      <Field label="Generator x"><Num value={pos.x} unit="m" step={1} onChange={(x) => put({ pos: { ...pos, x } })} /></Field>
      <Field label="Generator y"><Num value={pos.y} unit="m" step={1} onChange={(y) => put({ pos: { ...pos, y } })} /></Field>
      <Field label="Feeder drop limit"><Num value={gs.feederDropPct} unit="%" step={0.5} min={1} onChange={(feederDropPct) => put({ feederDropPct })} /></Field>
      <Field label="Total drop limit"><Num value={gs.totalDropPct} unit="%" step={0.5} min={1} onChange={(totalDropPct) => put({ totalDropPct })} /></Field>
      <h4>Feeders</h4>
      {r.feeders.length ? <div className="production-table"><table className="grid-table">
        <thead><tr><th>Distro</th><th>Supply</th><th>Busiest phase</th><th>Feeder</th><th>Cable</th><th>Drop</th><th>Worst circuit</th><th>Total</th></tr></thead>
        <tbody>{feederRows.map((row, i) => <tr key={i} style={{ color: r.feeders[i].ok ? undefined : 'var(--bad)' }}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table></div> : <p className="hint">No distros in the power plan yet: patch some powered equipment in Patch &amp; Power.</p>}
      <p className="hint">Copper flexible cable in free air; volt drop from typical mV/A/m figures. Cable runs follow the floor and up the truss with 15–20 % slack. Check against the cable supplier's tables and local regulations.</p>
      <div className="btns"><button className="btn" onClick={() => void save()}>Generator report PDF…</button></div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
