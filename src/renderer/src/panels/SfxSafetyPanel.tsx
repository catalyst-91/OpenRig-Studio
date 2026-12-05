// SFX safety zones: each effect's distance to the audience, clear height above it and laser beam height.
import { useMemo, useState } from 'react'
import { SFX_NOTES } from '../engine/sfx'
import { defaultZone, sfxSafety, type SfxZone } from '../engine/sfxSafety'
import { fieldPdf, table } from '../export/fieldReports'
import { useStore } from '../lib/store'
import { Num } from './ui'

const KIND = { laser: 'Laser', spark: 'Cold spark', co2: 'CO2', flame: 'Flame', fog: 'Fog', haze: 'Haze', 'low-fog': 'Low fog', confetti: 'Confetti' }

export function SfxSafetyPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const rows = useMemo(() => sfxSafety(project), [project])
  const [status, setStatus] = useState('')
  const putZone = (id: string, patch: Partial<SfxZone>) => commit((p) => {
    const o = p.objects.find((x) => x.id === id)
    if (o && o.kind === 'box') o.sfxZone = { ...(o.sfxZone ?? {}), ...patch }
  })
  const kinds = [...new Set(rows.map((r) => r.kind))]
  const save = async () => {
    const body = table(['Effect', 'Type', 'To audience', 'Safety distance', 'Clear height', 'Clear radius', 'Result'], rows.map((r) => [r.name, KIND[r.kind], r.nearestAudienceM !== undefined ? `${r.nearestAudienceM.toFixed(1)} m` : '—', `${r.zone.audienceM.toFixed(1)} m`, `${r.zone.overheadM.toFixed(1)} m`, `${r.zone.sideM.toFixed(1)} m`, (r.level === 'error' ? 'FAIL: ' : '') + r.text]))
      + '<h2>Notes</h2><ul>' + kinds.map((k) => `<li><b>${KIND[k]}</b>: ${SFX_NOTES[k]}</li>`).join('') + '</ul><p>Planning distances only: the effect supplier\'s figures and the local authority\'s conditions govern.</p>'
    try { const f = await window.api.savePdf(`${project.name} - SFX safety.pdf`, fieldPdf(project, [{ title: 'Special effects safety zones', body }]), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  if (!rows.length) return <section className="section"><h4>SFX safety zones</h4><p className="hint">No effects in the show. Add lasers, sparks, CO2, flames, fog or confetti from the library (Effects) and they are checked here against the audience and everything above them.</p></section>
  return (
    <section className="section">
      <h4>SFX safety zones</h4>
      <p className="hint">Each effect is checked for its horizontal distance to the nearest seat or audience area, and for a clear column above it (nothing within the clear radius up to the clear height). Lasers are checked for how low their beams come over the audience. Defaults scale with the effect height; edit them to the supplier's figures. Zones show in 3D while this tab is open.</p>
      <p style={{ color: rows.some((r) => r.level === 'error') ? 'var(--bad)' : 'var(--ok)' }}>{rows.filter((r) => r.level === 'error').length ? `${rows.filter((r) => r.level === 'error').length} of ${rows.length} effects fail their zone.` : `All ${rows.length} effects are clear.`}</p>
      <div className="production-table"><table className="grid-table">
        <thead><tr><th>Effect</th><th>Type</th><th>To audience</th><th>Safety dist.</th><th>Clear height</th><th>Clear radius</th><th>Result</th><th></th></tr></thead>
        <tbody>{rows.map((r) => {
          const box = project.objects.find((o) => o.id === r.id)
          const d = defaultZone(r.kind, box?.kind === 'box' ? box.sfx?.height : undefined)
          const zoned = r.kind !== 'laser' && r.kind !== 'fog'
          return <tr key={r.id} style={{ color: r.level === 'error' ? 'var(--bad)' : r.level === 'warn' ? 'var(--warn)' : undefined }}>
            <td>{r.name}</td><td>{KIND[r.kind]}</td><td>{r.nearestAudienceM !== undefined ? `${r.nearestAudienceM.toFixed(1)} m` : '—'}</td>
            <td>{zoned ? <Num value={r.zone.audienceM} unit="m" step={0.5} min={0} onChange={(audienceM) => putZone(r.id, { audienceM })} /> : '—'}</td>
            <td>{zoned ? <Num value={r.zone.overheadM} unit="m" step={0.5} min={0} onChange={(overheadM) => putZone(r.id, { overheadM })} /> : '—'}</td>
            <td>{zoned ? <Num value={r.zone.sideM} unit="m" step={0.25} min={0} onChange={(sideM) => putZone(r.id, { sideM })} /> : '—'}</td>
            <td>{r.text}</td>
            <td><button className="btn small" onClick={() => set({ selection: [r.id] })}>Select</button>{zoned && (r.zone.audienceM !== d.audienceM || r.zone.overheadM !== d.overheadM || r.zone.sideM !== d.sideM) && <button className="btn small" onClick={() => commit((p) => { const o = p.objects.find((x) => x.id === r.id); if (o && o.kind === 'box') delete o.sfxZone })}>Default</button>}</td>
          </tr>
        })}</tbody>
      </table></div>
      <h4>Notes</h4>
      <ul className="hint">{kinds.map((k) => <li key={k}><b>{KIND[k]}</b>: {SFX_NOTES[k]}</li>)}</ul>
      <div className="btns"><button className="btn" onClick={() => void save()}>SFX safety PDF…</button></div>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
