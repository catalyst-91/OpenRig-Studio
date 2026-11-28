import { useMemo } from 'react'
import { useStore } from '../lib/store'
import { circuitNames, defaultPower, planPower, type HouseCircuit, type Phase, type PowerPlan, type PowerSettings } from '../engine/power'
import { Field, Num, Txt } from './ui'
import { Plus, Trash2, Zap } from 'lucide-react'

const PH_COL: Record<Phase, string> = { L1: '#b07a4a', L2: '#7b8592', L3: '#c9c9c9' } // brown / grey / white-ish (IEC L1/L2/L3 core colours)

export function usePowerPlan() {
  const p = useStore((s) => s.project)
  return useMemo(() => planPower(p), [p])
}

export function PowerSide() {
  const p = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const plan = usePowerPlan()
  const s = plan.settings
  const setP = (patch: Partial<PowerSettings>) => commit((x) => { x.power = { ...defaultPower(), ...(x.power ?? {}), ...patch } })
  const setHouse = (i: number, patch: Partial<HouseCircuit>) => setP({ house: s.house.map((h, j) => (j === i ? { ...h, ...patch } : h)) })
  const apply = () =>
    commit((x) => {
      const names = circuitNames(plan)
      for (const o of x.objects) if (names[o.id]) o.circuit = names[o.id]
    })
  return (
    <>
      <div className="section">
        <h4>Supply</h4>
        <label className="chk"><input type="checkbox" checked={s.houseOn} onChange={(e) => setP({ houseOn: e.target.checked })} /> House power (venue circuits)</label>
        <label className="chk"><input type="checkbox" checked={s.distroOn} onChange={(e) => setP({ distroOn: e.target.checked })} /> 3-phase distro{s.houseOn ? ' for overflow' : ''}</label>
        <Field label="Voltage"><select value={s.voltage} onChange={(e) => setP({ voltage: Number(e.target.value) })}><option value={230}>230 V (400 V 3-phase)</option><option value={240}>240 V (415 V 3-phase)</option><option value={120}>120 V (208 V 3-phase)</option></select></Field>
        <Field label="Circuit breaker"><select value={s.circuitA} onChange={(e) => setP({ circuitA: Number(e.target.value) })}>{[10, 13, 15, 16, 20, 32].map((a) => <option key={a} value={a}>{a} A</option>)}</select></Field>
        <Field label="LED walls at"><div className="seg"><button className={s.ledBasis === 'max' ? 'on' : ''} onClick={() => setP({ ledBasis: 'max' })}>Max</button><button className={s.ledBasis === 'avg' ? 'on' : ''} onClick={() => setP({ ledBasis: 'avg' })}>Average</button></div></Field>
        <Field label="Group circuits"><select value={s.groupBy} onChange={(e) => setP({ groupBy: e.target.value as PowerSettings['groupBy'] })}><option value="position">By position / truss</option><option value="type">By fixture type</option><option value="none">No grouping</option></select></Field>
        <Field label="Load factor"><Num value={Math.round(s.derate * 100)} unit="%" min={50} max={100} onChange={(v) => setP({ derate: v / 100 })} /></Field>
        <Field label="Power factor"><Num value={s.pf} step={0.01} min={0.5} max={1} onChange={(pf) => setP({ pf })} /></Field>
      </div>
      {s.distroOn && (
        <div className="section">
          <h4>Distro</h4>
          <Field label="Name"><Txt value={s.distroName} onChange={(distroName) => setP({ distroName })} /></Field>
          <Field label="Supply"><select value={s.distroA} onChange={(e) => setP({ distroA: Number(e.target.value) })}>{[32, 63, 125, 200, 400].map((a) => <option key={a} value={a}>{a} A 3-phase</option>)}</select></Field>
          <Field label="Outgoing ways"><Num value={s.distroWays} min={1} max={72} onChange={(distroWays) => setP({ distroWays })} /></Field>
          <p className="hint">When a distro's phases or outlets are full, another is added automatically.</p>
        </div>
      )}
      {s.houseOn && (
        <div className="section">
          <h4>House circuits</h4>
          {s.house.map((h, i) => (
            <div key={i} className="row" style={{ marginBottom: 4 }}>
              <Txt value={h.name} onChange={(name) => setHouse(i, { name })} />
              <select style={{ flex: '0 0 64px' }} value={h.amps} onChange={(e) => setHouse(i, { amps: Number(e.target.value) })}>{[10, 13, 15, 16, 20, 32, 63].map((a) => <option key={a} value={a}>{a} A</option>)}</select>
              <select style={{ flex: '0 0 52px' }} value={h.phase} onChange={(e) => setHouse(i, { phase: e.target.value as Phase })}>{(['L1', 'L2', 'L3'] as Phase[]).map((x) => <option key={x}>{x}</option>)}</select>
              <button className="btn small" style={{ flex: '0 0 auto' }} title="Remove" onClick={() => setP({ house: s.house.filter((_, j) => j !== i) })}><Trash2 size={12} /></button>
            </div>
          ))}
          <div className="btns"><button className="btn small" onClick={() => setP({ house: [...s.house, { name: `House ${s.house.length + 1}`, amps: 16, phase: (['L1', 'L2', 'L3'] as Phase[])[s.house.length % 3] }] })}><Plus size={12} />Add circuit</button></div>
        </div>
      )}
      <div className="section">
        <h4>Summary</h4>
        <PowerSummaryCard plan={plan} />
        <div className="btns"><button className="btn primary" onClick={apply} disabled={!plan.loads.length}><Zap size={13} />Write circuits to fixtures</button></div>
        <p className="hint">Tick “Power plan” when exporting the PDF set to include the full plan.</p>
      </div>
      {p.objects.length > 0 && plan.warnings.length > 0 && <div className="warnlist">{plan.warnings.map((w, i) => <div key={i} className="w warn">{w}</div>)}</div>}
    </>
  )
}

export function PowerSummaryCard({ plan }: { plan: PowerPlan }) {
  const s = plan.settings
  return (
    <div className="pw-card">
      <div className="pw-big"><b>{(plan.totals.watts / 1000).toFixed(1)}</b> kW <span>{plan.totals.amps.toFixed(1)} A single-phase equivalent</span></div>
      {plan.distros.map((d) => (
        <div key={d.name} className="pw-distro">
          <div className="pw-dh"><span>{d.name}</span><span>{d.circuits.length}/{d.ways} ways · {s.distroA} A</span></div>
          {(['L1', 'L2', 'L3'] as Phase[]).map((ph) => {
            const u = d.phaseA[ph] / (s.distroA)
            return (
              <div key={ph} className="pw-ph">
                <span className="pw-tag" style={{ background: PH_COL[ph] }}>{ph}</span>
                <div className="pw-bar"><div style={{ width: `${Math.min(100, u * 100)}%`, background: u > s.derate ? 'var(--bad)' : u > s.derate * 0.85 ? 'var(--warn)' : 'var(--ok)' }} /><i style={{ left: `${s.derate * 100}%` }} /></div>
                <span className="pw-a">{d.phaseA[ph].toFixed(1)} A</span>
              </div>
            )
          })}
        </div>
      ))}
      {s.houseOn && plan.house.map((h) => (
        <div key={h.name} className="pw-ph">
          <span className="pw-tag" style={{ background: PH_COL[h.phase] }}>{h.phase}</span>
          <span style={{ width: 70, overflow: 'hidden', textOverflow: 'ellipsis' }}>{h.name}</span>
          <div className="pw-bar"><div style={{ width: `${Math.min(100, (h.used / h.amps) * 100)}%`, background: 'var(--ok)' }} /><i style={{ left: `${s.derate * 100}%` }} /></div>
          <span className="pw-a">{h.used.toFixed(1)}/{h.amps} A</span>
        </div>
      ))}
      {!plan.loads.length && <p className="hint" style={{ margin: 0 }}>No loads with a power figure yet.</p>}
    </div>
  )
}

/** Centre view: every circuit and what is on it. */
export function PowerTable() {
  const plan = usePowerPlan()
  const select = useStore((s) => s.select)
  const s = plan.settings
  const rows: { src: string; circuit: string; phase: string; breaker: string; amps: number; watts: number; loads: { id: string; name: string }[] }[] = []
  plan.house.forEach((h) => h.loads.length && rows.push({ src: 'House', circuit: h.name, phase: h.phase, breaker: `${h.amps} A`, amps: h.used, watts: h.loads.reduce((a, l) => a + l.watts, 0), loads: h.loads }))
  plan.distros.forEach((d) => d.circuits.forEach((c, i) => rows.push({ src: d.name, circuit: `${i + 1}`, phase: c.phase, breaker: `${c.breakerA} A`, amps: c.amps, watts: c.watts, loads: c.loads })))
  return (
    <div className="doc-view" style={{ background: 'var(--bg)', padding: 0 }}>
      <table className="grid-table">
        <thead><tr><th>Supply</th><th>Circuit</th><th>Phase</th><th>Breaker</th><th className="num">Load A</th><th className="num">W</th><th>Use</th><th>Feeds</th></tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const cap = parseFloat(r.breaker) * s.derate
            const u = r.amps / parseFloat(r.breaker)
            return (
              <tr key={i}>
                <td>{r.src}</td>
                <td>{r.circuit}</td>
                <td><span className="pw-tag" style={{ background: PH_COL[r.phase as Phase] }}>{r.phase}</span></td>
                <td>{r.breaker}</td>
                <td className={`num${r.amps > cap ? ' bad' : ''}`}>{r.amps.toFixed(2)}</td>
                <td className="num">{Math.round(r.watts)}</td>
                <td style={{ minWidth: 80 }}><div className="pw-bar"><div style={{ width: `${Math.min(100, u * 100)}%`, background: u > s.derate ? 'var(--bad)' : 'var(--ok)' }} /></div></td>
                <td style={{ whiteSpace: 'normal' }}>{r.loads.map((l, j) => <span key={j} className="pw-load" onClick={() => select([l.id])}>{l.name}</span>)}</td>
              </tr>
            )
          })}
          {plan.unassigned.map((l, i) => (
            <tr key={'u' + i}><td className="bad">Not powered</td><td /><td /><td /><td className="num">{l.amps.toFixed(2)}</td><td className="num">{Math.round(l.watts)}</td><td /><td><span className="pw-load" onClick={() => select([l.id])}>{l.name}</span></td></tr>
          ))}
        </tbody>
      </table>
      {!rows.length && !plan.unassigned.length && <p className="hint" style={{ padding: 16 }}>Nothing to power yet. Fixtures with a power figure, LED walls and objects with a power value appear here.</p>}
    </div>
  )
}
