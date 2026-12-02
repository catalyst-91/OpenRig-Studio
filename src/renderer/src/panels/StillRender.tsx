// High-resolution still from the 3D view: up to 8K, with an optional long exposure across the show
// timeline so moving beams, fireworks and drones streak like a time-exposure photograph.
import { useState } from 'react'
import { Aperture } from 'lucide-react'
import { Popover } from './Viewbar'
import { Field, Num } from './ui'
import { useStore } from '../lib/store'
import { renderStill } from '../export/showRender'

const SIZES: [string, number, number][] = [['1080p', 1920, 1080], ['1440p', 2560, 1440], ['4K', 3840, 2160], ['6K', 5760, 3240], ['8K', 7680, 4320], ['Print A3 300 dpi', 4961, 3508]]

export function StillRender() {
  const project = useStore((s) => s.project)
  const setStatus = useStore((s) => s.setStatus)
  const [size, setSize] = useState(2)
  const [exposure, setExposure] = useState(0)
  const [samples, setSamples] = useState(48)
  const [format, setFormat] = useState<'png' | 'jpeg'>('jpeg')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      const [, w, h] = SIZES[size]
      const path = await renderStill(project, { width: w, height: h, exposure, samples, format })
      if (path) setStatus(`Saved a ${w}×${h} still to ${path}`)
    } catch (e) { setStatus('Still render failed: ' + String((e as Error).message ?? e)) }
    setBusy(false)
  }
  return <Popover title="Render a high-resolution still" button={<><Aperture size={14} strokeWidth={1.7} /><span className="tl">Still</span></>}>
    <div style={{ width: 250 }}>
      <Field label="Size"><select value={size} onChange={(e) => setSize(Number(e.target.value))}>{SIZES.map(([l, w, h], i) => <option key={l} value={i}>{l} · {w}×{h}</option>)}</select></Field>
      <Field label="Exposure" unit="s"><Num value={exposure} min={0} max={30} step={0.5} onChange={(v) => setExposure(Math.max(0, v))} /></Field>
      {exposure > 0 && <Field label="Samples"><Num value={samples} min={4} max={240} step={4} onChange={(v) => setSamples(Math.round(v))} /></Field>}
      <Field label="Format"><select value={format} onChange={(e) => setFormat(e.target.value as 'png' | 'jpeg')}><option value="jpeg">JPEG</option><option value="png">PNG (lossless)</option></select></Field>
      <p className="hint">{exposure > 0 ? `Averages ${samples} frames over ${exposure} s of the show timeline from the playhead, like a long camera exposure.` : 'Renders the current 3D view at full quality.'}</p>
      <div className="btns"><button className="btn primary small" disabled={busy} onClick={() => void go()}>{busy ? 'Rendering…' : 'Render still'}</button></div>
    </div>
  </Popover>
}
