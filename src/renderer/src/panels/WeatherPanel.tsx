// Outdoor event: weather for the 3D view and wind limits from the wind management plan.
import { WEATHER_DEFAULT, WEATHER_PRESETS, beaufort, sunAt, weatherChecks, type Weather } from '../engine/weather'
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
      <SiteAndSun w={w} set={set} />
      <Surroundings w={w} set={set} />
    </>}
  </div>
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const compass = (deg: number) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]

function SiteAndSun({ w, set }: { w: Weather; set: (c: Partial<Weather>) => void }) {
  const real = w.lat != null && w.lon != null
  const sun = sunAt(w.hour, w)
  return <>
    <h4>Site and sun</h4>
    <label className="chk"><input type="checkbox" checked={real} onChange={(e) => set(e.target.checked ? { lat: 51.5, lon: -0.12, date: new Date().toISOString().slice(0, 10), utcOffset: 0, audienceBearing: 180 } : { lat: undefined, lon: undefined })} /> Real sun for the site and date</label>
    {real && <>
      <Field label="Latitude"><Num value={w.lat!} unit="°" min={-90} max={90} step={0.01} decimals={4} onChange={(lat) => set({ lat })} /></Field>
      <Field label="Longitude"><Num value={w.lon!} unit="°" min={-180} max={180} step={0.01} decimals={4} onChange={(lon) => set({ lon })} /></Field>
      <Field label="Date"><input type="date" value={w.date ?? ''} onChange={(e) => set({ date: e.target.value })} /></Field>
      <Field label="UTC offset"><Num value={w.utcOffset ?? 0} unit="h" min={-12} max={14} step={0.5} onChange={(utcOffset) => set({ utcOffset })} /></Field>
      <Field label="Audience faces"><Num value={w.audienceBearing ?? 180} unit="°" min={0} max={359} step={5} onChange={(v) => set({ audienceBearing: ((v % 360) + 360) % 360 })} /></Field>
      <p className="hint">Sun {sun.elevationDeg > 0 ? `${sun.elevationDeg.toFixed(0)}° up, bearing ${sun.azimuthDeg?.toFixed(0)}° (${compass(sun.azimuthDeg ?? 0)})` : 'below the horizon'}. The audience looks from the stage towards {compass(w.audienceBearing ?? 180)}{sun.elevationDeg > 0 && sun.elevationDeg < 25 && Math.abs((((sun.azimuthDeg ?? 0) - ((w.audienceBearing ?? 180) + 180)) % 360 + 540) % 360 - 180) < 60 ? ': low sun behind the stage will shine into the audience\'s eyes and wash out screens' : ''}. Time of day is local clock time.</p>
    </>}
  </>
}

function Surroundings({ w, set }: { w: Weather; set: (c: Partial<Weather>) => void }) {
  const setStatus = useStore((s) => s.setStatus)
  const t = w.terrain ?? { on: false, flatRadius: 60, relief: 25, size: 1200, ground: 'grass' as const, seed: 1 }
  const tset = (c: Partial<typeof t>) => set({ terrain: { ...t, ...c } })
  const load = async () => {
    const [f] = await window.api.openFiles([{ name: 'Panorama (equirectangular)', extensions: ['jpg', 'jpeg', 'png', 'webp', 'hdr', 'exr'] }])
    if (!f) return
    if (f.data.length > 60 * 1024 * 1024) { setStatus('That panorama is over 60 MB. Use a 4K or 8K JPG or HDR.'); return }
    const ext = f.name.split('.').pop()!.toLowerCase()
    const mime = ext === 'hdr' ? 'image/vnd.radiance' : ext === 'exr' ? 'image/x-exr' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    const b64 = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(new Blob([f.data as BlobPart])) })
    set({ sky: 'image', skyImage: `data:${mime};base64,${b64}`, skyName: f.name })
  }
  return <>
    <h4>Surroundings</h4>
    <Field label="Sky"><select value={w.sky === 'image' && w.skyImage ? 'image' : 'procedural'} onChange={(e) => e.target.value === 'image' ? (w.skyImage ? set({ sky: 'image' }) : void load()) : set({ sky: 'procedural' })}>
      <option value="procedural">From the sun and weather</option><option value="image">Panorama / HDRI image</option></select></Field>
    {w.sky === 'image' && w.skyImage && <>
      <p className="hint">{w.skyName}</p>
      <Field label="Turn"><Num value={w.skyRotation ?? 0} unit="°" min={0} max={359} step={5} onChange={(skyRotation) => set({ skyRotation })} /></Field>
      <div className="btns"><button className="btn small" onClick={() => void load()}>Replace image…</button><button className="btn small" onClick={() => set({ sky: 'procedural', skyImage: undefined, skyName: undefined })}>Remove</button></div>
    </>}
    <label className="chk"><input type="checkbox" checked={t.on} onChange={(e) => tset({ on: e.target.checked })} /> Terrain to the horizon</label>
    {t.on && <>
      <Field label="Ground"><select value={t.ground} onChange={(e) => tset({ ground: e.target.value as typeof t.ground })}><option value="grass">Grass field</option><option value="sand">Sand / beach</option><option value="tarmac">Tarmac / car park</option><option value="snow">Snow</option></select></Field>
      <Field label="Flat site radius"><Num value={t.flatRadius} unit="m" min={10} max={500} step={10} onChange={(flatRadius) => tset({ flatRadius })} /></Field>
      <Field label="Hills"><Num value={t.relief} unit="m" min={0} max={200} step={5} onChange={(relief) => tset({ relief })} /></Field>
      <div className="btns"><button className="btn small" onClick={() => tset({ seed: Math.floor(Math.random() * 1000) })}>New landscape</button></div>
    </>}
    <p className="hint">A panorama replaces the sky and lights reflections; HDR or EXR files also give true sky brightness. Terrain is a backdrop only: survey the real site for levels and ground bearing.</p>
  </>
}
