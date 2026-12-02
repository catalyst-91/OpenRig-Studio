// Off-site noise: receivers around the site, predicted levels against their limits, a noise map and
// ways to get under the limit (aim, sub pattern, mix level).
import { useMemo, useState } from 'react'
import { bearingOf, fromBearing, noiseCsv, noiseGrid, noiseSettings, OCTAVES, predictNoise, type NoiseResult, type NoiseSettings, type Receiver } from '../engine/noise'
import { fohBoxes } from '../engine/seatKills'
import { fieldPdf, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import type { Project, SpeakerType } from '../lib/types'
import { Field, Num, Txt } from './ui'

const BANDS = [[85, '#b0162a'], [75, '#e0402e'], [65, '#f08a2c'], [55, '#e8c740'], [45, '#6fbf5a']] as const
const bandColour = (L: number) => BANDS.find(([v]) => L >= v)?.[1]

/** Plan of the site: dB(A) bands, the stage, receivers and north. */
export function noiseMapSvg(p: Project, user: SpeakerType[], s: NoiseSettings, r: NoiseResult, size = 520): string {
  const far = Math.max(150, ...s.receivers.map((x) => Math.hypot(x.x, x.y) * 1.15))
  const g = noiseGrid(p, user, s, far, 56)
  const k = size / (2 * far), X = (x: number) => (x + far) * k, Y = (y: number) => (far - y) * k
  const cells: string[] = []
  for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) {
    const c = bandColour(g.data[j * g.n + i])
    if (c) cells.push(`<rect x="${(X(g.x0 + i * g.step - g.step / 2)).toFixed(1)}" y="${(Y(g.y0 + j * g.step + g.step / 2)).toFixed(1)}" width="${(g.step * k + 0.6).toFixed(1)}" height="${(g.step * k + 0.6).toFixed(1)}" fill="${c}" fill-opacity="0.55"/>`)
  }
  const ring = [100, 250, 500, 1000, 2000, 5000].filter((d) => d < far).map((d) => `<circle cx="${X(0)}" cy="${Y(0)}" r="${d * k}" fill="none" stroke="#000" stroke-opacity=".25" stroke-dasharray="3 3"/><text x="${X(0) + d * k * 0.707 + 2}" y="${Y(0) - d * k * 0.707}" font-size="10" fill="#333">${d} m</text>`).join('')
  const rec = r.receivers.map((x) => { const q = s.receivers.find((y) => y.id === x.id)!; const c = x.status === 'over' ? '#b0162a' : x.status === 'near' ? '#c98a00' : '#1f7a3a'; return `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="5" fill="${c}" stroke="#fff"/><text x="${X(q.x) + 7}" y="${Y(q.y) + 4}" font-size="11" fill="#111">${q.name} ${x.A.toFixed(0)} dB(A)</text>` }).join('')
  const n = fromBearing(0, far * 0.12, p.weather?.audienceBearing ?? 180)
  const north = `<line x1="${size - 40}" y1="70" x2="${size - 40 + n.x * k}" y2="${70 - n.y * k}" stroke="#111" stroke-width="2" marker-end="url(#ar)"/><text x="${size - 40 + n.x * k * 1.35 - 4}" y="${70 - n.y * k * 1.35 + 4}" font-size="12" font-weight="bold">N</text>`
  const key = BANDS.map(([v, c], i) => `<rect x="${8 + i * 72}" y="${size + 8}" width="14" height="10" fill="${c}" fill-opacity=".7"/><text x="${26 + i * 72}" y="${size + 17}" font-size="10">${v}+ dB(A)</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size + 26}" viewBox="0 0 ${size} ${size + 26}" font-family="sans-serif"><defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs><rect width="${size}" height="${size}" fill="#f4f5f2"/>${cells.join('')}${ring}<rect x="${X(-6)}" y="${Y(8)}" width="${12 * k}" height="${8 * k}" fill="#333"/><circle cx="${X(s.foh.x)}" cy="${Y(s.foh.y)}" r="3" fill="#1a5fb4"/>${rec}${north}${key}</svg>`
}

export function NoisePanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const user = useStore((s) => s.library.userSpeakers)
  const s = noiseSettings(project)
  const B = project.weather?.audienceBearing ?? 180
  const put = (patch: Partial<NoiseSettings>) => commit((p) => { p.noise = { ...noiseSettings(p), ...patch } })
  const putR = (id: string, patch: Partial<Receiver>) => put({ receivers: s.receivers.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const result = useMemo(() => predictNoise(project, user, s), [project, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const [showMap, setShowMap] = useState(false)
  const map = useMemo(() => (showMap && !result.noSources ? noiseMapSvg(project, user, s, result) : ''), [showMap, result]) // eslint-disable-line react-hooks/exhaustive-deps
  const [status, setStatus] = useState('')
  const foh = fohBoxes(project, [])[0]

  const add = () => { const q = fromBearing(B, 500, B); put({ receivers: [...s.receivers, { id: uid(), name: `Receiver ${s.receivers.length + 1}`, x: q.x, y: q.y, z: 1.5, limitA: 65 }] }) }
  const saveCsv = async () => { try { const f = await window.api.saveFile(`${project.name} - Off-site noise.csv`, [{ name: 'CSV', extensions: ['csv'] }], noiseCsv(result)); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) } }
  const savePdf = async () => {
    const pages = [
      { title: 'Off-site noise prediction', body: `<p>Mix position level ${s.fohA.toFixed(1)} dB(A) LAeq${s.fohC != null ? `, ${s.fohC.toFixed(1)} dB(C) LCeq` : ''}. Ground: ${s.ground}. Downwind, planning-grade prediction (ISO 9613-2 method: spreading, air absorption at 10 °C / 70 % RH, ground, entered screening). Confirm with an acoustic consultant and monitor on the day.</p>` +
        table(['Receiver', 'Distance', 'Bearing', 'dB(A)', 'Limit', 'Margin', 'dB(C)', 'Limit C', 'Loudest'], result.receivers.map((x) => [x.name, `${x.distanceM.toFixed(0)} m`, `${x.bearing.toFixed(0)}°`, x.A.toFixed(1), x.limitA, x.marginA.toFixed(1), x.C.toFixed(1), x.limitC ?? '—', x.dominant?.name ?? '—'])) +
        (result.suggestions.length ? '<h2>To meet the limits</h2><ul>' + result.suggestions.map((x) => `<li>${x.text}</li>`).join('') + '</ul>' : '') },
      { title: 'Noise map', body: noiseMapSvg(project, user, s, result, 680) },
      { title: 'Octave spectra at receivers', body: table(['Receiver', ...OCTAVES.map((f) => `${f >= 1000 ? f / 1000 + 'k' : f}`)], result.receivers.map((x) => [x.name, ...OCTAVES.map((f) => x.spectrum[f].toFixed(0))])) }
    ]
    try { const f = await window.api.savePdf(`${project.name} - Off-site noise.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const apply = (arrayId: string, yaw: number) => commit((p) => { const o = p.objects.find((x) => x.id === arrayId); if (o) o.rot.z += yaw })

  return (
    <section className="section">
      <h4>Off-site noise</h4>
      <p className="hint">Predicts the PA's level at houses and other noise-sensitive places around the site, in dB(A) and dB(C), against each one's limit. Levels are tied to what the mix position runs at, the way licences are usually written. The model works per octave using each box's data where it is entered (or an estimate from its peak level), with spreading, air absorption, ground and any screening you enter. It assumes downwind. Have a consultant confirm, and monitor on the day.</p>
      <Field label="Mix position LAeq"><Num value={s.fohA} unit="dB(A)" step={0.5} onChange={(fohA) => put({ fohA })} /></Field>
      <label className="chk"><input type="checkbox" checked={s.fohC != null} onChange={(e) => put({ fohC: e.target.checked ? s.fohA + 12 : undefined })} /> Set the LCeq at the mix position too</label>
      {s.fohC != null && <Field label="Mix position LCeq"><Num value={s.fohC} unit="dB(C)" step={0.5} onChange={(fohC) => put({ fohC })} /></Field>}
      <Field label="Mix position"><div className="btns"><Num value={s.foh.x} unit="X m" step={0.5} onChange={(x) => put({ foh: { ...s.foh, x } })} /><Num value={s.foh.y} unit="Y m" step={0.5} onChange={(y) => put({ foh: { ...s.foh, y } })} /></div></Field>
      {foh && <div className="btns"><button className="btn small" onClick={() => put({ foh: { x: foh.pos.x, y: foh.pos.y, z: foh.pos.z + foh.size.z / 2 + 1.6 } })}>Use {foh.name}</button></div>}
      <Field label="Ground"><select value={s.ground} onChange={(e) => put({ ground: e.target.value as NoiseSettings['ground'] })}><option value="hard">Hard (paving, water, town)</option><option value="mixed">Mixed</option><option value="soft">Soft (grass, fields)</option></select></Field>

      <h4>Receivers</h4>
      <p className="hint">Bearing in degrees from north (audience faces {B}°, set in Weather forecast). Distance from the stage. Screening is the extra loss from buildings, bunds or barriers in the way.</p>
      {s.receivers.length > 0 && <div className="production-table"><table className="grid-table">
        <thead><tr><th>Name</th><th>Bearing</th><th>Distance</th><th>Height</th><th>Limit A</th><th>Limit C</th><th>Screen</th><th></th></tr></thead>
        <tbody>{s.receivers.map((r) => {
          const b = bearingOf(r.x, r.y, B), d = Math.hypot(r.x, r.y)
          return <tr key={r.id}>
            <td><Txt value={r.name} onChange={(name) => putR(r.id, { name })} /></td>
            <td><Num value={Math.round(b)} unit="°" step={5} onChange={(nb) => putR(r.id, fromBearing(nb, d, B))} /></td>
            <td><Num value={Math.round(d)} unit="m" step={10} min={1} onChange={(nd) => putR(r.id, fromBearing(b, nd, B))} /></td>
            <td><Num value={r.z} unit="m" step={0.5} onChange={(z) => putR(r.id, { z })} /></td>
            <td><Num value={r.limitA} step={1} onChange={(limitA) => putR(r.id, { limitA })} /></td>
            <td><Num value={r.limitC ?? 0} step={1} onChange={(c) => putR(r.id, { limitC: c > 0 ? c : undefined })} /></td>
            <td><Num value={r.screenDb ?? 0} unit="dB" step={1} min={0} onChange={(screenDb) => putR(r.id, { screenDb })} /></td>
            <td><button className="btn small" onClick={() => put({ receivers: s.receivers.filter((x) => x.id !== r.id) })}>✕</button></td>
          </tr>
        })}</tbody>
      </table></div>}
      <div className="btns"><button className="btn" onClick={add}>Add receiver</button></div>

      {result.noSources ? <p className="hint">Add the PA (speaker arrays) to predict levels.</p> : <>
        {result.receivers.length > 0 && <div className="production-table"><table className="grid-table">
          <thead><tr><th>Receiver</th><th>dB(A)</th><th>Margin</th><th>dB(C)</th><th>Margin</th><th>Loudest</th></tr></thead>
          <tbody>{result.receivers.map((x) => <tr key={x.id} style={{ color: x.status === 'over' ? 'var(--bad)' : x.status === 'near' ? 'var(--warn)' : undefined }}>
            <td>{x.name}</td><td>{x.A.toFixed(1)}</td><td>{x.marginA >= 0 ? '+' : ''}{x.marginA.toFixed(1)}</td><td>{x.C.toFixed(1)}</td><td>{x.marginC == null ? '—' : (x.marginC >= 0 ? '+' : '') + x.marginC.toFixed(1)}</td><td>{x.dominant?.name ?? '—'}</td>
          </tr>)}</tbody>
        </table></div>}
        {result.receivers.length > 0 && <p style={{ color: result.receivers.some((x) => x.status === 'over') ? 'var(--bad)' : 'var(--ok)' }}>
          {result.receivers.some((x) => x.status === 'over') ? 'Over the limit at ' + result.receivers.filter((x) => x.status === 'over').map((x) => x.name).join(', ') + '.' : 'Within every limit.'}
          {result.fohMaxA !== undefined && ` The mix position can run up to ${result.fohMaxA.toFixed(1)} dB(A).`}
        </p>}
        {result.suggestions.map((x, i) => <div key={i} className="btns" style={{ alignItems: 'center' }}><span style={{ flex: 1 }}>{x.text}</span>{x.arrayId && x.yaw && <button className="btn small" onClick={() => apply(x.arrayId!, x.yaw!)}>Apply</button>}</div>)}
        <div className="btns">
          <button className="btn" onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide' : 'Show'} noise map</button>
          <button className="btn" disabled={!result.receivers.length} onClick={() => void saveCsv()}>Noise CSV…</button>
          <button className="btn" onClick={() => void savePdf()}>Noise PDF…</button>
        </div>
        {map && <div className="noise-map" style={{ background: '#fff', borderRadius: 4, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: map.replace(/width="\d+" height="\d+"/, 'width="100%"') }} />}
      </>}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
