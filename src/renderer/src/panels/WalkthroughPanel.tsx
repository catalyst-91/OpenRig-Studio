// VR and AR walk-throughs: save the show as a model for AR on iPhone/iPad or a headset, or step into it in VR.
import { useEffect, useMemo, useState } from 'react'
import { bakeScene, enterVr, exitVr, inVr, moveVr, toGlb, toUsdz, viewpoints, vrSupported } from '../export/walkthrough'
import { useStore } from '../lib/store'
import { liveThree } from '../views/Viewport3D'
import { Field } from './ui'

const SCALES = [{ v: 1, label: 'Full size (1:1), walk round it on site' }, { v: 1 / 25, label: 'Tabletop 1:25' }, { v: 1 / 50, label: 'Tabletop 1:50' }, { v: 1 / 100, label: 'Tabletop 1:100' }]

export function WalkthroughPanel() {
  const project = useStore((s) => s.project)
  const set = useStore((s) => s.set)
  const [scale, setScale] = useState(1 / 50)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [vr, setVr] = useState<boolean | null>(null)
  const [live, setLive] = useState(inVr())
  const views = useMemo(() => viewpoints(project), [project])
  const [vid, setVid] = useState('front')
  const v = views.find((x) => x.id === vid) ?? views[0]
  useEffect(() => { void vrSupported().then(setVr) }, [])
  const save = async (kind: 'usdz' | 'glb') => {
    const three = liveThree()
    const root = three?.scene.getObjectByName('openrig-stage')
    if (!three || !root) { setStatus('Open the 3D view first.'); return }
    setBusy(true); setStatus('Building the model…')
    try {
      const { scene, meshes, size } = bakeScene(root, scale)
      if (!meshes) throw new Error('Nothing to export: the show has no visible 3D objects.')
      const data = kind === 'usdz' ? await toUsdz(scene) : await toGlb(scene)
      const tag = scale === 1 ? 'full size' : `1-${Math.round(1 / scale)}`
      const f = await window.api.saveFile(`${project.name} (${tag}).${kind}`, [{ name: kind === 'usdz' ? 'USDZ for AR Quick Look' : 'GLB model', extensions: [kind] }], data)
      if (f) setStatus(`Saved ${f}: ${meshes} parts, ${size.x.toFixed(scale === 1 ? 0 : 2)} × ${size.z.toFixed(scale === 1 ? 0 : 2)} m footprint, ${(data.length / 1e6).toFixed(1)} MB.`)
      else setStatus('')
    } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
  }
  const preview = () => {
    if (!v) return
    const eye = (v.z ?? 0) + 1.6
    set({ camReq: { camera: { pos: [v.at.x, eye, -v.at.y], target: [v.look.x, eye - 0.3, -v.look.y], fov: 60 }, t: Date.now() } })
  }
  const goVr = async () => {
    const three = liveThree()
    if (!three || !v) return
    try { await enterVr(three.gl, v); setLive(true); setStatus('In VR. Take the headset off and press Exit VR to come back.') } catch (e) { setStatus((e as Error).message) }
  }
  return (
    <section className="section">
      <h4>AR: the show on a table, or full size on site</h4>
      <p className="hint">Saves the stage, set, rigging, fixtures and audio as a 3D model. On iPhone or iPad, open the USDZ from Files, Mail or AirDrop and tap AR to stand it on a table or the venue floor. The GLB opens on Android (Scene Viewer), Meta Quest and in Blender. Beams, labels and grids are left out.</p>
      <Field label="Scale"><select value={scale} onChange={(e) => setScale(Number(e.target.value))}>{SCALES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}</select></Field>
      <div className="btns">
        <button className="btn primary" disabled={busy} onClick={() => void save('usdz')}>Save for iPhone / iPad AR (USDZ)…</button>
        <button className="btn" disabled={busy} onClick={() => void save('glb')}>Save GLB…</button>
      </div>
      <h4>VR: stand in the show</h4>
      <p className="hint">{vr ? 'A VR headset is available. Choose where to stand, then enter VR; you can change position while inside.' : 'No VR headset found. Connect a PC VR headset (SteamVR, or Meta Quest with Quest Link) and reopen this tab. Meanwhile, preview each standing point on screen at eye height.'}</p>
      <Field label="Stand at"><select value={v?.id} onChange={(e) => { setVid(e.target.value); const nv = views.find((x) => x.id === e.target.value); const three = liveThree(); if (live && nv && three) moveVr(three.gl, nv) }}>{views.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <div className="btns">
        <button className="btn" onClick={preview}>Preview on screen</button>
        {vr && !live && <button className="btn primary" onClick={() => void goVr()}>Enter VR</button>}
        {live && <button className="btn" onClick={() => void exitVr().then(() => { setLive(false); setStatus('') })}>Exit VR</button>}
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
