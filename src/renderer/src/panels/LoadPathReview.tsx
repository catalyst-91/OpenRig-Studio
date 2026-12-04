import { useState } from 'react'
import type { Analysis } from '../engine/analysis'
import { connectionSnapshot, loadPaths, reviewChanges } from '../engine/loadPaths'
import { useStore } from '../lib/store'
import type { SceneObj } from '../lib/types'
import { Field } from './ui'

export function LoadPathReview({ object, analysis }: { object: SceneObj; analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const select = useStore((s) => s.select)
  const shown = useStore((s) => s.showLoadPathFor === object.id)
  const set = useStore((s) => s.set)
  const [open, setOpen] = useState(false)
  const record = project.connectionReviews?.[object.id]
  const [reviewer, setReviewer] = useState(record?.reviewer ?? '')
  const [notes, setNotes] = useState(record?.notes ?? '')
  const paths = open ? loadPaths(project, analysis, object.id) : []
  const changed = open && record ? reviewChanges(project, analysis, object.id, record) : []
  const firstIssue = paths.flatMap((path) => path.map((node, depth) => ({ node, depth })))
    .filter(({ node }) => !!node.issue).sort((a, b) => a.depth - b.depth)[0]?.node
  if (object.kind === 'focus') return null
  return <details className="section" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>Load path and connection review</summary>
    {open && <>
      <button className="btn small" aria-pressed={shown} onClick={() => set({ showLoadPathFor: shown ? undefined : object.id })}>
        {shown ? 'Hide load path in viewport' : 'Show load path in viewport'}
      </button>
      {firstIssue && <p className="warn">First flagged connection · {firstIssue.title}. {firstIssue.issue}</p>}
      {!firstIssue && <p className="hint">Showing the modelled route to the supports. Connection reviews record the current layout for comparison.</p>}
      {paths.slice(0, 12).map((path, index) => <ol key={index} className="load-path">
        {path.map((node, depth) => <li key={node.id + ':' + depth}>
          {node.objectId && node.objectId !== object.id
            ? <button className="btn small" onClick={() => select([node.objectId!])}>{node.title}</button>
            : <strong>{node.title}</strong>}
          {node.detail && <small>{node.detail}</small>}
          {node.issue && <small className="warn">{node.issue}</small>}
        </li>)}
      </ol>)}
      {paths.length > 12 && <p className="hint">Showing the first 12 branches. Select a supporting member to follow its route.</p>}
      {record && <p className={changed.length ? 'warn' : 'hint'}>
        {changed.length ? 'Review again · ' + changed.join(', ') : 'Matches the recorded review'}
        {' · ' + record.reviewer + ' · ' + new Date(record.date).toLocaleDateString()}
      </p>}
      <Field label="Reviewed by"><input value={reviewer} onChange={(e) => setReviewer(e.target.value)} /></Field>
      <Field label="Review notes"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="btns">
        <button className="btn" disabled={!reviewer.trim()} onClick={() => {
          const snapshot = connectionSnapshot(project, analysis, object.id)
          commit((p) => {
            (p.connectionReviews ??= {})[object.id] = { name: object.name, reviewer: reviewer.trim(), notes: notes.trim(),
              date: new Date().toISOString(), snapshot }
          })
        }}>{record ? 'Update review baseline' : 'Record connection review'}</button>
        {record && <button className="btn small" onClick={() => commit((p) => { delete p.connectionReviews?.[object.id] })}>Remove record</button>}
      </div>
      <p className="hint">Recorded connections are included in Connection detail sheets. A review record tracks changes to the model and does not grant approval.</p>
    </>}
  </details>
}

export function ConnectionReviewQueue({ analysis }: { analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const select = useStore((s) => s.select)
  const commit = useStore((s) => s.commit)
  const changed = analysis.warnings.filter((w) => w.id && project.connectionReviews?.[w.id] && w.code === 'connection-review')
  if (!changed.length) return null
  return <div className="section"><h4>Connections to review</h4>
    {changed.map((w) => <div className="li" key={w.id}>
      <span>{w.text}</span>
      {project.objects.some((o) => o.id === w.id)
        ? <button className="btn small" onClick={() => select([w.id!])}>Review</button>
        : <button className="btn small" onClick={() => commit((p) => { delete p.connectionReviews?.[w.id!] })}>Clear removed object record</button>}
    </div>)}
  </div>
}
