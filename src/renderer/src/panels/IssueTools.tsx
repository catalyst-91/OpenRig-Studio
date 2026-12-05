import { hardwareSchedule } from '../engine/hardwareSchedule'
import { useEffect, useMemo, useState } from 'react'
import JSZip from 'jszip'
import { departments, departmentSignature, sourceRows } from '../engine/showDay'
import { takeRevision } from '../engine/revisions'
import { analyse } from '../engine/analysis'
import { alignedUnderlay, fitAlignment, issueSignatures, substituteEquipment, type AlignmentPair, type ProjectorSubstitution } from '../engine/issueTools'
import { exportCSV, exportMVR } from '../export/console'
import { exportCrewView } from '../export/crewView'
import { attachmentPages } from '../lib/paperwork'
import { buildPdfHtml, PAGES, type PageId } from '../export/pdf'
import { fieldPdf } from '../export/fieldReports'
import { changeReport } from '../export/venueSurvey'
import { printProof } from '../export/printProof'
import { plotSvg, type PlotKind } from '../export/plot'
import { LED_PANELS } from '../library/power'
import { SPEAKER_TYPES } from '../library/builtin'
import { PROJECTORS } from '../library/db/projectors'
import { DB_FIXTURES } from '../library/db/fixtures'
import { useStore } from '../lib/store'
import { saveRestorePoint } from '../lib/restorePoints'
import { Field, MM, Num } from './ui'

const plots: PlotKind[] = ['lighting', 'rigging', 'audio', 'front', 'side', 'camera']

export function IssuePack() {
  const p = useStore((s) => s.project)
  const speakers = useStore((s) => s.library.userSpeakers)
  const [revision, setRevision] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [signatures, setSignatures] = useState<Record<string, string>>()
  const analysis = useMemo(() => analyse(p, speakers), [p, speakers])
  const hasHardware = useMemo(() => hardwareSchedule(p, analysis).length > 0, [p, analysis])
  const available = PAGES.filter((page) => page.group !== '3D views' && (page.needs === 'hardware' ? hasHardware : page.needs === 'led'
    ? p.objects.some((o) => o.kind === 'box' && o.led)
    : page.needs === 'projection' ? p.objects.some((o) => o.kind === 'box' && o.projection)
      : page.needs === 'speaker' ? p.objects.some((o) => o.kind === 'speaker')
        : page.needs === 'custom-drawings' ? !!p.drafting?.sheets?.length : page.needs === 'stagebox' ? p.objects.some((o) => o.kind === 'box' && o.stageIo) : true))
  const [pages, setPages] = useState<PageId[]>(() => p.drafting?.defaultPages ?? ['lighting', 'rigging', 'front', 'schedule', 'patch', 'power', 'warnings', 'custom-drawings', 'hardware-schedule'])
  const last = p.issues?.at(-1)
  const missingSources = useMemo(() => sourceRows(p).filter((row) => row.flags.some((flag) => /missing|unconfirmed/i.test(flag))), [p])
  useEffect(() => {
    let current = true
    setSignatures(undefined)
    void issueSignatures(p, speakers).then((result) => { if (current) setSignatures(result) }).catch(() => {})
    return () => { current = false }
  }, [p, speakers])
  return <section className="section"><h4>Issued show pack</h4>
    <p className="hint">Bundle PDF drawings, crew view, MVR and CSV under one revision. Changes to the drawing or its inputs flag the affected outputs for reissue.</p>
    {last && <><p>Last issued {last.revision} · {last.file}</p>
      {last.snapshot && <button className="btn" onClick={() => useStore.getState().set({ showTools: 'revisions' })}>Compare with last issue…</button>}
      {signatures && Object.entries(signatures).map(([key, value]) => <p key={key}>{key} · {last.signatures[key] === value ? 'Current' : 'Reissue needed'}</p>)}</>}
    {!!missingSources.length && <details className="section"><summary>Critical equipment data to verify ({missingSources.length})</summary>
      <ul>{missingSources.map((row) => <li key={row.id}>{row.name} · {row.flags.filter((flag) => /missing|unconfirmed/i.test(flag)).join(' · ')}</li>)}</ul>
      <button className="btn small" onClick={() => useStore.getState().set({ showTools: 'show-day', showDayTab: 'sources' })}>Review equipment sources…</button>
    </details>}
    <Field label="Revision"><input value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="e.g. R03" /></Field>
    <details><summary>PDF pages</summary>{available.map((page) => <label className="chk" key={page.id}>
      <input type="checkbox" checked={pages.includes(page.id)} onChange={(e) => setPages(e.target.checked ? [...pages, page.id] : pages.filter((id) => id !== page.id))} />{page.title}
    </label>)}</details>
    <button className="btn primary" disabled={!revision.trim() || busy || !available.some((page) => pages.includes(page.id))} onClick={async () => {
      const rev = revision.trim()
      if (p.issues?.some((issue) => issue.revision.toLowerCase() === rev.toLowerCase())) { setMessage('Choose a new revision for this issue.'); return }
      setBusy(true); setMessage('')
      try {
        const snapshot = structuredClone(p)
        snapshot.titleBlock.values.revision = rev
        snapshot.name = (p.name || 'Show') + ' · ' + rev
        const stem = (p.name + ' - ' + rev).replace(/[^a-z0-9 _.-]/gi, '_').replace(/^\.+/, '') || 'Show'
        const at = new Date().toISOString()
        const [pdf, consoleFile, signatures] = await Promise.all([
          window.api.renderPdf(buildPdfHtml(snapshot, analysis, available.filter((page) => pages.includes(page.id)).map((page) => page.id), {}, speakers, attachmentPages(snapshot.paperwork))),
          exportMVR(snapshot, speakers, 'ma3'),
          issueSignatures(p, speakers)
        ])
        const zip = new JSZip()
        zip.file(stem + ' - drawings.pdf', pdf)
        zip.file(stem + ' - crew.html', exportCrewView(snapshot, speakers, { sourceShow: p.name }))
        zip.file(stem + '.mvr', consoleFile.data)
        zip.file(stem + ' - patch.csv', exportCSV(snapshot))
        if (snapshot.venueSurvey?.changes.length) zip.file(stem + ' - show-day changes.pdf',
          await window.api.renderPdf(fieldPdf(snapshot, [{ title: 'Show-day changes · ' + rev, body: changeReport(snapshot) }])))
        zip.file('Issue manifest.json', JSON.stringify({ show: p.name, revision: rev, at, signatures, consoleNotes: consoleFile.notes }, null, 2))
        const file = await window.api.saveFile(stem + '.zip', [{ name: 'Issued show pack', extensions: ['zip'] }], await zip.generateAsync({ type: 'uint8array' }))
        if (!file) return
        if (useStore.getState().project !== p) { setMessage('Saved the captured revision. The open project changed during export, so no issue was recorded in it.'); return }
        useStore.getState().commit((project) => {
          project.titleBlock.values.revision = rev
          ;(project.issues ??= []).push({ revision: rev, at, file: file.split(/[/\\]/).at(-1) ?? stem + '.zip', signatures, snapshot: takeRevision(p, rev, rev), departments: Object.fromEntries(departments.map((department) => [department, departmentSignature(p, department)])) })
        })
        setRevision(''); setMessage('Issued ' + rev + ' to ' + file)
      } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
    }}>{busy ? 'Building issue…' : 'Save issued ZIP…'}</button>
    <p role="status">{message}</p>
  </section>
}

export function Substitution() {
  const { project, library, selection } = useStore()
  const candidates = project.objects.filter((o) => o.kind === 'fixture' || o.kind === 'speaker' || (o.kind === 'box' && (o.led || o.projection)))
  const [id, setId] = useState(candidates.find((o) => selection.includes(o.id))?.id ?? candidates[0]?.id ?? '')
  const [type, setType] = useState('')
  const [mode, setMode] = useState('')
  const [physical, setPhysical] = useState<ProjectorSubstitution>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const object = candidates.find((o) => o.id === id)
  const fixtureTypes = useMemo(() => ({ ...Object.fromEntries(DB_FIXTURES.map((f) => [f.id, f])), ...project.fixtureTypes }), [project.fixtureTypes])
  const choices = object?.kind === 'fixture' ? Object.values(fixtureTypes).map((f) => [f.id, f.manufacturer + ' ' + f.name])
    : object?.kind === 'speaker' ? [...library.userSpeakers, ...SPEAKER_TYPES].filter((s) => s.kind !== 'bumper').map((s) => [s.id, s.maker + ' ' + s.model])
      : object?.kind === 'box' && object.projection ? PROJECTORS.map((p) => [p.id, p.name])
        : LED_PANELS.map((p) => [p.id, p.maker + ' ' + p.name])
  const result = useMemo(() => {
    if (!type || !object) return undefined
    try {
      const source = project.fixtureTypes[type] || object.kind !== 'fixture' ? project : { ...project, fixtureTypes: { ...project.fixtureTypes, [type]: fixtureTypes[type] } }
      return { plan: substituteEquipment(source, id, type, mode, library.userSpeakers, physical) }
    } catch (e) { return { error: (e as Error).message } }
  }, [project, object, id, type, mode, fixtureTypes, library.userSpeakers, physical])
  return <section className="section"><h4>Equipment substitution</h4>
    <Field label="Equipment"><select value={id} onChange={(e) => { setId(e.target.value); setType(''); setPhysical({}); setMessage('') }}><option value="">Choose equipment</option>
      {candidates.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
    {object && <Field label="Replacement"><select value={type} onChange={(e) => { setType(e.target.value); setMode(fixtureTypes[e.target.value]?.modes[0]?.name ?? PROJECTORS.find((p) => p.id === e.target.value)?.lenses[0]?.name ?? ''); setMessage('') }}>
      <option value="">Choose replacement</option>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>}
    {object?.kind === 'fixture' && type && <Field label="DMX mode"><select value={mode} onChange={(e) => setMode(e.target.value)}>{fixtureTypes[type]?.modes.map((m) => <option key={m.name}>{m.name}</option>)}</select></Field>}
    {object?.kind === 'box' && object.projection && type && <Field label="Lens"><select value={mode} onChange={(e) => setMode(e.target.value)}>{PROJECTORS.find((p) => p.id === type)?.lenses.map((lens) => <option key={lens.name}>{lens.name}</option>)}</select></Field>}
    {object?.kind === 'box' && object.projection && type && <details><summary>Placed projector specs</summary>
      <p className="hint">Enter the installed weight and maximum draw per projector to include them in the structural and power preview.</p>
      <Field label="Installed weight per unit (kg)"><input type="number" min="0" step="any" value={physical.weightKg ?? ''} onChange={(e) => setPhysical({ ...physical, weightKg: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}/></Field>
      <Field label="Maximum draw per unit (W)"><input type="number" min="0" step="any" value={physical.powerW ?? ''} onChange={(e) => setPhysical({ ...physical, powerW: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}/></Field>
      {(['x', 'y', 'z'] as const).map((axis, i) => <Field key={axis} label={'Body ' + ['width', 'depth', 'height'][i] + ' (mm)'}>
        <input type="number" min="1" step="any" value={physical.size?.[axis] == null ? '' : physical.size[axis] * 1000} onChange={(e) => {
          const size = { ...physical.size }
          if (e.target.value === '') delete size[axis]
          else size[axis] = Number(e.target.value) / 1000
          setPhysical({ ...physical, size })
        }}/>
      </Field>)}
    </details>}
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.plan && <>
      <p>Current · {result.plan.before.join(' · ')}</p><p>Replacement · {result.plan.after.join(' · ')}</p>
      {object?.kind === 'speaker' && <p className="hint">The replacement uses its default frame and a single pick. Recheck the hanging geometry and manufacturer limits.</p>}
      {object?.kind === 'box' && !object.projection && <p className="hint">Panel-specific hardware, overrides and manually assigned cable runs reset. Review the new runs before issuing.</p>}
      {[...result.plan.errors, ...result.plan.warnings].map((warning, i) => <p key={i} className="warn">{warning}</p>)}
      <button className="btn primary" disabled={busy || !!result.plan.errors.length} onClick={async () => {
        const draft = result.plan
        if (!draft) return
        setBusy(true)
        try {
          await saveRestorePoint(project, 'Before equipment substitution')
          if (useStore.getState().project !== project) throw new Error('The project changed. Review the replacement again.')
          useStore.getState().commit((p) => { p.objects = draft.next.objects; p.fixtureTypes = draft.next.fixtureTypes })
          setType(''); setMessage('Replacement applied.')
        } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
      }}>Apply replacement</button>
    </>}
    <p role="status">{message}</p>
  </section>
}

const initialPairs = (): AlignmentPair[] => Array.from({ length: 3 }, () => ({ source: { x: 0, y: 0 }, target: { x: 0, y: 0 } }))
export function AlignDrawing() {
  const p = useStore((s) => s.project)
  const preferred = useStore((s) => s.alignUnderlayId)
  const [id, setId] = useState(preferred ?? p.underlays[0]?.id ?? '')
  const [pairs, setPairs] = useState(initialPairs)
  const [rescale, setRescale] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const underlay = p.underlays.find((u) => u.id === id)
  const fit = useMemo(() => { try { return fitAlignment(pairs, rescale) } catch { return undefined } }, [pairs, rescale])
  const drawing = useMemo(() => {
    if (!underlay || !fit) return ''
    const draft = { ...p, underlays: [alignedUnderlay({ ...underlay, visible: true }, fit)] }
    return plotSvg(draft, analyse(draft), { kind: 'rigging', width: 960, height: 420, underlays: true, labels: false,
      marks: pairs.map(({ target }, i) => ({ name: String(i + 1), pos: { ...target, z: 0 } })) })
  }, [p, underlay, fit, pairs])
  return <section className="section"><h4>Align imported drawing</h4>
    <p className="hint">Match three points in the imported drawing’s local coordinates to the same points on the stage grid. Enter the coordinates in millimetres.</p>
    <Field label="Drawing"><select value={id} onChange={(e) => { setId(e.target.value); setPairs(initialPairs()) }}><option value="">Choose drawing</option>{p.underlays.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
    {underlay && <>
      <label className="chk"><input type="checkbox" checked={rescale} onChange={(e) => setRescale(e.target.checked)} /> Correct the scale as well as rotation and position</label>
      <table className="draft-table"><thead><tr>{['Point', 'Drawing X', 'Drawing Y', 'Stage X', 'Stage Y', 'Residual'].map((label) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{pairs.map((pair, index) => <tr key={index}><td>{index + 1}</td>{(['source', 'target'] as const).flatMap((side) => (['x', 'y'] as const).map((axis) =>
          <td key={side + axis}><MM value={pair[side][axis]} onChange={(n) => setPairs((rows) => rows.map((row, i) => i === index ? { ...row, [side]: { ...row[side], [axis]: n } } : row))} /></td>))}
          <td>{fit ? (fit.errors[index] * 1000).toFixed(1) + ' mm' : '—'}</td></tr>)}</tbody></table>
      <p>{fit ? 'RMS error ' + (fit.rms * 1000).toFixed(1) + ' mm · rotation ' + fit.rotation.toFixed(3) + '° · scale ' + fit.scale.toFixed(5) : 'Enter three well-separated reference pairs.'}</p>
      {drawing && <details><summary>Preview aligned drawing</summary><div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: drawing }} /></details>}
      <button className="btn primary" disabled={!fit || busy} onClick={async () => {
        if (!fit) return
        setBusy(true)
        try {
          await saveRestorePoint(p, 'Before aligning venue drawing')
          if (useStore.getState().project !== p) throw new Error('Drawing changed. Review the fit again.')
          useStore.getState().commit((draft) => { draft.underlays = draft.underlays.map((u) => u.id === id ? alignedUnderlay(u, fit) : u) })
          setPairs(initialPairs()); setMessage('Alignment applied. Check the drawing and any linked house rig points.')
        } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
      }}>Apply alignment</button>
    </>}
    <p role="status">{message}</p>
  </section>
}

export function ScaleProof() {
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const [scale, setScale] = useState(100)
  const [size, setSize] = useState<'A3' | 'A4'>('A3')
  const [kind, setKind] = useState<PlotKind>('rigging')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const proof = useMemo(() => printProof(p, analyse(p, user), user, kind, size, scale), [p, user, kind, size, scale])
  return <section className="section"><h4>Print-scale proof</h4>
    <Field label="View"><select value={kind} onChange={(e) => setKind(e.target.value as PlotKind)}>{plots.map((kind) => <option key={kind}>{kind}</option>)}</select></Field>
    <Field label="Paper"><select value={size} onChange={(e) => setSize(e.target.value as typeof size)}><option>A3</option><option>A4</option></select></Field>
    <Field label="Scale (1 : n)"><Num min={1} value={scale} onChange={(n) => setScale(Math.round(n))} /></Field>
    <p>{proof.html ? 'Fits in the ' + proof.w + ' × ' + proof.h + ' mm drawing area. Print at 100% and measure the 100 mm mark.' :
      Number.isFinite(proof.minScale) ? 'The drawing will not fit this paper and title block. Use at least 1:' + proof.minScale + ' or change the paper.' : 'The title block leaves no drawing room. Select a larger sheet or a smaller title block.'}</p>
    {proof.html && <details><summary>Preview proof</summary><iframe sandbox="" title="Print-scale proof preview" srcDoc={proof.html} style={{ width: '100%', height: 360, background: 'white', border: 0 }} /></details>}
    <button className="btn primary" disabled={!proof.html || busy} onClick={async () => {
      if (!proof.html) return
      setBusy(true)
      try { const path = await window.api.savePdf(p.name + ' - ' + kind + ' scale proof.pdf', proof.html, true, size); if (path) setStatus('Saved ' + path) }
      catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
    }}>Save scale proof PDF…</button>
    <p role="status">{status}</p>
  </section>
}
