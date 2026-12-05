import { useMemo, useState } from 'react'
import type { Analysis } from '../engine/analysis'
import { hardwareSchedule } from '../engine/hardwareSchedule'
import { useStore } from '../lib/store'

export function HardwareSchedulePanel({ analysis }: { analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const rows = useMemo(() => hardwareSchedule(project, analysis), [project, analysis])
  const [onlyReview, setOnlyReview] = useState(false)
  const shown = onlyReview ? rows.filter((row) => row.status !== 'Review recorded') : rows
  const outstanding = rows.filter((row) => row.status !== 'Review recorded').length

  return <details className="sheet">
    <summary><strong>Rigging Hardware Schedule</strong> · {rows.length} entries · {outstanding} to review</summary>
    <p>Enter the fitted part number and its manufacturer document or certificate. Record your review once you’ve checked both against the drawing.</p>
    {!rows.length ? <p>No rigging hardware has been scheduled.</p> : <>
      <label className="chk"><input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} /> Show entries needing review</label>
      <table className="rep hardware-schedule">
        <thead><tr><th>Hardware and location</th><th>Part</th><th>Source / certificate</th><th>Review status</th></tr></thead>
        <tbody>{shown.map((row) => <tr key={row.key}>
          <td><strong>{row.description}</strong><br />{row.location}<br /><small>{row.notes}</small></td>
          {(['part', 'reference'] as const).map((field) => <td key={field}>
            <input key={row[field]} aria-label={(field === 'part' ? 'Part for ' : 'Reference for ') + row.location}
              maxLength={100} defaultValue={row[field]} onBlur={(e) => {
                const value = e.target.value.trim()
                if (value === row[field]) return
                commit((p) => {
                  const schedule = p.riggingHardware ??= {}
                  const reviews = schedule.reviews ??= {}
                  const checkedAgainst = reviews[row.key]?.checkedAgainst
                  reviews[row.key] = { part: row.part, reference: row.reference, checkedAgainst, [field]: value }
                })
              }} />
          </td>)}
          <td>{row.status}
            <div className="btns">
              <button className="btn small" disabled={!row.canVerify} onClick={() => commit((p) => {
                const schedule = p.riggingHardware ??= {}
                const reviews = schedule.reviews ??= {}
                reviews[row.key] = { part: row.part, reference: row.reference,
                  checkedAgainst: row.status === 'Review recorded' ? undefined : row.signature }
              })}>{row.status === 'Review recorded' ? 'Clear review' : 'Record review'}</button>
              {row.manualShackle && <button className="btn small" onClick={() => commit((p) => {
                const schedule = p.riggingHardware
                if (!schedule) return
                schedule.shackles = schedule.shackles?.filter((item) => item.id !== row.manualShackle)
                if (schedule.reviews) delete schedule.reviews[row.key]
              })}>Remove shackle</button>}
            </div>
          </td>
        </tr>)}</tbody>
      </table>
      {!shown.length && <p>No entries need review.</p>}
    </>}
  </details>
}
