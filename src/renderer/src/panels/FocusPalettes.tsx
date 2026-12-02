// Focus palettes and focus charts.
import { useMemo, useState } from 'react'
import { applyPalette, eosPaletteCommands, focusPlanSvg, focusRows, ma3PaletteCommands, recordPalette, type FocusPalette } from '../engine/focusPalettes'
import { fieldPdf, table } from '../export/fieldReports'
import { useStore } from '../lib/store'

const m = (v?: number) => (v === undefined ? '—' : v.toFixed(2) + ' m')

export function FocusPalettes() {
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const pals = project.focusPalettes ?? []
  const [sel, setSel] = useState<string | undefined>(pals[0]?.id)
  const [name, setName] = useState('')
  const [status, setStatus] = useState('')
  const pal = pals.find((x) => x.id === sel) ?? pals[0]
  const rows = useMemo(() => (pal ? focusRows(project, pal) : []), [project, pal])
  const fixtures = project.objects.filter((o) => o.kind === 'fixture')
  const selectedFixtures = selection.filter((id) => fixtures.some((f) => f.id === id))
  const record = (ids?: string[]) => {
    const n = name.trim() || `Palette ${Math.max(0, ...pals.map((x) => x.number)) + 1}`
    const np = recordPalette(project, n, ids)
    commit((p) => { p.focusPalettes = [...(p.focusPalettes ?? []), np] })
    setSel(np.id); setName('')
  }
  const update = (ids?: string[]) => pal && commit((p) => { p.focusPalettes = (p.focusPalettes ?? []).map((x) => (x.id === pal.id ? recordPalette(p, x.name, ids, x) : x)) })
  const edit = (patch: Partial<FocusPalette>) => pal && commit((p) => { p.focusPalettes = (p.focusPalettes ?? []).map((x) => (x.id === pal.id ? { ...x, ...patch } : x)) })
  const chart = async (all: boolean) => {
    const list = all ? pals : pal ? [pal] : []
    if (!list.length) return
    const pages = list.flatMap((pp) => {
      const rs = focusRows(project, pp)
      const byPos = [...new Set(rs.map((r) => r.position))]
      return [
        { title: `Focus chart · ${pp.number} ${pp.name} · plan`, body: (pp.note ? `<p>${pp.note}</p>` : '') + focusPlanSvg(project, pp) },
        ...byPos.map((pos) => ({ title: `Focus chart · ${pp.number} ${pp.name} · ${pos}`, body: table(['Fix', 'Unit', 'Type', 'Focus', 'Lands at x / y / z', 'Pan', 'Tilt', 'Zoom', 'Throw', 'Beam Ø', 'Done'],
          rs.filter((r) => r.position === pos).map((r) => [r.fid, r.unit, r.type, r.target, r.at ? `${r.at.x.toFixed(2)} / ${r.at.y.toFixed(2)} / ${r.at.z.toFixed(2)}` : '—', r.pan.toFixed(1) + '°', r.tilt.toFixed(1) + '°', r.zoom.toFixed(0) + '°', m(r.throwM), m(r.beamM), '☐'])) }))
      ]
    })
    try {
      const file = await window.api.savePdf(`${project.name} - Focus charts.pdf`, fieldPdf(project, pages), true, 'A4')
      if (file) setStatus('Saved ' + file)
    } catch (e) { setStatus((e as Error).message) }
  }
  const saveText = async (kind: 'ma3' | 'eos') => {
    const text = kind === 'ma3' ? ma3PaletteCommands(project, pals) : eosPaletteCommands(project, pals)
    const file = await window.api.saveFile(`${project.name}-focus-palettes-${kind}.txt`, [{ name: 'Text', extensions: ['txt'] }], text)
    if (file) setStatus('Saved ' + file)
  }
  return (
    <section className="section">
      <h4>Focus palettes</h4>
      <p className="hint">Record where every fixture points (its focus point, or its pan, tilt and zoom) as a named palette. Recall a palette to put the rig back in that focus, print focus charts for the crew, or send the palettes to the console.</p>
      <div className="btns">
        <input value={name} placeholder="New palette name, e.g. DS centre" onChange={(e) => setName(e.target.value)} style={{ minWidth: 220 }} />
        <button className="btn primary" disabled={!fixtures.length} onClick={() => record()}>Record all fixtures</button>
        <button className="btn" disabled={!selectedFixtures.length} onClick={() => record(selectedFixtures)}>Record selected ({selectedFixtures.length})</button>
      </div>
      {!pals.length ? <p className="hint">No palettes yet. Aim the fixtures (link them to focus points, or set pan and tilt), then record.</p> : <>
        <div className="btns">
          {pals.map((x) => <button key={x.id} className={'btn small' + (x.id === pal?.id ? ' primary' : '')} onClick={() => setSel(x.id)}>{x.number}. {x.name}</button>)}
        </div>
        {pal && <>
          <div className="btns">
            <input value={pal.name} onChange={(e) => edit({ name: e.target.value })} />
            <input type="number" value={pal.number} min={1} style={{ width: 70 }} onChange={(e) => edit({ number: Math.max(1, Number(e.target.value) || 1) })} title="Palette number on the console" />
            <button className="btn" onClick={() => commit((p) => applyPalette(p, pal))}>Recall onto the rig</button>
            <button className="btn" onClick={() => update()}>Update from the rig</button>
            {selectedFixtures.length > 0 && <button className="btn" onClick={() => update(selectedFixtures)}>Update selected</button>}
            <button className="btn" onClick={() => { commit((p) => { p.focusPalettes = (p.focusPalettes ?? []).filter((x) => x.id !== pal.id) }); setSel(undefined) }}>Delete</button>
          </div>
          <input value={pal.note ?? ''} placeholder="Note for the focus chart (e.g. focus at 1.6 m, shutter off the drape)" onChange={(e) => edit({ note: e.target.value || undefined })} style={{ width: '100%' }} />
          <div style={{ background: '#fff', borderRadius: 6, margin: '8px 0', padding: 4 }} dangerouslySetInnerHTML={{ __html: focusPlanSvg(project, pal, 900, 420) }} />
          <div className="production-table"><table className="grid-table">
            <thead><tr><th>Fix</th><th>Position</th><th>Type</th><th>Focus</th><th>Pan</th><th>Tilt</th><th>Zoom</th><th>Throw</th><th>Beam Ø</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td>{r.fid}{r.unit > 1 ? '.' + r.unit : ''}</td><td>{r.position}</td><td>{r.type}</td><td>{r.target}</td><td>{r.pan.toFixed(1)}°</td><td>{r.tilt.toFixed(1)}°</td><td>{r.zoom.toFixed(0)}°</td><td>{m(r.throwM)}</td><td>{m(r.beamM)}{r.note ? ` · ${r.note}` : ''}</td></tr>)}</tbody>
          </table></div>
        </>}
        <div className="btns">
          <button className="btn" onClick={() => void chart(false)}>Focus chart PDF (this palette)…</button>
          <button className="btn" onClick={() => void chart(true)}>Focus charts PDF (all)…</button>
          <button className="btn" onClick={() => void saveText('ma3')}>grandMA3 commands…</button>
          <button className="btn" onClick={() => void saveText('eos')}>Eos commands…</button>
        </div>
      </>}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
