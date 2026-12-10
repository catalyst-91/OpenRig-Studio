// The maker's load table for one straight span: what it covers, whether this span meets it, and who confirmed it.
import type { Analysis } from '../engine/analysis'
import { useStore } from '../lib/store'
import type { TrussObj } from '../lib/types'
import { SpanTable } from './StructuralCatalogue'
import { Field, MM, Txt, Util } from './ui'

const MARK = { met: '✓', failed: '✕', confirm: '?' } as const

export function LoadTableCheck({ o, analysis }: { o: TrussObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const result = analysis.trusses[o.id], check = result?.chart
  if (!check) return null
  const use = o.chart ?? { reference: '' }
  const blocked = check.conditions.some((c) => c.state === 'failed')
  const ready = !blocked && !!use.reference.trim() && check.util !== undefined
  const overridden = result.basis === 'project'
  const confirm = () => update(o.id, { chart: { ...use, confirmed: { at: new Date().toISOString(), signature: check.signature, chart: check.current, selfKgM: check.currentSelfKgM } } })
  return <div className="section">
    <h4>Manufacturer load table</h4>
    <p className="hint">{overridden ? 'Your project ratings are used for this truss. The table is shown for comparison.' : check.usable ? 'Confirmed for this span and used as its rating.' : 'Not used until every condition is met and confirmed.'}</p>
    {check.util !== undefined && <div className="kv"><span>{check.usable ? 'Use of table' : 'Use of table (not confirmed)'}</span><span>{check.usable ? <Util u={check.util} /> : Math.round(check.util * 100) + '%'}</span></div>}
    <ul className="chart-conditions">{check.conditions.map((c) => <li key={c.id} className={c.state}><span aria-label={c.state === 'met' ? 'Met' : c.state === 'failed' ? 'Not met' : 'Needs confirming'}>{MARK[c.state]}</span>{c.text}</li>)}</ul>
    {!!check.chart.conditions.maxUnrestrainedM && <Field label="Main tube held every"><MM value={use.restraintM ?? 0} onChange={(v) => update(o.id, { chart: { ...use, restraintM: v > 0 ? v : undefined } })} /></Field>}
    <Field label="Confirmed by or document"><Txt value={use.reference} onChange={(reference) => update(o.id, { chart: { ...use, reference } })} placeholder="Name, drawing or certificate" /></Field>
    {check.stale && <p className="warn">The span or its supports changed after this was confirmed. Check the conditions again.</p>}
    {check.revised && <p className="warn">The catalogue now holds a newer version of this table. Confirm again to use it.</p>}
    <div className="btns">
      <button className="btn small" disabled={!ready || check.usable && !check.revised} onClick={confirm}>Confirm conditions</button>
      {o.chart?.confirmed && <button className="btn small" onClick={() => update(o.id, { chart: { ...use, confirmed: undefined } })}>Withdraw</button>}
    </div>
    <details><summary>Published table</summary><SpanTable chart={check.chart} /></details>
  </div>
}
