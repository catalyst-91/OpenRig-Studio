import { checkAdvice } from '../engine/checkAdvice'
import { LoadInTools } from './LoadInTools'
import { CableRoutes, CrewAndLabels, EquipmentPick, Variants } from './ProductionTools'
import { useEffect, useMemo, useState } from 'react'
import { mediaFiles, preflight, type Finding } from '../engine/preflight'
import { compareRevision, takeRevision } from '../engine/revisions'
import { makeHandover } from '../export/handover'
import { uid, useStore } from '../lib/store'
import { Field, Modal } from './ui'

export function usePreflight() {
  const project = useStore((s) => s.project)
  const speakers = useStore((s) => s.library.userSpeakers)
  const paths = JSON.stringify([...new Set(mediaFiles(project).map((ref) => ref.path))].sort())
  const [checked, setChecked] = useState({ paths: '[]', missing: new Set<string>(), failed: false })
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let active = true
    const files: string[] = JSON.parse(paths)
    if (!files.length) return
    void window.api.missingFiles(files).then((missing) => {
      if (active) setChecked({ paths, missing: new Set(missing), failed: false })
    }, () => {
      if (active) setChecked({ paths, missing: new Set(), failed: true })
    })
    return () => { active = false }
  }, [paths, refresh])
  const rows = useMemo(() => preflight(project, speakers, checked.paths === paths ? checked.missing : undefined), [project, speakers, checked, paths])
  return { rows, checking: paths !== '[]' && checked.paths !== paths, failed: checked.paths === paths && checked.failed, refresh: () => setRefresh((n) => n + 1) }
}

function openFinding(finding: Finding) {
  const store = useStore.getState()
  store.set({ showTools: finding.routeId ? 'cables' : finding.reviewLoadIn ? 'loadin' : null, showExport: false, step: finding.step, placing: undefined,
    ...(finding.step === 'patch' ? { patchView: finding.patchView ?? 'dmx' } : {}),
    ...(finding.routeId ? { cableRoute: finding.routeId } : {}),
    ...(finding.reviewVenue ? { showVenueTemplates: true } : {}),
    ...(finding.reviewHouse ? { showHousePoints: true } : {}) })
  if (finding.id && store.project.objects.some((o) => o.id === finding.id)) store.select([finding.id])
}

export function PreflightSummary({ compact = false }: { compact?: boolean }) {
  const { rows, checking, failed, refresh } = usePreflight()
  const errors = rows.filter((f) => f.level === 'error').length
  const warnings = rows.filter((f) => f.level === 'warn').length
  return <details open={!compact} className="section">
    <summary>Preflight · {errors} errors · {warnings} warnings</summary>
    {checking && <p className="hint">Checking linked media…</p>}
    {failed && <p className="warn">Linked media could not be checked.</p>}
    {!rows.length && !checking && !failed && <p className="hint">No findings.</p>}
    <div className="list show-findings">
      {rows.map((f, i) => <button className={'btn ' + (f.level === 'error' ? 'bad' : f.level === 'warn' ? 'warn' : '')}
        key={i} onClick={() => openFinding(f)}><strong>{f.step === 'patch' ? 'Patch & Power' : f.step}</strong><span>{f.text}{checkAdvice(f.text) && <small className="check-advice">{checkAdvice(f.text)}</small>}</span></button>)}
    </div>
    {!compact && <button className="btn small" onClick={refresh}>Recheck media</button>}
  </details>
}

function Revisions() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const [name, setName] = useState('')
  const [selected, setSelected] = useState(project.revisions?.at(-1)?.id ?? '')
  const revision = project.revisions?.find((r) => r.id === selected)
  const changes = revision ? compareRevision(revision, project) : []
  return <>
    <Field label="New revision">
      <div className="row"><input value={name} placeholder="Revision name" onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()} onClick={() => {
          const next = takeRevision(project, uid(), name.trim())
          commit((p) => { (p.revisions ??= []).push(next) })
          setSelected(next.id)
          setName('')
        }}>Save revision</button></div>
    </Field>
    <Field label="Compare current to">
      <select value={selected} onChange={(e) => setSelected(e.target.value)}>
        <option value="">Choose revision</option>
        {(project.revisions ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} · {new Date(r.date).toLocaleString()}</option>)}
      </select>
    </Field>
    {revision && !changes.length && <p className="hint">No layout or patch changes.</p>}
    <div className="list show-findings">{changes.map((change) =>
      <button key={change.id} className="btn" disabled={!change.current} onClick={() => {
        const s = useStore.getState()
        s.set({ showTools: null, step: 'structural' })
        s.select([change.id])
      }}><strong>{change.name}</strong>{change.changes.join(' · ')}</button>
    )}</div>
  </>
}

function Handover() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const exportPackage = async () => {
    const s = useStore.getState()
    setBusy(true)
    setMessage('')
    try {
      const archive = await makeHandover(s.project, s.library.userSpeakers)
      const path = await window.api.saveFile((s.project.name || 'Show') + '-handover.zip', [{ name: 'Show handover', extensions: ['zip'] }], archive)
      if (path) setMessage('Handover saved. Extract the archive before opening Show.orig.')
    } catch (error) {
      setMessage('Could not export handover: ' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <p>Package the project, imported paperwork and the offline crew view with linked media, local fixture profiles in use, PDF plans and schedules, and the preflight and revision reports.</p>
    <PreflightSummary compact />
    <button className="btn primary" disabled={busy} onClick={() => void exportPackage()}>{busy ? 'Building handover…' : 'Save handover ZIP…'}</button>
    {message && <p role="status">{message}</p>}
  </>
}

export function ShowTools() {
  const tab = useStore((s) => s.showTools)
  const set = useStore((s) => s.set)
  const tabs = { preflight: 'Preflight', revisions: 'Revisions', handover: 'Handover', cables: 'Cable routes',
    pick: 'Pick list', variants: 'Variants', crew: 'Crew & labels', loadin: 'Load-in' } as const
  return <Modal title="Show paperwork" wide onClose={() => set({ showTools: null })}>
    <div className="btns">
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map((id) =>
        <button key={id} className={'btn small' + (tab === id ? ' primary' : '')} onClick={() => set({ showTools: id })}>{tabs[id]}</button>)}
    </div>
    {tab === 'preflight' && <PreflightSummary />}
    {tab === 'revisions' && <Revisions />}
    {tab === 'handover' && <Handover />}
    {tab === 'cables' && <CableRoutes />}
    {tab === 'pick' && <EquipmentPick />}
    {tab === 'variants' && <Variants />}
    {tab === 'crew' && <CrewAndLabels />}
    {tab === 'loadin' && <LoadInTools />}
  </Modal>
}
