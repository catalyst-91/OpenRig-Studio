// Weather forecast for the show day, against the wind management plan.
import { useState } from 'react'
import { applyWorst, forecastDay, parseForecast, type ForecastHour } from '../engine/forecast'
import { WEATHER_DEFAULT } from '../engine/weather'
import { useStore } from '../lib/store'
import { Field, Num } from './ui'

const compass = (d: number) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16]
const stageSide = (d: number) => ['upstage', 'upstage stage left', 'stage left', 'downstage stage left', 'the audience', 'downstage stage right', 'stage right', 'upstage stage right'][Math.round(d / 45) % 8]

export function ForecastPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const w = { ...WEATHER_DEFAULT, ...(project.weather ?? {}) }
  const [hours, setHours] = useState<ForecastHour[] | null>(null)
  const [from, setFrom] = useState(14), [to, setTo] = useState(23)
  const [msg, setMsg] = useState('')
  const put = (patch: Partial<typeof w>) => commit((p) => { p.weather = { ...WEATHER_DEFAULT, ...(p.weather ?? {}), ...patch } })
  const day = hours ? forecastDay(hours, w, from, to) : null
  const fetchIt = async () => {
    setMsg('')
    try {
      if (!w.date) throw new Error('Set the show date first.')
      const json = await window.api.weatherForecast(w.lat ?? NaN, w.lon ?? NaN, w.date, w.date)
      const h = parseForecast(json)
      if (!h.length) throw new Error('No forecast for that date yet: forecasts reach about 16 days ahead.')
      setHours(h)
    } catch (e) { setMsg((e as Error).message) }
  }
  return (
    <section className="section">
      <h4>Weather forecast</h4>
      <p className="hint">Hourly wind, gusts, direction and rain for the site on the show date, from Open-Meteo. Only the site's latitude, longitude and the date are sent. Gusts are checked against the wind management plan, and the worst hour of the show can be carried into the structural wind cases.</p>
      <Field label="Latitude"><Num value={w.lat ?? 0} step={0.01} onChange={(lat) => put({ lat })} /></Field>
      <Field label="Longitude"><Num value={w.lon ?? 0} step={0.01} onChange={(lon) => put({ lon })} /></Field>
      <Field label="Show date"><input type="date" value={w.date ?? ''} onChange={(e) => put({ date: e.target.value })} /></Field>
      <Field label="Audience faces"><Num value={w.audienceBearing ?? 180} unit="° from N" step={5} min={0} max={359} onChange={(audienceBearing) => put({ audienceBearing })} /></Field>
      <Field label="Show hours"><div className="btns"><Num value={from} unit="from" step={1} min={0} max={23} onChange={setFrom} /><Num value={to} unit="to" step={1} min={0} max={23} onChange={setTo} /></div></Field>
      <Field label="Secure at (gust)"><Num value={w.operateLimitMs ?? 15} unit="m/s" step={0.5} onChange={(operateLimitMs) => put({ operateLimitMs })} /></Field>
      <Field label="Stop show at (gust)"><Num value={w.stopLimitMs ?? 20} unit="m/s" step={0.5} onChange={(stopLimitMs) => put({ stopLimitMs })} /></Field>
      <div className="btns"><button className="btn primary" onClick={() => void fetchIt()}>Get forecast</button></div>
      {msg && <p role="status" style={{ color: 'var(--warn)' }}>{msg}</p>}
      {day && <>
        <p style={{ color: day.status === 'stop' ? 'var(--bad)' : day.status === 'operate' ? 'var(--warn)' : 'var(--ok)' }}>
          {day.status === 'stop' ? 'Gusts reach the stop limit during the show.' : day.status === 'operate' ? 'Gusts reach the secure limit during the show: brief the crew on the wind plan.' : 'Within the wind plan for the whole show.'}
          {day.worst && ` Worst: ${day.worst.gustMs.toFixed(1)} m/s gusts at ${day.worst.time.slice(11, 16)}, from the ${compass(day.worst.fromDeg)} (${stageSide(day.rows.find((r) => r.time === day.worst!.time)!.stageFrom)}).`}
        </p>
        <div className="btns"><button className="btn" disabled={!day.worst} onClick={() => commit((p) => { p.weather = applyWorst({ ...WEATHER_DEFAULT, ...(p.weather ?? {}) }, day) })}>Use the worst show hour for the wind checks</button></div>
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Time</th><th>Wind</th><th>Gust</th><th>From</th><th>Rain</th><th>Temp</th><th></th></tr></thead>
          <tbody>{day.rows.map((r) => {
            const inShow = day.window.includes(r)
            return <tr key={r.time} style={{ opacity: inShow ? 1 : 0.55, color: r.status === 'stop' ? 'var(--bad)' : r.status === 'operate' ? 'var(--warn)' : undefined }}>
              <td>{r.time.slice(11, 16)}</td><td>{r.windMs.toFixed(1)} m/s</td><td>{r.gustMs.toFixed(1)} m/s</td><td>{compass(r.fromDeg)} · {stageSide(r.stageFrom)}</td><td>{r.rainMm.toFixed(1)} mm</td><td>{Number.isFinite(r.tempC) ? r.tempC.toFixed(0) + ' °C' : '—'}</td>
              <td>{r.status === 'stop' ? 'Stop' : r.status === 'operate' ? 'Secure' : ''}</td>
            </tr>
          })}</tbody>
        </table></div>
      </>}
    </section>
  )
}
