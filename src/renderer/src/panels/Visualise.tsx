import { fixtureEmitters, isSurfBar } from '../library/fixtureEmitters'
import { hydratedFixture, useFixtureEmitterGeometry } from '../views/useFixtureEmitterGeometry'
import { useLux } from '../views/LightLevels'
import { LUX_STOPS } from '../engine/photometrics'
import { ObjectArtwork } from './ImagePicker'
import { useEffect, useState, useMemo } from 'react'
import { useStore } from '../lib/store'
import type { BoxObj, FixtureObj, ScreenMedia } from '../lib/types'
import { attachDmxInput, channelMap, channelValue, clearProg, setProg, useDmx, type Role } from '../lib/dmx'
import { listCameras } from '../views/media'
import { startBeatAudio, stopBeatAudio, useBeatAudio } from '../lib/beatAudio'
import { stopAutoViz, useAutoViz } from '../lib/autoViz'
import { useShowPlay } from '../lib/showPlayback'
import type { AutoVizOptions } from '../engine/autoViz'
import { Field, Num } from './ui'

export function VisualiseSide() {
  return (
    <>
      <AutoPreview />
      <AudienceSetup />
      <LightLevelSetup />
      <DmxInput />
      <Programmer />
      <DmxOutput />
      <ScreenSetup />
    </>
  )
}

const AUTO_CONTROLS = [
  ['beams', 'Beam movement'], ['colours', 'Colour changes'], ['strobes', 'Strobe accents (flashing lights)'],
  ['co2', 'CO₂ bursts'], ['atmosphere', 'Haze and fog']
] as const

function AutoPreview() {
  const running = useAutoViz((s) => s.running)
  const options = useAutoViz((s) => s.options)
  const live = useDmx((s) => s.live)
  const timeline = useShowPlay((s) => s.active || s.rendering)
  const available = useStore((s) => s.project.objects.some((o) => o.kind === 'fixture' || (o.kind === 'box' && o.sfx && ['co2', 'haze', 'fog', 'low-fog'].includes(o.sfx.kind))))
  const update = (change: Partial<AutoVizOptions>) => useAutoViz.setState((s) => ({ options: { ...s.options, ...change } }))
  return <div className="section">
    <h4>Auto lighting preview</h4>
    <p className="hint">Runs a sequence using fixtures and FX already in the rig. Preview only.</p>
    <Field label="Tempo"><Num value={options.bpm} min={40} max={180} unit="BPM" onChange={(bpm) => update({ bpm })} /></Field>
    <AutoTempoAudio />
    {AUTO_CONTROLS.map(([key, label]) => <label key={key} className="chk">
      <input type="checkbox" checked={options[key]} onChange={(e) => update({ [key]: e.target.checked })} /> {label}
    </label>)}
    <button className={'btn ' + (running ? 'danger' : 'primary')} disabled={!running && (!available || live || timeline)}
      onClick={() => running ? stopAutoViz() : useAutoViz.setState({ running: true })}>{running ? 'Stop auto preview' : 'Start auto preview'}</button>
    {(live || timeline) && <p className="hint">Stop live DMX or the show timeline to start auto preview.</p>}
    {!available && <p className="hint">Add lighting fixtures or atmospheric effects to the rig.</p>}
  </div>
}

function AutoTempoAudio() {
  const { source, status, lock, message } = useBeatAudio()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const active = status === 'listening' || status === 'starting'
  useEffect(() => {
    if (source !== 'input') return
    let current = true
    void navigator.mediaDevices.enumerateDevices()
      .then((available) => { if (current) setDevices(available.filter((d) => d.kind === 'audioinput')) })
      .catch(() => {})
    return () => { current = false }
  }, [source, status])
  return <>
    <Field label="Audio source"><select value={source} disabled={active} onChange={(e) => useBeatAudio.setState({ source: e.target.value as typeof source, status: 'off', message: undefined })}>
      <option value="system">Computer audio</option><option value="input">Audio input / loopback device</option>
    </select></Field>
    {source === 'input' && <Field label="Input device"><select disabled={active} value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
      <option value="">Default input</option>
      {devices.filter((device) => device.deviceId && device.deviceId !== 'default').map((device, index) =>
        <option key={device.deviceId} value={device.deviceId}>{device.label || 'Audio input ' + (index + 1)}</option>)}
    </select></Field>}
    <button className="btn small" onClick={() => active ? stopBeatAudio() : void startBeatAudio(source, deviceId)}>
      {active ? 'Disconnect audio' : 'Follow audio BPM'}
    </button>
    <p className="hint" role="status">{lock ? `${Math.round(lock.bpm)} BPM detected` : status === 'starting' ? 'Connecting audio…'
      : status === 'listening' ? 'Listening for a steady beat. Manual tempo is used until a beat is detected.'
        : status === 'error' ? `${message} Check capture permissions or choose a loopback input.` : 'Manual tempo is active.'}</p>
  </>
}

function DmxInput() {
  const d = useDmx()
  const p = useStore((s) => s.project)
  const [status, setStatus] = useState<{ artnet: boolean; sacn: boolean; packets: number; sources: string[]; interfaces: string[]; error: string } | null>(null)
  useEffect(() => {
    if (!d.live) return
    const t = setInterval(async () => setStatus(await window.api.dmxStatus()), 1000)
    return () => clearInterval(t)
  }, [d.live])
  const universes = [...new Set(p.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && !!o.address).map((f) => f.universe))]
  const start = async () => {
    attachDmxInput()
    await window.api.dmxStart({ artnet: d.listen.artnet, sacn: d.listen.sacn, sacnUniverses: universes.length ? universes : [1] })
    d.set({ live: true })
  }
  const stop = async () => {
    await window.api.dmxStop()
    d.set({ live: false })
  }
  return (
    <div className="section">
      <h4>Visualiser input</h4>
      <label className="chk"><input type="checkbox" checked={d.listen.artnet} disabled={d.live} onChange={(e) => d.set({ listen: { ...d.listen, artnet: e.target.checked } })} /> Art-Net (UDP 6454, universe 0 = 1)</label>
      <label className="chk"><input type="checkbox" checked={d.listen.sacn} disabled={d.live} onChange={(e) => d.set({ listen: { ...d.listen, sacn: e.target.checked } })} /> sACN / E1.31 (multicast)</label>
      <div className="btns">
        {!d.live ? <button className="btn primary" onClick={start}>Go live</button> : <button className="btn danger" onClick={stop}>Stop</button>}
      </div>
      {d.live && status && (
        <div className="kv">
          <span>Art-Net</span><span className={status.artnet ? 'ok' : ''}>{status.artnet ? 'listening' : 'off'}</span>
          <span>sACN</span><span className={status.sacn ? 'ok' : ''}>{status.sacn ? 'listening' : 'off'}</span>
          <span>Packets</span><span>{status.packets.toLocaleString()}</span>
          <span>Sources</span><span>{status.sources.join(', ') || '—'}</span>
          <span>This computer</span><span>{status.interfaces.join(', ')}</span>
          {status.error && <><span className="bad">Error</span><span className="bad">{status.error}</span></>}
        </div>
      )}
      <p className="hint" style={{ marginTop: 6 }}>Console on the same computer: send Art-Net to 127.0.0.1 or turn on sACN. Network console: send to this computer's IP shown above. Fixtures respond by patch (universe/address) and channel names from the GDTF.</p>
    </div>
  )
}

const FADERS: { role: Role; label: string }[] = [
  { role: 'dimmer', label: 'Dimmer' },
  { role: 'red', label: 'Red' },
  { role: 'green', label: 'Green' },
  { role: 'blue', label: 'Blue' },
  { role: 'white', label: 'White' },
  { role: 'amber', label: 'Amber' },
  { role: 'pan', label: 'Pan' },
  { role: 'tilt', label: 'Tilt' },
  { role: 'zoom', label: 'Zoom' },
  { role: 'shutter', label: 'Shutter' }
]

function Programmer() {
  const p = useStore((s) => s.project)
  const sel = useStore((s) => s.selection)
  useDmx((s) => s.frame)
  const live = useDmx((s) => s.live)
  const profiles = useFixtureEmitterGeometry(p.fixtureTypes)
  const [pixelIndex, setPixelIndex] = useState(0)
  const fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && sel.includes(o.id) && !!o.address)
  if (!fx.length)
    return (
      <div className="section">
        <h4>Faders</h4>
        <p className="hint">Select patched fixtures to control them here. {live ? '' : 'Click Go live first so the view follows DMX.'}</p>
      </div>
    )
  const first = fx[0]
  const fixtureMap = (fixture: FixtureObj) => channelMap(hydratedFixture(p.fixtureTypes[fixture.typeId], profiles), fixture.mode)
  const map0 = fixtureMap(first)
  const pixel = Math.min(pixelIndex, Math.max(0, map0.pixels.length - 1))
  const pixelRoles = map0.pixels[pixel]?.roles
  const setPixelRole = (role: Role, value: number) => {
    for (const fixture of fx) {
      const roles = fixtureMap(fixture).pixels[pixel]?.roles
      const offset = roles?.[role]
      if (offset == null || fixture.address + offset > 512) continue
      setProg(fixture.universe, fixture.address + offset, value)
      const fine = roles?.[(role + 'Fine') as Role]
      if (fine != null && fixture.address + fine <= 512) setProg(fixture.universe, fixture.address + fine, 0)
    }
  }
  const value = (role: Role) => (map0.roles[role] != null ? channelValue(first.universe, first.address + map0.roles[role]!) : null)
  const setRole = (role: Role, v: number) => {
    for (const f of fx) {
      const m = fixtureMap(f)
      const off = m.roles[role]
      if (off == null || f.address + off > 512) continue
      setProg(f.universe, f.address + off, role === 'shutter' && v === 255 && isSurfBar(p.fixtureTypes[f.typeId]) ? 0 : v)
      const fineRole = (role + 'Fine') as Role
      const fine = m.roles[fineRole]
      if (fine != null && f.address + fine <= 512) setProg(f.universe, f.address + fine, 0)
    }
  }
  return (
    <div className="section">
      <h4>Faders – {fx.length} fixture{fx.length > 1 ? 's' : ''}</h4>
      {!live && <p className="hint warn">Not live. Click Go live so the view follows the faders.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
        {FADERS.filter((f) => map0.roles[f.role] != null).map((f) => (
          <div key={f.role} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <input type="range" min={0} max={255} value={value(f.role) ?? 0} onChange={(e) => setRole(f.role, Number(e.target.value))} style={{ writingMode: 'vertical-lr', direction: 'rtl', height: 110, width: 22 }} />
            <span style={{ fontSize: 10 }}>{f.label}</span>
            <span style={{ fontSize: 10, color: 'var(--text-faint)' }}>{Math.round(((value(f.role) ?? 0) / 255) * 100)}%</span>
          </div>
        ))}
      </div>
      <div className="btns">
        <button className="btn small" onClick={() => setRole('dimmer', 255)}>Full</button>
        <button className="btn small" onClick={() => { setRole('pan', 128); setRole('tilt', 128) }}>Home P/T</button>
        <button className="btn small" onClick={() => { setRole('shutter', 255) }}>Open</button>
        <button className="btn small danger" onClick={clearProg}>Clear</button>
      </div>
      {map0.pixels.length === 0 && fixtureEmitters(hydratedFixture(p.fixtureTypes[first.typeId], profiles), first.mode).length > 1 &&
        <p className="hint">This mode has shared controls. Choose a pixel mode in the fixture Inspector for individual faders.</p>}
      {map0.pixels.length > 0 && <details open>
        <summary>Individual pixels</summary>
        <Field label="Pixel"><select value={pixel} onChange={(event) => setPixelIndex(Number(event.target.value))}>
          {map0.pixels.map(({ name }, i) => <option key={i} value={i}>{i + 1} · {name}</option>)}
        </select></Field>
        {FADERS.filter(({ role }) => pixelRoles?.[role] != null && pixelRoles[role]! + first.address <= 512).map(({ role, label }) => (
          <Field key={role} label={label}>
            <input aria-label={'Pixel ' + (pixel + 1) + ' ' + label} type="range" min={0} max={255}
              value={channelValue(first.universe, first.address + pixelRoles![role]!)}
              onChange={(event) => setPixelRole(role, Number(event.target.value))} />
          </Field>
        ))}
      </details>}
      <details>
        <summary style={{ fontSize: 11, color: 'var(--text-dim)', cursor: 'default' }}>Channel list ({map0.footprint} ch)</summary>
        <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', marginTop: 4 }}>
          {map0.names.map((n, i) => <div key={i}>{first.universe}.{first.address + i}  {n}  = {channelValue(first.universe, first.address + i)}</div>)}
        </div>
      </details>
    </div>
  )
}

function DmxOutput() {
  const d = useDmx()
  return (
    <div className="section">
      <h4>Art-Net output</h4>
      <label className="chk"><input type="checkbox" checked={d.output.enabled} onChange={(e) => d.set({ output: { ...d.output, enabled: e.target.checked } })} /> Send faders as Art-Net (to real fixtures or another visualiser)</label>
      <Field label="Target IP"><input type="text" value={d.output.target} onChange={(e) => d.set({ output: { ...d.output, target: e.target.value } })} /></Field>
      <Field label="Universes"><input type="text" value={d.output.universes.join(',')} onChange={(e) => d.set({ output: { ...d.output, universes: e.target.value.split(',').map((x) => Number(x.trim())).filter(Boolean) } })} /></Field>
    </div>
  )
}

function ScreenSetup() {
  const sel = useStore((s) => s.selection)
  const objects = useStore((s) => s.project.objects)
  const screens = useMemo(() => objects.filter((o): o is BoxObj => o.kind === 'box' && (o.role === 'screen' || o.role === 'set' || !!o.projection)), [objects])
  const update = useStore((s) => s.updateObj)
  const scr = screens.find((s) => sel.includes(s.id))
  const [cams, setCams] = useState<{ id: string; label: string }[]>([])
  const [wins, setWins] = useState<{ id: string; name: string; thumb: string }[]>([])
  if (!scr)
    return (
      <div className="section">
        <h4>Visual surfaces</h4>
        <p className="hint">{screens.length ? 'Select a screen or scenic surface to set its content.' : 'Add an LED screen or scenic surface in Venue & Stage.'}</p>
      </div>
    )
  const m: ScreenMedia = scr.media ?? { kind: 'none', brightness: 1 }
  const setM = (patch: Partial<ScreenMedia>) => update(scr.id, { media: { ...m, ...patch } })
  return (
    <div className="section">
      <h4>Surface content – {scr.name}</h4>
      <Field label="Source">
        <select value={m.kind} onChange={async (e) => {
          const kind = e.target.value as ScreenMedia['kind']
          if (kind === 'camera') setCams(await listCameras())
          if (kind === 'window') setWins(await window.api.mediaSources())
          setM({ kind })
        }}>
          <option value="none">None</option>
          <option value="image">Image file</option>
          <option value="video">Video file</option>
          <option value="camera">Camera / NDI / Syphon (virtual camera)</option>
          <option value="window">Window or screen capture</option>
        </select>
      </Field>
      <ObjectArtwork object={scr} kind="media" />
      {m.kind === 'video' && (
        <div className="btns">
          <button className="btn" onClick={async () => {
            const f = await window.api.openFiles([{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'm4v'] }])
            if (f[0]) setM({ path: f[0].path, label: f[0].name })
          }}>Choose file…</button>
          <span className="hint" style={{ margin: 0 }}>{m.label}</span>
        </div>
      )}
      {m.kind === 'camera' && (
        <>
          <Field label="Device">
            <select value={m.deviceId ?? ''} onChange={(e) => setM({ deviceId: e.target.value, label: cams.find((c) => c.id === e.target.value)?.label })}>
              <option value="">Choose…</option>
              {cams.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <div className="btns"><button className="btn small" onClick={async () => setCams(await listCameras())}>Refresh devices</button></div>
          <p className="hint">NDI: run NDI Tools › NDI Webcam and pick a source. Syphon (Mac): use Syphon Virtual Webcam or OBS Virtual Camera. Capture cards also show up here.</p>
        </>
      )}
      {m.kind === 'window' && (
        <>
          <div className="btns"><button className="btn small" onClick={async () => setWins(await window.api.mediaSources())}>Refresh windows</button></div>
          <div className="list" style={{ maxHeight: 200 }}>
            {wins.map((w) => (
              <div key={w.id} className={`li${m.sourceId === w.id ? ' on' : ''}`} onClick={() => setM({ sourceId: w.id, label: w.name })}>
                <img src={w.thumb} width={64} height={36} style={{ objectFit: 'cover' }} />
                <div className="t"><div className="a">{w.name}</div></div>
              </div>
            ))}
          </div>
        </>
      )}
      {m.kind !== 'none' && <Field label="Brightness"><Num value={m.brightness} step={0.1} min={0} max={3} onChange={(brightness) => setM({ brightness })} /></Field>}
    </div>
  )
}

/** Fill the seats: a seated person in a share of the chairs, guests round cocktail tables. */
function AudienceSetup() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const a: import('../views/Audience').AudienceSettings = project.audience ?? { on: false, fill: 0.85, standing: true }
  const chairs = project.objects.filter((o) => o.kind === 'box' && (o.venueModel?.kind === 'banquet-chair' || (!!o.furnitureParts && /chair|seat/i.test(o.name)))).length
  const u = (patch: Partial<typeof a>) => commit((p) => { p.audience = { ...a, ...patch } })
  return (
    <div className="section">
      <h4>Audience</h4>
      <label className="chk"><input type="checkbox" checked={a.on} onChange={(e) => u({ on: e.target.checked })} /> Fill the room with people</label>
      <button className="btn small" onClick={() => u({ on: true, roomCount: a.roomCount || 60 })}>Generate standing crowd</button>
      <Field label="Standing guests on floor"><Num value={a.roomCount ?? 0} min={0} max={1000} step={10}
        onChange={(value) => u({ roomCount: Math.min(1000, Math.max(0, Math.round(value))) })} /></Field>
      <p className="hint">Uses the imported room outline when available. Otherwise guests fill the downstage area.</p>
      {!project.underlays.some((u) => u.venueDrawing?.room?.outline.length) && <>
        <Field label="Standing area width"><Num value={a.roomWidth ?? 12} min={1} unit="m" onChange={(roomWidth) => u({ roomWidth })} /></Field>
        <Field label="Standing area depth"><Num value={a.roomDepth ?? 10} min={1} unit="m" onChange={(roomDepth) => u({ roomDepth })} /></Field>
      </>}
      <label className="chk"><input type="checkbox" checked={!!a.animate} onChange={(e) => u({ animate: e.target.checked })} /> Animate the audience in preview</label>
      <Field label="Seats filled" unit="%"><Num value={Math.round(a.fill * 100)} min={0} max={100} onChange={(v) => u({ fill: Math.max(0, Math.min(1, v / 100)) })} /></Field>
      <label className="chk"><input type="checkbox" checked={a.standing} onChange={(e) => u({ standing: e.target.checked })} /> Guests standing round cocktail tables</label>
      <div className="btns"><button className="btn small" disabled={!a.on} onClick={() => u({ seed: Math.floor(Math.random() * 1e6) })}>Shuffle who sits where</button></div>
      <p className="hint">{chairs ? `${chairs.toLocaleString()} chairs in the scene; about ${Math.round(chairs * a.fill).toLocaleString()} people seated.` : 'Add chairs (or build seating from a venue drawing) to seat an audience.'} People are for renders and videos only: they add no weight and are not saved as objects.</p>
    </div>
  )
}

/** Light levels: a false-colour lux map from the rig's photometrics. */
function LightLevelSetup() {
  const lux = useLux()
  const ftypes = useStore((s) => s.project.fixtureTypes)
  const objects = useStore((s) => s.project.objects)
  const used = [...new Set(objects.filter((o) => o.kind === 'fixture').map((o) => (o as FixtureObj).typeId))]
  const withIes = used.filter((id) => ftypes[id]?.ies).length
  return (
    <div className="section">
      <h4>Light levels</h4>
      <label className="chk"><input type="checkbox" checked={lux.on} onChange={(e) => useLux.setState({ on: e.target.checked })} /> Show the lux map</label>
      <Field label="Measure"><select value={lux.plane} onChange={(e) => useLux.setState({ plane: e.target.value as 'stage' | 'faces' })}>
        <option value="stage">On the stage floor</option><option value="faces">On faces (vertical, towards the audience)</option></select></Field>
      <Field label="Grid" unit="m"><Num value={lux.step} min={0.1} max={2} step={0.05} onChange={(v) => useLux.setState({ step: Math.max(0.1, v) })} /></Field>
      {lux.on && <div className="kv"><span>Peak</span><span>{lux.peak.toLocaleString()} lx</span><span>Average</span><span>{lux.mean.toLocaleString()} lx</span><span>Lowest</span><span>{lux.min.toLocaleString()} lx</span><span>Area</span><span>{lux.area}</span></div>}
      <div className="lux-legend">{LUX_STOPS.map(([v, c]) => <span key={v} style={{ background: c }} title={v + ' lx'}>{v >= 1000 ? v / 1000 + 'k' : v}</span>)}</div>
      <p className="hint">Direct light only (no shadows or bounce), from {withIes ? `IES files for ${withIes} of ${used.length} fixture types and ` : ''}beam angles and estimated output{withIes ? ' for the rest' : ''}. Load a fixture's IES file in the Inspector for real photometrics. Follows the timeline while it plays. Typical targets: 500–1000 lx for broadcast, 200–500 lx for faces in a theatre.</p>
    </div>
  )
}
