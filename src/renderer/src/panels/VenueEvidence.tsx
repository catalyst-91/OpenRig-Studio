import { useState } from 'react'
import type { Underlay } from '../lib/types'
import { useStore } from '../lib/store'
import { parseVenueEvidence } from '../engine/venueEvidence'
import { defaultPower } from '../engine/power'

const categories = {
  plan: 'Plan', elevation: 'Elevation', 'fixture-schedule': 'Fixture schedule', universe: 'Universe layout',
  dmx: 'DMX cable layout', distro: 'Distro patch', 'load-report': 'Load verification reference', electrical: 'Electrical drawing reference'
}

export function VenueEvidence({ sheet }: { sheet: Underlay }) {
  const evidence = sheet.venueEvidence
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  if (!evidence) return null
  const doOcr = async () => {
    const before = useStore.getState().project
    setBusy(true); setStatus('')
    try {
      const text = await window.api.recogniseDrawingText(sheet.image!)
      const result = parseVenueEvidence(sheet.name, text, true)
      if (useStore.getState().project !== before) throw new Error('The project changed while reading this sheet. Try again.')
      useStore.getState().commit((p) => {
        const current = p.underlays.find((u) => u.id === sheet.id)
        if (current) current.venueEvidence = result
      })
      setStatus('Text candidates extracted. Check any missing or uncertain values against the sheet.')
    } catch (error) { setStatus((error as Error).message) } finally { setBusy(false) }
  }
  const rack = evidence.rack ?? []
  const schedule = evidence.schedule ?? []
  const completeRack = !!rack.length && rack.every((entry, i) => entry.outlet === i + 1)
  const duplicate = new Set(schedule.filter((row, i) => schedule.findIndex((other) => other.unit === row.unit) !== i).map((row) => row.unit))
  const valid = schedule.filter((row) => !duplicate.has(row.unit) && row.universe && row.address != null && row.address > 0)
  return <div className="section"><h4>{categories[evidence.kind]}</h4>
    {evidence.kind === 'electrical' && <p className="hint">Keep this sheet as a power reference. Verify circuit locations, supply ratings and distribution with the venue before using them.</p>}
    {evidence.kind === 'load-report' && <p className="hint">Retained as a source document. A historical report cannot set current allowable loads, point approvals or equipment ratings.</p>}
    {evidence.kind === 'dmx' && <p className="hint">Cable paths, lengths and splitter annotations stay visible on the reference sheet. Use the reviewed project patch and connections to create editable runs.</p>}
    {['fixture-schedule', 'universe', 'dmx'].includes(evidence.kind) && <>
      <button className="btn" disabled={!sheet.image || busy || window.api.platform !== 'darwin'} onClick={() => void doOcr()}>{busy ? 'Reading…' : 'Read outlined text locally'}</button>
      {window.api.platform !== 'darwin' && <p className="hint">This platform reads searchable PDF text. The source sheet stays available for manual review of outlined text.</p>}
    </>}
    {evidence.kind === 'distro' && <>
      <p>Physical outlets from the source sheet · {rack.length} found{evidence.breakerA ? ' · Drawing label ' + evidence.breakerA + ' A per outlet' : ''}</p>
      {!!rack.length && <div className="production-table"><table><thead><tr><th>Phase</th><th>Physical outlet</th><th>Reported current</th><th>Listed loads</th></tr></thead><tbody>
        {[...rack].sort((a, b) => a.phase.localeCompare(b.phase) || a.outlet - b.outlet).map((row) => <tr key={row.outlet}>
          <td>{row.phase}</td><td>{row.outlet}</td><td>{row.reportedA == null ? '—' : row.reportedA + ' A'}</td><td>{row.loads.length ? row.loads.join(' · ') : '—'}</td>
        </tr>)}
      </tbody></table></div>}
      {completeRack && <><label className="chk"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)}/>I checked the outlet numbers and phases against the distro.</label>
        <button className="btn" disabled={!reviewed} onClick={() => {
          useStore.getState().commit((p) => { p.power = { ...defaultPower(), ...p.power, distroProfileId: undefined, distroWays: rack.length, distroOutletPhases: rack.map((r) => r.phase) } })
          setStatus('Outlet mapping used for the base distro. Check the breaker and supply settings in Power.')
        }}>Use numbering in power plan</button></>}
    </>}
    {evidence.kind === 'fixture-schedule' && <>
      <p>{schedule.length} candidate rows · {valid.length} unique complete patch rows. Compare the unit IDs with the destination show before accepting.</p>
      {!!schedule.length && <div className="production-table" style={{ maxHeight: 270, overflowY: 'auto' }}><table>
        <thead><tr><th>Unit</th><th>Model</th><th>Position</th><th>U</th><th>DMX</th><th>Circuit</th></tr></thead><tbody>
          {schedule.map((row, i) => <tr key={i}><td>{row.unit}{duplicate.has(row.unit) && ' (duplicate)'}</td><td>{row.equipment}</td><td>{row.position}</td>
            <td>{row.universe ?? 'Review'}</td><td>{row.address ?? 'Review'}</td><td>{row.circuit}</td></tr>)}
        </tbody></table></div>}
      <button className="btn" disabled={!valid.length} onClick={async () => {
        try {
          const csv = ['Fixture ID,Universe,Address', ...valid.map((row) => [row.unit, row.universe, row.address].join(','))].join('\r\n')
          if (await window.api.saveFile(sheet.name.replace(/\.pdf.*$/i, '') + '-patch-candidates.csv', [{ name: 'Patch review CSV', extensions: ['csv'] }], csv))
            setStatus('Saved candidates. Review the CSV under Console Export → Console round-trip review.')
        } catch (error) { setStatus((error as Error).message) }
      }}>Export complete candidates for review…</button>
    </>}
    {!!evidence.cableCounts?.length && <div className="production-table"><table><thead><tr><th>DMX length</th><th>Allocated</th><th>Spare</th><th>Total</th></tr></thead><tbody>
      {evidence.cableCounts.map((c, i) => <tr key={i}><td>{c.sizeM} m</td><td>{c.allocated ?? 'Review'}</td><td>{c.spare ?? 'Review'}</td><td>{c.total ?? 'Review'}</td></tr>)}
    </tbody></table></div>}
    {evidence.kind === 'universe' && !!evidence.universes?.length && <ul>{evidence.universes.map((row, i) => <li key={i}>Universe {row.number ?? 'number needs review'} · {row.purpose}</li>)}</ul>}
    {status && <p role="status">{status}</p>}
  </div>
}
