// Broadcast and IMAG camera planning.
import { useMemo, useState } from 'react'
import { cameraChecks, fov, SENSORS, type SensorId, type ShowCamera } from '../engine/cameras'
import { uid, useStore } from '../lib/store'
import { Field, Num } from './ui'
import { lookFrom } from './Sightlines'

export function CamerasPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const cams = project.cameras ?? []
  const [sel, setSel] = useState<string | undefined>(cams[0]?.id)
  const [refresh, setRefresh] = useState(3840)
  const cam = cams.find((c) => c.id === sel) ?? cams[0]
  const chk = useMemo(() => (cam ? cameraChecks(project, cam, { ledRefreshHz: refresh }) : null), [project, cam, refresh])
  const edit = (patch: Partial<ShowCamera>) => cam && commit((p) => { p.cameras = (p.cameras ?? []).map((c) => (c.id === cam.id ? { ...c, ...patch } : c)) })
  const add = (kind: 'foh' | 'pit' | 'jib') => {
    const preset = {
      foh: { name: 'FOH long lens', pos: { x: 0, y: -30, z: 3 }, focalMm: 50, sensor: 'b4' as SensorId, zoomMm: [8.5, 300] as [number, number] },
      pit: { name: 'Pit handheld', pos: { x: 3, y: -1.5, z: 1.5 }, focalMm: 12, sensor: 'b4' as SensorId, zoomMm: [4.5, 90] as [number, number] },
      jib: { name: 'Jib', pos: { x: -8, y: -8, z: 5 }, focalMm: 20, sensor: 's35' as SensorId, zoomMm: [18, 80] as [number, number] }
    }[kind]
    const c: ShowCamera = { id: uid(), ...preset, target: { x: 0, y: 3, z: 1.5 }, fps: 50, shutterDeg: 180 }
    commit((p) => { p.cameras = [...(p.cameras ?? []), c] })
    setSel(c.id)
  }
  const v = (k: 'pos' | 'target', axis: 'x' | 'y' | 'z') => cam && <Num value={cam[k][axis]} unit="m" step={0.25} onChange={(n) => edit({ [k]: { ...cam[k], [axis]: n } })} />
  return (
    <section className="section">
      <h4>Cameras</h4>
      <p className="hint">Place broadcast and IMAG cameras with real sensors and lenses. Each shows its field of view in 3D; look through it to frame the shot, and check what it sees for moiré, LED banding and mains flicker at the frame rate and shutter.</p>
      <div className="btns">
        <button className="btn small" onClick={() => add('foh')}>Add FOH long lens</button>
        <button className="btn small" onClick={() => add('pit')}>Add pit handheld</button>
        <button className="btn small" onClick={() => add('jib')}>Add jib</button>
        {cams.map((c) => <button key={c.id} className={'btn small' + (c.id === cam?.id ? ' primary' : '')} onClick={() => setSel(c.id)}>{c.name}</button>)}
      </div>
      {cam && chk && <>
        <div className="btns">
          <input value={cam.name} onChange={(e) => edit({ name: e.target.value })} />
          <button className="btn primary" onClick={() => { lookFrom(cam.pos, cam.target); setTimeout(() => set({ camReq: { camera: { pos: [cam.pos.x, cam.pos.z, -cam.pos.y], target: [cam.target.x, cam.target.z, -cam.target.y], fov: fov(cam.sensor, cam.focalMm).v }, t: Date.now() } }), 120) }}>Look through this camera</button>
          <button className="btn" onClick={() => { commit((p) => { p.cameras = (p.cameras ?? []).filter((c) => c.id !== cam.id) }); setSel(undefined) }}>Delete</button>
        </div>
        <Field label="Camera x / y / z"><div className="btns">{v('pos', 'x')}{v('pos', 'y')}{v('pos', 'z')}</div></Field>
        <Field label="Aimed at x / y / z"><div className="btns">{v('target', 'x')}{v('target', 'y')}{v('target', 'z')}</div></Field>
        <Field label="Sensor"><select value={cam.sensor} onChange={(e) => edit({ sensor: e.target.value as SensorId })}>{Object.entries(SENSORS).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></Field>
        <Field label="Focal length"><Num value={cam.focalMm} unit="mm" step={1} min={2} onChange={(focalMm) => edit({ focalMm })} /></Field>
        {cam.zoomMm && <Field label="Zoom range"><div className="btns"><Num value={cam.zoomMm[0]} unit="mm" step={0.5} min={2} onChange={(a) => edit({ zoomMm: [a, cam.zoomMm![1]] })} /><Num value={cam.zoomMm[1]} unit="mm" step={1} min={2} onChange={(b) => edit({ zoomMm: [cam.zoomMm![0], b] })} /></div></Field>}
        <Field label="Frame rate"><select value={cam.fps} onChange={(e) => edit({ fps: Number(e.target.value) })}>{[23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 100, 120, 150].map((f) => <option key={f} value={f}>{f} fps</option>)}</select></Field>
        <Field label="Shutter"><Num value={cam.shutterDeg} unit="°" step={11.25} min={1} max={360} onChange={(shutterDeg) => edit({ shutterDeg })} /></Field>
        <Field label="LED refresh"><Num value={refresh} unit="Hz" step={480} min={480} onChange={setRefresh} /></Field>
        <div className="kv">
          <span>Field of view</span><span>{chk.hfovDeg.toFixed(1)}° × {chk.vfovDeg.toFixed(1)}°</span>
          <span>Distance to target</span><span>{chk.distanceM.toFixed(1)} m</span>
          <span>Picture width there</span><span>{chk.frameWidthM.toFixed(1)} m</span>
          <span>A 1.75 m performer</span><span>{chk.personPct.toFixed(0)} % of picture height{chk.personPctTight ? ` · ${chk.personPctTight.toFixed(0)} % at ${cam.zoomMm![1]} mm` : ''}</span>
          <span>Exposure</span><span>1/{(1 / chk.shutterS).toFixed(0)} s</span>
          <span>In frame</span><span>{chk.inFrame.filter((x) => x.kind !== 'fixture').map((x) => `${x.name} (${x.coverPct?.toFixed(0)} %)`).join(', ') || 'no screens'} · {chk.inFrame.filter((x) => x.kind === 'fixture').length} fixtures</span>
        </div>
        {chk.issues.length ? <ul className="hint">{chk.issues.map((i, n) => <li key={n} style={{ color: i.level === 'warn' ? 'var(--warn)' : undefined }}>{i.text}</li>)}</ul> : <p className="hint">No camera issues found for this shot.</p>}
      </>}
    </section>
  )
}
