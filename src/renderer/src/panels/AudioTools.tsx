import { useMemo, useState } from 'react'
import * as THREE from 'three'
import { useStore } from '../lib/store'
import type { AudioSettings, SpeakerArrayObj } from '../lib/types'
import { autoSplay, defaultAudio, delayFor, speedOfSound, splColor, splGrid } from '../engine/acoustics'
import { Field, MM, Num } from './ui'

export function useAudio(): AudioSettings {
  return useStore((s) => s.project.settings.audio) ?? defaultAudio()
}

export function AudioTools() {
  const au = useAudio()
  const commit = useStore((s) => s.commit)
  const objects = useStore((s) => s.project.objects)
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const sel = useStore((s) => s.selection)
  const arrays = objects.filter((o): o is SpeakerArrayObj => o.kind === 'speaker')
  const selected = arrays.find((a) => sel.includes(a.id))
  const [zone, setZone] = useState({ near: 4, far: 40 })
  const setAu = (patch: Partial<AudioSettings>) => commit((x) => { x.settings.audio = { ...(x.settings.audio ?? defaultAudio()), ...patch } })
  const runSplay = () => {
    if (!selected) return
    const r = autoSplay(selected, user, zone.near, zone.far, au.listenZ)
    useStore.getState().updateObj(selected.id, { siteAngle: r.siteAngle, splays: r.splays })
    useStore.getState().setStatus(`Auto-splay: site ${r.siteAngle}°, splays ${r.splays.join(' / ')}°`)
  }
  return (
    <>
      <div className="section">
        <h4>Audience & conditions</h4>
        <Field label="Listening height"><MM value={au.listenZ} onChange={(listenZ) => setAu({ listenZ })} /></Field>
        <Field label="Temperature"><Num value={au.temperatureC} unit="°C" onChange={(temperatureC) => setAu({ temperatureC })} /></Field>
        <div className="kv" style={{ marginBottom: 5 }}><span>Speed of sound</span><span>{speedOfSound(au.temperatureC).toFixed(1)} m/s</span></div>
        <Field label="Haas offset"><Num value={au.haasMs} unit="ms" step={0.5} onChange={(haasMs) => setAu({ haasMs })} /></Field>
        <Field label="Audience X"><div className="row"><MM value={au.audience.x0} onChange={(x0) => setAu({ audience: { ...au.audience, x0 } })} /><MM value={au.audience.x1} onChange={(x1) => setAu({ audience: { ...au.audience, x1 } })} /></div></Field>
        <Field label="Audience Y"><div className="row"><MM value={au.audience.y0} onChange={(y0) => setAu({ audience: { ...au.audience, y0 } })} /><MM value={au.audience.y1} onChange={(y1) => setAu({ audience: { ...au.audience, y1 } })} /></div></Field>
        <label className="chk"><input type="checkbox" checked={au.showSpl} onChange={(e) => setAu({ showSpl: e.target.checked })} /> Show SPL map (approximate)</label>
        {au.showSpl && (
          <Field label="Band">
            <select value={au.splFreq} onChange={(e) => setAu({ splFreq: e.target.value as AudioSettings['splFreq'] })}>
              <option value="broadband">Broadband (incl. subs)</option>
              <option value="1k">1 kHz</option>
              <option value="4k">4 kHz</option>
            </select>
          </Field>
        )}
      </div>
      <div className="section">
        <h4>Auto-splay {selected ? `– ${selected.name}` : ''}</h4>
        {!selected ? <p className="hint">Select a line array to calculate its angles.</p> : (
          <>
            <Field label="Nearest seat"><MM value={zone.near} onChange={(near) => setZone({ ...zone, near })} /></Field>
            <Field label="Furthest seat"><MM value={zone.far} onChange={(far) => setZone({ ...zone, far })} /></Field>
            <div className="btns"><button className="btn primary" onClick={runSplay}>Calculate angles</button></div>
          </>
        )}
      </div>
      <div className="section">
        <h4>Roles & delays</h4>
        {arrays.length === 0 && <p className="hint">No speakers yet.</p>}
        {arrays.map((a) => {
          const d = a.delayRefId ? delayFor(p, a, user) : null
          return (
            <div key={a.id} className="card" style={{ marginBottom: 6 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{a.name}</div>
              <Field label="Role">
                <select value={a.role ?? 'main'} onChange={(e) => useStore.getState().updateObj(a.id, { role: e.target.value as SpeakerArrayObj['role'] })}>
                  <option value="main">Main</option><option value="sub">Sub</option><option value="front-fill">Front fill</option><option value="out-fill">Out fill</option><option value="delay">Delay</option>
                </select>
              </Field>
              <Field label="Align to">
                <select value={a.delayRefId ?? ''} onChange={(e) => useStore.getState().updateObj(a.id, { delayRefId: e.target.value || undefined })}>
                  <option value="">— none (reference) —</option>
                  {arrays.filter((x) => x.id !== a.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Field label="Gain"><Num value={a.gainDb ?? 0} unit="dB" step={0.5} onChange={(gainDb) => useStore.getState().updateObj(a.id, { gainDb })} /></Field>
              {d && (
                <div className="kv">
                  <span>Calculated delay</span><span style={{ fontWeight: 600 }}>{d.ms.toFixed(2)} ms</span>
                  <span>Path ref / self</span><span>{d.dRef.toFixed(3)} / {d.dSelf.toFixed(3)} m</span>
                  <span>Measured at</span><span>X {Math.round(d.point.x * 1000)} Y {Math.round(d.point.y * 1000)}</span>
                  {d.negative && <><span className="warn">Note</span><span className="warn">Reference arrives later here</span></>}
                </div>
              )}
              {a.delayRefId && <Field label="Override"><Num value={a.delayMs ?? 0} unit="ms" step={0.1} onChange={(v) => useStore.getState().updateObj(a.id, { delayMs: v || undefined })} /></Field>}
            </div>
          )
        })}
      </div>
    </>
  )
}

/** 3D overlay of the SPL grid on the listening plane (rendered inside the stage group). */
export function SplOverlay() {
  const au = useAudio()
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const data = useMemo(() => (au.showSpl ? splGrid(p, user, 0.5) : null), [au, p, user])
  const tex = useMemo(() => {
    if (!data || !isFinite(data.max)) return null
    const c = document.createElement('canvas')
    c.width = data.nx
    c.height = data.ny
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(data.nx, data.ny)
    for (let j = 0; j < data.ny; j++)
      for (let i = 0; i < data.nx; i++) {
        const L = data.data[j * data.nx + i]
        const [r, g, b] = splColor(L, data.max)
        const k = ((data.ny - 1 - j) * data.nx + i) * 4
        img.data.set([r, g, b, 200], k)
      }
    ctx.putImageData(img, 0, 0)
    const t = new THREE.CanvasTexture(c)
    t.magFilter = THREE.LinearFilter
    return t
  }, [data])
  if (!data || !tex) return null
  const w = (data.nx - 1) * data.res, h = (data.ny - 1) * data.res
  return (
    <mesh position={[data.x0 + w / 2, data.y0 + h / 2, data.z]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} transparent opacity={0.7} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  )
}

export function SplLegend() {
  const au = useAudio()
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const data = useMemo(() => (au.showSpl ? splGrid(p, user, 2) : null), [au, p, user])
  if (!data || !isFinite(data.max)) return null
  const steps = [0, 6, 12, 18, 24]
  return (
    <div style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(20,23,28,.9)', border: '1px solid var(--line)', padding: '6px 8px', fontSize: 10.5, borderRadius: 3 }}>
      <div style={{ marginBottom: 3, color: 'var(--text-dim)' }}>SPL (approx.) @ {au.listenZ.toFixed(1)} m</div>
      {steps.map((s) => {
        const [r, g, b] = splColor(data.max - s, data.max)
        return <div key={s} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><i style={{ width: 14, height: 8, background: `rgb(${r},${g},${b})` }} />{(data.max - s).toFixed(0)} dB</div>
      })}
    </div>
  )
}
