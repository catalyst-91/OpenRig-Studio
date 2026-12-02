// Tech spec from the rig, and a rider checked against the rig or a house stock list.
import { Fragment, useMemo, useState } from 'react'
import { checkRider, equipmentList, parseRider, specFigures, stockFromText } from '../engine/techSpec'
import { fieldPdf, table } from '../export/fieldReports'
import { plotSvg } from '../export/plot'
import { analyse } from '../engine/analysis'
import { useStore } from '../lib/store'

export function TechSpecPanel() {
  const project = useStore((s) => s.project)
  const items = useMemo(() => equipmentList(project), [project])
  const figures = useMemo(() => specFigures(project), [project])
  const [rider, setRider] = useState('')
  const [house, setHouse] = useState('')
  const [against, setAgainst] = useState<'rig' | 'house'>('rig')
  const [status, setStatus] = useState('')
  const lines = useMemo(() => parseRider(rider), [rider])
  const result = useMemo(() => checkRider(lines, against === 'rig' ? items : stockFromText(house)), [lines, items, house, against])
  const cats = [...new Set(items.map((i) => i.category))]
  const save = async () => {
    const a = analyse(project)
    const pages = [
      { title: 'Technical specification', body: table(['', ''], figures) + cats.map((c) => `<h2>${c}</h2>` + table(['Qty', 'Item', 'Detail'], items.filter((i) => i.category === c).map((i) => [i.qty, i.name, i.detail ?? '']))).join('') },
      { title: 'Technical specification · plan', body: plotSvg(project, a, { kind: 'rigging', width: 1100, height: 640 }) },
      ...(lines.length ? [{ title: 'Rider check', body: table(['Asked', 'Item', 'Matched', 'Have', 'Result'], result.map((r) => [r.line.qty, r.line.item, r.match ? r.match.name + (r.match.detail ? ' ' + r.match.detail : '') : '—', r.have, { ok: 'OK', short: `Short by ${r.line.qty - r.have}`, missing: 'Missing', substitute: 'Check substitute' }[r.state]])) }] : [])
    ]
    try { const f = await window.api.savePdf(`${project.name} - Tech spec.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  return (
    <section className="section">
      <h4>Tech spec</h4>
      <div className="kv">{figures.map(([k, v]) => <Fragment key={k}><span>{k}</span><span>{v}</span></Fragment>)}</div>
      {cats.map((c) => <div key={c}><h4>{c}</h4><ul className="hint">{items.filter((i) => i.category === c).map((i) => <li key={i.name + (i.detail ?? '')}>{i.qty} × {i.name}{i.detail ? ` (${i.detail})` : ''}</li>)}</ul></div>)}
      <h4>Rider check</h4>
      <p className="hint">Paste a rider's equipment list, one item per line ("12 x Robe MegaPointe", "Shure Axient x 8"). Each line is matched against the rig, or against a house stock list.</p>
      <textarea value={rider} onChange={(e) => setRider(e.target.value)} rows={6} style={{ width: '100%' }} placeholder={'24 x Robe MegaPointe\n12 x Martin MAC Aura\n2 x 1 t chain hoist'} />
      <div className="btns">
        <label className="chk"><input type="radio" checked={against === 'rig'} onChange={() => setAgainst('rig')} /> Against this rig</label>
        <label className="chk"><input type="radio" checked={against === 'house'} onChange={() => setAgainst('house')} /> Against house stock</label>
      </div>
      {against === 'house' && <textarea value={house} onChange={(e) => setHouse(e.target.value)} rows={5} style={{ width: '100%' }} placeholder="House stock, one item per line with quantities" />}
      {lines.length > 0 && <div className="production-table"><table className="grid-table">
        <thead><tr><th>Asked</th><th>Item</th><th>Matched</th><th>Have</th><th>Result</th></tr></thead>
        <tbody>{result.map((r, i) => <tr key={i} style={{ color: r.state === 'ok' ? undefined : r.state === 'missing' ? 'var(--bad)' : 'var(--warn)' }}>
          <td>{r.line.qty}</td><td>{r.line.item}</td><td>{r.match ? r.match.name + (r.match.detail ? ` (${r.match.detail})` : '') : '—'}</td><td>{r.have}</td>
          <td>{{ ok: 'OK', short: `Short by ${r.line.qty - r.have}`, missing: 'Missing', substitute: 'Check substitute' }[r.state]}</td>
        </tr>)}</tbody>
      </table></div>}
      <div className="btns"><button className="btn" onClick={() => void save()}>Tech spec PDF…</button></div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
