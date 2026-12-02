// Outdoor event: weather for the 3D view and wind limits from the wind management plan.
import { WEATHER_DEFAULT, WEATHER_PRESETS, beaufort, weatherChecks, type Weather } from '../engine/weather'
import { useStore } from '../lib/store'
import { Field, Num } from './ui'

const hhmm = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

export function WeatherPanel() {
  const { project, commit } = useStore()
  const w = project.weather
  const set = (change: Partial<Weather>) => commit((p) => { p.weather = { ...(p.weather ?? WEATHER_DEFAULT), ...change } })
  const checks = w ? weatherChecks(w) : []
  return <div className="section">
    <h4>Outdoor event</h4>
    <Field label="Outdoors"><input type="checkbox" checked={!!w?.on} onChange={(e) => set({ on: e.target.checked })} /></Field>
    {w?.on && <>
      <Field label="Conditions"><select value="" onChange={(e) => e.target.value && set(WEATHER_PRESETS[e.target.value])}>
        <option value="">Choose a preset…</option>{Object.keys(WEATHER_PRESETS).map((k) => <option key={k}>{k}</option>)}</select></Field>
      <Field label="Time of day"><span style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
        <input type="range" min={0} max={24} step={0.25} value={w.hour} onChange={(e) => set({ hour: Number(e.target.value) })} style={{ flex: 1 }} /><span>{hhmm(w.hour)}</span></span></Field>
      <Field label="Cloud"><input type="range" min={0} max={1} step={0.05} value={w.cloud} onChange={(e) => set({ cloud: Number(e.target.value) })} /></Field>
      <Field label="Rain"><input type="range" min={0} max={1} step={0.05} value={w.rain} onChange={(e) => set({ rain: Number(e.target.value) })} /></Field>
      <Field label="Fog"><input type="range" min={0} max={1} step={0.05} value={w.fog} onChange={(e) => set({ fog: Number(e.target.value) })} /></Field>
      <Field label="Wind"><Num value={w.windMs} unit="m/s" min={0} max={40} step={0.5} onChange={(windMs) => set({ windMs })} /></Field>
      <Field label="Gusts"><Num value={w.gustMs ?? w.windMs} unit="m/s" min={0} max={50} step={0.5} onChange={(gustMs) => set({ gustMs })} /></Field>
      <Field label="Wind from"><Num value={w.windFrom} unit="°" min={0} max={359} step={15} onChange={(windFrom) => set({ windFrom: ((windFrom % 360) + 360) % 360 })} /></Field>
      <p className="hint">{beaufort(w.windMs).name} (force {beaufort(w.windMs).force}), {(w.windMs * 3.6).toFixed(0)} km/h. 0° is wind from upstage; the arrow in the view shows where it blows.</p>
      <Field label="Operating limit"><Num value={w.operateLimitMs ?? 0} unit="m/s" min={0} max={40} step={0.5} onChange={(v) => set({ operateLimitMs: v > 0 ? v : undefined })} /></Field>
      <Field label="Stop limit"><Num value={w.stopLimitMs ?? 0} unit="m/s" min={0} max={50} step={0.5} onChange={(v) => set({ stopLimitMs: v > 0 ? v : undefined })} /></Field>
      {checks.map((c, i) => <p key={i} className="hint" style={{ color: c.level === 'error' ? '#ef6b62' : c.level === 'warn' ? '#e0b12c' : undefined }}>{c.text}</p>)}
    </>}
  </div>
}
