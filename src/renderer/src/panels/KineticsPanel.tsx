// Kinetic arrays: winch grids with lit shapes, formations on the show clock, checks, patch and position tracks.
import { useEffect, useMemo, useState } from 'react'
import { analyse, winchTruss } from '../engine/analysis'
import { checkKinetic, footprint, FORMATIONS, findWinch, newArray, newKey, patchCsv, positionCsv, SHAPES, usableDrop, WINCHES, winches, type KineticArray, type KineticKey } from '../engine/kinetics'
import { fieldPdf, table } from '../export/fieldReports'
import { pause, play, seek, setShowLength, showTime, useShowPlay } from '../lib/showPlayback'
import { useStore } from '../lib/store'
import type { TrussObj } from '../lib/types'
import { Field, Num, Txt } from './ui'

export function KineticsPanel() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const selection = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const arrays = project.kinetics ?? []
  const [sel, setSel] = useState<string | undefined>(arrays[0]?.id)
  const a = arrays.find((x) => x.id === sel) ?? arrays[0]
  const playing = useShowPlay((s) => s.playing)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t) }, [])
  const [status, setStatus] = useState('')
  const putA = (patch: Partial<KineticArray>) => a && commit((p) => { p.kinetics = (p.kinetics ?? []).map((x) => (x.id === a.id ? { ...x, ...patch } : x)) })
  const putKey = (id: string, patch: Partial<KineticKey>) => a && putA({ keys: a.keys.map((k) => (k.id === id ? { ...k, ...patch } : k)) })
  const an = useMemo(() => analyse(project, user), [project, user])
  const trusses = project.objects.filter((o): o is TrussObj => o.kind === 'truss')
  const checks = useMemo(() => (a ? checkKinetic(project, a, (pos) => winchTruss(trusses, pos)?.t.id) : []), [project, a]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => {
    const t = trusses.find((x) => selection.includes(x.id)) ?? trusses.find((x) => Math.abs(x.rot.z) < 1 && x.length > 3)
    const at = t ? { x: t.pos.x + t.length / 2, y: t.pos.y, z: t.pos.z - 0.2 } : { x: 0, y: 3, z: 8 }
    const n = newArray(project, at, arrays.length)
    if (t) { n.rows = 1; n.cols = Math.max(2, Math.floor(t.length / n.spacingX)); n.rotZ = t.rot.z }
    commit((p) => { p.kinetics = [...(p.kinetics ?? []), n] })
    setSel(n.id)
  }
  const onTruss = () => {
    const t = trusses.find((x) => selection.includes(x.id))
    if (!t || !a) return
    const c = Math.cos((t.rot.z * Math.PI) / 180), s = Math.sin((t.rot.z * Math.PI) / 180)
    putA({ origin: { x: t.pos.x + (c * t.length) / 2, y: t.pos.y + (s * t.length) / 2, z: t.pos.z - 0.2 }, rotZ: t.rot.z, rows: 1, cols: Math.max(1, Math.floor(t.length / a.spacingX)) })
  }
  const end = a ? Math.max(10, ...a.keys.map((k) => k.t + Math.max(k.fade, 10))) : 10
  const playIt = () => { if (playing) { pause(); return } setShowLength(Math.max(end, project.show?.length ?? 0)); play() }
  const save = async (kind: 'patch' | 'track') => {
    if (!a) return
    const f = await window.api.saveFile(`${project.name} - ${a.name} ${kind === 'patch' ? 'patch' : 'positions'}.csv`, [{ name: 'CSV', extensions: ['csv'] }], kind === 'patch' ? patchCsv(a) : positionCsv(a))
    if (f) setStatus('Saved ' + f)
  }
  const savePdf = async () => {
    const pages = arrays.map((k) => {
      const w = findWinch(k.winchId), ws = winches(k), n = ws.length
      const cs = checkKinetic(project, k, (pos) => winchTruss(trusses, pos)?.t.id)
      return { title: `Kinetic array: ${k.name}`, body: table(['', ''], [
        ['Winches', `${n} × ${w.name} (${k.rows} × ${k.cols} at ${k.spacingX} × ${k.spacingY} m)`], ['Elements', `${SHAPES.find((s) => s.id === k.shape)?.name}, ${k.sizeM} m, ${k.elementKg} kg, ${k.pixels} pixel${k.pixels > 1 ? 's' : ''} ${k.colourMode.toUpperCase()}`],
        ['Mounted at', `${k.origin.z.toFixed(2)} m · travel ${usableDrop(k).toFixed(2)} m · lowest ${k.minHeightM} m`], ['Weight', `${(n * (w.bodyKg + k.elementKg)).toFixed(0)} kg`], ['Power', `${((n * w.powerW) / 1000).toFixed(1)} kW`],
        ['DMX', `${footprint(k)} channels each from ${ws[0]?.universe}.${ws[0]?.address} to ${ws[n - 1]?.universe}.${(ws[n - 1]?.address ?? 0) + footprint(k) - 1}`]
      ]) + '<h2>Formations</h2>' + table(['Time', 'Fade', 'Formation', 'Level', 'Amplitude', 'Rate'], [...k.keys].sort((x, y) => x.t - y.t).map((x) => [`${x.t} s`, `${x.fade} s`, FORMATIONS.find((f) => f.id === x.formation)?.name ?? x.formation, `${Math.round(x.level * 100)} %`, `${Math.round(x.amp * 100)} %`, `${x.rate} Hz`]))
        + (cs.length ? '<h2>Checks</h2><ul>' + cs.map((c) => `<li>${c.text}</li>`).join('') + '</ul>' : '<p>No problems found.</p>') }
    })
    try { const f = await window.api.savePdf(`${project.name} - Kinetics.pdf`, fieldPdf(project, pages), true, 'A4'); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const loadOn = a ? [...new Set(winches(a).map((w) => winchTruss(trusses, w.pos)?.t.name).filter(Boolean))] : []
  return (
    <section className="section">
      <h4>Kinetic arrays</h4>
      <p className="hint">Grids of DMX winches, each lowering a lit ball, tube, square, ring, triangle, bar or other shape. Formations are keyed on the show clock and play in 3D with the timeline. Each winch loads the truss it hangs from and is counted in power, and the array gets a DMX patch. Checks cover winch speed, travel, load, clashes between neighbours and address overlaps. Winch figures are indicative: enter the maker's data for the units you use.</p>
      <div className="btns">
        {arrays.map((x) => <button key={x.id} className={`btn${x.id === a?.id ? ' primary' : ''}`} onClick={() => setSel(x.id)}>{x.name}</button>)}
        <button className="btn" onClick={add}>Add array{trusses.some((t) => selection.includes(t.id)) ? ' on selected truss' : ''}</button>
      </div>
      {a && <>
        {checks.map((c, i) => <p key={i} className="hint" style={{ color: c.level === 'error' ? 'var(--bad)' : 'var(--warn)' }}>{c.text}</p>)}
        {!checks.length && <p className="hint" style={{ color: 'var(--ok)' }}>No problems found.</p>}
        <div className="kv">
          <span>Winches</span><span>{a.rows * a.cols} · {(a.rows * a.cols * (findWinch(a.winchId).bodyKg + a.elementKg)).toFixed(0)} kg · {((a.rows * a.cols * findWinch(a.winchId).powerW) / 1000).toFixed(1)} kW</span>
          <span>Travel</span><span>{usableDrop(a).toFixed(2)} m</span>
          <span>Hangs from</span><span>{loadOn.join(', ') || 'Roof (no truss under the winches)'}</span>
          <span>DMX</span><span>{footprint(a)} ch each · {winches(a)[0]?.universe}.{winches(a)[0]?.address} → {winches(a).at(-1)?.universe}.{(winches(a).at(-1)?.address ?? 0) + footprint(a) - 1}</span>
        </div>
        <h4>Array</h4>
        <Field label="Name"><Txt value={a.name} onChange={(name) => putA({ name })} /></Field>
        <Field label="Winch"><select value={a.winchId} onChange={(e) => putA({ winchId: e.target.value })}>{WINCHES.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.maxKg} kg · {w.maxDropM} m · {w.speedMps} m/s</option>)}</select></Field>
        <Field label="Shape"><select value={a.shape} onChange={(e) => { const sh = SHAPES.find((x) => x.id === e.target.value)!; putA({ shape: sh.id, elementKg: Math.round(sh.kgPerM * a.sizeM * 10) / 10 }) }}>{SHAPES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Size"><Num value={a.sizeM} unit="m" step={0.05} min={0.05} onChange={(sizeM) => putA({ sizeM })} /></Field>
        <Field label="Element weight"><Num value={a.elementKg} unit="kg" step={0.1} min={0} onChange={(elementKg) => putA({ elementKg })} /></Field>
        <Field label="Pixels"><div className="btns"><Num value={a.pixels} step={1} min={0} max={170} onChange={(pixels) => putA({ pixels })} /><select value={a.colourMode} onChange={(e) => putA({ colourMode: e.target.value as KineticArray['colourMode'] })}><option value="rgb">RGB</option><option value="rgbw">RGBW</option><option value="white">White</option></select></div></Field>
        <Field label="Grid"><div className="btns"><Num value={a.rows} unit="rows" step={1} min={1} max={64} onChange={(rows) => putA({ rows })} /><Num value={a.cols} unit="cols" step={1} min={1} max={64} onChange={(cols) => putA({ cols })} /></div></Field>
        <Field label="Spacing"><div className="btns"><Num value={a.spacingX} unit="m across" step={0.05} min={0.05} onChange={(spacingX) => putA({ spacingX })} /><Num value={a.spacingY} unit="m deep" step={0.05} min={0.05} onChange={(spacingY) => putA({ spacingY })} /></div></Field>
        <Field label="Centre"><div className="btns"><Num value={a.origin.x} unit="x" step={0.1} onChange={(x) => putA({ origin: { ...a.origin, x } })} /><Num value={a.origin.y} unit="y" step={0.1} onChange={(y) => putA({ origin: { ...a.origin, y } })} /><Num value={a.origin.z} unit="height" step={0.1} onChange={(z) => putA({ origin: { ...a.origin, z } })} /></div></Field>
        <Field label="Rotation"><Num value={a.rotZ} unit="°" step={5} onChange={(rotZ) => putA({ rotZ })} /></Field>
        <Field label="Lowest allowed"><Num value={a.minHeightM} unit="m above floor" step={0.1} min={0} onChange={(minHeightM) => putA({ minHeightM })} /></Field>
        <Field label="Home drop"><Num value={a.homeDrop} unit="m" step={0.1} min={0} onChange={(homeDrop) => putA({ homeDrop })} /></Field>
        <Field label="DMX start"><div className="btns"><Num value={a.universe} unit="universe" step={1} min={1} onChange={(universe) => putA({ universe })} /><Num value={a.address} unit="address" step={1} min={1} max={512} onChange={(address) => putA({ address })} /></div></Field>
        <div className="btns">
          <button className="btn small" disabled={!trusses.some((t) => selection.includes(t.id))} onClick={onTruss}>Fit along the selected truss</button>
          <button className="btn small" onClick={() => { commit((p) => { p.kinetics = (p.kinetics ?? []).filter((x) => x.id !== a.id) }); setSel(undefined) }}>Delete array</button>
        </div>
        <h4>Formations</h4>
        <div className="btns">
          <button className="btn primary" onClick={playIt}>{playing ? 'Pause' : 'Play'}</button>
          <button className="btn" onClick={() => seek(0)}>To start</button>
          <span>{showTime().toFixed(1)} s</span>
          <button className="btn" onClick={() => putA({ keys: [...a.keys, newKey(Math.round(showTime() * 10) / 10, 'ripple')] })}>Add formation at the playhead</button>
        </div>
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>At</th><th>Fade</th><th>Formation</th><th>Level</th><th>Amplitude</th><th>Rate</th><th>Wavelength</th><th>Angle</th><th>Colours</th><th></th></tr></thead>
          <tbody>{[...a.keys].sort((x, y) => x.t - y.t).map((k) => <tr key={k.id}>
            <td><Num value={k.t} unit="s" step={0.5} min={0} onChange={(t) => putKey(k.id, { t })} /></td>
            <td><Num value={k.fade} unit="s" step={0.5} min={0} onChange={(fade) => putKey(k.id, { fade })} /></td>
            <td><select value={k.formation} onChange={(e) => putKey(k.id, { formation: e.target.value as KineticKey['formation'] })}>{FORMATIONS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></td>
            <td><Num value={Math.round(k.level * 100)} unit="%" step={5} min={0} max={100} onChange={(v) => putKey(k.id, { level: v / 100 })} /></td>
            <td><Num value={Math.round(k.amp * 100)} unit="%" step={5} min={0} max={100} onChange={(v) => putKey(k.id, { amp: v / 100 })} /></td>
            <td><Num value={k.rate} unit="Hz" step={0.05} min={0} onChange={(rate) => putKey(k.id, { rate })} /></td>
            <td><Num value={k.wavelength} unit="m" step={0.5} min={0.1} onChange={(wavelength) => putKey(k.id, { wavelength })} /></td>
            <td><Num value={k.angle} unit="°" step={15} onChange={(angle) => putKey(k.id, { angle })} /></td>
            <td><input type="color" value={k.colour} onChange={(e) => putKey(k.id, { colour: e.target.value })} /> <input type="color" value={k.colour2} onChange={(e) => putKey(k.id, { colour2: e.target.value })} /></td>
            <td><button className="btn small" onClick={() => { seek(k.t) }}>Go</button><button className="btn small" onClick={() => putA({ keys: a.keys.filter((x) => x.id !== k.id) })}>✕</button></td>
          </tr>)}</tbody>
        </table></div>
        <p className="hint">Level is where the formation sits in the travel (0 % at the winches, 100 % at the lowest allowed height); amplitude is how far it swings either side. Each formation fades in from the previous one.</p>
        <div className="btns">
          <button className="btn" onClick={() => void save('patch')}>Patch CSV…</button>
          <button className="btn" onClick={() => void save('track')}>Position track CSV (25 fps)…</button>
          <button className="btn" onClick={() => void savePdf()}>Kinetics PDF…</button>
        </div>
        <p className="hint">The position track lists every winch's drop for each frame, to import into the winch controller's timeline or a media server. Structural results include the winches: {an.totals.flownKg.toFixed(0)} kg flown in all.</p>
      </>}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
