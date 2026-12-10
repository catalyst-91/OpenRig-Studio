import { StructuralCatalogue } from './StructuralCatalogue'
import { ScriptsPanel } from './ScriptsPanel'
import { PixelMapPanel } from './PixelMapPanel'
import { CarbonPanel } from './CarbonPanel'
import { SeatingSectionsPanel } from './SeatingSectionsPanel'
import { NoisePanel } from './NoisePanel'
import { SeatKillsPanel } from './SeatKillsPanel'
import { KineticsPanel } from './KineticsPanel'
import { MotorCuesPanel } from './MotorCuesPanel'
import { LoadCellsPanel } from './LoadCellsPanel'
import { WalkthroughPanel } from './WalkthroughPanel'
import { FieldViewerPanel } from './FieldViewerPanel'
import { EgressPanel } from './EgressPanel'
import { SfxSafetyPanel } from './SfxSafetyPanel'
import { TechSpecPanel } from './TechSpecPanel'
import { ForecastPanel } from './ForecastPanel'
import { CamerasPanel } from './CamerasPanel'
import { TrackingPanel } from './TrackingPanel'
import { GeneratorPlanPanel } from './GeneratorPlan'
import { ConsoleLinkPanel } from './ConsoleLink'
import { FocusPalettes } from './FocusPalettes'
import { RigChanges } from './RigChanges'
import { EngineerSummary } from './EngineerSummary'
import { LoadInTimeline } from './LoadInTimeline'
import { SightlinesPanel } from './Sightlines'
import { VenueDrawingReview } from './VenueDrawingReview'
import { AudioPatch } from './AutoCable'
import { ShowDayDesk } from './ShowDayDesk'
import { ProblemSnapshots } from './ProblemSnapshots'
import { LinkedLayout, RoofAlternatives } from './LayoutPlanning'
import { SpecReview } from './SpecReview'
import { CrewPlanning } from './CrewPlanning'
import { AlignDrawing, IssuePack, ScaleProof, Substitution } from './IssueTools'
import { RestorePoints } from './RestorePoints'
import { VenueSurvey } from './VenueSurvey'
import { DraftingTools } from './DraftingTools'
import { DrawingSheets } from './DrawingSheets'
import { ResourceBrowser } from './ResourceBrowser'
import { References } from './References'
import { Worksheets } from './Worksheets'
import { Assemblies, ChangeImpact, FailureDrills, SharedMerge } from './ShowOperations'
import { MeasurementTools, PreviewTools, SignalTools } from './PreviewTools'
import { analyse } from '../engine/analysis'
import { plotSvg } from '../export/plot'
import { fieldPdf, table } from '../export/fieldReports'
import { FieldWork } from './FieldWork'
import { checkAdvice } from '../engine/checkAdvice'
import { LoadInTools } from './LoadInTools'
import { CableRoutes, CrewAndLabels, EquipmentPick, Variants } from './ProductionTools'
import { useEffect, useMemo, useState } from 'react'
import { mediaFiles, preflight, type Finding } from '../engine/preflight'
import { compareRevision, revisionOutputs, takeRevision } from '../engine/revisions'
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
  store.set({ showTools: finding.reviewShowDay ? 'show-day' : finding.routeId ? 'cables' : finding.reviewLoadIn ? 'loadin' : finding.reviewSheets ? 'drawings' : null, showExport: false, step: finding.step, placing: undefined,
    ...(finding.reviewShowDay ? { showDayTab: 'issues' } : {}),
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
  const [department, setDepartment] = useState('')
  const [message, notify] = useState('')
  const speakers = useStore((s) => s.library.userSpeakers)
  const issued = project.issues?.at(-1)?.snapshot
  const [selected, setSelected] = useState(issued ? 'issued' : project.revisions?.at(-1)?.id ?? '')
  const [detailId, setDetail] = useState('')
  const revision = selected === 'issued' ? issued : project.revisions?.find((r) => r.id === selected)
  const changes = revision ? compareRevision(revision, project) : []
  const rows = changes.filter((c) => !department || (department === 'Power' ? c.changes.some((item) => item.startsWith('Circuit ')) : c.department === department))
  const [overlay, setOverlay] = useState(!!issued)
  const [view, setView] = useState<'rigging' | 'front' | 'side'>('rigging')
  const marks = rows.flatMap((c) => {
    const pos = project.objects.find((o) => o.id === c.id)?.pos ?? c.previous
    return pos ? [{ name: c.name, id: c.id, pos, from: c.current ? c.previous : undefined,
      state: !c.current ? 'removed' as const : !c.previous ? 'added' as const : 'changed' as const }] : []
  })
  const draw = (width: number) => plotSvg(project, analyse(project, speakers), { kind: view, width, height: 500, marks, labels: true }, speakers)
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
        <option value="">Choose revision</option>{issued && <option value="issued">Last issued · {issued.name}</option>}
        {(project.revisions ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} · {new Date(r.date).toLocaleString()}</option>)}
      </select>
    </Field>
    {revision && <div className="row">
      <select aria-label="Department for issue sheet" value={department} onChange={(e) => setDepartment(e.target.value)}>
        <option value="">All departments</option>{['Lighting', 'Audio', 'Rigging', 'Video', 'Venue', 'Power'].map((name) => <option key={name}>{name}</option>)}
      </select>
      <button className="btn" onClick={async () => {
        try {
          const diagram = draw(1200)
          const title = 'Changes since ' + revision.name + (department ? ' · ' + department : '')
          await window.api.savePdf(project.name + '-revision-changes.pdf', fieldPdf(project, [{ title, body: diagram +
            table(['Mark', 'Object', 'Changes'], rows.map((c) => [marks.findIndex((mark) => mark.id === c.id) + 1 || '—', c.name, c.changes.join(' · ')])) }]), true, 'A4')
        } catch (error) { notify(String(error)) }
      }}>Export change sheet…</button>
      <button className="btn" onClick={() => setOverlay(!overlay)}>{overlay ? 'Hide overlay' : 'Show drawing overlay'}</button>
      {overlay && <select aria-label="Overlay view" value={view} onChange={(e) => setView(e.target.value as typeof view)}><option value="rigging">Plan</option><option value="front">Front</option><option value="side">Side</option></select>}
    </div>}
    {message && <p role="status">{message}</p>}
    {revision && overlay && <div><p className="hint">Green is added, red is removed and amber is changed. A dashed line connects an earlier position to its current marker.</p><div className="sheet-preview survey-preview" onClick={(e) => {
      const marked = (e.target as SVGElement).closest('[data-mark-id]')
      if (marked) setDetail(marked.getAttribute('data-mark-id') ?? '')
    }} dangerouslySetInnerHTML={{ __html: draw(960) }} /></div>}
    <div className="btns">{issued && <button className="btn primary" onClick={() => useStore.getState().set({ showTools: 'issue' })}>Prepare reissue…</button>}</div>
    {rows.filter((row) => row.id === detailId).map((row) => <section key={row.id} className="section"><h4>{row.name}</h4><p>{row.changes.join(' · ')}</p><p>Review these outputs for reissue</p><ul>{revisionOutputs(row).map((name) => <li key={name}>{name}</li>)}</ul>
      {row.current && <button className="btn" onClick={() => { const s = useStore.getState(); s.select([row.id]); s.set({ showTools: null, step: 'structural' }); s.frameSelection() }}>Show object</button>}
    </section>)}
    {revision && !changes.length && <p className="hint">No layout or patch changes.</p>}
    <div className="list show-findings">{changes.map((change) =>
      <button key={change.id} className="btn" onClick={() => setDetail(change.id)}><strong>{change.name}</strong>{change.changes.join(' · ')}</button>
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

/** Paperwork: documents to check, issue and hand out. Everything else lives in Planning tools. */
export const PAPERWORK = [
  ['Check & issue', ['preflight', 'revisions', 'issue', 'scale', 'handover']],
  ['Drawings & reports', ['drawings', 'worksheets', 'pixel-map', 'engineer', 'tech-spec', 'rig-changes', 'carbon']],
  ['Crew & logistics', ['pick', 'crew', 'loadin', 'timeline', 'field']]
] as const
const TOOL_GROUPS: [string, string[]][] = [
  ['Venue & drawings', ['resources', 'references', 'venue-drawing', 'survey', 'align', 'drafting', 'finder', 'readings', 'linked-layout', 'roof-options']],
  ['Audience & seating', ['seating-sections', 'sightlines', 'seat-kills', 'egress']],
  ['Rigging & motion', ['motor-cues', 'load-cells', 'kinetics', 'assemblies', 'impact', 'failure']],
  ['Power, cable & signal', ['generator', 'cables', 'audio-patch', 'signals']],
  ['Lighting, video & cameras', ['focus', 'console-link', 'tracking', 'cameras', 'preview']],
  ['Site & safety', ['forecast', 'noise', 'sfx-safety']],
  ['Show day & sharing', ['show-day', 'field-viewer', 'walkthrough', 'crew-planning']],
  ['Show data', ['scripts', 'variants', 'merge', 'restore', 'substitute', 'spec-review', 'structural-data', 'problem-snapshots']]
]
/** Planning tool groups; any tab not listed anywhere lands in "Other" so nothing goes missing. */
export function toolGroups<T extends string>(all: T[]): (readonly [string, readonly T[]])[] {
  const paper = new Set<string>(PAPERWORK.flatMap(([, ids]) => ids))
  const placed = new Set<string>(TOOL_GROUPS.flatMap(([, ids]) => ids))
  const out = TOOL_GROUPS.map(([g, ids]) => [g, ids.filter((id) => (all as string[]).includes(id)) as T[]] as const)
  const other = all.filter((id) => !paper.has(id) && !placed.has(id))
  return other.length ? [...out, ['Other', other] as const] : out
}

export function ShowTools() {
  const tab = useStore((s) => s.showTools)
  const set = useStore((s) => s.set)
  const tabs = { preflight: 'Preflight', revisions: 'Revisions', handover: 'Handover', cables: 'Cable routes',
    pick: 'Pick list', variants: 'Variants', crew: 'Crew & labels', loadin: 'Load-in', field: 'Production details', preview: 'Stage previews', signals: 'Signal schematics', readings: 'Measurements', impact: 'Change impact', failure: 'Failure drills', assemblies: 'Assemblies', merge: 'Merge shows', drafting: 'Drafting', drawings: 'Drawing sheets', worksheets: 'Worksheets & labels', resources: 'Resource browser', references: 'Linked drawings & clashes', finder: 'Find objects', survey: 'Venue survey', restore: 'Restore points', issue: 'Issued packs', substitute: 'Substitute equipment', align: 'Align drawings', scale: 'Print-scale proof', 'crew-planning': 'Crew planning', 'spec-review': 'Equipment specs', 'structural-data': 'Truss and hardware data', 'linked-layout': 'Linked layout', 'roof-options': 'Roof alternatives', 'problem-snapshots': 'Problem snapshots', 'show-day': 'Show-day desk', 'audio-patch': 'Stagebox patch', 'venue-drawing': 'Interpret venue drawings', sightlines: 'Seat view & sightlines', timeline: 'Load-in timeline', engineer: "Engineer's summary", 'rig-changes': 'What changed (revised drawing)', 'focus': 'Focus palettes', 'console-link': 'Console link', generator: 'Generator & distro', tracking: 'Tracking previz', cameras: 'Broadcast cameras', forecast: 'Weather forecast', 'tech-spec': 'Tech spec & rider', 'sfx-safety': 'SFX safety', egress: 'Crowd egress', 'field-viewer': 'Phone field viewer', 'walkthrough': 'VR & AR walk-through', 'load-cells': 'Live load cells', 'motor-cues': 'Motor cues', 'kinetics': 'Kinetic arrays', 'seat-kills': 'Seat kills & access', 'noise': 'Off-site noise', 'seating-sections': 'Seating sections', 'carbon': 'Carbon report', 'pixel-map': 'Pixel maps for content', 'scripts': 'Scripts & plugins' } as const
  type Tab = keyof typeof tabs
  const groups = toolGroups(Object.keys(tabs) as Tab[])
  const paper = PAPERWORK.some(([, ids]) => (ids as readonly string[]).includes(tab ?? ''))
  const list = paper ? PAPERWORK.map(([g, ids]) => [g, ids as readonly Tab[]] as const) : groups
  return <Modal title={paper ? 'Show paperwork' : 'Planning tools'} wide onClose={() => set({ showTools: null })}>
    <div className="tools-layout">
      <nav className="tools-nav" aria-label={paper ? 'Paperwork' : 'Planning tools'}>
        {list.map(([g, ids]) => <div key={g} className="tools-group">
          <div className="tools-group-h">{g}</div>
          {ids.map((id) => <button key={id} className={'tools-item' + (tab === id ? ' on' : '')} aria-current={tab === id ? 'page' : undefined} onClick={() => set({ showTools: id })}>{tabs[id]}</button>)}
        </div>)}
        <button className="tools-switch" onClick={() => set({ showTools: paper ? 'seating-sections' : 'preflight' })}>{paper ? 'Planning tools' : 'Show paperwork'} ›</button>
      </nav>
      <div className="tools-body">
    {tab === 'venue-drawing' && <VenueDrawingReview />}
    {tab === 'sightlines' && <SightlinesPanel />}
    {tab === 'timeline' && <LoadInTimeline />}
    {tab === 'engineer' && <EngineerSummary />}
    {tab === 'rig-changes' && <RigChanges />}
    {tab === 'scripts' && <ScriptsPanel />}
    {tab === 'pixel-map' && <PixelMapPanel />}
    {tab === 'carbon' && <CarbonPanel />}
    {tab === 'seating-sections' && <SeatingSectionsPanel />}
    {tab === 'noise' && <NoisePanel />}
    {tab === 'seat-kills' && <SeatKillsPanel />}
    {tab === 'kinetics' && <KineticsPanel />}
    {tab === 'motor-cues' && <MotorCuesPanel />}
    {tab === 'load-cells' && <LoadCellsPanel />}
    {tab === 'walkthrough' && <WalkthroughPanel />}
    {tab === 'field-viewer' && <FieldViewerPanel />}
    {tab === 'egress' && <EgressPanel />}
    {tab === 'sfx-safety' && <SfxSafetyPanel />}
    {tab === 'tech-spec' && <TechSpecPanel />}
    {tab === 'forecast' && <ForecastPanel />}
    {tab === 'cameras' && <CamerasPanel />}
    {tab === 'tracking' && <TrackingPanel />}
    {tab === 'generator' && <GeneratorPlanPanel />}
    {tab === 'console-link' && <ConsoleLinkPanel />}
    {tab === 'focus' && <FocusPalettes />}
    {tab === 'audio-patch' && <AudioPatch />}
    {tab === 'show-day' && <ShowDayDesk />}
    {tab === 'problem-snapshots' && <ProblemSnapshots />}
    {tab === 'linked-layout' && <LinkedLayout />}
    {tab === 'roof-options' && <RoofAlternatives />}
    {tab === 'spec-review' && <SpecReview />}
    {tab === 'structural-data' && <StructuralCatalogue />}
    {tab === 'crew-planning' && <CrewPlanning />}
    {tab === 'issue' && <IssuePack />}
    {tab === 'substitute' && <Substitution />}
    {tab === 'align' && <AlignDrawing />}
    {tab === 'scale' && <ScaleProof />}
    {tab === 'drafting' && <DraftingTools />}
    {tab === 'finder' && <DraftingTools find />}
    {tab === 'restore' && <RestorePoints />}
    {tab === 'survey' && <VenueSurvey />}
    {tab === 'drawings' && <DrawingSheets />}
    {tab === 'worksheets' && <Worksheets />}
    {tab === 'resources' && <ResourceBrowser />}
    {tab === 'references' && <References />}
    {tab === 'preflight' && <PreflightSummary />}
    {tab === 'revisions' && <Revisions />}
    {tab === 'handover' && <Handover />}
    {tab === 'cables' && <CableRoutes />}
    {tab === 'pick' && <EquipmentPick />}
    {tab === 'variants' && <Variants />}
    {tab === 'crew' && <CrewAndLabels />}
    {tab === 'preview' && <PreviewTools />}
    {tab === 'signals' && <SignalTools />}
    {tab === 'readings' && <MeasurementTools />}
    {tab === 'impact' && <ChangeImpact />}
    {tab === 'failure' && <FailureDrills />}
    {tab === 'assemblies' && <Assemblies />}
    {tab === 'merge' && <SharedMerge />}
    {tab === 'field' && <FieldWork />}
    {tab === 'loadin' && <LoadInTools />}
      </div>
    </div>
  </Modal>
}
