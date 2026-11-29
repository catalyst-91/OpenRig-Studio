import { ProjectorSupport } from './ProjectorSupport'
import { defaultScreenMount, EASYFLY_SOURCE, SCREEN_ATTACHMENTS, type ScreenAttachment, type ScreenKind } from '../engine/projectionMount'
import { useState } from 'react'
import { calibrationPackage } from '../export/calibration'
import { DEFAULT_PROJECTION, projectionPlan, projectionSurface, type ProjectionConfig, type ProjectionPlan, type ProjectorAlignment } from '../engine/projection'
import { PROJECTORS } from '../library/db/projectors'
import { makeBox, useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { ObjectArtwork } from './ImagePicker'
import { Field, MM, Num, Txt } from './ui'

export function ProjectionSide() {
  const { project, selection, addObjects, select, updateObj } = useStore()
  const [screenKind, setScreenKind] = useState<ScreenKind>('frame')
  const screens = project.objects.filter((o): o is BoxObj => o.kind === 'box' && !!o.projection)
  const active = screens.find((o) => selection.includes(o.id))
  const target = project.objects.find((o): o is BoxObj =>
    o.kind === 'box' && !o.led && !o.projection && (o.role === 'set' || o.role === 'deck' || o.role === 'screen') && selection.includes(o.id))
  const mapTarget = (surface: 'front' | 'top') => {
    if (!target) return
    const projection = { ...structuredClone(DEFAULT_PROJECTION), surface, distanceM: 3 }
    const { width, height } = projectionSurface(target.size, projection)
    const plan = projectionPlan(width, height, projection)
    if (plan && !plan.fits && plan.matching.length) projection.lens = plan.matching[0].name
    updateObj(target.id, { projection })
  }
  const add = (kind: 'wall' | 'table') => {
    if (kind === 'table') {
      const table = makeBox('Projection table ' + (screens.length + 1), { x: 0, y: -2, z: 0.75 }, { x: 1.8, y: 0.9, z: 0.08 }, 'set', '#b7bac0')
      table.projection = { ...structuredClone(DEFAULT_PROJECTION), surface: 'top', distanceM: 3.3 }
      addObjects([table])
      return
    }
    const stage = project.objects.find((o): o is BoxObj => o.kind === 'box' && o.role === 'deck')
    const screen = makeBox('Projection screen ' + (screens.length + 1), {
      x: stage?.pos.x ?? 0, y: stage ? stage.pos.y + stage.size.y / 2 - 0.3 : 3,
      z: 2.5 + (stage ? stage.pos.z + stage.size.z / 2 : 0)
    }, { x: 6, y: 0.06, z: 3.75 }, 'screen')
    screen.projection = { ...structuredClone(DEFAULT_PROJECTION), screenMount: defaultScreenMount(screenKind) }
    addObjects([screen])
  }
  return <>
    <Field label="Screen type"><select value={screenKind} onChange={(e) => setScreenKind(e.target.value as ScreenKind)}>
      <option value="frame">Fixed frame</option><option value="motorised">Motorised roll-down</option>
    </select></Field>
    <div className="btns">
      <button className="btn primary" onClick={() => add('wall')}>Add projection screen</button>
      <button className="btn" onClick={() => add('table')}>Add overhead table</button>
    </div>
    {target && <div className="section">
      <h4>{target.name}</h4>
      <div className="btns">
        <button className="btn" onClick={() => mapTarget('front')}>Map front</button>
        <button className="btn" onClick={() => mapTarget('top')}>Map from above</button>
      </div>
    </div>}
    {!target && !active && <p className="hint">Select a wall, deck or set piece in the 3D view to map it.</p>}
    <div className="list" style={{ marginTop: 8 }}>
      {screens.map((o) => <button key={o.id} className="btn" aria-pressed={o.id === active?.id} onClick={() => select([o.id])}>{o.name}</button>)}
    </div>
    {active && <><ProjectionResults screen={active} /><ProjectorSupport key={active.id} screen={active} /></>}
  </>
}

export function ProjectionFields({ screen }: { screen: BoxObj }) {
  const updateObj = useStore((s) => s.updateObj)
  const cfg = screen.projection!
  const surface = projectionSurface(screen.size, cfg)
  const plan = projectionPlan(surface.width, surface.height, cfg)
  const model = PROJECTORS.find((p) => p.id === cfg.model)
  const patch = (changes: Partial<ProjectionConfig>) => {
    const projection = { ...cfg, ...changes }
    if (cfg.alignment && (projection.columns !== cfg.columns || projection.rows !== cfg.rows)) {
      const remapped: Record<number, ProjectorAlignment> = {}
      for (const [key, value] of Object.entries(cfg.alignment)) {
        const row = Math.floor(Number(key) / cfg.columns)
        const column = Number(key) % cfg.columns
        if (row < projection.rows && column < projection.columns) remapped[row * projection.columns + column] = value
      }
      projection.alignment = Object.keys(remapped).length ? remapped : undefined
    }
    updateObj(screen.id, { projection })
  }
  const chooseVideo = async () => {
    const files = await window.api.openFiles([{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'm4v'] }])
    if (files[0]) updateObj(screen.id, { media: { kind: 'video', path: files[0].path, label: files[0].name, brightness: 1 } })
  }
  return <div className="section">
    <h4>Projection setup</h4>
    {screen.role === 'screen' && !cfg.surface && (() => {
      const mount = cfg.screenMount ?? defaultScreenMount('frame')
      const available: ScreenAttachment[] = mount.kind === 'frame' ? ['legs', 'easyfly32', 'easyfly64', 'ratedEyes', 'wallBrackets'] : ['casingBrackets', 'wallBrackets']
      return <>
        <Field label="Screen type"><select value={mount.kind} onChange={(e) => patch({ screenMount: defaultScreenMount(e.target.value as ScreenKind) })}>
          <option value="frame">Fixed frame</option><option value="motorised">Motorised roll-down</option>
        </select></Field>
        <Field label="Attachment"><select value={mount.attachment} onChange={(e) => patch({ screenMount: { ...mount, attachment: e.target.value as ScreenAttachment } })}>
          {available.map((id) => <option key={id} value={id}>{SCREEN_ATTACHMENTS[id].label}</option>)}
        </select></Field>
        <Field label="Attachment count"><Num value={mount.count} min={1} max={20} onChange={(count) => patch({ screenMount: { ...mount, count: Math.round(count) } })} /></Field>
        {mount.attachment.startsWith('easyfly') && <a href={EASYFLY_SOURCE} target="_blank" rel="noreferrer">AV Stumpfl frame compatibility</a>}
      </>
    })()}
    <Field label="Target surface">
      <select value={cfg.surface ?? 'screen'} onChange={(e) => {
        const value = e.target.value
        patch({ surface: value === 'screen' ? undefined : value === 'top' ? 'top' : 'front' })
      }}>
        {screen.role === 'screen' && <option value="screen">Flat screen</option>}
        <option value="front">Front surface</option><option value="top">Top surface · overhead</option>
      </select>
    </Field>
    <ObjectArtwork object={screen} kind="media" />
    {cfg.surface && <>
      <Field label="Horizontal offset"><MM value={surface.offsetX} onChange={(offsetX) => patch({ offsetX })} /></Field>
      <Field label={cfg.surface === 'top' ? 'Depth offset' : 'Vertical offset'}><MM value={surface.offsetV} onChange={(offsetV) => patch({ offsetV })} /></Field>
      <div className="btns">
        <button className="btn small" onClick={() => void chooseVideo()}>Load video</button>
        <button className="btn small" onClick={() => updateObj(screen.id, { media: undefined })}>Test grid</button>
      </div>
      {screen.media?.path && <p className="hint">{screen.media.path.split(/[\\/]/).pop()}</p>}
    </>}
    <Field label="Projector">
      <select value={cfg.model} onChange={(e) => {
        const model = PROJECTORS.find((p) => p.id === e.target.value)
        patch({ model: e.target.value, lens: model?.lenses[0].name ?? cfg.customLens.name })
      }}>
        {PROJECTORS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="custom">Custom projector</option>
      </select>
    </Field>
    {model ? <>
      <Field label="Lens"><select value={plan?.selected.name ?? cfg.lens} onChange={(e) => patch({ lens: e.target.value })}>
        {model.lenses.map((l) => <option key={l.name} value={l.name}>{l.name} · {l.min}–{l.max}{plan?.matching.includes(l) ? ' ✓' : ''}</option>)}
      </select></Field>
      <a href={model.source} target="_blank" rel="noreferrer">Manufacturer lens specifications</a>
    </> : <>
      <Field label="Projector name"><Txt value={cfg.customName} onChange={(customName) => patch({ customName })} /></Field>
      <Field label="Lens name"><Txt value={cfg.customLens.name} onChange={(name) => patch({ customLens: { ...cfg.customLens, name } })} /></Field>
      <Field label="Min throw ratio"><Num value={cfg.customLens.min} step={0.01} min={0.01} onChange={(min) => patch({ customLens: { ...cfg.customLens, min } })} /></Field>
      <Field label="Max throw ratio"><Num value={cfg.customLens.max} step={0.01} min={0.01} onChange={(max) => patch({ customLens: { ...cfg.customLens, max } })} /></Field>
      <Field label="Native width"><Num value={cfg.widthPx} unit="px" min={1} onChange={(widthPx) => patch({ widthPx: Math.round(widthPx) })} /></Field>
      <Field label="Native height"><Num value={cfg.heightPx} unit="px" min={1} onChange={(heightPx) => patch({ heightPx: Math.round(heightPx) })} /></Field>
    </>}
    <Field label="Lens to surface"><MM value={cfg.distanceM} onChange={(distanceM) => patch({ distanceM })} /></Field>
    {!cfg.surface && <Field label="Projection side"><select value={cfg.rear ? 'rear' : 'front'} onChange={(e) => patch({ rear: e.target.value === 'rear' })}>
      <option value="front">Front</option><option value="rear">Rear</option>
    </select></Field>}
    <Field label="Columns"><Num value={cfg.columns} min={1} max={12} onChange={(columns) => patch({ columns: Math.round(columns) })} /></Field>
    <Field label="Rows"><Num value={cfg.rows} min={1} max={12} onChange={(rows) => patch({ rows: Math.round(rows) })} /></Field>
    <Field label="Horizontal overlap"><Num value={cfg.overlapX} unit="%" min={0} max={49} disabled={cfg.columns < 2} onChange={(overlapX) => patch({ overlapX })} /></Field>
    <Field label="Vertical overlap"><Num value={cfg.overlapY} unit="%" min={0} max={49} disabled={cfg.rows < 2} onChange={(overlapY) => patch({ overlapY })} /></Field>
    {plan && <CalibrationFields key={screen.id} screen={screen} config={cfg} plan={plan} patch={patch} />}
    <button className="btn small" onClick={() => updateObj(screen.id, { projection: undefined })}>Remove projection setup</button>
  </div>
}

function CalibrationFields({ screen, config, plan, patch }: {
  screen: BoxObj; config: ProjectionConfig; plan: ProjectionPlan; patch: (changes: Partial<ProjectionConfig>) => void
}) {
  const [projector, setProjector] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const index = Math.min(projector, plan.tiles.length - 1)
  const alignment = config.alignment?.[index]
  const change = (field: keyof ProjectorAlignment, value: number) =>
    patch({ alignment: { ...config.alignment, [index]: { ...alignment, [field]: value } } })
  const savePatterns = async () => {
    setBusy(true)
    setMessage('')
    try {
      const bytes = await calibrationPackage(config, plan, screen.name)
      const path = await window.api.saveFile(screen.name + '-calibration.zip', [{ name: 'Calibration package', extensions: ['zip'] }], bytes)
      if (path) setMessage('Numbered test patterns and alignment settings saved.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return <details className="section">
    <summary>Calibration & masks</summary>
    <label className="chk"><input type="checkbox" checked={!!config.calibration}
      onChange={(e) => patch({ calibration: e.target.checked })} /> Show numbered test patterns</label>
    <Field label="Pattern"><select value={config.calibrationPattern ?? 'grid'} onChange={(e) => patch({ calibrationPattern: e.target.value as ProjectionConfig['calibrationPattern'] })}>
      <option value="grid">Grid and projector number</option><option value="crosshair">Crosshair</option><option value="blend">Blend overlap bands</option>
    </select></Field>
    <div className="btns">
      <button className="btn small" onClick={() => patch({ plannedAlignment: structuredClone(config.alignment ?? {}) })}>Save planned alignment</button>
      <button className="btn small" disabled={!config.plannedAlignment} onClick={() => patch({ alignment: structuredClone(config.plannedAlignment) })}>Restore planned alignment</button>
    </div>
    {config.plannedAlignment && <p className="hint">Site adjustment from plan · X {Math.round(((alignment?.x ?? 0) - (config.plannedAlignment[index]?.x ?? 0)) * 1000)} mm · Y {Math.round(((alignment?.v ?? 0) - (config.plannedAlignment[index]?.v ?? 0)) * 1000)} mm</p>}
    <Field label="Projector">
      <select value={index} onChange={(e) => setProjector(Number(e.target.value))}>
        {plan.tiles.map((_, i) => <option key={i} value={i}>P{i + 1} · row {Math.floor(i / plan.columns) + 1}, column {i % plan.columns + 1}</option>)}
      </select>
    </Field>
    <Field label="Image offset X"><MM value={alignment?.x ?? 0} onChange={(v) => change('x', v)} /></Field>
    <Field label="Image offset Y"><MM value={alignment?.v ?? 0} onChange={(v) => change('v', v)} /></Field>
    {(['left', 'right', 'top', 'bottom'] as const).map((edge) =>
      <Field key={edge} label={'Mask ' + edge}><Num value={alignment?.[edge] ?? 0} unit="%" min={0} max={49} onChange={(v) => change(edge, v)} /></Field>)}
    <div className="btns">
      <button className="btn small" disabled={!alignment} onClick={() => {
        const next = { ...config.alignment }
        delete next[index]
        patch({ alignment: Object.keys(next).length ? next : undefined })
      }}>Reset projector</button>
      <button className="btn small" disabled={busy} onClick={() => void savePatterns()}>{busy ? 'Rendering…' : 'Export test patterns…'}</button>
    </div>
    <p className="hint">Masks and image offsets preview here. Apply the alignment sheet on the projector or media server.</p>
    {message && <p role="status">{message}</p>}
  </details>
}

function ProjectionResults({ screen }: { screen: BoxObj }) {
  const config = screen.projection!
  const surface = projectionSurface(screen.size, config)
  const plan = projectionPlan(surface.width, surface.height, config)
  if (!plan) return <p className="bad">Enter positive dimensions and distance, and check the lens ratio range.</p>
  const m = (n: number) => n.toFixed(3) + ' m'
  const w = plan.coverageW, h = plan.coverageH
  const pad = Math.max(w, h) * 0.035
  const left = Math.min(-w / 2, -surface.width / 2 - surface.offsetX) - pad
  const top = Math.min(-h / 2, -surface.height / 2 + surface.offsetV) - pad
  const right = Math.max(w / 2, surface.width / 2 - surface.offsetX) + pad
  const bottom = Math.max(h / 2, surface.height / 2 + surface.offsetV) + pad
  const crop = w - surface.width > 0.001 || h - surface.height > 0.001
  return <section className="section">
    <h4>Throw and blend</h4>
    <div className="kv">
      <span>Required ratio</span><span>{plan.ratio.toFixed(3)}:1</span>
      <span>Selected lens</span><span>{plan.selected.name}</span>
      <span>Throw range</span><span>{m(plan.near)}–{m(plan.far)}</span>
      <span>Image width at this throw</span><span>{m(plan.minImageW)}–{m(plan.maxImageW)}</span>
      <span>Image per projector</span><span>{m(plan.tileW)} × {m(plan.tileH)}</span>
      <span>Projectors</span><span>{plan.tiles.length}</span>
      {screen.projection!.columns > 1 && <><span>Horizontal blend</span><span>{m(plan.overlapX)} / {plan.blendPxX} px</span><span>Horizontal spacing</span><span>{m(plan.pitchX)}</span></>}
      {screen.projection!.rows > 1 && <><span>Vertical blend</span><span>{m(plan.overlapY)} / {plan.blendPxY} px</span><span>Vertical spacing</span><span>{m(plan.pitchY)}</span></>}
      <span>Canvas before crop</span><span>{plan.rasterWidth} × {plan.rasterHeight} px</span>
    </div>
    {!plan.fits && <p className="bad">The selected lens is out of range. {plan.matching.length ? 'Lens options for this distance: ' + plan.matching.map((l) => l.name).join(', ') : 'Change the distance, projector grid or lens range.'}</p>}
    <svg role="img" aria-label="Planned projector images and blend overlaps. Dashed outline shows the screen." width="100%" viewBox={[left, top, right - left, bottom - top].join(' ')}>
      {plan.tiles.map((t, i) => <rect key={i} x={t.x - plan.tileW / 2} y={-t.z - plan.tileH / 2} width={plan.tileW} height={plan.tileH} fill="#5aa4f0" fillOpacity={0.25} stroke="#7db9f6" vectorEffect="non-scaling-stroke" />)}
      <rect x={-surface.width / 2 - surface.offsetX} y={-surface.height / 2 + surface.offsetV} width={surface.width} height={surface.height} stroke="white" strokeDasharray={pad / 2} vectorEffect="non-scaling-stroke" fill="none" />
    </svg>
    {(w - surface.width < 2 * Math.abs(surface.offsetX) - 0.001 || h - surface.height < 2 * Math.abs(surface.offsetV) - 0.001) &&
      <p className="warn">The offset leaves part of the target bounds outside the image.</p>}
    {crop && <p className="hint">Crop or mask the image outside the dashed screen outline.</p>}
    <p className="hint">Geometry assumes centred, perpendicular lenses and matching projectors. Check focus range and mounting against the manufacturer’s data. Set warp and blend in the projector or media server.</p>
  </section>
}
