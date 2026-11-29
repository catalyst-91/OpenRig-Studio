import { useEffect, useState } from 'react'
import { applyVenue, captureVenue, venueDay, type VenueTemplate } from '../engine/venueTemplates'
import { uid, useStore } from '../lib/store'
import { Field, Modal } from './ui'

export function VenueTemplates() {
  const { project, set, commit } = useStore()
  const [templates, setTemplates] = useState<VenueTemplate[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState(project.venue || project.titleBlock.values.venue || '')
  const [date, setDate] = useState(venueDay())
  const [access, setAccess] = useState(project.venueReference?.access ?? '')
  const [house, setHouse] = useState(false)
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const selected = templates.find((t) => t.id === selectedId)
  useEffect(() => {
    let live = true
    void window.api.libLoad('venue-templates').then((data) => {
      if (live && Array.isArray(data)) setTemplates(data)
    }).catch(() => {
      if (live) setMessage('Could not read saved venue templates.')
    }).finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [])
  const save = async () => {
    setBusy(true)
    try {
      const template = captureVenue(project, { id: uid(), name: name.trim(), reviewed: date, access: access.trim() })
      const next = [...templates, template]
      await window.api.libSave('venue-templates', next)
      setTemplates(next)
      setSelectedId(template.id)
      setMessage('Venue template saved on this machine.')
    } catch (error) { setMessage('Could not save venue template: ' + String(error)) }
    finally { setBusy(false) }
  }
  return <Modal title="Venue templates" wide onClose={() => set({ showVenueTemplates: false })}>
    {project.venueReference && <div className="section">
      <h4>Venue in this show</h4>
      <p>{project.venueReference.name} · Template reviewed {project.venueReference.reviewed}</p>
      {project.venueReference.access && <p style={{ whiteSpace: 'pre-wrap' }}>{project.venueReference.access}</p>}
      <button className="btn" disabled={!!project.venueReference.confirmed} onClick={() => commit((p) => {
        if (p.venueReference) p.venueReference.confirmed = venueDay()
      })}>{project.venueReference.confirmed ? 'Confirmed ' + project.venueReference.confirmed : 'Confirm venue details for this show'}</button>
    </div>}
    <div className="section">
      <h4>Use a saved template</h4>
      <Field label="Venue"><select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
        <option value="">Choose venue</option>
        {templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.reviewed}</option>)}
      </select></Field>
      {selected && <>
        <p>{selected.underlays.length} drawings · {selected.stage.length} stage pieces · {selected.house.length} house circuits</p>
        <p style={{ whiteSpace: 'pre-wrap' }}>{selected.access}</p>
        <label className="chk"><input type="checkbox" checked={house} onChange={(e) => setHouse(e.target.checked)} />
          Use template house circuit list and mains voltage</label>
        <p className="hint">Adds the drawings and stage pieces to this project. Review the carried-over roof ratings and house services for this show.</p>
        <button className="btn primary" disabled={busy || project.venueReference?.id === selected.id} onClick={() => {
          commit((p) => { applyVenue(p, selected, uid, house) })
          set({ status: 'Venue template added. Confirm its details before use.' })
        }}>Add to show</button>
      </>}
    </div>
    <div className="section">
      <h4>Save this venue for reuse</h4>
      <Field label="Venue name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Last reviewed"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Access routes" wide><textarea rows={3} value={access} placeholder="Loading dock, truck approach, doors and restricted routes" onChange={(e) => setAccess(e.target.value)} /></Field>
      <button className="btn" disabled={!name.trim() || !date || busy} onClick={() => void save()}>Save venue template</button>
    </div>
    {message && <p role="status">{message}</p>}
  </Modal>
}
