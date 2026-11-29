import { useState } from 'react'
import { compareFocus, comparePatch, readConsoleFile, vectorText } from '../engine/consoleCompare'
import { validateDraft } from '../engine/drafting'
import { focusUuid } from '../export/console'
import { makeFocus, useStore } from '../lib/store'
import { Modal } from './ui'

const fields = { fid: 'Fixture ID', mode: 'Mode', position: 'Lighting position', patch: 'DMX patch', pos: 'XYZ position', typeId: 'Fixture model', focusId: 'Focus assignment' }

export function ConsoleCompare() {
  const { project, commit, select, set } = useStore()
  const [rows, setRows] = useState<Awaited<ReturnType<typeof readConsoleFile>>['rows']>([])
  const [focuses, setFocuses] = useState<Awaited<ReturnType<typeof readConsoleFile>>['focuses']>([])
  const [message, setMessage] = useState('')
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const comparison = comparePatch(project, rows)
  const focusComparison = compareFocus(project, focuses)
  const load = async () => {
    setBusy(true)
    try {
      const files = await window.api.openFiles([{ name: 'Console patch', extensions: ['mvr', 'csv', 'tsv'] }])
      if (files[0]) {
        const parsed = await readConsoleFile(files[0].name, files[0].data)
        setRows(parsed.rows); setFocuses(parsed.focuses)
        setMessage(files[0].name + ' · ' + parsed.rows.length + ' fixtures · ' + parsed.focuses.length + ' focus points')
      }
    } catch (error) { setMessage('Could not read patch: ' + String(error)) }
    finally { setBusy(false) }
  }
  return <Modal title="Console round-trip review" wide onClose={() => set({ showConsoleCompare: false })}>
    <button className="btn primary" disabled={busy} onClick={() => void load()}>{busy ? 'Reading…' : 'Open console export…'}</button>
    <p className="hint">Compare MVR or CSV without merging the whole file. Matching uses the MVR object ID or a unique fixture ID. A CSV can specify a Previous Fixture ID for renumbering. MVR also carries focus point names and positions.</p>
    {message && <p role="status">{message}</p>}
    {!!focusComparison.length && <div className="production-table"><h4>Focus points</h4><table><thead><tr><th>OpenRig</th><th>Incoming</th><th>Review</th></tr></thead><tbody>
      {focusComparison.map(({ target, incoming, changes, issue }, index) => <tr key={index}>
        <td>{target ? target.name + ' · ' + vectorText(target.pos) : 'New focus point'}</td>
        <td>{incoming.name}{incoming.pos ? ' · ' + vectorText(incoming.pos) : ''}</td>
        <td>{issue || (target ? Object.keys(changes).length ? <button className="btn small" onClick={() => commit((p) => {
          const focus = p.objects.find((o) => o.id === target.id)
          if (focus?.kind === 'focus' && !focus.locked) Object.assign(focus, changes)
        })}>Accept focus change</button> : 'Unchanged' : incoming.pos ? <button className="btn small" onClick={() => {
          const focus = makeFocus(incoming.pos!, incoming.name)
          focus.consoleUuid = incoming.uuid
          if (!useStore.getState().project.objects.some((o) => o.id === focus.id || (o.kind === 'focus' && focusUuid(o) === focusUuid(focus)))) commit((p) => { p.objects.push(focus) })
          else setMessage('The imported focus ID is already in use.')
        }}>Add focus point</button> : 'No focus coordinates')}</td>
      </tr>)}
    </tbody></table></div>}
    {comparison.length > 0 && <>
      <label className="chk"><input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} /> Show unchanged fixtures</label>
      <div className="production-table"><table><thead><tr><th>Fixture</th><th>Field</th><th>OpenRig</th><th>Incoming</th><th /></tr></thead><tbody>
        {comparison.flatMap(({ row, target, changes, issue }, i) => changes.length && target ? changes.map((c) =>
          <tr key={i + '-' + c.key}><td><button className="btn small" onClick={() => select([target.id])}>{target.fid} · {target.name}</button></td>
            <td>{fields[c.key]}</td><td>{c.current}</td><td>{c.incoming}</td><td>{c.problem || <button className="btn small" onClick={() => {
              const latest = useStore.getState().project
              const draft = structuredClone(latest)
              const existing = draft.objects.find((o) => o.id === target.id)
              if (existing?.kind !== 'fixture' || existing.locked) { setMessage('The fixture is missing or locked.'); return }
              if (c.change.pos) delete existing.trussMount
              Object.assign(existing, c.change)
              try {
                validateDraft(latest, draft)
                commit((p) => { p.objects = draft.objects })
              } catch (e) { setMessage((e as Error).message); return }
              // Retain the match across a CSV renumbering.
              if (c.key === 'fid') setRows((prev) => prev.map((r, idx) => idx === i ? { ...r, previousId: c.change.fid } : r))
            }}>Accept change</button>}</td></tr>
        ) : issue || showUnchanged ? <tr key={i}><td>Fixture {row.fid}</td><td colSpan={4}>{issue || 'No changes'}</td></tr> : [])}
      </tbody></table></div>
      {!comparison.some((r) => r.changes.length || r.issue) && <p className="hint">No differences.</p>}
    </>}
  </Modal>
}
