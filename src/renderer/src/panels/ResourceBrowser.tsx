import { useEffect, useMemo, useState } from 'react'
import { saveRestorePoint } from '../lib/restorePoints'
import { captureAssembly, insertAssembly, type Assembly } from '../engine/showOperations'
import { compareItems, insertionPoint, matches, newSymbol, placeSymbol, readResources, saveSymbol, symbolBody, symbolPoint, writeResources, type ImportState, type ResourceFile, type SymbolDef } from '../engine/symbols'
import { makeBox, uid, useStore } from '../lib/store'
import { createModelObject, freeSpot } from './StageLibrary'
import type { ModelAsset } from '../library/customModels'
import { SymbolEditor, SymbolThumb } from './SymbolEditor'

import { Field, Txt } from './ui'

type Scope = 'project' | 'mine' | 'team'
const SCOPES: Record<Scope, string> = { project: 'This show', mine: 'My library', team: 'Team library' }
const FILTER = [{ name: 'OpenRig resources', extensions: ['orlib'] }]
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const STATES: Record<ImportState, string> = { new: 'New', same: 'Already here', changed: 'Different from yours' }
const message = (e: unknown) => e instanceof Error ? e.message : String(e)

function ImportPreview({ file, name, symbols, assemblies, placed, onApply, onClose }: { file: ResourceFile; name: string; symbols: SymbolDef[]; assemblies: Assembly[]; placed: (id: string) => number; onApply: (s: SymbolDef[], a: Assembly[]) => void; onClose: () => void }) {
  const s = useMemo(() => compareItems(file.symbols, symbols), [file, symbols]), a = useMemo(() => compareItems(file.assemblies, assemblies), [file, assemblies])
  // a changed item is never taken without someone choosing it
  const [take, setTake] = useState(() => new Set([...s, ...a].filter((x) => x.state === 'new').map((x) => x.item.id)))
  const toggle = (id: string) => setTake((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })
  const check = (id: string, label: string, state: ImportState) => <input type="checkbox" aria-label={'Import ' + label} disabled={state === 'same'} checked={take.has(id)} onChange={() => toggle(id)} />
  return <section className="section"><h4>Import from {name}</h4>
    <div className="draft-scroll"><table className="draft-table"><thead><tr><th>Import</th><th>Yours</th><th>In the file</th><th>Name</th><th>Status</th></tr></thead><tbody>
      {s.map(({ item, old, state }) => <tr key={item.id}><td>{check(item.id, item.name, state)}</td><td>{old && <SymbolThumb symbol={old} />}</td><td><SymbolThumb symbol={item} /></td><td>{item.name}</td><td className={state === 'changed' ? 'warn' : ''}>{STATES[state]}{state === 'changed' && placed(item.id) ? '. Updates ' + placed(item.id) + ' placed in this show' : ''}</td></tr>)}
      {a.map(({ item, state }) => <tr key={item.id}><td>{check(item.id, item.name, state)}</td><td /><td /><td>{item.name} · assembly of {item.objects.length}</td><td className={state === 'changed' ? 'warn' : ''}>{STATES[state]}</td></tr>)}
    </tbody></table></div>
    <div className="btns"><button className="btn primary" disabled={!take.size} onClick={() => onApply(file.symbols.filter((x) => take.has(x.id)), file.assemblies.filter((x) => take.has(x.id)))}>Import {take.size} {take.size === 1 ? 'item' : 'items'}</button><button className="btn" onClick={onClose}>Cancel</button></div>
  </section>
}

export function ResourceBrowser() {
  const p = useStore((s) => s.project), selection = useStore((s) => s.selection), library = useStore((s) => s.library)
  const own = p.drafting?.symbols ?? []
  const [scope, setScope] = useState<Scope>('project'), [query, setQuery] = useState(''), [kind, setKind] = useState('')
  const [mine, setMine] = useState<SymbolDef[]>([]), [assemblies, setAssemblies] = useState<Assembly[]>([]), [models, setModels] = useState<ModelAsset[]>([])
  const [teamPath, setTeamPath] = useState(''), [team, setTeam] = useState<ResourceFile>()
  const [ready, setReady] = useState(false), [status, setStatus] = useState(''), [editing, setEditing] = useState<SymbolDef>(), [incoming, setIncoming] = useState<{ file: ResourceFile; name: string }>(), [name, setName] = useState('')
  const run = async (action: () => Promise<string | void>) => { try { setStatus(await action() ?? '') } catch (e) { setStatus(message(e)) } }
  const readTeam = async (path: string) => { const file = readResources(text(await window.api.readFile(path))); setTeam(file); return file }
  useEffect(() => { void run(async () => {
    const [s, a, m, links] = await Promise.all(['symbols', 'show-assemblies', 'custom-models', 'resource-links'].map((k) => window.api.libLoad(k)))
    if (Array.isArray(s)) setMine(s)
    if (Array.isArray(a)) setAssemblies(a)
    if (Array.isArray(m)) setModels(m)
    setReady(true)
    if (typeof links?.team === 'string') { setTeamPath(links.team); await readTeam(links.team).catch((e) => { throw new Error('The team library could not be read: ' + message(e)) }) }
  }) }, [])
  const keepMine = async (next: SymbolDef[]) => { await window.api.libSave('symbols', next); setMine(next) }
  const keepAssemblies = async (next: Assembly[]) => { await window.api.libSave('show-assemblies', next); setAssemblies(next) }
  const placed = (id: string) => p.objects.filter((o) => o.kind === 'box' && o.symbol?.id === id).length
  const put = (list: SymbolDef[], items: SymbolDef[]) => [...list.filter((x) => !items.some((y) => y.id === x.id)), ...items]
  const symbols = (scope === 'project' ? own : scope === 'mine' ? mine : team?.symbols ?? []).filter((s) => matches(query, s.name, s.tags, s.notes, ...s.records.flatMap((r) => [r.name, r.value])))
  const rigs = (scope === 'mine' ? assemblies : scope === 'team' ? team?.assemblies ?? [] : []).filter((a) => matches(query, a.name, ...a.objects.map((o) => o.name)))
  const shown = scope === 'mine' ? models.filter((m) => matches(query, m.name)) : []
  const selected = p.objects.find((o) => o.id === selection[0]), host = selected?.kind === 'box' && selected.symbol ? selected : undefined

  const place = (s: SymbolDef, point?: string) => {
    const clash = own.find((x) => x.id === s.id), size = symbolBody(s).size
    let id = ''
    useStore.getState().commit((d) => {
      const target = point !== undefined && host && d.objects.find((o) => o.id === host.id), spot = freeSpot(d, size.x, size.y)
      const o = placeSymbol(d, s, makeBox(s.name, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, 'set'), target && target.kind === 'box' ? symbolPoint(target, point!) ?? insertionPoint(target) : { ...spot, z: 0 })
      id = o.id
    })
    useStore.getState().set({ selection: [id] })
    setStatus('Placed ' + s.name + '.' + (clash && compareItems([s], [clash])[0].state === 'changed' ? " This show already has its own version, so that one was used." : ''))
  }
  const insert = (a: Assembly) => { try {
    const s = useStore.getState(), draft = structuredClone(s.project), ids = insertAssembly(draft, a, a.objects[0].pos, uid)
    if (a.speakers?.some((x) => library.userSpeakers.some((y) => y.id === x.id && !same(x, y)))) throw new Error('A local speaker profile differs from a profile in this assembly.')
    s.commit((d) => Object.assign(d, draft))
    s.set({ selection: ids, library: { ...library, userSpeakers: [...new Map([...library.userSpeakers, ...a.speakers ?? []].map((x) => [x.id, x])).values()] } })
    setStatus('Placed ' + a.name + ' where it was saved. Its ' + ids.length + ' objects are selected, ready to move.')
  } catch (e) { setStatus(message(e)) } }
  const apply = (s: SymbolDef[], a: Assembly[]) => run(async () => {
    if (scope === 'project') {
      const before = useStore.getState().project
      if (s.some((x) => placed(x.id))) { await saveRestorePoint(before, 'Before importing symbols'); if (useStore.getState().project !== before) throw new Error('The show changed. Import again.') }
      if (s.length) useStore.getState().commit((d) => { for (const x of s) saveSymbol(d, x) })
    } else if (s.length) await keepMine(put(mine, s))
    if (a.length) await keepAssemblies([...assemblies.filter((x) => !a.some((y) => y.id === x.id)), ...a])
    setIncoming(undefined)
    return 'Imported ' + (s.length + a.length) + (s.length + a.length === 1 ? ' item.' : ' items.') + (a.length && scope === 'project' ? ' Assemblies are kept in My library.' : '')
  })
  /** The file is read again first, so someone else's additions are kept. */
  const publish = (s: SymbolDef) => run(async () => {
    const now = await readTeam(teamPath), old = now.symbols.find((x) => x.id === s.id)
    if (old && compareItems([s], [old])[0].state === 'changed' && !window.confirm('The team library has a different version of ' + s.name + '. Replace it for everyone?')) return
    await window.api.writeFile(teamPath, writeResources(put(now.symbols, [s]), now.assemblies)); await readTeam(teamPath)
    return 'Published ' + s.name + ' to the team library.'
  })

  if (editing) return <SymbolEditor symbol={editing} placed={scope === 'project' ? placed(editing.id) : 0} onClose={() => setEditing(undefined)} onSave={(s) => run(async () => {
    if (scope === 'mine') await keepMine(put(mine, [s]))
    else useStore.getState().commit((d) => { saveSymbol(d, s) })
    setEditing(undefined); return 'Saved ' + s.name + '.'
  })} />
  if (incoming) return <><ImportPreview {...incoming} symbols={scope === 'mine' ? mine : own} assemblies={assemblies} placed={(id) => scope === 'project' ? placed(id) : 0} onApply={apply} onClose={() => setIncoming(undefined)} /><p role="status">{status}</p></>
  return <section className="section"><h4>Resource browser</h4>
    <div className="btns">{(Object.keys(SCOPES) as Scope[]).map((x) => <button key={x} className={'btn' + (x === scope ? ' primary' : '')} onClick={() => setScope(x)}>{SCOPES[x]}</button>)}
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}><option value="">Everything</option><option value="symbol">Symbols</option><option value="assembly">Assemblies</option><option value="model">3D models</option></select></div>
    <input type="text" className="draft-search" placeholder="Search names, search words and record fields" aria-label="Search resources" value={query} onChange={(e) => setQuery(e.target.value)} />
    <div className="btns">
      {scope !== 'team' && <><button className="btn small" disabled={!ready} onClick={() => setEditing(newSymbol(uid()))}>New symbol</button>
        <button className="btn small" disabled={!ready} onClick={() => run(async () => { const [f] = await window.api.openFiles(FILTER); if (f) setIncoming({ file: readResources(text(f.data)), name: f.name }) })}>Import file…</button>
        <button className="btn small" disabled={!symbols.length && !rigs.length} onClick={() => run(async () => await window.api.saveFile((scope === 'project' ? p.name : 'My library') + '.orlib', FILTER, writeResources(symbols, rigs)) ? 'Saved ' + (symbols.length + rigs.length) + ' items to share.' : '')}>Export {query ? 'matches' : 'all'}…</button></>}
      {scope === 'team' && <><button className="btn small" onClick={() => run(async () => { const [f] = await window.api.openFiles(FILTER); if (!f) return; setTeam(readResources(text(f.data))); await window.api.libSave('resource-links', { team: f.path }); setTeamPath(f.path); return 'Linked ' + f.name + '.' })}>{teamPath ? 'Change file…' : 'Link a shared file…'}</button>
        {teamPath ? <><button className="btn small" onClick={() => run(async () => { await readTeam(teamPath); return 'Up to date.' })}>Refresh</button><span className="hint">{teamPath}</span></> : <span className="hint">Export a library to a shared folder, then link that file here on each computer.</span>}</>}
    </div>
    <p role="status" className="sheet-status">{status}</p>
    <div className="resource-list">
      {kind !== 'assembly' && kind !== 'model' && symbols.map((s) => <div key={s.id} className="resource"><SymbolThumb symbol={s} size={72} /><div><b>{s.name}</b><span className="hint">Symbol{scope === 'project' ? ' · ' + placed(s.id) + ' placed' : ''}{s.weightKg === undefined ? ' · weight unknown' : ' · ' + s.weightKg + ' kg'}</span>
        <div className="btns"><button className="btn small primary" onClick={() => place(s)}>Place</button>
          {host && <select aria-label={'Place ' + s.name + ' on ' + host.name} value="" style={{ width: 'auto' }} onChange={(e) => place(s, e.target.value.slice(1))}><option value="">On {host.name}…</option><option value="=">Insertion point</option>{host.symbol!.points.map((x) => <option key={x.name} value={'=' + x.name}>{x.name}</option>)}</select>}
          {scope !== 'team' && <button className="btn small" onClick={() => setEditing(s)}>Edit</button>}
          {scope !== 'mine' && <button className="btn small" onClick={() => setIncomingTo('mine', s)}>Keep in my library</button>}
          {scope !== 'team' && teamPath && <button className="btn small" onClick={() => publish(s)}>Publish to team</button>}
          {scope !== 'team' && <button className="btn small" disabled={scope === 'project' && !!placed(s.id)} title={scope === 'project' && placed(s.id) ? 'Delete the placed copies first' : undefined} onClick={() => run(async () => { if (scope === 'mine') await keepMine(mine.filter((x) => x.id !== s.id)); else useStore.getState().commit((d) => { d.drafting!.symbols = d.drafting!.symbols?.filter((x) => x.id !== s.id) }); return 'Removed ' + s.name + '.' })}>Remove</button>}</div></div></div>)}
      {kind !== 'symbol' && kind !== 'model' && rigs.map((a) => <div key={a.id} className="resource"><div><b>{a.name}</b><span className="hint">Assembly · {a.objects.length} objects</span><div className="btns"><button className="btn small primary" onClick={() => insert(a)}>Place</button>
        {scope === 'team' && <button className="btn small" onClick={() => { setScope('mine'); setIncoming({ file: { format: 'openrig-resources', version: 1, symbols: [], assemblies: [a] }, name: 'the team library' }) }}>Keep in my library</button>}
        {scope === 'mine' && <button className="btn small" onClick={() => run(async () => { await keepAssemblies(assemblies.filter((x) => x.id !== a.id)); return 'Removed ' + a.name + '.' })}>Remove</button>}</div></div></div>)}
      {kind !== 'symbol' && kind !== 'assembly' && shown.map((m) => <div key={m.id} className="resource"><div><b>{m.name}</b><span className="hint">3D model · {[m.size.x, m.size.y, m.size.z].map((n) => n.toFixed(2)).join(' × ')} m</span><div className="btns"><button className="btn small primary" onClick={() => { const o = createModelObject(p, m); useStore.getState().addObjects([o]); useStore.getState().set({ selection: [o.id] }); setStatus('Placed ' + m.name + '.') }}>Place</button>
        <button className="btn small" onClick={() => setEditing({ ...newSymbol(uid(), m.name), parts: [], model: { asset: m, centre: { x: 0, y: 0, z: m.size.z / 2 } } })}>Make a symbol</button></div></div></div>)}
    </div>
    {!symbols.length && !rigs.length && !shown.length && <p className="hint">{query ? 'Nothing matches.' : scope === 'project' ? 'This show has no symbols yet. Make one, import a file, or place one from a library.' : scope === 'mine' ? 'Save symbols and assemblies here to use them in other shows.' : ''}</p>}
    {host && <details className="section" open><summary>{host.name} · record</summary>{Object.entries(host.symbol!.records).map(([field, value]) => <Field key={host.id + field} label={field}><Txt value={value} onChange={(v) => useStore.getState().updateObj(host.id, { symbol: { ...host.symbol!, records: { ...host.symbol!.records, [field]: v } } })} /></Field>)}
      {!Object.keys(host.symbol!.records).length && <p className="hint">Add record fields by editing the symbol.</p>}</details>}
    {scope === 'mine' && <div className="row"><Field label="New assembly"><Txt value={name} placeholder="Name" onChange={setName} /></Field><button className="btn small" disabled={!ready || !name.trim() || !selection.length} onClick={() => run(async () => { const a = captureAssembly(p, selection, name.trim(), uid(), library.userSpeakers); await keepAssemblies([...assemblies, a]); setName(''); return 'Saved ' + a.name + '.' })}>Save {selection.length} selected</button></div>}
  </section>
  function setIncomingTo(to: Scope, s: SymbolDef) {
    const state = compareItems([s], mine)[0].state
    if (state === 'new') return void run(async () => { await keepMine(put(mine, [s])); return 'Kept ' + s.name + ' in My library.' })
    if (state === 'same') return setStatus(s.name + ' is already in My library.')
    setScope(to); setIncoming({ file: { format: 'openrig-resources', version: 1, symbols: [s], assemblies: [] }, name: scope === 'team' ? 'the team library' : p.name })
  }
}
