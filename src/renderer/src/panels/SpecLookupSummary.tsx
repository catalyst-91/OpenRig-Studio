// Import summary for fixture spec lookups: what was resolved, what needs a person, what is unknown, and where
// every figure came from. Accepting or pinning a figure is one undo step and is recorded in the spec history.
import { useMemo, useState } from 'react'
import { forgetLookups, useSpecImport, type SpecImportItem } from '../lib/fixtureAutoSpecs'
import { productIdentityKey } from '../lib/specLookup'
import { useStore } from '../lib/store'
import type { FixtureType } from '../lib/types'
import { sourceName, type FieldRecord } from '../engine/fixtureSpecs'

const STATE_LABEL: Record<SpecImportItem['state'], string> = { queued: 'Queued', looking: 'Looking up', resolved: 'Resolved', 'needs-review': 'Needs review', unavailable: 'Unavailable' }
const STATE_CLASS: Record<SpecImportItem['state'], string> = { queued: '', looking: '', resolved: 'ok', 'needs-review': 'warn', unavailable: 'bad' }
const FIELD_LABEL: Record<string, string> = { maxMainsW: 'Max mains input', typicalW: 'Typical input', powerConsumptionW: 'Power consumption', va: 'Apparent power',
  currentA: 'Current', powerFactor: 'Power factor', lampW: 'Lamp / LED rating', weightKg: 'Weight' }

const supply = (f: FieldRecord) => f.volts ? f.volts + ' V' + (f.hz ? ' ' + f.hz + ' Hz' : '') : f.voltageRangeV ? f.voltageRangeV.join('–') + ' V' : ''

export function SpecLookupSummary() {
  const p = useStore((s) => s.project)
  const online = useStore((s) => s.ui.onlineSpecLookup)
  const setUi = useStore((s) => s.setUi)
  const live = useSpecImport((s) => s.items)
  const [open, setOpen] = useState('')
  const rows = useMemo(() => {
    const placed = new Set(p.objects.flatMap((o) => o.kind === 'fixture' && !o.effectFixtureFor ? [o.typeId] : []))
    const byKey = new Map<string, { key: string; name: string; types: FixtureType[]; state: SpecImportItem['state']; issues: string[]; notes: string[] }>()
    for (const id of placed) {
      const f = p.fixtureTypes[id]
      if (!f || f.source === 'generic') continue
      const k = productIdentityKey(f)
      const item = live[k]
      const row = byKey.get(k) ?? { key: k, name: f.manufacturer + ' ' + f.name, types: [], state: item?.state ?? f.specStatus?.state ?? 'queued', issues: item?.issues ?? f.specStatus?.issues ?? [], notes: item?.notes ?? [] }
      row.types.push(f)
      byKey.set(k, row)
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [p, live])
  const count = (s: SpecImportItem['state']) => rows.filter((r) => r.state === s).length
  const commit = useStore((s) => s.commit)

  const accept = (types: FixtureType[]) => commit((d) => {
    const at = new Date().toISOString(), changes: string[] = []
    for (const t of types) {
      const f = d.fixtureTypes[t.id], pr = f?.specStatus?.proposed
      if (!f || !pr) continue
      if (pr.powerW !== undefined) { changes.push('power ' + (f.powerW ?? '—') + ' → ' + pr.powerW + ' W'); f.powerW = pr.powerW; f.autoPowerSource = 'Accepted in Spec Review'; f.specPinned = f.specPinned?.filter((x) => x !== 'powerW') }
      if (pr.weightKg !== undefined) { changes.push('weight ' + f.weightKg + ' → ' + pr.weightKg + ' kg'); f.weightKg = pr.weightKg; f.weightEstimated = false; f.autoWeightSource = 'Accepted in Spec Review'; f.specPinned = f.specPinned?.filter((x) => x !== 'weightKg') }
      for (const r of Object.values(f.specFields ?? {})) if (r.review === 'needs-review') r.review = 'applied'
      f.specStatus = { ...f.specStatus!, state: 'resolved', issues: [], proposed: undefined, at }
    }
    if (changes.length) (d.specHistory ??= []).push({ at, label: 'Accepted source-backed specs: ' + types[0].manufacturer + ' ' + types[0].name, from: 'Project values', to: [...new Set(changes)].join(', '),
      objects: d.objects.filter((o) => o.kind === 'fixture' && types.some((t) => t.id === o.typeId)).map((o) => o.id) })
  })
  const pin = (types: FixtureType[]) => commit((d) => {
    const at = new Date().toISOString()
    for (const t of types) {
      const f = d.fixtureTypes[t.id]
      if (!f) continue
      f.specPinned = [...new Set([...(f.specPinned ?? []), ...(f.powerW ? ['powerW' as const] : []), ...(f.weightKg && !f.weightEstimated ? ['weightKg' as const] : [])])]
      if (f.specStatus) f.specStatus = { ...f.specStatus, state: 'resolved', issues: ['Show values pinned by hand: ' + (f.powerW ?? '—') + ' W, ' + f.weightKg + ' kg.'], proposed: undefined, at }
    }
    ;(d.specHistory ??= []).push({ at, label: 'Pinned show values: ' + types[0].manufacturer + ' ' + types[0].name, from: 'Lookup proposal', to: 'Kept project values',
      objects: d.objects.filter((o) => o.kind === 'fixture' && types.some((t) => t.id === o.typeId)).map((o) => o.id) })
  })
  const again = (types: FixtureType[]) => {
    forgetLookups(types.map((t) => t.id))
    commit((d) => { for (const t of types) if (d.fixtureTypes[t.id]) delete d.fixtureTypes[t.id].specStatus })
  }

  return <div className="spec-lookups">
    <h4>Fixture spec lookups</h4>
    <p className="hint">Placed and imported fixtures are checked against the verified catalogue{online ? ', the manufacturer’s own website' : ''} and GDTF. Values backed by a source fill missing figures automatically; anything that disagrees or might be a different variant waits here. Unknown figures stay unknown.</p>
    <label className="chk"><input type="checkbox" checked={online} onChange={(e) => setUi({ onlineSpecLookup: e.target.checked })} /> Look up missing specs on manufacturer websites (sends the product name only)</label>
    <p><span className="ok">{count('resolved')} resolved</span> · <span className="warn">{count('needs-review')} need review</span> · <span className="bad">{count('unavailable')} unavailable</span>
      {count('queued') + count('looking') > 0 && <> · {count('queued') + count('looking')} in progress</>}</p>
    {!!rows.length && <div className="production-table"><table><thead><tr><th>Product</th><th>Status</th><th>Project figures</th><th></th></tr></thead><tbody>
      {rows.map((r) => {
        const f = r.types[0], proposed = f.specStatus?.proposed
        return <tr key={r.key}>
          <td>{r.name}{r.types.length > 1 && <span className="hint"> · {r.types.length} profiles</span>}</td>
          <td className={STATE_CLASS[r.state]}>{STATE_LABEL[r.state]}{r.issues.map((i, n) => <div key={n} className="hint">{i}</div>)}</td>
          <td>{f.powerW ?? '—'} W{f.specPinned?.includes('powerW') ? ' (pinned)' : ''} · {f.weightEstimated ? 'est. ' : ''}{f.weightKg} kg{f.specPinned?.includes('weightKg') ? ' (pinned)' : ''}</td>
          <td><div className="btns">
            {proposed && <button className="btn primary" onClick={() => accept(r.types)}>Use {[proposed.powerW !== undefined && proposed.powerW + ' W', proposed.weightKg !== undefined && proposed.weightKg + ' kg'].filter(Boolean).join(' · ')}</button>}
            {r.state === 'needs-review' && <button className="btn" onClick={() => pin(r.types)}>Keep project values</button>}
            {(r.state === 'unavailable' || r.state === 'needs-review' || r.state === 'resolved') && <button className="btn" onClick={() => again(r.types)}>Look up again</button>}
            <button className="btn" onClick={() => setOpen(open === r.key ? '' : r.key)}>{open === r.key ? 'Hide sources' : 'Sources'}</button>
          </div></td>
        </tr>
      })}
    </tbody></table></div>}
    {(() => {
      const r = rows.find((x) => x.key === open)
      if (!r) return null
      const fields = Object.values(r.types[0].specFields ?? {})
      return <div>
        <h4>Sources for {r.name}</h4>
        {r.notes.map((n, i) => <p key={i} className="hint">{n}</p>)}
        {!fields.length ? <p className="hint">No source-backed figures were found. The project figures are kept as entered.</p> :
          <div className="production-table"><table><thead><tr><th>Field</th><th>Value</th><th>Supply</th><th>Source</th><th>Retrieved</th><th>State</th></tr></thead><tbody>
            {fields.sort((a, b) => a.field.localeCompare(b.field)).map((x, i) => <tr key={i}>
              <td>{FIELD_LABEL[x.field] ?? x.field}{x.basis && x.basis !== 'net' ? ' (' + x.basis + ')' : ''}</td>
              <td>{x.value}{x.unit ? ' ' + x.unit : ''}</td>
              <td>{supply(x) || '—'}</td>
              <td style={{ overflowWrap: 'anywhere' }}>{x.source.url?.startsWith('https://') ? <a href={x.source.url} target="_blank" rel="noreferrer">{sourceName(x.source)}</a> : sourceName(x.source)}
                {x.source.page ? ' · p.' + x.source.page : ''}{x.source.label ? ' · “' + x.source.label + '”' : ''}{x.source.revision ? ' · rev ' + x.source.revision : ''}
                {x.source.scope && <div className="hint">{x.source.scope}</div>}</td>
              <td>{x.source.retrieved ?? '—'}</td>
              <td>{x.review === 'applied' ? 'Used' : x.review === 'needs-review' ? 'Needs review' : x.review === 'pinned' ? 'Pinned' : 'Not used'}</td>
            </tr>)}
          </tbody></table></div>}
      </div>
    })()}
  </div>
}
