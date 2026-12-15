import { useMemo, useState } from 'react'
import { uid, useStore } from '../lib/store'
import { circuitNames, defaultPower, planPower, type ExtraPowerLoad, type HouseCircuit, type Phase, type PowerPlan, type PowerSettings } from '../engine/power'
import { AMPLIFIERS, DISTRO_PROFILES, amplifierMains } from '../library/db/powerEquipment'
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
        {s.siteFeeds !== undefined && <p className="hint">Auto Design site supply limit: {s.siteFeeds.length} physical feed(s). Edit feeds in Auto Design → Regenerate Site power. No automatic overflow supply.</p>}
        <label className="chk"><input type="checkbox" disabled={s.siteFeeds !== undefined} checked={s.houseOn} onChange={(e) => setP({ houseOn: e.target.checked })} /> House power (venue circuits)</label>
        <label className="chk"><input type="checkbox" disabled={s.siteFeeds !== undefined} checked={s.distroOn} onChange={(e) => setP({ distroOn: e.target.checked })} /> 3-phase distro{s.houseOn ? ' for overflow' : ''}</label>
        <Field label="Voltage"><select value={s.voltage} onChange={(e) => setP({ voltage: Number(e.target.value) })}><option value={230}>230 V (400 V 3-phase)</option><option value={240}>240 V (415 V 3-phase)</option><option value={120}>120 V (208 V 3-phase)</option></select></Field>
        <Field label="Circuit breaker"><select value={s.circuitA} onChange={(e) => setP({ circuitA: Number(e.target.value) })}>{[10, 13, 15, 16, 20, 32].map((a) => <option key={a} value={a}>{a} A</option>)}</select></Field>
        <Field label="LED walls at"><div className="seg"><button className={s.ledBasis === 'max' ? 'on' : ''} onClick={() => setP({ ledBasis: 'max' })}>Max</button><button className={s.ledBasis === 'avg' ? 'on' : ''} onClick={() => setP({ ledBasis: 'avg' })}>Average</button></div></Field>
        <Field label="Group circuits"><select value={s.groupBy} onChange={(e) => setP({ groupBy: e.target.value as PowerSettings['groupBy'] })}><option value="position">By position / truss</option><option value="type">By fixture type</option><option value="none">No grouping</option></select></Field>
        <Field label="Load factor"><Num value={Math.round(s.derate * 100)} unit="%" min={50} max={100} onChange={(v) => setP({ derate: v / 100 })} /></Field>
        <Field label="Power factor"><Num value={s.pf} step={0.01} min={0.5} max={1} onChange={(pf) => setP({ pf })} /></Field>
      </div>
      {s.distroOn && s.siteFeeds === undefined && (
        <div className="section">
          <h4>Distro</h4>
          <Field label="Name"><Txt value={s.distroName} onChange={(distroName) => setP({ distroName })} /></Field>
          <Field label="Profile"><select value={s.distroProfileId ?? ''} onChange={(e) => {
            const profile = DISTRO_PROFILES.find((item) => item.id === e.target.value)
            setP(profile ? { distroProfileId: profile.id, distroA: profile.amps, distroWays: profile.ways, distroOutletPhases: undefined, distroName: profile.label,
              overflowDistro: s.overflowDistro && DISTRO_PROFILES.some((item) => item.id === s.overflowDistro?.profileId && item.amps > profile.amps) ? s.overflowDistro : undefined }
              : { distroProfileId: undefined })
          }}>
            <option value="">Custom 3-phase</option>
            {DISTRO_PROFILES.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
          </select></Field>
          {!s.distroProfileId && <Field label="Supply per phase"><Num value={s.distroA} min={1} max={800} unit="A" onChange={(distroA) => setP({ distroA })} /></Field>}
          <Field label="Overflow upgrade"><select value={s.overflowDistro?.profileId ?? ''} onChange={(e) => {
            const profile = DISTRO_PROFILES.find((item) => item.id === e.target.value)
            setP({ overflowDistro: profile ? { profileId: profile.id, after: s.overflowDistro?.after ?? 1 } : undefined })
          }}>
            <option value="">Repeat main distro</option>
            {DISTRO_PROFILES.filter((profile) => profile.amps > s.distroA).map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
          </select></Field>
          {s.overflowDistro && <Field label="Main distros before upgrade"><Num value={s.overflowDistro.after} min={1} max={50} onChange={(after) => setP({ overflowDistro: { ...s.overflowDistro!, after: Math.max(1, Math.round(after)) } })} /></Field>}
          {s.distroOutletPhases && <div className="row"><span className="hint">Using the reviewed physical outlet phase map.</span>
            <button className="btn small" onClick={() => setP({ distroOutletPhases: undefined })}>Restore default numbering</button></div>}
          <Field label="Total outlets"><Num value={s.distroWays} min={1} max={72} onChange={(distroWays) => setP({ distroWays, distroOutletPhases: undefined })} /></Field>
          <p className="hint">Profiles start with editable planning capacities. Verify the actual outlet mix and available incoming supply. Outgoing circuit limits still apply.</p>
        </div>
      )}
      {s.houseOn && s.siteFeeds === undefined && (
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
      <PowerEquipment />
      <div className="section">
        <h4>Summary</h4>
        <PowerSummaryCard plan={plan} />
        <div className="btns"><button className="btn primary" onClick={apply} disabled={!plan.loads.length}><Zap size={13} />Write circuits to fixtures</button></div>
        <p className="hint">Tick “Power plan” when exporting the PDF set to include the full plan.</p>
      </div>
      {(p.objects.length > 0 || s.extraLoads.length > 0) && plan.warnings.length > 0 && <div className="warnlist">{plan.warnings.map((w, i) => <div key={i} className="w warn">{w}</div>)}</div>}
    </>
  )
}

export function PowerEquipment({ audioOnly = false }: { audioOnly?: boolean }) {
  const settings = useStore((s) => s.project.power)
  const commit = useStore((s) => s.commit)
  const [model, setModel] = useState(AMPLIFIERS[0].id)
  const equipment = settings?.extraLoads ?? []
  const update = (fn: (items: ExtraPowerLoad[]) => ExtraPowerLoad[]) =>
    commit((project) => {
      const power = { ...defaultPower(), ...project.power }
      project.power = { ...power, extraLoads: fn(power.extraLoads) }
    }, 'Edited power equipment')
  const add = (ampId?: string) => {
    const amp = AMPLIFIERS.find((entry) => entry.id === ampId)
    update((items) => [...items, { id: uid(), name: amp?.name ?? 'Additional equipment', group: amp ? 'Audio' : 'Production', quantity: 1, amplifierId: amp?.id }])
  }
  const patch = (id: string, change: Partial<ExtraPowerLoad>) =>
    update((items) => items.map((item) => item.id === id ? { ...item, ...change } : item))
  return <div className="section">
    <h4>{audioOnly ? 'Amplifiers for passive systems' : 'Amplifiers and additional equipment'}</h4>
    <div className="row">
      <select aria-label="Amplifier model" value={model} onChange={(e) => setModel(e.target.value)}>
        {AMPLIFIERS.map((amp) => <option key={amp.id} value={amp.id}>{amp.name} · {amp.channels} ch</option>)}
      </select>
      <button className="btn small" onClick={() => add(model)}>Add amp</button>
    </div>
    {!audioOnly && <button className="btn small" onClick={() => add()}>Add equipment load</button>}
    <p className="hint">These entries feed the power plan and PDF. Enter mains draw per unit from the nameplate or verified operating figures.</p>
    {equipment.filter((item) => !audioOnly || item.amplifierId).map((item) => {
      const amp = AMPLIFIERS.find((entry) => entry.id === item.amplifierId)
      const preset = amplifierMains(amp, settings?.voltage ?? 230)
      const manual = item.watts || item.amps
      return <div className="card" key={item.id}>
        <Field label="Equipment"><Txt value={item.name} onChange={(name) => patch(item.id, { name })} /></Field>
        <Field label="Location / group"><Txt value={item.group} onChange={(group) => patch(item.id, { group })} /></Field>
        <Field label="Quantity"><Num value={item.quantity} min={1} max={200} onChange={(quantity) => patch(item.id, { quantity })} /></Field>
        <Field label="Mains watts / unit"><Num value={item.watts ?? (manual ? 0 : preset.watts ?? 0)} unit="W" min={0} onChange={(watts) => patch(item.id, { watts: watts > 0 ? watts : undefined })} /></Field>
        <Field label="Mains current / unit"><Num value={item.amps ?? (manual ? 0 : preset.amps ?? 0)} unit="A" min={0} step={0.1} onChange={(amps) => patch(item.id, { amps: amps > 0 ? amps : undefined })} /></Field>
        {amp && <p className="hint">{amp.basis} <a href={amp.source} target="_blank" rel="noreferrer">Manufacturer data</a></p>}
        <button className="btn small" onClick={() => update((items) => items.filter((entry) => entry.id !== item.id))}>Remove load</button>
      </div>
    })}
  </div>
}

export function PowerSummaryCard({ plan }: { plan: PowerPlan }) {
  const s = plan.settings
  return (
    <div className="pw-card">
      <div className="pw-big"><b>{(plan.totals.watts / 1000).toFixed(1)}</b> kW <span>{plan.totals.amps.toFixed(1)} A single-phase equivalent</span></div>
      {plan.distros.map((d) => (
        <div key={d.name} className="pw-distro">
          <div className="pw-dh"><span>{d.name}</span><span>{d.circuits.length}/{d.ways} ways · {d.supplyA} A</span></div>
          {(['L1', 'L2', 'L3'] as Phase[]).map((ph) => {
            const u = d.phaseA[ph] / d.supplyA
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
  const rows: { src: string; circuit: string; phase: string; breaker: string; amps: number; watts: number; loads: { id: string; name: string; planOnly?: boolean }[] }[] = []
  plan.house.forEach((h) => h.loads.length && rows.push({ src: 'House', circuit: h.name, phase: h.phase, breaker: `${h.amps} A`, amps: h.used, watts: h.loads.reduce((a, l) => a + l.watts, 0), loads: h.loads }))
  plan.distros.forEach((d) => d.outlets.forEach((c) => rows.push({ src: d.name, circuit: String(c.outlet), phase: c.phase, breaker: `${c.breakerA} A`, amps: c.amps, watts: c.watts, loads: c.loads })))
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
                <td style={{ whiteSpace: 'normal' }}>{!r.loads.length && <span className="hint">Spare</span>}{r.loads.map((l, j) => <span key={j} className="pw-load" onClick={l.planOnly ? undefined : () => select([l.id])}>{l.name}</span>)}</td>
              </tr>
            )
          })}
          {plan.unassigned.map((l, i) => (
            <tr key={'u' + i}><td className="bad">Not powered</td><td /><td /><td /><td className="num">{l.amps.toFixed(2)}</td><td className="num">{Math.round(l.watts)}</td><td /><td><span className="pw-load" onClick={l.planOnly ? undefined : () => select([l.id])}>{l.name}</span></td></tr>
          ))}
        </tbody>
      </table>
      {!rows.length && !plan.unassigned.length && <p className="hint" style={{ padding: 16 }}>Nothing to power yet. Fixtures with a power figure, LED walls and objects with a power value appear here.</p>}
    </div>
  )
}
