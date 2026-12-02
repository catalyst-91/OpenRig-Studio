// Pixel maps for content makers: wall templates, a master raster and camera views, as a ZIP.
import { useMemo, useState } from 'react'
import { aspect, cameraViewSvg, masterLayout, masterSvg, pixelMapZip, specCsv, TEMPLATE_DEFAULTS, wallMaps, wallTemplateSvg, type TemplateOptions } from '../export/pixelMap'
import { useStore } from '../lib/store'

const fit = (svg: string) => svg.replace(/<svg ([^>]*?)width="\d+" height="\d+"/, '<svg $1width="100%" height="auto" preserveAspectRatio="xMidYMid meet"')

export function PixelMapPanel() {
  const project = useStore((s) => s.project)
  const [opts, setOpts] = useState<TemplateOptions>(TEMPLATE_DEFAULTS)
  const [mode, setMode] = useState<'front' | 'row'>('front')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const walls = useMemo(() => wallMaps(project), [project])
  const size = useMemo(() => masterLayout(walls, mode), [walls, mode])
  const master = useMemo(() => (walls.length ? masterSvg(walls, size, { ...opts, rulers: false }) : ''), [walls, size, opts])
  const cams = project.cameras ?? []
  const save = async () => {
    setBusy(true); setStatus('Drawing pixel maps…')
    try { const f = await window.api.saveFile(`${project.name} - Pixel maps.zip`, [{ name: 'Pixel map pack', extensions: ['zip'] }], await pixelMapZip(project, opts, mode)); setStatus(f ? 'Saved ' + f : '') } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
  }
  const saveCsv = async () => { try { const f = await window.api.saveFile(`${project.name} - LED spec.csv`, [{ name: 'CSV', extensions: ['csv'] }], specCsv(walls)); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) } }
  const tog = (k: keyof TemplateOptions) => setOpts({ ...opts, [k]: !opts[k] })

  return (
    <section className="section">
      <h4>Pixel maps for content</h4>
      <p className="hint">Templates for whoever makes the screen content. Each LED wall gets one at its native resolution, showing panel seams, centre, safe areas and rulers, with missing panels hatched on shaped walls. There's also a master raster with every wall laid out as seen from the front, a view from each show camera, and a spec sheet, all as PNG and SVG in one ZIP.</p>
      {!walls.length ? <p className="hint">No LED walls yet. Build a screen as an LED wall in the Inspector.</p> : <>
        <div className="btns">
          {(['seams', 'safe', 'rulers', 'labels'] as const).map((k) => <label key={k} className="chk"><input type="checkbox" checked={opts[k]} onChange={() => tog(k)} /> {{ seams: 'Panel seams', safe: 'Safe areas', rulers: 'Rulers', labels: 'Labels' }[k]}</label>)}
        </div>
        <div className="btns">
          <label className="chk"><input type="radio" checked={mode === 'front'} onChange={() => setMode('front')} /> Master as seen from the front</label>
          <label className="chk"><input type="radio" checked={mode === 'row'} onChange={() => setMode('row')} /> Master packed in a row</label>
        </div>
        <h4>Master raster · {size.w} × {size.h} px</h4>
        <div className="pixmap-preview" dangerouslySetInnerHTML={{ __html: fit(master) }} />
        <h4>Walls</h4>
        <div className="pixmap-grid">{walls.map((w) => <figure key={w.id}>
          <div className="pixmap-preview" dangerouslySetInnerHTML={{ __html: fit(wallTemplateSvg(w, { ...opts, rulers: false })) }} />
          <figcaption><b>{w.name}</b> · {w.w} × {w.h} px · {aspect(w.w, w.h)} · {w.pitchMm.toFixed(1)} mm{w.canvas ? ` · canvas ${w.canvas}` : ''}</figcaption>
        </figure>)}</div>
        {cams.length > 0 && <><h4>Camera views</h4>
          <div className="pixmap-grid">{cams.map((c) => <figure key={c.id}><div className="pixmap-preview" dangerouslySetInnerHTML={{ __html: fit(cameraViewSvg(project, c, walls, 960)) }} /><figcaption>{c.name}</figcaption></figure>)}</div></>}
        <div className="btns"><button className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Drawing…' : 'Pixel map pack (ZIP)…'}</button><button className="btn" onClick={() => void saveCsv()}>Spec CSV…</button></div>
      </>}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
