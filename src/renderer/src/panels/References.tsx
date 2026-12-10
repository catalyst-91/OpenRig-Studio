import { useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { detectConflicts, type ConflictKind } from '../engine/conflicts'
import { applyReference, fingerprint, linkExisting, planUpdate, referenceClashes, type UpdateOptions } from '../engine/references'
import { plotSvg } from '../export/plot'
import { saveRestorePoint } from '../lib/restorePoints'
import { useStore } from '../lib/store'
import type { SceneObj, Underlay } from '../lib/types'
import type { DxfInfo } from '../library/underlay'
import { Field, MM } from './ui'

type Drawings = typeof import('../library/underlay')
type Pending = { id: string; hash: string; path: string; name: string } & ({ kind: 'dxf'; info: DxfInfo; lib: Drawings; options: UpdateOptions } | { kind: 'pdf'; image: string; compared: string; changed: number })
const FILTERS = { dxf: [{ name: 'DXF or Vectorworks', extensions: ['dxf', 'vwx'] }], pdf: [{ name: 'PDF', extensions: ['pdf'] }] }
const KINDS: Record<SceneObj['kind'], string> = { truss: 'Truss', hoist: 'Motors', fixture: 'Fixtures', speaker: 'Speakers', box: 'Set and screens', focus: 'Focus points' }
const CHECKS: Record<ConflictKind, string> = { mount: 'Mounting position', clearance: 'Headroom and clearance', intersect: 'Objects overlap', duplicate: 'Duplicates', connection: 'Broken links', join: 'Truss joins' }
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const reader = (lib: Drawings, name: string) => (info: DxfInfo, layers: string[], scale: number, origin: { x: number; y: number }) => lib.dxfUnderlay(info, name, layers, scale, origin)
const message = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)

/** Old ink in red, new ink in green, unchanged in grey. */
async function comparePages(before: string, after: string) {
  const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('The page picture could not be read.')); i.src = src })
  const [a, b] = await Promise.all([load(before), load(after)]), k = Math.min(1, 2200 / Math.max(a.naturalWidth, a.naturalHeight)), w = Math.round(a.naturalWidth * k), h = Math.round(a.naturalHeight * k)
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  const grey = (i: HTMLImageElement) => { g.drawImage(i, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; return Uint8Array.from({ length: w * h }, (_, n) => (d[n * 4] + d[n * 4 + 1] + d[n * 4 + 2]) / 3) }
  const x = grey(a), y = grey(b), out = g.createImageData(w, h)
  let changed = 0
  for (let n = 0; n < w * h; n++) {
    const d = x[n] - y[n], same = Math.abs(d) < 60
    if (!same) changed++
    out.data.set(same ? [150 + y[n] * .41, 150 + y[n] * .41, 150 + y[n] * .41, 255] : d < 0 ? [200, 50, 43, 255] : [18, 129, 63, 255], n * 4)
  }
  g.putImageData(out, 0, 0)
  return { image: canvas.toDataURL('image/jpeg', .85), changed }
}

/** The sheet picture a DXF venue plan is reviewed on, redrawn in the same frame. */
function sheetPicture(u: Underlay) {
  if (!u.image || !u.widthM || !u.heightM) return u.image
  const k = Math.min(30, 4096 / Math.max(u.widthM, u.heightM)), c = document.createElement('canvas'); c.width = Math.max(64, Math.round(u.widthM * k)); c.height = Math.max(64, Math.round(u.heightM * k))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = '#2b3038'; g.lineWidth = Math.max(1, .03 * k); g.beginPath()
  for (const s of Object.values(u.segments ?? {})) for (let i = 0; i < s.length; i += 4) { g.moveTo((s[i] + u.widthM / 2) * k, (u.heightM / 2 - s[i + 1]) * k); g.lineTo((s[i + 2] + u.widthM / 2) * k, (u.heightM / 2 - s[i + 3]) * k) }
  g.stroke()
  return c.toDataURL('image/jpeg', .9)
}

function Review({ pending, u, setOptions, onApply, onClose, busy }: { pending: Pending; u: Underlay; setOptions: (o: UpdateOptions) => void; onApply: (next: Underlay) => void; onClose: () => void; busy: boolean }) {
  const p = useStore((s) => s.project)
  const result = useMemo(() => { if (pending.kind !== 'dxf') return undefined; try { return { plan: planUpdate(p, u, pending.info, reader(pending.lib, u.name), pending.options) } } catch (e) { return { error: message(e) } } }, [p, u, pending])
  const plan = result?.plan, date = new Date().toISOString(), link = { path: pending.path, name: pending.name, hash: pending.hash, readAt: date }
  const next: Underlay | undefined = pending.kind === 'pdf' ? { ...u, image: pending.image, link: { ...u.link, ...link }, revision: { date, show: true, added: [], removed: [], image: pending.compared } }
    : plan && { ...plan.next, link: { ...plan.next.link!, ...link }, revision: plan.added.length || plan.removed.length ? { date, show: true, added: plan.added, removed: plan.removed } : u.revision }
  const drawing = useMemo(() => { if (!next || pending.kind === 'pdf') return ''; const d = { ...p, underlays: [{ ...next, visible: true }] }; return plotSvg(d, analyse(d), { kind: 'rigging', width: 1000, height: 460, underlays: true, labels: false }) }, [plan, p]) // eslint-disable-line react-hooks/exhaustive-deps
  if (result?.error) return <section className="section"><p className="warn">{result.error}</p><button className="btn" onClick={onClose}>Close</button></section>
  const options = pending.kind === 'dxf' ? pending.options : {}, lines = (n: number) => (n / 4).toLocaleString('en-GB')
  const targets = plan && [...new Set([...Object.keys(u.segments ?? {}), ...plan.fresh])].sort()
  return <section className="section"><h4>Update {u.name}</h4>
    {plan ? <p>{plan.added.length || plan.removed.length ? <><b className="ref-added">{lines(plan.added.length)} lines added</b> · <b className="ref-removed">{lines(plan.removed.length)} lines removed</b></> : 'No linework changes on the layers in use.'} Your rig and the drawing’s position do not change.</p>
      : <p><b className="ref-added">New</b> and <b className="ref-removed">removed</b> marks on this page. Your rig, the page’s scale and its position do not change.</p>}
    {pending.kind === 'pdf' ? <img src={pending.compared} alt="Old and new page compared" className="sheet-preview" /> : <div className="sheet-preview survey-preview" dangerouslySetInnerHTML={{ __html: drawing }} />}
    {plan?.shift && <label className="chk"><input type="checkbox" checked={options.keepInPlace !== false} onChange={(e) => setOptions({ ...options, keepInPlace: e.target.checked })} /> The whole drawing moved {Math.round(plan.shift.x * 1000)}, {Math.round(plan.shift.y * 1000)} mm in the file. Keep it where it is in this show</label>}
    {plan?.unitsChanged && <label className="chk"><input type="checkbox" checked={options.useNewUnits !== false} onChange={(e) => setOptions({ ...options, useNewUnits: e.target.checked })} /> The file’s units changed to {pending.kind === 'dxf' && pending.info.unitName}. Convert to match</label>}
    {plan && pending.kind === 'dxf' && <details open={!!plan.fresh.length || !!plan.lost.length}><summary>Layers{plan.fresh.length ? ' · ' + plan.fresh.length + ' new' : ''}{plan.lost.length ? ' · ' + plan.lost.length + ' missing: ' + plan.lost.join(', ') : ''}</summary><div className="draft-scroll"><table className="draft-table">
      <thead><tr><th>Layer in the file</th><th>Goes to</th><th>Added</th><th>Removed</th></tr></thead><tbody>{pending.info.layers.map(({ name }) => { const row = plan.layers.find((l) => l.name === plan.map[name]); return <tr key={name}><td>{name}{plan.fresh.includes(name) ? ' (new)' : ''}</td>
        <td><select aria-label={'Where ' + name + ' goes'} value={plan.map[name]} onChange={(e) => setOptions({ ...options, layers: { ...options.layers, [name]: e.target.value } })}><option value="">Leave out</option>{[...new Set([name, ...targets!])].map((t) => <option key={t}>{t}</option>)}</select></td><td>{row?.added || ''}</td><td>{row?.removed || ''}</td></tr> })}</tbody></table></div></details>}
    {!!plan?.changes.length && <><h4>Rigging points</h4><div className="draft-scroll"><table className="draft-table"><thead><tr><th>Point</th><th>Change</th><th>Motors using it</th></tr></thead><tbody>{plan.changes.map((c) => <tr key={c.id}><td>{c.label}</td><td className={c.motors.length ? 'warn' : ''}>{{ moved: 'Moved ' + Math.round((c.by ?? 0) * 1000) + ' mm', renamed: 'Renamed', missing: 'Not in the new file', new: 'New' }[c.status]}</td><td>{c.motors.join(', ') || '—'}</td></tr>)}</tbody></table></div>
      <p className="hint">Motors stay where they are. Changed points need their height and load limit confirmed again, and motors on them show an error until then.</p></>}
    {u.venueDrawing && <p className="hint">Walls, doors, seats and the room already read from this drawing stay as they are. Check them against the changes.</p>}
    <div className="btns"><button className="btn primary" disabled={busy || !next} onClick={() => next && onApply({ ...next, image: pending.kind === 'dxf' ? sheetPicture(next) : next.image })}>Update drawing</button><button className="btn" onClick={onClose}>Cancel</button></div>
  </section>
}

export function References() {
  const p = useStore((s) => s.project), speakers = useStore((s) => s.library.userSpeakers), commit = useStore((s) => s.commit)
  const [pending, setPending] = useState<Pending>(), [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [notes, setNotes] = useState<Record<string, string>>({})
  const [object, setObject] = useState(''), [source, setSource] = useState(''), [onlyNew, setOnlyNew] = useState(false)
  const drawings = p.underlays.filter((u) => u.kind === 'dxf' || u.kind === 'pdf')
  const run = async (action: () => Promise<string | void>) => { setBusy(true); setStatus(''); try { setStatus(await action() ?? '') } catch (e) { setStatus(message(e)) } finally { setBusy(false) } }
  const edit = (id: string, f: (u: Underlay) => void) => commit((d) => { const u = d.underlays.find((x) => x.id === id); if (u) f(u) })
  const fetchFile = async (u: Underlay) => u.link!.rodeo ? (await window.api.convertRodeoDrawing(u.link!.path)).data : window.api.readFile(u.link!.path)
  const open = async (u: Underlay, data: Uint8Array, path: string, name: string): Promise<string | void> => {
    const hash = await fingerprint(data), lib = await import('../library/underlay')
    if (u.kind === 'dxf') {
      const info = lib.parseDxf(new TextDecoder().decode(data), u.link?.dxf?.elevation ?? !!u.segments3D)
      if (!info.layers.length) throw new Error('No supported linework was found in this DXF.')
      if (!u.link?.dxf) {
        const dxf = linkExisting(u, info, reader(lib, u.name))
        u = { ...u, link: { path, name, hash: '', readAt: new Date().toISOString(), dxf } }
        edit(u.id, (x) => { x.link = u.link })
      }
      setPending({ id: u.id, kind: 'dxf', info, lib, options: {}, hash, path, name })
      return
    }
    const page = u.link?.page ?? u.pdfSet?.page, pdf = await lib.openPdf(data, { firstThumbnailOnly: true })
    if (!page || !u.image || !u.pdfSet) throw new Error('Import this PDF again to link it.')
    if (page > pdf.doc.numPages) throw new Error('The new PDF has no page ' + page + '.')
    const sheet = await lib.pdfPageUnderlay(pdf, page, 100, name)
    if (Math.abs(sheet.pdfSet!.widthPt - u.pdfSet.widthPt) > 2 || Math.abs(sheet.pdfSet!.heightPt - u.pdfSet.heightPt) > 2) throw new Error('Page ' + page + ' is now a different size, so its scale cannot be kept. Import it as a new drawing.')
    const { image, changed } = await comparePages(u.image, sheet.image!)
    if (!changed) { edit(u.id, (x) => { x.link = { path, name, hash, page, readAt: new Date().toISOString() } }); setNotes((n) => ({ ...n, [u.id]: 'Up to date' })); return 'Page ' + page + ' is unchanged.' }
    setPending({ id: u.id, kind: 'pdf', image: sheet.image!, compared: image, changed, hash, path, name })
  }
  const check = async (u: Underlay) => {
    try { const data = await fetchFile(u), same = !u.link!.rodeo && await fingerprint(data) === u.link!.hash; setNotes((n) => ({ ...n, [u.id]: same ? 'Up to date' : u.link!.rodeo ? 'Converted again. Review to see changes' : 'The file has changed' })); return same ? undefined : data }
    catch (e) { setNotes((n) => ({ ...n, [u.id]: /ENOENT/.test(message(e)) ? 'File not found. Choose Find file' : message(e) })); return null }
  }
  const pick = (u: Underlay) => run(async () => {
    const [file] = await window.api.openFiles(FILTERS[u.kind as 'dxf' | 'pdf'])
    if (!file) return
    const native = /\.vwx$/i.test(file.name), read = native ? await window.api.convertRodeoDrawing(file.path) : file
    const r = await open(u, read.data, file.path, file.name)
    if (native) edit(u.id, (x) => { if (x.link) x.link.rodeo = true })
    return r
  })
  const apply = (next: Underlay) => run(async () => {
    const before = useStore.getState().project
    await saveRestorePoint(before, 'Before updating ' + next.name)
    if (useStore.getState().project !== before) throw new Error('The show changed. Review the update again.')
    commit((d) => applyReference(d, structuredClone(next)))
    setPending(undefined); setNotes((n) => ({ ...n, [next.id]: 'Up to date' }))
    return 'Updated ' + next.name + '. Changes are marked on the drawing until you hide them.'
  })
  const clashes = useMemo(() => referenceClashes(p, speakers), [p.objects, p.underlays, speakers]) // eslint-disable-line react-hooks/exhaustive-deps
  const model = useMemo(() => detectConflicts(p), [p])
  const byId = new Map(p.objects.map((o) => [o.id, o])), name = (id: string) => p.underlays.find((u) => u.id === id)?.name ?? ''
  const rows = [
    ...clashes.filter((c) => !onlyNew || c.changed).map((c) => ({ id: c.objectId, kind: c.kind as string, source: 'ref:' + c.underlayId + ':' + c.layer, bad: c.gap === 0, text: c.name + (c.gap ? ' is ' + Math.round(c.gap * 1000) + ' mm from ' : ' crosses ') + c.layer + ' in ' + name(c.underlayId) + (c.heightKnown ? '.' : '. Plan only, so check the height.') })),
    ...(onlyNew ? [] : model.map((c) => ({ id: c.id ?? '', kind: byId.get(c.id ?? '')?.kind ?? '', source: 'check:' + c.kind, bad: c.level === 'error', text: c.text })))
  ].filter((r) => (!object || r.kind === object) && (!source || r.source === source || (source === 'ref' && r.source.startsWith('ref:'))))
  const current = pending && p.underlays.find((u) => u.id === pending.id)
  if (pending && current) return <><Review pending={pending} u={current} busy={busy} setOptions={(options) => pending.kind === 'dxf' && setPending({ ...pending, options })} onApply={apply} onClose={() => setPending(undefined)} /><p role="status">{status}</p></>
  const linked = drawings.filter((u) => u.link)
  return <><section className="section"><h4>Linked drawings</h4>
    {!drawings.length && <p className="hint">Import a DXF or PDF in Venue & Stage. It stays linked to its file, so you can bring in later versions here.</p>}
    {!!linked.length && <div className="btns"><button className="btn" disabled={busy} onClick={() => run(async () => { let n = 0; for (const u of linked) if (await check(u)) n++; return n ? n + (n === 1 ? ' drawing has' : ' drawings have') + ' a newer file.' : 'Checked ' + linked.length + (linked.length === 1 ? ' drawing.' : ' drawings.') })}>Check all files</button></div>}
    <p role="status">{busy ? 'Reading…' : status}</p>
    {drawings.map((u) => <div key={u.id} className="ref-row"><div><b>{u.name}</b>{u.link?.page ? ' · page ' + u.link.page : ''}<span className="hint">{u.link ? u.link.path + ' · read ' + when(u.link.readAt) : 'Not linked to a file'}{u.sourceDrawing ? ' · from ' + u.sourceDrawing.name : ''}</span>{notes[u.id] && <span role="status">{notes[u.id]}</span>}</div>
      <div className="btns">{u.link && <button className="btn small primary" disabled={busy} onClick={() => run(async () => { const data = await check(u); if (data) return open(u, data, u.link!.path, u.link!.name) })}>Check and review</button>}
        <button className="btn small" disabled={busy} onClick={() => pick(u)}>{u.link ? 'Find file…' : 'Link to a file…'}</button>
        {u.link && <button className="btn small" onClick={() => edit(u.id, (x) => { x.link = undefined })}>Unlink</button>}
        {u.revision && <><label className="chk"><input type="checkbox" checked={u.revision.show} onChange={(e) => edit(u.id, (x) => { x.revision!.show = e.target.checked })} /> Show changes from {when(u.revision.date)}</label><button className="btn small" onClick={() => edit(u.id, (x) => { x.revision = undefined })}>Clear changes</button></>}</div>
      {u.kind === 'dxf' && u.segments && <details><summary>Layers and clash settings{u.clash?.layers.length ? ' · checking ' + u.clash.layers.join(', ') : ''}</summary><div className="draft-scroll"><table className="draft-table"><thead><tr><th>Show</th><th>Check for clashes</th><th>Layer</th><th>Lines</th></tr></thead><tbody>{Object.entries(u.segments).map(([layer, s]) => <tr key={layer}>
        <td><input type="checkbox" aria-label={'Show ' + layer} checked={(u.layersOn ?? Object.keys(u.segments!)).includes(layer)} onChange={(e) => edit(u.id, (x) => { const on = new Set(x.layersOn ?? Object.keys(x.segments!)); if (e.target.checked) on.add(layer); else on.delete(layer); x.layersOn = [...on] })} /></td>
        <td><input type="checkbox" aria-label={'Check ' + layer + ' for clashes'} checked={!!u.clash?.layers.includes(layer)} onChange={(e) => edit(u.id, (x) => { const c = x.clash ??= { layers: [], clearance: .3 }; c.layers = e.target.checked ? [...c.layers, layer] : c.layers.filter((l) => l !== layer) })} /></td><td>{layer}</td><td>{(s.length / 4).toLocaleString('en-GB')}</td></tr>)}</tbody></table></div>
        {u.clash && <><Field label="Clearance"><MM value={u.clash.clearance} onChange={(n) => edit(u.id, (x) => { x.clash!.clearance = Math.max(0, n) })} /></Field>
          <label className="chk"><input type="checkbox" checked={u.clash.to !== undefined} onChange={(e) => edit(u.id, (x) => { x.clash = { ...x.clash!, from: e.target.checked ? 0 : undefined, to: e.target.checked ? 10 : undefined } })} /> I know the height of these items</label>
          {u.clash.to !== undefined && <div className="row"><Field label="From"><MM value={u.clash.from ?? 0} onChange={(n) => edit(u.id, (x) => { x.clash!.from = n })} /></Field><Field label="To"><MM value={u.clash.to} onChange={(n) => edit(u.id, (x) => { x.clash!.to = n })} /></Field></div>}</>}</details>}
    </div>)}
  </section>
  <section className="section"><h4>Clashes</h4>
    <div className="btns"><select aria-label="Object type" value={object} onChange={(e) => setObject(e.target.value)} style={{ width: 'auto' }}><option value="">All objects</option>{Object.entries(KINDS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
      <select aria-label="Clash with" value={source} onChange={(e) => setSource(e.target.value)} style={{ width: 'auto' }}><option value="">Everything</option><option value="ref">All drawing layers</option>{p.underlays.flatMap((u) => (u.clash?.layers ?? []).map((l) => <option key={u.id + l} value={'ref:' + u.id + ':' + l}>{l} in {u.name}</option>))}{Object.entries(CHECKS).map(([id, l]) => <option key={id} value={'check:' + id}>{l}</option>)}</select>
      <label className="chk"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Only with lines added by the last update</label></div>
    {rows.length ? <><p>{rows.length} found{rows.length > 300 ? ', first 300 shown' : ''}</p><div className="draft-scroll">{rows.slice(0, 300).map((r, i) => <button key={i} className={'ref-clash' + (r.bad ? ' bad' : '')} disabled={!r.id} onClick={() => useStore.getState().set({ selection: [r.id] })}>{r.text}</button>)}</div></>
      : <p className="hint">{p.underlays.some((u) => u.clash?.layers.length) ? 'Nothing matches these filters.' : 'Nothing matches. To check the rig against columns or walls, tick their layers under a DXF drawing above.'}</p>}
  </section></>
}
