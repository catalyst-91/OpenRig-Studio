import { acousticBands, frequencyLabel, frequencyOf, SPL_BANDS } from '../engine/splBands'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { useStore } from '../lib/store'
import { SPEAKER_ROLES, type AudioSettings, type SpeakerArrayObj } from '../lib/types'
import { autoSplay, defaultAudio, delayFor, speedOfSound, splColor, splGrid } from '../engine/acoustics'
import { findSpeaker } from '../library/builtin'
import { Field, MM, Num } from './ui'


const splCache = new WeakMap<import('../lib/types').Project, {
  user: import('../lib/types').SpeakerType[]; grid: ReturnType<typeof splGrid>
}>()

function currentSpl(project: import('../lib/types').Project, user: import('../lib/types').SpeakerType[]) {
  const previous = splCache.get(project)
  if (previous?.user === user) return previous.grid
  const grid = splGrid(project, user, 0.5)
  splCache.set(project, { user, grid })
  return grid
}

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
            <select aria-label="SPL frequency band" value={Number.isFinite(frequencyOf(au.splFreq)) ? String(frequencyOf(au.splFreq)) : au.splFreq} onChange={(e) => setAu({ splFreq: e.target.value as AudioSettings['splFreq'] })}>
              <option value="broadband">Broadband (incl. subs)</option>
              <option value="sub">Subwoofers (LF approximation)</option>
              {SPL_BANDS.map((hz) => <option key={hz} value={hz}>{frequencyLabel(hz)} octave</option>)}
            </select>
          </Field>
        )}
        {au.showSpl && <Field label="Map source"><select value={au.splSourceId ?? ''} onChange={(e) => setAu({ splSourceId: e.target.value || undefined })}>
          <option value="">All speakers</option>
          {arrays.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></Field>}
      </div>
      {au.showSpl && <div className="section">
        <Field label="Colour scale"><select value={au.splReferenceDb === undefined ? 'peak' : 'fixed'} onChange={(e) =>
          setAu({ splReferenceDb: e.target.value === 'fixed' ? 105 : undefined })}>
          <option value="peak">Relative to map peak</option><option value="fixed">Fixed dB across bands</option>
        </select></Field>
        {au.splReferenceDb !== undefined && <Field label="Top of scale"><Num value={au.splReferenceDb} unit="dB" min={0} max={180} onChange={(splReferenceDb) => setAu({ splReferenceDb })} /></Field>}
        <p className="hint">The map estimates direct sound on a flat audience plane. Cabinet presets without data for the selected band use a response estimate.</p>
      </div>}
      {selected && <SpeakerBandData key={selected.id} speaker={selected} />}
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
                  {Object.entries(SPEAKER_ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              {a.role === 'sub' && <Field label="Sub directivity"><select value={a.subPattern ?? 'omni'} onChange={(e) => useStore.getState().updateObj(a.id, { subPattern: e.target.value as SpeakerArrayObj['subPattern'] })}>
                <option value="omni">Omnidirectional</option><option value="cardioid">Cardioid (approx.)</option>
              </select></Field>}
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
  const data = useMemo(() => (au.showSpl ? currentSpl(p, user) : null), [au, p, user])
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
        const [r, g, b] = splColor(L, data.reference)
        const k = ((data.ny - 1 - j) * data.nx + i) * 4
        img.data.set([r, g, b, 200], k)
      }
    ctx.putImageData(img, 0, 0)
    const t = new THREE.CanvasTexture(c)
    t.magFilter = THREE.LinearFilter
    return t
  }, [data])
  useEffect(() => () => tex?.dispose(), [tex])
  if (!data || !tex) return null
  const w = data.x1 - data.x0, h = data.y1 - data.y0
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
  const data = useMemo(() => (au.showSpl ? currentSpl(p, user) : null), [au, p, user])
  if (!data) return null
  if (!Number.isFinite(data.max)) return <div className="spl-empty">No speaker data for {data.band}. Choose another band or source.</div>
  const steps = [0, 6, 12, 18, 24]
  return (
    <div style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(20,23,28,.9)', border: '1px solid var(--line)', padding: '6px 8px', fontSize: 10.5, borderRadius: 3 }}>
      <div style={{ marginBottom: 3, color: 'var(--text-dim)' }}>{data.band} · direct SPL @ {au.listenZ.toFixed(1)} m</div>
      <div style={{ marginBottom: 4 }}>{data.min.toFixed(0)}–{data.max.toFixed(0)} dB · {data.estimated ? 'Uses estimates' : 'Uses band data'}</div>
      {steps.map((s) => {
        const [r, g, b] = splColor(data.reference - s, data.reference)
        return <div key={s} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><i style={{ width: 14, height: 8, background: `rgb(${r},${g},${b})` }} />{(data.reference - s).toFixed(0)} dB</div>
      })}
    </div>
  )
}

function SpeakerBandData({ speaker }: { speaker: SpeakerArrayObj }) {
  const user = useStore((s) => s.library.userSpeakers)
  const update = useStore((s) => s.updateObj)
  const model = findSpeaker(speaker.typeId, user)
  const bands = speaker.acousticBands ?? model.acousticBands ?? []
  const [draft, setDraft] = useState(() => bands.map((b) => [b.hz, b.spl, b.horizontal ?? '', b.vertical ?? ''].join(',')).join('\n'))
  const [message, setMessage] = useState('')
  const apply = (text: string) => {
    try {
      const values = acousticBands(text)
      setDraft(text)
      update(speaker.id, { acousticBands: values.length ? values : undefined })
      setMessage(values.length ? 'Applied ' + values.length + ' octave band(s).' : 'Using the speaker library data.')
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)) }
  }
  return <details className="section">
    <summary>Octave-band data · {speaker.name}</summary>
    <p className="hint">One row per band. Enter Hz, SPL at 1 m, and optional horizontal and vertical −6 dB coverage angles. Use comparable drive conditions for each speaker.</p>
    <textarea aria-label="Speaker octave-band data" rows={5} placeholder={'hz,spl,horizontal,vertical\n1000,104,90,30'} value={draft} onChange={(e) => setDraft(e.target.value)} />
    <div className="btns">
      <button className="btn small" onClick={() => apply(draft)}>Apply band data</button>
      <button className="btn small" onClick={async () => {
        try {
          const files = await window.api.openFiles([{ name: 'Octave band data', extensions: ['csv', 'tsv'] }])
          if (files[0]) apply(new TextDecoder().decode(files[0].data))
        } catch (error) { setMessage(String(error)) }
      }}>Import band CSV…</button>
    </div>
    {message && <p role="status">{message}</p>}
  </details>
}
