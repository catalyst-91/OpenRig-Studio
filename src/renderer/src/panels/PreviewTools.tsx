import { SchematicEditor } from './SchematicEditor'
import { captureShot } from '../views/Viewport3D'
import { useMemo, useState } from 'react'
import { defaultAudio, elementsWorld, speedOfSound, splGrid } from '../engine/acoustics'
import { motionClashes, readMeasurements, shotObstructions, signalChecks, traceSignal, verticalFov, type Motion, type Shot, type SignalLink } from '../engine/showPreview'
import { clientPreview } from '../export/clientPreview'
import { escField, fieldPdf, mmCoords, table } from '../export/fieldReports'
import { signalReport } from '../export/signalReport'
import { makeBox, uid, useStore } from '../lib/store'
import type { Vec3 } from '../lib/types'
import { currentShot, recordWalkthrough, stopWalkthrough, usePreview } from '../views/previewPlayback'
import { Field, MM, Num, Txt } from './ui'

const axes = ['x', 'y', 'z'] as const
const origin = { x: 0, y: 0, z: 0 }
const formats = ['Video', 'Audio', 'DMX', 'Network', 'Timecode', 'Control']

function XYZ({ value, onChange }: { value: Vec3; onChange: (value: Vec3) => void }) {
  return <>{axes.map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={value[axis]} onChange={(n) => onChange({ ...value, [axis]: n })} /></Field>)}</>
}

function openView() {
  useStore.getState().set({ step: 'visualise', camView: 'persp', showTools: null, selection: [], placing: undefined })
}

export function WalkthroughControls() {
  const capture = usePreview((s) => s.recording)
  const motion = usePreview((s) => s.motion)
  const path = usePreview((s) => s.path)
  return <>
    <button className={'btn small' + (capture ? ' danger' : '')} onClick={() => {
      if (capture) { stopWalkthrough(); return }
      if (useStore.getState().camView !== 'persp') { useStore.getState().setStatus('Switch to Perspective to record the walkthrough.'); return }
      try { recordWalkthrough() } catch (error) { useStore.getState().setStatus(String(error)) }
    }}>{capture ? 'Stop & save video' : 'Record walkthrough'}</button>
    {(motion || path) && <button className="btn small" onClick={() => usePreview.setState({ motion: undefined, path: undefined, moveFrom: undefined })}>Clear preview</button>}
  </>
}

export function PreviewTools() {
  const { project, commit, selection, set } = useStore()
  const [activeShot, chooseShot] = useState('')
  const [activeMotion, chooseMotion] = useState('')
  const [message, notify] = useState('')
  const shots = project.preview?.shots ?? []
  const moves = project.preview?.motions ?? []
  const shot = shots.find((s) => s.id === activeShot)
  const move = moves.find((m) => m.id === activeMotion)
  const validShot = (s: Shot) => s.focalMm > 0 && s.sensorMm > 0 && Math.hypot(s.eye.x - s.target.x, s.eye.y - s.target.y, s.eye.z - s.target.z) >= .02
  const add = (fromView: boolean) => {
    const view = fromView && currentShot()
    if (fromView && !view) { notify('Open Perspective and frame the view first.'); return }
    const selected = project.objects.find((o) => o.id === selection[0])
    const eye = selected ? { ...selected.pos, z: selected.pos.z + (selected.kind === 'box' ? selected.size.z * .32 : 0) } : { x: 0, y: -10, z: 1.65 }
    const entry: Shot = { id: uid(), name: selected && !fromView ? selected.name + ' shot' : 'Shot ' + (shots.length + 1),
      eye, target: { x: 0, y: 2, z: 1.7 }, focalMm: 35, sensorMm: 36, seconds: 4, ...(view || {}) }
    commit((p) => { ((p.preview ??= {}).shots ??= []).push(entry) })
    chooseShot(entry.id)
  }
  const change = (patch: Partial<Shot>) => commit((p) => {
    const target = p.preview?.shots?.find((item) => item.id === activeShot)
    if (target) Object.assign(target, patch)
  })
  const reorder = (step: number) => commit((p) => {
    const list = p.preview?.shots
    const i = list?.findIndex((item) => item.id === activeShot) ?? -1
    if (!list || i < 0 || i + step < 0 || i + step >= list.length) return
    ;[list[i], list[i + step]] = [list[i + step], list[i]]
  })
  const startPath = async (record: boolean) => {
    if (!shots.every(validShot) || shots.length < 2) { notify('Add at least two valid camera shots.'); return }
    const path = structuredClone(shots)
    const duration = path.slice(0, -1).reduce((total, item) => total + item.seconds, 0)
    if (!Number.isFinite(duration) || duration <= 0 || (record && duration > 178)) { notify('For one recording, use a path under three minutes.'); return }
    openView()
    // Wait for the perspective camera to replace any orthographic view.
    await new Promise((resolve) => setTimeout(resolve, 250))
    try {
      if (record) recordWalkthrough()
      usePreview.setState({ path: { shots: path, start: performance.now(), duration, recording: record }, shot: undefined })
      if (record) set({ status: 'Recording the camera path. The save dialog opens after the last shot.' })
    } catch (error) { set({ status: String(error) }) }
  }
  const storyboard = async () => {
    if (!shots.length || !shots.every(validShot)) { notify('Add valid shots before exporting a storyboard.'); return }
    if (shots.length > 48) { notify('A storyboard can contain up to 48 shots.'); return }
    try {
      const pages = shots.map((item, index) => {
        const image = captureShot(item)
        const issues = shotObstructions(project, item).map((o) => o.name)
        return { title: 'Shot ' + (index + 1) + ' · ' + item.name,
          body: (image ? '<img alt="Stage framed from this camera" style="width:90%;max-height:120mm;object-fit:contain" src="' + image + '">' : '<p>Open the 3D view to include rendered frames.</p>') +
          table(['Lens', 'Sensor width', 'Eye XYZ', 'Aim XYZ', 'Possible obstructions'],
            [[item.focalMm + ' mm', item.sensorMm + ' mm', mmCoords(item.eye), mmCoords(item.target), issues.join(', ') || 'None detected']]) +
          (item.notes ? '<p>' + escField(item.notes) + '</p>' : '') }
      })
      await window.api.savePdf(project.name + '-storyboard.pdf', fieldPdf(project, pages), true, 'A4')
    } catch (error) { notify(String(error)) }
  }
  const addMove = () => {
    const object = project.objects.find((o) => o.id === selection[0] && o.kind === 'box')
    if (!object) { notify('Select a scenic object or screen in the drawing.'); return }
    const entry: Motion = { id: uid(), objectId: object.id, name: object.name, start: { ...object.pos }, end: { ...object.pos, z: object.pos.z + 1 }, seconds: 4 }
    commit((p) => { ((p.preview ??= {}).motions ??= []).push(entry) })
    chooseMotion(entry.id)
  }
  const changeMotion = (patch: Partial<Motion>) => commit((p) => {
    const target = p.preview?.motions?.find((item) => item.id === activeMotion)
    if (target) Object.assign(target, patch)
  })
  return <>
    <div className="section">
      <h4>Broadcast cameras & walkthrough</h4>
      <div className="btns">
        <button className="btn" onClick={() => add(false)}>Add shot from selected position</button>
        <button className="btn" onClick={() => add(true)}>Save current view as shot</button>
        <button className="btn" disabled={shots.length < 2} onClick={() => void startPath(false)}>Play camera path</button>
        <button className="btn primary" disabled={shots.length < 2} onClick={() => void startPath(true)}>Record camera path…</button>
        <button className="btn" disabled={!shots.length} onClick={() => void storyboard()}>Export storyboard…</button>
      </div>
      <Field label="Shot"><select value={activeShot} onChange={(e) => chooseShot(e.target.value)}><option value="">Choose shot</option>
        {shots.map((item, i) => <option key={item.id} value={item.id}>{i + 1} · {item.name}</option>)}</select></Field>
      {shot && <>
        <Field label="Name"><Txt value={shot.name} onChange={(name) => change({ name })} /></Field>
        <Field label="Shot notes"><Txt value={shot.notes ?? ''} onChange={(notes) => change({ notes })} /></Field>
        <Field label="Focal length"><Num value={shot.focalMm} min={1} max={2000} unit="mm" onChange={(focalMm) => change({ focalMm })} /></Field>
        <Field label="Sensor width"><Num value={shot.sensorMm} min={1} max={100} unit="mm" onChange={(sensorMm) => change({ sensorMm })} /></Field>
        <Field label="Time to next shot"><Num value={shot.seconds} min={.2} max={120} unit="s" onChange={(seconds) => change({ seconds })} /></Field>
        <details><summary>Camera position</summary><XYZ value={shot.eye} onChange={(eye) => change({ eye })} /></details>
        <details><summary>Aim point</summary><XYZ value={shot.target} onChange={(target) => change({ target })} /></details>
        <p>16:9 vertical field of view {verticalFov(shot, 16 / 9).toFixed(1)}°</p>
        {shotObstructions(project, shot).map((object) => <p className="warn" key={object.id}>{object.name} may enter the 16:9 frame.</p>)}
        <div className="btns">
          <button className="btn" disabled={!validShot(shot)} onClick={() => { openView(); usePreview.setState({ shot: { ...shot }, path: undefined }) }}>Look through camera</button>
          <button className="btn small" onClick={() => reorder(-1)}>Move earlier</button>
          <button className="btn small" onClick={() => reorder(1)}>Move later</button>
          <button className="btn small" onClick={() => commit((p) => { p.preview!.shots = p.preview?.shots?.filter((item) => item.id !== shot.id) })}>Remove shot</button>
        </div>
      </>}
    </div>
    <div className="section">
      <h4>Moving scenery</h4>
      <button className="btn" onClick={addMove}>Add move for selected object</button>
      <Field label="Move"><select value={activeMotion} onChange={(e) => chooseMotion(e.target.value)}><option value="">Choose move</option>
        {moves.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      {move && <>
        <Field label="Duration"><Num value={move.seconds} min={.2} max={120} unit="s" onChange={(seconds) => changeMotion({ seconds })} /></Field>
        <details><summary>Start position</summary><XYZ value={move.start} onChange={(start) => changeMotion({ start })} /></details>
        <details><summary>End position</summary><XYZ value={move.end} onChange={(end) => changeMotion({ end })} /></details>
        <p className="hint">The preview checks a straight move’s swept bounds. Connected equipment and hardware stay at their planned positions.</p>
        {motionClashes(project, move).map((name, i) => <p className="warn" key={i}>Possible clearance conflict with {name}</p>)}
        <div className="btns">
          <button className="btn primary" onClick={() => { openView(); usePreview.setState({ motion: move, fraction: 0, moveFrom: performance.now() }) }}>Preview scenery move</button>
          <button className="btn small" onClick={() => commit((p) => { p.preview!.motions = p.preview?.motions?.filter((item) => item.id !== move.id) })}>Remove move</button>
        </div>
      </>}
    </div>
    <div className="section">
      <h4>Client review</h4>
      <button className="btn" onClick={async () => {
        try {
          if (await window.api.saveFile(project.name + '-client-review.html', [{ name: 'Offline client review', extensions: ['html'] }], clientPreview(project))) notify('Saved client review. Returned comments can be imported under Production details → Crew markups.')
        } catch (error) { notify(String(error)) }
      }}>Export interactive 3D review…</button>
    </div>
    {message && <p role="status">{message}</p>}
  </>
}

export function SignalTools() {
  const { project, commit } = useStore()
  const [id, setId] = useState('')
  const [kind, setKind] = useState('')
  const [trace, setTrace] = useState('')
  const [message, notify] = useState('')
  const links = project.preview?.signals ?? []
  const names = new Map(project.objects.map((o) => [o.id, o.name]))
  const link = links.find((l) => l.id === id)
  const add = () => {
    const id = uid()
    commit((p) => { ((p.preview ??= {}).signals ??= []).push({ id, kind: kind || 'Video', from: '', to: '', input: '', output: '', backup: false }) })
    setId(id)
  }
  const update = (change: Partial<SignalLink>) => commit((p) => {
    const item = p.preview?.signals?.find((l) => l.id === id)
    if (item) Object.assign(item, change)
  })
  const devices = <><option value="">Choose an object</option>{project.objects.filter((o) => o.kind !== 'focus').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</>
  return <>
    <Field label="Schematic page"><select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All signals</option>{formats.map((name) => <option key={name}>{name}</option>)}</select></Field>
    <div className="btns">
      <button className="btn" onClick={add}>Add signal link</button>
      <button className="btn primary" disabled={!links.length} onClick={async () => {
        try {
          const title = (kind || 'All signals') + ' · Schematic'
          await window.api.savePdf(project.name + '-schematic.pdf', fieldPdf(project, [{ title, body: signalReport(project, kind) }]), true, 'A4')
        } catch (error) { notify(String(error)) }
      }}>Export schematic PDF…</button>
    </div>
    <Field label="Connection"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose connection</option>
      {links.filter((l) => !kind || l.kind === kind).map((l) => <option key={l.id} value={l.id}>{l.kind} · {names.get(l.from) ?? 'Unassigned'} → {names.get(l.to) ?? 'Unassigned'}</option>)}</select></Field>
    {link && <>
      <Field label="Signal"><select value={link.kind} onChange={(e) => update({ kind: e.target.value })}>{formats.map((name) => <option key={name}>{name}</option>)}</select></Field>
      <Field label="Source"><select value={link.from} onChange={(e) => update({ from: e.target.value })}>{devices}</select></Field>
      <Field label="Output port"><Txt value={link.output} onChange={(output) => update({ output })} /></Field>
      <Field label="Destination"><select value={link.to} onChange={(e) => update({ to: e.target.value })}>{devices}</select></Field>
      <Field label="Input port"><Txt value={link.input} onChange={(input) => update({ input })} /></Field>
      <label className="chk"><input type="checkbox" checked={link.backup} onChange={(e) => update({ backup: e.target.checked })} /> Backup path</label>
      <button className="btn small" onClick={() => commit((p) => { p.preview!.signals = p.preview?.signals?.filter((l) => l.id !== link.id) })}>Remove connection</button>
    </>}
    <Field label="Trace from device"><select value={trace} onChange={(e) => setTrace(e.target.value)}>{devices}</select></Field>
    {trace && [false, true].map((backup) => <p key={String(backup)}>{backup ? 'Backup' : 'Primary'} · {traceSignal(project, trace, backup).map((l) =>
      (names.get(l.from) ?? '?') + ' ' + l.output + ' → ' + (names.get(l.to) ?? '?') + ' ' + l.input).join(' / ') || 'No outgoing path'}</p>)}
    {signalChecks(project).map((warning, index) => <p className="warn" key={index}>{warning}</p>)}
    <SchematicEditor />
    {links.length > 0 && <details><summary>Preview schematic</summary><div className="production-table" dangerouslySetInnerHTML={{ __html: signalReport(project, kind) }} /></details>}
    {message && <p role="status">{message}</p>}
  </>
}

export function MeasurementTools() {
  const { project, library, commit } = useStore()
  const overlays = usePreview((s) => s.readings)
  const [message, notify] = useState('')
  const [source, setSource] = useState('')
  const [reference, setReference] = useState('')
  const speakers = project.objects.filter((o) => o.kind === 'speaker')
  const measurements = project.preview?.readings ?? []
  const rows = useMemo(() => {
    const a = project.settings.audio ?? defaultAudio()
    const centre = (id: string) => {
      const object = speakers.find((o) => o.id === id)
      if (!object) return
      const elements = elementsWorld(object, library.userSpeakers)
      return elements[Math.floor(elements.length / 2)]?.pos ?? object.pos
    }
    const src = centre(source), ref = centre(reference)
    return measurements.map((m) => {
      const { x, y, z } = m.pos
      const grid = m.spl != null ? splGrid({ ...project, settings: { ...project.settings, audio: { ...a, listenZ: z,
        splFreq: m.hz ? String(m.hz) as `${number}` : 'broadband', splSourceId: source || undefined, audience: { x0: x, x1: x, y0: y, y1: y }
      } } }, library.userSpeakers) : undefined
      const predicted = grid && grid.supplied + grid.estimated > 0 ? grid.data[0] : undefined
      const distance = (p: Vec3) => Math.hypot(p.x - x, p.y - y, p.z - z)
      const delay = src && ref ? (distance(ref) - distance(src)) * 1000 / speedOfSound(a.temperatureC) : undefined
      return [m.name, m.hz ?? 'Broadband', m.spl, predicted?.toFixed(1),
        m.spl != null && predicted != null ? (m.spl - predicted).toFixed(1) : '', m.delayMs, delay?.toFixed(2)]
    })
  }, [project, library.userSpeakers, source, reference])
  const headers = ['Reading', 'Frequency (Hz)', 'Measured dB', 'Predicted dB', 'Difference dB', 'Measured ms', 'Predicted relative ms']
  const load = async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'Measurement readings', extensions: ['csv', 'tsv'] }])
      if (!file) return
      const readings = readMeasurements(new TextDecoder().decode(file.data))
      if (!readings.length || readings.length > 500) throw new Error('Import 1 to 500 measurement rows at a time.')
      if (measurements.length + readings.length > 500) throw new Error('The project supports up to 500 measurement points.')
      commit((p) => { ((p.preview ??= {}).readings ??= []).push(...readings.map((item) => ({ ...item, id: uid() }))) })
      notify('Imported ' + readings.length + ' readings.')
    } catch (error) { notify(String(error)) }
  }
  const devices = speakers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)
  return <>
    <p className="hint">CSV header and column order: Name, X, Y, Z, Hz, SPL, Delay. Coordinates are in metres, delay in milliseconds. Leave Hz blank for broadband.</p>
    <button className="btn" onClick={() => void load()}>Import measurements…</button>
    <button className="btn" onClick={() => void window.api.saveFile('measurements-template.csv', [{ name: 'CSV', extensions: ['csv'] }],
      'Name,X,Y,Z,Hz,SPL,Delay\r\nFOH,0,-15,1.6,1000,94,6.8\r\n')}>Save CSV template…</button>
    <label className="chk"><input type="checkbox" checked={overlays} onChange={(e) => usePreview.setState({ readings: e.target.checked })} /> Show measurement pins in 3D</label>
    <Field label="Prediction source"><select value={source} onChange={(e) => setSource(e.target.value)}><option value="">All speakers</option>{devices}</select></Field>
    <Field label="Delay reference"><select value={reference} onChange={(e) => setReference(e.target.value)}><option value="">Choose reference speaker</option>{devices}</select></Field>
    <div className="production-table" dangerouslySetInnerHTML={{ __html: table(headers, rows) }} />
    {measurements.length > 0 && <details><summary>Manage readings</summary>{measurements.map((m) =>
      <div className="row" key={m.id}><span>{m.name}</span><button className="btn small" onClick={() => commit((p) => {
        p.preview!.readings = p.preview?.readings?.filter((item) => item.id !== m.id)
      })}>Remove</button></div>)}</details>}
    {message && <p role="status">{message}</p>}
  </>
}
