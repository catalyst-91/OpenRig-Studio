import { useState } from 'react'
import { analyse } from '../engine/analysis'
import { canAnchor, createLinks, previewLinkedLayout, type LayoutEdit, type LinkMode } from '../engine/linkedLayout'
import { roofOptions } from '../engine/roofOptions'
import { HOIST_TYPES } from '../library/builtin'
import { uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, MM, Num } from './ui'

const modes: Record<LinkMode, string> = { offset: 'Keep relative position', centre: 'Centre across width', edge: 'Keep distance from side', width: 'Centre truss and follow width', spread: 'Space fixtures along their chord' }
const mm = (v: number) => Math.round(v * 1000) + ' mm'
const kg = (v: number) => v.toFixed(1) + ' kg'

function apply(base: Project, draft: Project) {
  const store = useStore.getState()
  if (store.project !== base) throw new Error('The show changed. Refresh the preview before applying it.')
  store.commit((p) => { p.objects = draft.objects })
}

export function LinkedLayout() {
  const { project, selection, commit, library } = useStore()
  const anchors = project.objects.filter(canAnchor)
  const [id, setId] = useState(anchors.find((o) => selection.includes(o.id))?.id ?? anchors[0]?.id ?? '')
  const anchor = anchors.find((o) => o.id === id)
  return <section className="section"><h4>Linked layout</h4>
    <p className="hint">Keep screens centred, PA offsets consistent and fixtures spaced on their chords. Edit an anchor here to preview the changes before applying them.</p>
    <Field label="Anchor"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose an anchor</option>{anchors.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
    {anchor && <LinkEditor key={id} anchor={anchor} project={project} selection={selection} commit={commit} speakers={library.userSpeakers} />}
  </section>
}

function LinkEditor({ anchor, project, selection, commit, speakers }: {
  anchor: Extract<Project['objects'][number], {kind: 'truss' | 'box'}>
  project: Project; selection: string[]; commit: ReturnType<typeof useStore.getState>['commit']; speakers: ReturnType<typeof useStore.getState>['library']['userSpeakers']
}) {
  const [edit, setEdit] = useState<LayoutEdit>({ pos: anchor.pos, yaw: anchor.rot.z, width: anchor.kind === 'truss' ? anchor.length : anchor.size.x,
    depth: anchor.kind === 'box' ? anchor.size.y : undefined, height: anchor.kind === 'box' ? anchor.size.z : undefined, inset: .25 })
  const [target, setTarget] = useState('')
  const [mode, setMode] = useState<LinkMode>('offset')
  const [preview, setPreview] = useState<{base: Project; draft: Project; warnings: string[]} | null>(null)
  const [status, setStatus] = useState('')
  const update = (part: Partial<LayoutEdit>) => { setEdit({ ...edit, ...part }); setPreview(null) }
  const run = (fn: () => void) => { setStatus(''); try { fn() } catch (e) { setStatus((e as Error).message) } }
  const link = (targets: string[]) => run(() => {
    const links = createLinks(project, anchor.id, targets, mode, uid)
    commit((p) => { p.layoutLinks = links })
    setPreview(null)
  })
  const old = new Map(project.objects.map((o) => [o.id, JSON.stringify(o)]))
  const changes = preview?.draft.objects.filter((o) => old.get(o.id) !== JSON.stringify(o)) ?? []
  return <>
    <div className="cols2">
      <Field label="Follower"><select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose an object</option>{project.objects.filter((o) => o.id !== anchor.id && o.kind !== 'hoist').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      <Field label="Link behaviour"><select value={mode} onChange={(e) => setMode(e.target.value as LinkMode)}>{Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    </div>
    <div className="btns"><button className="btn" disabled={!target} onClick={() => link([target])}>Link follower</button><button className="btn" disabled={!selection.some((id) => id !== anchor.id)} onClick={() => link(selection)}>Link scene selection</button></div>
    {(project.layoutLinks ?? []).filter((l) => l.anchor === anchor.id).map((l) => <div className="row" key={l.id}>
      <span>{project.objects.find((o) => o.id === l.target)?.name ?? 'Missing object'} · {modes[l.mode]}</span>
      <button className="btn small" onClick={() => { commit((p) => { p.layoutLinks = p.layoutLinks?.filter((item) => item.id !== l.id) }); setPreview(null) }}>Unlink</button>
    </div>)}
    <h4>Preview anchor edit</h4>
    <div className="cols2">
      <Field label={anchor.kind === 'truss' ? 'Truss length' : 'Width'}><MM value={edit.width} onChange={(width) => update({ width })}/></Field>
      {edit.depth != null && <Field label="Depth"><MM value={edit.depth} onChange={(depth) => update({ depth })}/></Field>}
      {edit.height != null && <Field label="Height"><MM value={edit.height} onChange={(height) => update({ height })}/></Field>}
      {(['x', 'y', 'z'] as const).map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={edit.pos[axis]} onChange={(v) => update({pos: {...edit.pos, [axis]: v}})}/></Field>)}
      <Field label="Plan rotation"><Num unit="°" value={edit.yaw} onChange={(yaw) => update({ yaw })}/></Field>
      <Field label="Fixture spacing inset"><MM value={edit.inset} onChange={(inset) => update({ inset })}/></Field>
    </div>
    <button className="btn" onClick={() => run(() => {
      setPreview(null)
      const draft = previewLinkedLayout(project, anchor.id, edit)
      const existing = new Set(analyse(project, speakers).warnings.map((w) => w.id + ':' + w.text))
      const warnings = analyse(draft, speakers).warnings.filter((w) => w.level !== 'info' && !existing.has(w.id + ':' + w.text)).map((w) => w.text)
      setPreview({ base: project, draft, warnings })
    })}>Preview changes</button>
    {preview && <><p>{changes.length} objects would change.</p><ul>{changes.map((o) => <li key={o.id}>{o.name} · X {mm(o.pos.x)}, Y {mm(o.pos.y)}, Z {mm(o.pos.z)}{o.trussMount && ' · station ' + mm(o.trussMount.station)}</li>)}</ul>
      {preview.warnings.map((w, i) => <p key={i} className="warn">{w}</p>)}
      <button className="btn primary" disabled={project !== preview.base || !changes.length} onClick={() => run(() => { apply(preview.base, preview.draft); setPreview(null); setStatus('Linked layout applied.') })}>Apply preview</button></>}
    {status && <p role="status">{status}</p>}
  </>
}

export function RoofAlternatives() {
  const { project, selection, library } = useStore()
  const beams = project.objects.filter((o) => o.kind === 'truss' && canAnchor(o))
  const initial = beams.find((o) => selection.includes(o.id)) ?? beams[0]
  const [id, setId] = useState(initial?.id ?? '')
  const [trim, setTrim] = useState(initial?.pos.z ?? 0)
  const [motor, setMotor] = useState('h500-d8p')
  const [preview, setPreview] = useState<{base: Project; report: ReturnType<typeof roofOptions>} | null>(null)
  const [status, setStatus] = useState('')
  return <section className="section"><h4>House roof point alternatives</h4>
    <p className="hint">Compare direct motor pairs along a straight truss. Enter trim at the truss centreline. Existing motors keep their type. Confirm point ratings, load paths and motor travel with the venue before use.</p>
    <div className="cols2">
      <Field label="Truss"><select value={id} onChange={(e) => { setId(e.target.value); setTrim(beams.find((o) => o.id === e.target.value)?.pos.z ?? 0); setPreview(null) }}><option value="">Choose truss</option>{beams.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      <Field label="Centreline trim"><MM value={trim} onChange={(v) => { setTrim(v); setPreview(null) }}/></Field>
      <Field label="New motor type"><select value={motor} onChange={(e) => { setMotor(e.target.value); setPreview(null) }}>{HOIST_TYPES.filter((o) => o.id !== 'tower-gs' && o.id !== 'deadhang').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
    </div>
    <button className="btn" disabled={!id} onClick={() => {
      setPreview(null); setStatus('')
      try { setPreview({ base: project, report: roofOptions(project, id, trim, motor, library.userSpeakers) }) }
      catch (error) { setStatus((error as Error).message) }
    }}>Compare point pairs</button>
    {preview && <>
      <p>{preview.report.eligible} reviewed points on centreline · {preview.report.options.length} of {preview.report.pairCount} pairs checked</p>
      {preview.report.incomplete.length > 0 && <p className="warn">Site review needed for {preview.report.incomplete.map((row) => row.point.label).join(', ')}. Confirm roof elevation and maximum load.</p>}
      {!preview.report.options.length && <p className="hint">No eligible point pairs at this truss. Check the house point positions, heights and capacities.</p>}
      {preview.report.options.map((option) => <article key={option.id} className="section">
        <h4>{option.picks.map((pick) => pick.name).join(' + ')}</h4>
        <p>Trim {mm(trim)} · truss utilisation {Number.isFinite(option.utilisation) ? Math.round(option.utilisation * 100) + '%' : 'unavailable'}</p>
        <ul>{option.picks.map((pick) => <li key={pick.station}>{pick.name} · station {mm(pick.station)} · roof at {mm(pick.pos.z)} · {pick.motor} · chain {mm(pick.chain)} · reaction {kg(pick.reaction)} · estimated roof demand {kg(pick.demand)} / {kg(pick.limit)}</li>)}</ul>
        {[...option.errors, ...option.warnings].map((message, i) => <p key={i} className={i < option.errors.length ? 'bad' : 'warn'}>{message}</p>)}
        <button className="btn" disabled={!!option.errors.length || project !== preview.base} onClick={() => {
          try { apply(preview.base, option.draft); setPreview(null); setStatus('Roof pair applied.') } catch (error) { setStatus((error as Error).message) }
        }}>Use this pair</button>
      </article>)}
    </>}
    {status && <p role="status">{status}</p>}
  </section>
}
