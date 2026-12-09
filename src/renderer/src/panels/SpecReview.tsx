import { useMemo, useState } from 'react'
import { hasSpecUpdate, previewSpecUpdate, specDifferences, specLabel, specReviewRows } from '../engine/specReview'
import { parseGdtf } from '../library/gdtf'
import { saveRestorePoint } from '../lib/restorePoints'
import { useStore } from '../lib/store'
import type { FixtureType } from '../lib/types'
import { Field } from './ui'
import { SpecLookupSummary } from './SpecLookupSummary'

const labels = { fixture: 'Fixture', speaker: 'Speaker and frame', truss: 'Truss', led: 'LED panel and hardware' }

export function SpecReview() {
  const p = useStore((s) => s.project)
  const { userSpeakers, gdtfFiles } = useStore((s) => s.library)
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState('')
  const [matchedFile, setMatchedFile] = useState<FixtureType>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const rows = useMemo(() => specReviewRows(p, userSpeakers, gdtfFiles, matchedFile), [p, userSpeakers, gdtfFiles, matchedFile])
  const filtered = rows.filter((row) => !filter || row.current.kind === filter)
  const active = filtered.find((row) => row.key === selected) ?? filtered[0]
  const differs = active && hasSpecUpdate(active)
  const preview = useMemo(() => active && previewSpecUpdate(p, active, userSpeakers), [active, p, userSpeakers])
  const differences = active ? specDifferences(active) : []
  const usedBy = active ? p.objects.filter((o) => active.ids.includes(o.id)).map((o) => o.name) : []
  return <section className="section"><h4>Equipment spec review</h4>
    <p className="hint">The project keeps its equipment figures until you apply an update. Compare with the current library or open a revised GDTF for a matching fixture.</p>
    <SpecLookupSummary />
    <div className="btns">
      <button className="btn" disabled={busy} onClick={async () => {
        setBusy(true); setMessage('')
        try {
          const [file] = await window.api.openFiles([{ name: 'Revised GDTF', extensions: ['gdtf'] }])
          if (!file) return
          const incoming = await parseGdtf(file.data, file.path)
          setMatchedFile(incoming)
          const match = specReviewRows(p, userSpeakers, [], incoming).find((row) => row.proposed?.kind === 'fixture' && row.proposed.fixture === incoming)
          if (match) { setFilter('fixture'); setSelected(match.key); setMessage('Opened ' + file.name + ' for review.') }
          else setMessage('The GDTF does not match a fixture in this project.')
        } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
      }}>Open revised GDTF…</button>
      {matchedFile && <button className="btn" onClick={() => setMatchedFile(undefined)}>Close revised file</button>}
      <span>{rows.filter(hasSpecUpdate).length} updates available</span>
    </div>
    <Field label="Equipment category"><select value={filter} onChange={(e) => { setFilter(e.target.value); setSelected('') }}>
      <option value="">All categories</option>{Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></Field>
    <Field label="Project equipment"><select value={active?.key ?? ''} onChange={(e) => setSelected(e.target.value)}>
      {!filtered.length && <option value="">No matching equipment</option>}
      {filtered.map((row) => <option key={row.key} value={row.key}>{specLabel(row.current)} · {row.ids.length} placed · {hasSpecUpdate(row) ? 'Update available' : row.proposed ? 'Current' : 'Project only'}</option>)}
    </select></Field>
    {active && <>
      <p>{active.sourceCopy} · {usedBy.length} objects. {differs ? 'Review the proposed changes below.' : active.proposed ? 'The available specification matches.' : 'No matching library or GDTF revision is available.'}</p>
      <details><summary>Placed equipment</summary><p>{usedBy.join(', ')}</p></details>
      {active.current.kind === 'fixture' && <p className="hint">Project figures: {active.current.fixture.weightKg} kg · {active.current.fixture.powerW ?? '—'} W · {active.current.fixture.modes.map((mode) => mode.name + ' ' + mode.footprint + ' ch').join(', ')}</p>}
      {active.current.kind === 'truss' && <p className="hint">Project figures: {active.current.truss.weightPerM} kg/m · {active.current.truss.allowMoment} kNm · {active.current.truss.allowShear} kN</p>}
      {active.current.kind === 'speaker' && <p className="hint">Project figures: {active.current.speaker.weightKg} kg per cabinet · {active.current.frames.map((frame) => frame.model + ' ' + frame.weightKg + ' kg').join(', ') || 'No pinned frame'}</p>}
      {active.current.kind === 'led' && <p className="hint">Project figures: {active.current.panel.kg} kg per panel · {active.current.panel.maxW} W max</p>}
      {!!differences.length && <div className="production-table"><table><thead><tr><th>Field</th><th>Used by project</th><th>Proposed specification</th></tr></thead><tbody>
        {differences.map((diff) => <tr key={diff.field}><td>{diff.field}</td><td style={{ overflowWrap: 'anywhere' }}>{diff.before}</td><td style={{ overflowWrap: 'anywhere' }}>{diff.after}</td></tr>)}
      </tbody></table></div>}
      {preview && <>
        <p>Project flown weight {preview.before.weight.toFixed(1)} → {preview.after.weight.toFixed(1)} kg · planned power {preview.before.watts.toFixed(0)} → {preview.after.watts.toFixed(0)} W</p>
        {[...preview.errors, ...preview.warnings, ...preview.notes].map((note, i) => <p key={i} className={i < preview.errors.length ? 'bad' : 'warn'}>{note}</p>)}
        <button className="btn primary" disabled={busy || !!preview.errors.length} onClick={async () => {
          setBusy(true)
          try {
            await saveRestorePoint(p, 'Before equipment specification update')
            const store = useStore.getState()
            if (store.project !== p) throw new Error('The project changed. Review the specification again.')
            store.commit((draft) => {
              draft.objects = preview.next.objects
              draft.fixtureTypes = preview.next.fixtureTypes
              ;(draft.specHistory ??= []).push(preview.history)
            })
            setMessage('Updated ' + usedBy.length + ' placed objects. Review the structural and power checks before issuing.')
          } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
        }}>Apply to {usedBy.length} placed objects</button>
      </>}
    </>}
    {!!p.specHistory?.length && <details><summary>Accepted revisions</summary><ul>{[...p.specHistory].reverse().map((change, i) =>
      <li key={i}>{new Date(change.at).toLocaleString()} · {change.label} · {change.objects.length} objects</li>)}</ul></details>}
    <p role="status">{message}</p>
  </section>
}
