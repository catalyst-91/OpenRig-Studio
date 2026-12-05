import { focusPositionsCsv, ma3FocusCommands } from '../export/focusPositions'
import { useState } from 'react'
import { useStore } from '../lib/store'
import { CONSOLE_TARGETS, exportCSV, exportMA2, exportMVR, exportVWX, type ConsoleTarget } from '../export/console'
import { exportAudioSheet, exportDXF } from '../export/dxf'
import { checkPatch } from '../engine/patchcheck'
import { Field, Num } from './ui'

export function ExportSide() {
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const setStatus = useStore((s) => s.setStatus)
  const [target, setTarget] = useState<ConsoleTarget>('ma3')
  const [ma2No, setMa2No] = useState<Record<string, number>>({})
  const [includeFocus, setIncludeFocus] = useState(true)
  const [positionStart, setPositionStart] = useState(901)
  const focusCount = p.objects.filter((o) => o.kind === 'focus').length
  const [notes, setNotes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const withExport = (action: () => Promise<void>) => async () => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(`Export failed. ${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      setBusy(false)
    }
  }
  const usedTypes = [...new Set(p.objects.filter((o) => o.kind === 'fixture').map((o) => (o as { typeId: string }).typeId))]
  const patch = checkPatch(p)
  const errors = patch.issues.filter((i) => i.level === 'error')
  const t = CONSOLE_TARGETS.find((x) => x.id === target)!
  const safe = (p.name || 'show').replace(/[^\w\- ]+/g, '_')
  const run = withExport(async () => {
    setNotes([])
    if (t.ext === 'mvr') {
      const r = await exportMVR(p, user, target, includeFocus)
      setNotes(r.notes)
      const out = await window.api.saveFile(target === 'hog4' ? `${safe}_hog4_capture.mvr` : `${safe}.mvr`, [{ name: 'My Virtual Rig', extensions: ['mvr'] }], r.data)
      if (out) setStatus(`Exported ${out}`)
    } else if (target === 'ma2') {
      const out = await window.api.saveFile(`${safe}_layer.xml`, [{ name: 'grandMA2 XML', extensions: ['xml'] }], exportMA2(p, ma2No, p.name))
      if (out) setStatus(`Exported ${out}`)
    } else if (target === 'vwx') {
      const out = await window.api.saveFile(`${safe}_instruments.txt`, [{ name: 'Tab-delimited', extensions: ['txt'] }], exportVWX(p))
      if (out) setStatus(`Exported ${out}`)
    } else {
      const out = await window.api.saveFile(`${safe}_patch.csv`, [{ name: 'CSV', extensions: ['csv'] }], exportCSV(p))
      if (out) setStatus(`Exported ${out}`)
    }
  })
  return (
    <>
      <div className="section">
        <h4>Lighting consoles & visualisers</h4>
        <button className="btn" onClick={() => useStore.getState().set({ showConsoleCompare: true })}>Console round-trip review…</button>
        <div className="list">
          {CONSOLE_TARGETS.map((c) => (
            <div key={c.id} className={`li${target === c.id ? ' on' : ''}`} onClick={() => setTarget(c.id)}>
              <div className="t"><div className="a">{c.label}</div><div className="b">.{c.ext}</div></div>
            </div>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>{t.detail}</p>
        {target === 'hog4' && <div className="card">
          <ol>
            <li>Import the MVR into Capture and map the fixtures to the matching personalities and DMX modes.</li>
            <li>In Capture, use File → Export Fixture Data and choose Hog 4 XML. Match the manufacturer and product names to your Hog library.</li>
            <li>In Hog, import the XML using Shows → Import Show or Fixture → Import Patch, depending on the Hog OS version. Save the show in Hog.</li>
          </ol>
          <p className="hint">The XML transfers the fixture schedule and patch. Keep the MVR for 3D positions. Use a compound personality in Hog for fixtures with independently controlled cells.</p>
        </div>}
        {target === 'ma2' && (
          <div className="card" style={{ marginBottom: 8 }}>
            <h5>grandMA2 fixture type numbers</h5>
            <p className="hint">Import these fixture types into the show first, then enter the number each one has in the show's fixture type list.</p>
            {usedTypes.map((id) => {
              const ft = p.fixtureTypes[id]
              return <Field key={id} label={(ft?.shortName || ft?.name || id).slice(0, 18)}><Num value={ma2No[id] ?? 2} min={1} onChange={(v) => setMa2No({ ...ma2No, [id]: v })} /></Field>
            })}
          </div>
        )}
        {errors.length > 0 && <p className="warn" style={{ fontSize: 11.5 }}>The DMX checker found {errors.length} patch error{errors.length > 1 ? 's' : ''}. Fix them in Patch & Power before exporting.</p>}
        <div className="btns"><button className="btn primary" disabled={busy} onClick={run}>{busy ? 'Exporting…' : `Export for ${t.label}…`}</button></div>
        {notes.length > 0 && <div className="warnlist">{notes.map((n, i) => <div key={i} className="w info">{n}</div>)}</div>}
      </div>
      {focusCount > 0 && <div className="section">
        <h4>Focus positions</h4>
        <p className="hint">{t.ext === 'mvr' ? 'MVR can include named focus points and their fixture links. The receiving console controls how it uses them.'
          : 'This export uses a separate focus positions CSV for the target coordinates.'}</p>
        {t.ext === 'mvr' && <label className="chk"><input type="checkbox" checked={includeFocus} onChange={(e) => setIncludeFocus(e.target.checked)} /> Include MVR focus points and fixture aiming links</label>}
        <button className="btn" disabled={busy} onClick={withExport(async () => {
          const out = await window.api.saveFile(safe + '-focus-positions.csv', [{ name: 'Focus positions', extensions: ['csv'] }], focusPositionsCsv(p))
          if (out) setStatus(`Exported ${out}`)
        })}>Focus positions CSV…</button>
        {target === 'ma3' && <>
          <Field label="First preset slot"><Num value={positionStart} min={1} onChange={(v) => setPositionStart(Math.round(v))} /></Field>
          <button className="btn" disabled={busy} onClick={withExport(async () => {
            const commands = ma3FocusCommands(p, positionStart)
            if (!commands.count) throw new Error('Assign uniquely numbered fixtures to a focus point first.')
            const out = await window.api.saveFile(safe + '-MA3-position-commands.txt', [{ name: 'grandMA3 position commands', extensions: ['txt'] }], commands.text)
            if (out) setStatus(`Exported ${out}`)
          })}>grandMA3 Position commands…</button>
          <p className="hint">Review the commands before entering them on a copy of the show. XYZ mode and empty Position preset slots are required.</p>
        </>}
      </div>}
      {error && <p className="bad" role="alert">{error}</p>}
      <div className="section">
        <h4>CAD & audio prediction</h4>
        <p className="hint">DXF (mm, 3D, by layer) opens in Vectorworks, AutoCAD, SketchUp and as venue geometry in Soundvision, ArrayCalc, MAPP 3D and EASE Focus. The array sheet lists positions, trims, angles and delays to re-enter there.</p>
        <div className="btns">
          <button className="btn" disabled={busy} onClick={withExport(async () => { const out = await window.api.saveFile(`${safe}.dxf`, [{ name: 'DXF', extensions: ['dxf'] }], exportDXF(p, user)); if (out) setStatus(`Exported ${out}`) })}>Export DXF…</button>
          <button className="btn" disabled={busy} onClick={withExport(async () => { const r = exportAudioSheet(p, user); const out = await window.api.saveFile(`${safe}_arrays.csv`, [{ name: 'CSV', extensions: ['csv'] }, { name: 'JSON', extensions: ['json'] }], r.csv); if (out) setStatus(`Exported ${out}`) })}>Array sheet (CSV)…</button>
          <button className="btn" disabled={busy} onClick={withExport(async () => { const r = exportAudioSheet(p, user); const out = await window.api.saveFile(`${safe}_arrays.json`, [{ name: 'JSON', extensions: ['json'] }], r.json); if (out) setStatus(`Exported ${out}`) })}>Array sheet (JSON)…</button>
        </div>
      </div>
    </>
  )
}
