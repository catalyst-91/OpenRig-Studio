import { useState } from 'react'
import { comparePatch, readPatchFile } from '../engine/consoleCompare'
import { checkPatch } from '../engine/patchcheck'
import { useStore } from '../lib/store'
import { Modal } from './ui'

const fields = { fid: 'Fixture ID', mode: 'Mode', position: 'Lighting position', patch: 'DMX patch', pos: 'XYZ position', typeId: 'Fixture model' }

export function ConsoleCompare() {
  const { project, commit, select, set } = useStore()
  const [rows, setRows] = useState<Awaited<ReturnType<typeof readPatchFile>>>([])
  const [message, setMessage] = useState('')
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const comparison = comparePatch(project, rows)
  const load = async () => {
    setBusy(true)
    try {
      const files = await window.api.openFiles([{ name: 'Console patch', extensions: ['mvr', 'csv', 'tsv'] }])
      if (files[0]) {
        const parsed = await readPatchFile(files[0].name, files[0].data)
        setRows(parsed)
        setMessage(parsed.length ? files[0].name + ' · ' + parsed.length + ' fixtures' : 'No fixture rows found.')
      }
    } catch (error) { setMessage('Could not read patch: ' + String(error)) }
    finally { setBusy(false) }
  }
  return <Modal title="Compare console patch" wide onClose={() => set({ showConsoleCompare: false })}>
    <button className="btn primary" disabled={busy} onClick={() => void load()}>{busy ? 'Reading…' : 'Open patch file…'}</button>
    <p className="hint">Compare MVR or CSV without merging the whole file. Matching uses the MVR object ID or a unique fixture ID. A CSV can specify a Previous Fixture ID for renumbering.</p>
    {message && <p role="status">{message}</p>}
    {comparison.length > 0 && <>
      <label className="chk"><input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} /> Show unchanged fixtures</label>
      <div className="production-table"><table><thead><tr><th>Fixture</th><th>Field</th><th>OpenRig</th><th>Incoming</th><th /></tr></thead><tbody>
        {comparison.flatMap(({ row, target, changes, issue }, i) => changes.length && target ? changes.map((c) =>
          <tr key={i + '-' + c.key}><td><button className="btn small" onClick={() => select([target.id])}>{target.fid} · {target.name}</button></td>
            <td>{fields[c.key]}</td><td>{c.current}</td><td>{c.incoming}</td><td>{c.problem || <button className="btn small" onClick={() => {
              const latest = useStore.getState().project
              const changed = { ...latest, objects: latest.objects.map((o) => o.id === target.id && o.kind === 'fixture' ? { ...o, ...c.change } : o) }
              const prior = new Set(checkPatch(latest).issues.filter((x) => x.level === 'error').map((x) => x.text))
              const issue = ['mode', 'patch', 'typeId'].includes(c.key) && checkPatch(changed).issues.find((x) => x.level === 'error' && !prior.has(x.text))
              if (issue) { setMessage(issue.text); return }
              commit((p) => { const existing = p.objects.find((o) => o.id === target.id); if (existing?.kind === 'fixture' && !existing.locked) {
                if (c.change.pos) delete existing.trussMount
                Object.assign(existing, c.change)
              } })
              // Retain the match across a CSV renumbering.
              if (c.key === 'fid') setRows((prev) => prev.map((r, idx) => idx === i ? { ...r, previousId: c.change.fid } : r))
            }}>Accept change</button>}</td></tr>
        ) : issue || showUnchanged ? <tr key={i}><td>Fixture {row.fid}</td><td colSpan={4}>{issue || 'No changes'}</td></tr> : [])}
      </tbody></table></div>
      {!comparison.some((r) => r.changes.length || r.issue) && <p className="hint">No differences.</p>}
    </>}
  </Modal>
}
