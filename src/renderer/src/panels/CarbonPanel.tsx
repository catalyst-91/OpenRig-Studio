// Carbon and sustainability report for the show.
import { Fragment, useMemo, useState } from 'react'
import { carbonCsv, carbonReport, carbonSettings, CARBON_DEFAULTS, type CarbonResult, type CarbonSettings, type PowerSource, type TravelMode } from '../engine/carbon'
import { fieldPdf, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import { Field, Num, Txt } from './ui'

const CAT_COLOURS: Record<string, string> = { Power: '#e0a030', Haulage: '#5aa0e6', 'Crew travel': '#4fc0a0', Hotels: '#a074e0', Other: '#8a93a0' }
const t = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(2)} t` : `${kg.toFixed(0)} kg`)

function byCategory(r: CarbonResult) {
  const m = new Map<string, number>()
  for (const x of r.rows) m.set(x.category, (m.get(x.category) ?? 0) + x.kg)
  return [...m].sort((a, b) => b[1] - a[1])
}
function barSvg(r: CarbonResult, w = 640): string {
  const cats = byCategory(r), total = r.totalKg || 1
  let x = 0
  const segs = cats.map(([c, kg]) => { const sw = (kg / total) * w; const s = `<rect x="${x}" y="0" width="${sw}" height="26" fill="${CAT_COLOURS[c]}"/>`; x += sw; return s }).join('')
  const key = cats.map(([c, kg], i) => `<rect x="${i * 150}" y="38" width="12" height="12" fill="${CAT_COLOURS[c]}"/><text x="${i * 150 + 18}" y="48" font-size="12">${c} ${t(kg)}</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="58" font-family="sans-serif">${segs}${key}</svg>`
}

export function CarbonPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const user = useStore((s) => s.library.userSpeakers)
  const s = carbonSettings(project)
  const put = (patch: Partial<CarbonSettings>) => commit((p) => { p.carbon = { ...carbonSettings(p), ...patch } })
  const putF = (k: keyof CarbonSettings['factors'], v: number) => put({ factors: { ...s.factors, [k]: v } })
  const r = useMemo(() => carbonReport(project, user, s), [project, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const [status, setStatus] = useState('')
  const [showFactors, setShowFactors] = useState(false)
  const cats = byCategory(r)

  const savePdf = async () => {
    const pages = [{ title: 'Carbon and sustainability', body:
      `<p><b>${t(r.totalKg)} CO2e</b> for ${s.showDays} show day${s.showDays === 1 ? '' : 's'}${r.perGuestKg ? `, ${r.perGuestKg.toFixed(2)} kg per guest (${r.guests} guests)` : ''}.</p>` + barSvg(r) +
      table(['Category', 'Item', 'Quantity', 'kg CO2e'], r.rows.map((x) => [x.category, x.item, x.qty, x.kg.toFixed(0)])) +
      '<h2>Show power by department</h2>' + table(['Department', 'kW (typical)'], r.departments.map((d) => [d.name, d.kw.toFixed(1)])) +
      (r.savings.length ? '<h2>Biggest savings</h2><ul>' + r.savings.map((x) => `<li>${x.text}</li>`).join('') + '</ul>' : '') +
      '<h2>Factors used (kg CO2e)</h2>' + table(['Factor', 'Value'], Object.entries(s.factors).map(([k, v]) => [k, v])) +
      '<p>Planning estimate from the OpenRig model. Factors are editable defaults in the range of the UK DESNZ conversion factors: use current national factors and supplier data for published reporting.</p>' }]
    try { const f = await window.api.savePdf(`${project.name} - Carbon report.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const saveCsv = async () => { try { const f = await window.api.saveFile(`${project.name} - Carbon.csv`, [{ name: 'CSV', extensions: ['csv'] }], carbonCsv(r)); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) } }

  return (
    <section className="section">
      <h4>Carbon & sustainability</h4>
      <p className="hint">An estimate of the show's footprint in kg CO2e. Power comes from the generator plan (or mains), haulage from the kit's weight, plus crew travel, hotel nights and any lines you add. The biggest savings are listed first. Factors are editable: use your country's current factors for anything you publish.</p>
      <div className="carbon-total"><b>{t(r.totalKg)}</b><span>CO2e{r.perGuestKg ? ` · ${r.perGuestKg.toFixed(2)} kg a guest` : ''}</span></div>
      <div className="carbon-bar">{cats.map(([c, kg]) => <span key={c} title={`${c}: ${t(kg)}`} style={{ flex: kg, background: CAT_COLOURS[c] }} />)}</div>
      <div className="btns" style={{ gap: 12 }}>{cats.map(([c, kg]) => <span key={c}><span className="sight-dot" style={{ background: CAT_COLOURS[c] }} />{c} {t(kg)}</span>)}</div>
      {r.savings.length > 0 && <><h4>Biggest savings</h4><ul className="hint">{r.savings.map((x, i) => <li key={i}>{x.text}</li>)}</ul></>}

      <h4>Show</h4>
      <Field label="Show days"><Num value={s.showDays} step={1} min={0} onChange={(showDays) => put({ showDays })} /></Field>
      <Field label="Build days"><Num value={s.buildDays} step={1} min={0} onChange={(buildDays) => put({ buildDays })} /></Field>
      <Field label="Guests per show"><Num value={s.guests ?? r.guests} step={50} min={0} onChange={(guests) => put({ guests })} /></Field>
      <h4>Power</h4>
      <Field label="Supply"><select value={s.source} onChange={(e) => put({ source: e.target.value as PowerSource })}><option value="diesel">Diesel generator</option><option value="hvo">HVO generator</option><option value="hybrid">Diesel + battery hybrid</option><option value="grid">Mains (grid)</option></select></Field>
      <p className="hint">{r.energy.showKW.toFixed(1)} kW show load on {r.energy.count} × {r.energy.sizeKVA} kVA ({Math.round(r.energy.loadPct * 100)} % loaded): {r.energy.fuelL.toFixed(0)} L fuel or {r.energy.kwh.toFixed(0)} kWh over the run. Hours come from Generator & distro.</p>
      {s.source === 'hybrid' && <Field label="Fuel saved by battery"><Num value={s.hybridSavingPct} unit="%" step={5} min={0} max={90} onChange={(hybridSavingPct) => put({ hybridSavingPct })} /></Field>}
      {r.departments.length > 0 && <div className="kv">{r.departments.map((d) => <Fragment key={d.name}><span>{d.name}</span><span>{d.kw.toFixed(1)} kW</span></Fragment>)}</div>}
      <h4>Haulage</h4>
      <Field label="Distance to site"><Num value={s.haulKm} unit="km each way" step={10} min={0} onChange={(haulKm) => put({ haulKm })} /></Field>
      <Field label="Trucks"><div className="btns" style={{ alignItems: 'center' }}><Num value={s.trucks ?? r.trucks} step={1} min={0} onChange={(trucks) => put({ trucks })} />{s.trucks !== undefined && <button className="btn small" onClick={() => put({ trucks: undefined })}>From kit weight</button>}</div></Field>
      <p className="hint">Kit about {(r.kitKg / 1000).toFixed(1)} t with cases and cable.</p>
      <Field label="Vans"><Num value={s.vans} step={1} min={0} onChange={(vans) => put({ vans })} /></Field>
      <h4>Crew</h4>
      <Field label="Crew"><Num value={s.crew} step={1} min={0} onChange={(crew) => put({ crew })} /></Field>
      <Field label="Travel"><select value={s.crewMode} onChange={(e) => put({ crewMode: e.target.value as TravelMode })}><option value="car">Car</option><option value="van">Van</option><option value="rail">Rail</option><option value="coach">Coach</option><option value="flight">Flight</option></select></Field>
      <Field label="Distance"><Num value={s.crewKm} unit="km each way" step={10} min={0} onChange={(crewKm) => put({ crewKm })} /></Field>
      {(s.crewMode === 'car' || s.crewMode === 'van') && <Field label="People per vehicle"><Num value={s.carShare} step={1} min={1} max={9} onChange={(carShare) => put({ carShare })} /></Field>}
      <Field label="Hotel nights"><Num value={s.hotelNights} step={1} min={0} onChange={(hotelNights) => put({ hotelNights })} /></Field>
      <h4>Other</h4>
      {s.extra.map((x) => <div key={x.id} className="btns" style={{ alignItems: 'center' }}>
        <Txt value={x.name} onChange={(name) => put({ extra: s.extra.map((y) => (y.id === x.id ? { ...y, name } : y)) })} />
        <Num value={x.qty} step={1} onChange={(qty) => put({ extra: s.extra.map((y) => (y.id === x.id ? { ...y, qty } : y)) })} />
        <Txt value={x.unit} onChange={(unit) => put({ extra: s.extra.map((y) => (y.id === x.id ? { ...y, unit } : y)) })} />
        <Num value={x.kgPerUnit} unit="kg each" step={0.1} onChange={(kgPerUnit) => put({ extra: s.extra.map((y) => (y.id === x.id ? { ...y, kgPerUnit } : y)) })} />
        <button className="btn small" onClick={() => put({ extra: s.extra.filter((y) => y.id !== x.id) })}>✕</button>
      </div>)}
      <div className="btns"><button className="btn" onClick={() => put({ extra: [...s.extra, { id: uid(), name: 'Set materials', qty: 1, unit: 'item', kgPerUnit: 0 }] })}>Add line</button>
        <button className="btn" onClick={() => setShowFactors(!showFactors)}>{showFactors ? 'Hide' : 'Edit'} factors</button></div>
      {showFactors && <>
        {(Object.keys(CARBON_DEFAULTS.factors) as (keyof CarbonSettings['factors'])[]).map((k) => <Field key={k} label={{ dieselL: 'Diesel, per litre', hvoL: 'HVO, per litre', gridKwh: 'Grid, per kWh', truckKm: 'Artic truck, per km', vanKm: 'Van, per km', carKm: 'Car, per km', railPkm: 'Rail, per passenger km', coachPkm: 'Coach, per passenger km', flightPkm: 'Flight, per passenger km', hotelNight: 'Hotel, per room night' }[k]}>
          <Num value={s.factors[k]} unit="kg CO2e" step={0.01} min={0} onChange={(v) => putF(k, v)} /></Field>)}
        <div className="btns"><button className="btn small" onClick={() => put({ factors: { ...CARBON_DEFAULTS.factors } })}>Reset factors</button></div>
      </>}
      <div className="btns"><button className="btn primary" onClick={() => void savePdf()}>Carbon report PDF…</button><button className="btn" onClick={() => void saveCsv()}>CSV…</button></div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
