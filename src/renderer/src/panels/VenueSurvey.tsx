import { applyDrawingPoint, confirmedDrawingMatch, drawingPointChanges } from '../engine/venueDiscrepancies'
import { useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { housePoints } from '../engine/houseRigging'
import { affectedPaperwork, compareVisits, emptySurvey, surveyKinds, type ShowDayChange, type VenuePin, type VenueSurvey as SurveyData } from '../engine/venueSurvey'
import { changeReport, surveyDrawing, surveyPinDetails } from '../export/venueSurvey'
import { fieldPdf, mmCoords } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import { loadSetImage } from '../views/setMeshes'
import { Field, MM } from './ui'

const axes = ['x', 'y', 'z'] as const
const blank = (visitId: string): VenuePin => ({ id: uid(), visitId, name: '', kind: 'Other', pos: { x: 0, y: 0, z: 0 }, area: '', measurement: '', note: '', owner: '', closed: false })

export function VenueSurvey() {
  const project = useStore((s) => s.project)
  const speakers = useStore((s) => s.library.userSpeakers)
  const survey = project.venueSurvey ?? emptySurvey()
  const [tab, setTab] = useState('Survey pins')
  const [visitId, setVisit] = useState('')
  const [visitName, setVisitName] = useState('')
  const [area, setArea] = useState('')
  const [openOnly, setOpenOnly] = useState(false)
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const [pin, setPin] = useState<VenuePin>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const visit = survey.visits.find((v) => v.id === visitId) ?? survey.visits.at(-1)
  const onVisit = survey.pins.filter((item) => item.visitId === visit?.id)
  const pins = onVisit.filter((item) => (!area || item.area === area) && (!openOnly || !item.closed))
  const analysis = useMemo(() => analyse(project, speakers), [project, speakers])
  const points = useMemo(() => housePoints(project), [project.underlays])
  const write = (update: (survey: SurveyData) => void) => useStore.getState().commit((p) => update(p.venueSurvey ??= emptySurvey()))
  const edit = (change: Partial<VenuePin>) => setPin((p) => p && ({ ...p, ...change }))
  const drawing = surveyDrawing(project, analysis, pins)
  const addVisit = () => {
    const id = uid()
    write((p) => { p.visits.push({ id, name: visitName.trim(), at: new Date().toISOString() }) })
    setVisit(id); setPin(undefined); setArea(''); setVisitName('')
  }
  const exportPages = async (label: string, pages: { title: string; body: string }[]) => {
    setBusy(true); setMessage('')
    try {
      const path = await window.api.savePdf(project.name + ' – ' + label + '.pdf', fieldPdf(project, pages), true, 'A3')
      if (path) setMessage('Saved ' + path)
    } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
  }
  return <section className="section"><h4>Venue survey</h4>
    <div className="btns">{['Survey pins', 'Compare visits', 'Drawing discrepancies', 'Show-day changes'].map((name) => <button className={'btn' + (tab === name ? ' primary' : '')} key={name} onClick={() => setTab(name)}>{name}</button>)}</div>
    {tab === 'Survey pins' && <>
      <Field label="New site visit"><div className="btns"><input value={visitName} onChange={(e) => setVisitName(e.target.value)} placeholder="Visit name" /><button className="btn" disabled={!visitName.trim()} onClick={addVisit}>Add visit</button></div></Field>
      {visit && <>
        <Field label="Visit"><select value={visit.id} onChange={(e) => { setVisit(e.target.value); setPin(undefined); setArea('') }}>{survey.visits.map((v) => <option key={v.id} value={v.id}>{v.name} · {new Date(v.at).toLocaleDateString()}</option>)}</select></Field>
        <div className="btns">
          <button className="btn" onClick={() => setPin({ ...blank(visit.id), area })}>New pin</button>
          <Field label="Work area"><select value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{[...new Set(onVisit.map((item) => item.area).filter(Boolean))].map((area) => <option key={area}>{area}</option>)}</select></Field>
          <label className="chk"><input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open issues only</label>
          <button className="btn" disabled={!pins.length || busy} onClick={() => void exportPages('venue survey', [
            { title: 'Venue survey · ' + visit.name + (area ? ' · ' + area : ''), body: drawing },
            ...pins.map((item, index) => ({ title: 'Survey pin ' + (index + 1) + ' · ' + item.name, body: surveyPinDetails(project, item, index) }))
          ])}>Export survey pack…</button>
        </div>
        <p className="hint">Click the drawing to place a pin or select an existing marker.</p>
        <div className="sheet-preview survey-preview" onClick={(e) => {
          const id = (e.target as Element).closest('[data-mark-id]')?.getAttribute('data-mark-id')
          const existing = id && pins.find((item) => item.id === id)
          if (existing) { setPin(existing); return }
          const svg = e.currentTarget.querySelector('svg')
          const matrix = svg?.getScreenCTM()
          if (!svg || !matrix) return
          const xy = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
          const scale = Number(svg.dataset.plotScale)
          if (!(scale > 0)) return
          const draft = pin ?? { ...blank(visit.id), area }
          setPin({ ...draft, pos: { ...draft.pos, x: (xy.x - Number(svg.dataset.plotX0)) / scale, y: (Number(svg.dataset.plotY0) - xy.y) / scale } })
        }} dangerouslySetInnerHTML={{ __html: drawing }} />
        {!!pins.length && <div className="btns">{pins.map((item, i) => <button className={'btn small' + (pin?.id === item.id ? ' primary' : '')} key={item.id} onClick={() => setPin(item)}>{i + 1}. {item.name} · {item.closed ? 'Resolved' : item.owner || 'Unassigned'}</button>)}</div>}
      </>}
      {pin && <>
        <Field label="Pin name"><input value={pin.name} onChange={(e) => edit({ name: e.target.value })} /></Field>
        <Field label="Category"><select value={pin.kind} onChange={(e) => edit({ kind: e.target.value as VenuePin['kind'] })}>{surveyKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></Field>
        <Field label="Drawing object"><select value={pin.objectId ?? ''} onChange={(e) => {
          const object = project.objects.find((o) => o.id === e.target.value)
          edit(object ? { objectId: object.id, rigPointId: undefined, pos: { ...object.pos }, name: pin.name || object.name } : { objectId: undefined })
        }}><option value="">No linked object</option>{project.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <Field label="Imported rig point"><select value={pin.rigPointId ?? ''} onChange={(e) => {
          const anchor = points.find(({ point }) => point.id === e.target.value)
          edit(anchor ? { kind: 'Rig point', rigPointId: anchor.point.id, objectId: undefined, underlayId: anchor.underlay.id, pos: anchor.world, name: pin.name || anchor.point.label } : { rigPointId: undefined })
        }}><option value="">No linked rig point</option>{points.map(({ point }) => <option key={point.id} value={point.id}>{point.label}</option>)}</select></Field>
        <Field label="Reference drawing"><select value={pin.underlayId ?? ''} onChange={(e) => edit({ underlayId: e.target.value || undefined })}><option value="">No reference</option>{project.underlays.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <div className="btns">{axes.map((axis) => <Field label={axis.toUpperCase()} key={axis}><MM value={pin.pos[axis]} onChange={(n) => edit({ pos: { ...pin.pos, [axis]: n } })} /></Field>)}</div>
        {(['area', 'measurement', 'owner'] as const).map((key, i) => <Field key={key} label={['Work area', 'Measurement and units', 'Assigned crew lead'][i]}><input value={pin[key]} onChange={(e) => edit({ [key]: e.target.value })} /></Field>)}
        <Field label="Site notes"><textarea value={pin.note} onChange={(e) => edit({ note: e.target.value })} /></Field>
        <label className="chk"><input type="checkbox" checked={pin.closed} onChange={(e) => edit({ closed: e.target.checked })} /> Resolved</label>
        {pin.photo && <img className="survey-photo" src={pin.photo} alt="Pin evidence" />}
        <div className="btns">
          <button className="btn" disabled={busy} onClick={async () => {
            const id = pin.id
            setBusy(true); setMessage('')
            try {
              const [file] = await window.api.openFiles([{ name: 'Survey photo', extensions: ['jpg', 'jpeg', 'png', 'webp'] }])
              if (file) {
                const image = await loadSetImage(file.data, file.name, { max: 1000 })
                setPin((current) => current?.id === id ? { ...current, photo: image.url } : current)
              }
            } catch { setMessage('Could not open the survey photo.') } finally { setBusy(false) }
          }}>{pin.photo ? 'Replace photo…' : 'Attach photo…'}</button>
          {pin.photo && <button className="btn" onClick={() => edit({ photo: undefined })}>Remove photo</button>}
          <button className="btn primary" disabled={busy || !pin.name.trim()} onClick={() => {
            write((p) => {
              const index = p.pins.findIndex((item) => item.id === pin.id)
              const item = { ...pin, name: pin.name.trim(), area: pin.area.trim() }
              if (index < 0) p.pins.push(item)
              else p.pins[index] = item
            })
            setMessage('Saved ' + pin.name); setPin(undefined)
          }}>Save survey pin</button>
          {survey.pins.some((item) => item.id === pin.id) && <button className="btn" onClick={() => {
            write((p) => { p.pins = p.pins.filter((item) => item.id !== pin.id) })
            setPin(undefined)
          }}>Delete pin</button>}
        </div>
      </>}
    </>}
    {tab === 'Compare visits' && <>
      {([[before, setBefore, 'Earlier visit'], [after, setAfter, 'Later visit']] as const).map(([id, set, label]) => <Field key={label} label={label}><select value={id} onChange={(e) => set(e.target.value)}><option value="">Choose a visit</option>{survey.visits.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>)}
      {before && after && before !== after && <table className="draft-table"><thead><tr><th>Pin</th><th>Earlier</th><th>Later</th><th>Position change</th></tr></thead><tbody>
        {compareVisits(survey.pins, before, after).map((row, i) => <tr key={i}><td>{(row.after ?? row.before)?.name}</td>
          {[row.before, row.after].map((item, j) => <td key={j}>{item ? [mmCoords(item.pos), item.measurement, item.closed ? 'Resolved' : 'Open', item.note].filter(Boolean).join(' · ') : '—'}</td>)}
          <td>{row.distance == null ? row.after ? 'Added' : 'Removed' : Math.round(row.distance * 1000) + ' mm'}</td></tr>)}
      </tbody></table>}
    </>}
    {tab === 'Drawing discrepancies' && <DrawingDiscrepancies />}
    {tab === 'Show-day changes' && <DayChanges records={survey.changes} write={write} exportPages={exportPages} busy={busy} />}
    <p role="status">{message}</p>
  </section>
}

function DayChanges({ records, write, exportPages, busy }: {
  records: ShowDayChange[]; write: (fn: (survey: SurveyData) => void) => void
  exportPages: (title: string, pages: { title: string; body: string }[]) => Promise<void>; busy: boolean
}) {
  const p = useStore((s) => s.project)
  const [title, setTitle] = useState('')
  const [owner, setOwner] = useState('')
  const [note, setNote] = useState('')
  const [objectId, setObjectId] = useState('')
  return <>
    <Field label="Change"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
    <Field label="Crew lead"><input value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
    <Field label="Drawing object"><select value={objectId} onChange={(e) => setObjectId(e.target.value)}><option value="">General change</option>{p.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
    <Field label="Details"><textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <div className="btns">
      <button className="btn primary" disabled={!title.trim()} onClick={() => {
        write((p) => { p.changes.unshift({ id: uid(), at: new Date().toISOString(), title: title.trim(), owner, note, objectId: objectId || undefined, reviewed: false }) })
        setTitle(''); setNote('')
      }}>Log change</button>
      <button className="btn" disabled={!records.length || busy} onClick={() => void exportPages('show-day changes', [{ title: 'Show-day changes', body: changeReport(p) }])}>Export change log…</button>
    </div>
    {records.map((item) => <div key={item.id} className="section">
      <strong>{item.title}</strong><p>{[new Date(item.at).toLocaleString(), item.owner, item.note].filter(Boolean).join(' · ')}</p>
      <p className="hint">Review {affectedPaperwork(p, item).join(', ')}</p>
      <div className="btns"><label className="chk"><input type="checkbox" checked={item.reviewed} onChange={(e) => write((p) => {
        const record = p.changes.find((record) => record.id === item.id)
        if (record) record.reviewed = e.target.checked
      })} /> Reviewed</label>
      {item.objectId && p.objects.some((o) => o.id === item.objectId) && <button className="btn small" onClick={() => {
        const store = useStore.getState()
        store.set({ showTools: null, step: 'venue', isolatedIds: undefined, selection: [item.objectId!] }); store.frameSelection()
      }}>Show object</button>}</div>
    </div>)}
  </>
}

function DrawingDiscrepancies() {
  const { project, set, commit } = useStore()
  const drawings = project.underlays
  const [before, setBefore] = useState(drawings[0]?.id ?? '')
  const [after, setAfter] = useState(drawings[1]?.id ?? '')
  const [status, setStatus] = useState('')
  const original = drawings.find((u) => u.id === before)
  const revised = drawings.find((u) => u.id === after)
  const result = original && revised && original !== revised ? drawingPointChanges(original, revised) : undefined
  return <section className="section"><h4>Revised drawing discrepancies</h4>
    <p className="hint">Import both drawings and align them to the same venue coordinates. The comparison matches unique point labels. Confirm each change before updating the original point. Existing motor positions stay as drawn and need to be checked against the updated point.</p>
    <div className="btns"><button className="btn" onClick={() => set({ showTools: 'align', alignUnderlayId: after || undefined })}>Align revised drawing…</button>
      <button className="btn" onClick={() => set({ showHousePoints: true })}>Review point ratings…</button></div>
    {([[before, setBefore, 'Original drawing'], [after, setAfter, 'Revised drawing']] as const).map(([id, change, label]) =>
      <Field key={label} label={label}><select value={id} onChange={(e) => { change(e.target.value); setStatus('') }}><option value="">Choose drawing</option>{drawings.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>)}
    {result?.rows.map((row) => <article key={row.point.id} className="section">
      <strong>{row.point.label} · {row.status}</strong>
      {row.match && <p>Plan shift {Math.round((row.movement ?? 0) * 1000)} mm · Roof height {row.point.heightM ?? '?'} → {row.match.heightM ?? '?'} m · Limit {row.point.maxKg ?? '?'} → {row.match.maxKg ?? '?'} kg</p>}
      {row.status === 'Changed' && <button className="btn" disabled={!row.match || !confirmedDrawingMatch(row.point.id, row.match)} onClick={() => {
        try { commit((p) => applyDrawingPoint(p, before, after, row.point.id)); setStatus(row.point.label + ' updated. Recheck its motor assignments.') }
        catch (e) { setStatus((e as Error).message) }
      }}>Confirm point update</button>}
    </article>)}
    {!!result?.added.length && <p>New on revised drawing · {result.added.map((p) => p.label).join(', ')}</p>}
    {status && <p role="status">{status}</p>}
  </section>
}
