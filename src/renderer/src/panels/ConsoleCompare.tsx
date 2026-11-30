import { useEffect, useState } from 'react'
import { applyConsoleChanges, compareFocus, comparePatch, readConsoleFile, vectorText } from '../engine/consoleCompare'
import { focusUuid } from '../export/console'
import { makeFocus, useStore } from '../lib/store'
import { Modal } from './ui'

const fields = { fid: 'Fixture ID', mode: 'Mode', position: 'Lighting position', patch: 'DMX patch', pos: 'XYZ position', typeId: 'Fixture model', focusId: 'Focus assignment' }

export interface ConsoleUpdateFile { name: string; data: Uint8Array }

export function ConsoleCompare({ incoming, onClose }: { incoming?: ConsoleUpdateFile; onClose?: () => void } = {}) {
  const { project, commit, select, set } = useStore()
  const [rows, setRows] = useState<Awaited<ReturnType<typeof readConsoleFile>>['rows']>([])
  const [focuses, setFocuses] = useState<Awaited<ReturnType<typeof readConsoleFile>>['focuses']>([])
  const [message, setMessage] = useState('')
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [busy, setBusy] = useState(!!incoming)
  const [checked, setChecked] = useState<string[]>([])
  const comparison = comparePatch(project, rows)
  const focusComparison = compareFocus(project, focuses)
  const read = async (file: ConsoleUpdateFile) => {
    const parsed = await readConsoleFile(file.name, file.data)
    setRows(parsed.rows); setFocuses(parsed.focuses); setChecked([])
    setMessage(file.name + ' · ' + parsed.rows.length + ' fixtures · ' + parsed.focuses.length + ' focus points')
  }
  useEffect(() => {
    if (!incoming) return
    setBusy(true)
    void read(incoming).catch((error) => setMessage('Could not read update: ' + String(error))).finally(() => setBusy(false))
  }, [incoming])
  const load = async () => {
    setBusy(true)
    try {
      const [file] = await window.api.openFiles([{ name: 'Console patch', extensions: ['mvr', 'csv', 'tsv'] }])
      if (file) await read(file)
    } catch (error) { setMessage('Could not read patch: ' + String(error)) }
    finally { setBusy(false) }
  }
  const keyFor = (id: string, key: string) => id + '/' + key
  const apply = (keys: string[]) => {
    try {
      const latest = useStore.getState().project
      const current = comparePatch(latest, rows)
      const updates = current.flatMap(({ target, changes, issue }, index) => !target || issue ? [] : changes.filter((c) => keys.includes(keyFor(target.id, c.key)) && !c.problem)
        .map((c) => ({ id: target.id, change: c.change, index, key: c.key })))
      if (updates.length !== keys.length) throw new Error('The comparison changed. Review the selected fields again.')
      const draft = applyConsoleChanges(latest, updates)
      commit((p) => { p.objects = draft.objects })
      const numbers = new Map(updates.filter((row) => row.key === 'fid').map((row) => [row.index, row.change.fid]))
      setRows((prev) => prev.map((row, i) => numbers.has(i) ? { ...row, previousId: numbers.get(i) } : row))
      setChecked((prev) => prev.filter((key) => !keys.includes(key)))
      setMessage('Applied ' + updates.length + ' reviewed fixture change(s).')
    } catch (error) { setMessage((error as Error).message) }
  }
  return <Modal title="Console update preview" wide onClose={() => { onClose?.(); set({ showConsoleCompare: false }) }}>
    <button className="btn primary" disabled={busy} onClick={() => void load()}>{busy ? 'Reading…' : 'Open console export…'}</button>
    <p className="hint">Compare MVR or CSV without merging the whole file. Matching uses the MVR object ID or a unique fixture ID. A CSV can specify a Previous Fixture ID for renumbering. MVR also carries focus point names and positions. Select individual fields or apply a checked group together. Mounted fixtures keep their chord and can move only along it.</p>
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
      <button className="btn primary" disabled={!checked.length} onClick={() => apply(checked)}>Apply selected changes ({checked.length})</button>
      <label className="chk"><input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} /> Show unchanged fixtures</label>
      <div className="production-table"><table><thead><tr><th>Fixture</th><th>Field</th><th>OpenRig</th><th>Incoming</th><th /></tr></thead><tbody>
        {comparison.flatMap(({ row, target, changes, issue }, i) => changes.length && target ? changes.map((c) =>
          <tr key={i + '-' + c.key}><td><button className="btn small" onClick={() => select([target.id])}>{target.fid} · {target.name}</button></td>
            <td>{fields[c.key]}</td><td>{c.current}</td><td>{c.incoming}</td><td>{c.problem || <>
              <label className="chk"><input type="checkbox" disabled={target.locked} checked={checked.includes(keyFor(target.id, c.key))}
                onChange={(e) => setChecked((prev) => e.target.checked ? [...prev, keyFor(target.id, c.key)] : prev.filter((key) => key !== keyFor(target.id, c.key)))} />Select {fields[c.key]}</label>
              <button className="btn small" disabled={target.locked} onClick={() => apply([keyFor(target.id, c.key)])}>Accept change</button>
            </>}</td></tr>
        ) : issue || showUnchanged ? <tr key={i}><td>Fixture {row.fid}</td><td colSpan={4}>{issue || 'No changes'}</td></tr> : [])}
      </tbody></table></div>
      {!comparison.some((r) => r.changes.length || r.issue) && <p className="hint">No differences.</p>}
    </>}
  </Modal>
}
