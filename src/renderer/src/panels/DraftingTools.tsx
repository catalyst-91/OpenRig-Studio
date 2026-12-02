import { useEffect, useMemo, useState } from 'react'
import { saveRestorePoint } from '../lib/restorePoints'
import { makeBox, uid, useStore, defaultTitleBlock } from '../lib/store'
import type { Project, Vec3 } from '../lib/types'
import { draftLayout, editEquipment, equipmentValue, EQUIPMENT_COLUMNS, seatingPositions, type EquipmentColumn, type LayoutOptions, type SeatingLayout } from '../engine/drafting'
import { analyse } from '../engine/analysis'
import { housePoints } from '../engine/houseRigging'
import { circuitNames, planPower } from '../engine/power'
import { FURNITURE } from '../library/furniture'
import { importModel, type ModelAsset } from '../library/customModels'
import { Field, MM, Num } from './ui'
import { PAGES, type PageId } from '../export/pdf'

const zero = { x: 0, y: 0, z: 0 }
const axes = ['x', 'y', 'z'] as const
function VectorFields({ value, onChange }: { value: Vec3; onChange: (value: Vec3) => void }) {
  return <div className="btns">{axes.map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={value[axis]} onChange={(n) => onChange({ ...value, [axis]: n })} /></Field>)}</div>
}

function locate(ids: string[], isolate = false) {
  const s = useStore.getState()
  s.set({ selection: ids, isolatedIds: isolate ? ids : undefined, showTools: null, step: 'venue', placing: undefined })
  s.frameSelection()
}

function LayoutTools() {
  const p = useStore((s) => s.project)
  const ids = useStore((s) => s.selection)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [options, set] = useState<LayoutOptions>({ operation: 'align', axis: 'x', columns: 3, rows: 1, spacing: { x: 1, y: 1, z: 0 } })
  const preview = useMemo(() => {
    try {
      let next = 0
      return { draft: draftLayout(p, ids, options, () => '__draft-preview-' + ++next) }
    } catch (error) { return { error: String(error instanceof Error ? error.message : error) } }
  }, [p, ids, options])
  const changed = preview.draft?.objects.filter((o) => {
    const old = p.objects.find((candidate) => candidate.id === o.id)
    return !old || o.pos.x !== old.pos.x || o.pos.y !== old.pos.y || o.pos.z !== old.pos.z
  }) ?? []
  return <section className="section"><h4>Arrange selection</h4>
    <Field label="Operation"><select value={options.operation} onChange={(e) => set({ ...options, operation: e.target.value as LayoutOptions['operation'] })}>
      <option value="align">Align to midpoint</option><option value="distribute">Distribute evenly</option><option value="chord">Distribute along chord</option>
      <option value="mirror">Mirror across stage centreline</option><option value="grid">Repeat in grid</option>
    </select></Field>
    {(options.operation === 'align' || options.operation === 'distribute') && <Field label="Axis"><select value={options.axis} onChange={(e) => set({ ...options, axis: e.target.value as keyof Vec3 })}>{axes.map((a) => <option key={a}>{a}</option>)}</select></Field>}
    {options.operation === 'grid' && <>
      <Field label="Columns"><Num value={options.columns} onChange={(columns) => set({ ...options, columns: Math.max(1, Math.round(columns)) })} /></Field>
      <Field label="Rows"><Num value={options.rows} onChange={(rows) => set({ ...options, rows: Math.max(1, Math.round(rows)) })} /></Field>
      <VectorFields value={options.spacing} onChange={(spacing) => set({ ...options, spacing })} />
    </>}
    <p className="hint">{preview.error ?? changed.length + ' objects in preview. Coordinates below are in millimetres.'}</p>
    {!!changed.length && <table className="draft-table"><thead><tr><th>Object</th>{axes.map((axis) => <th key={axis}>{axis.toUpperCase()}</th>)}</tr></thead>
      <tbody>{changed.slice(0, 30).map((o) => <tr key={o.id}><td>{o.name}</td>{axes.map((axis) => <td key={axis}>{equipmentValue(o, axis)}</td>)}</tr>)}</tbody></table>}
    <button className="btn primary" disabled={!changed.length || busy} onClick={async () => {
      const s = useStore.getState()
      setBusy(true); setMessage('')
      try {
        const result = draftLayout(s.project, ids, options, uid)
        await saveRestorePoint(s.project, 'Before arranging equipment')
        if (useStore.getState().project !== s.project) throw new Error('The drawing changed. Review the preview and apply again.')
        s.commit((draft) => { draft.objects = result.objects })
      } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
    }}>Apply arrangement</button>
    <p role="status">{message}</p>
  </section>
}

const headings: Record<EquipmentColumn, string> = { name: 'Name', layer: 'Layer', x: 'X mm', y: 'Y mm', z: 'Trim mm', fid: 'Fixture ID', position: 'Position', universe: 'Universe', address: 'Address', powerW: 'Override W' }
function EquipmentTools({ finder }: { finder: boolean }) {
  const p = useStore((s) => s.project)
  const speakers = useStore((s) => s.library.userSpeakers)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<EquipmentColumn>('name')
  const [descending, setDescending] = useState(false)
  const [error, setError] = useState('')
  const [start, setStart] = useState(0)
  const [marked, setMarked] = useState<string[]>([])
  const key = query.trim().toLowerCase()
  const circuits = useMemo(() => circuitNames(planPower(p)), [p])
  const byId = useMemo(() => new Map(p.objects.map((o) => [o.id, o])), [p.objects])
  const rigNames = useMemo(() => new Map(housePoints(p).map(({ point }) => [point.id, point.label])), [p])
  const attachment = useMemo(() => finder ? analyse(p, speakers).attached : {}, [finder, p, speakers])
  const rows = p.objects.filter((o) => {
    const truss = o.trussMount?.trussId ?? (o.kind === 'hoist' ? o.supportTrussId : undefined)
    const supportNames = attachment[o.id]?.split(', ').flatMap((id) => {
      const support = byId.get(id)
      if (!support) return []
      return support.kind === 'hoist' ? [support.name, support.pointName, rigNames.get(support.housePointId ?? '')] : [support.name]
    })
    return [o.name, o.kind, o.layer, o.id, o.circuit, circuits[o.id], truss && byId.get(truss)?.name,
      o.kind === 'fixture' ? [o.fid, o.position, o.universe + '.' + o.address, o.universe + '.' + String(o.address).padStart(3, '0')].join(' ') : '',
      o.kind === 'hoist' ? o.pointName : '', o.kind === 'hoist' && rigNames.get(o.housePointId ?? ''), ...(supportNames ?? [])].filter(Boolean).join(' ').toLowerCase().includes(key)
  }).sort((a, b) => equipmentValue(a, sort).localeCompare(equipmentValue(b, sort), undefined, { numeric: true }) * (descending ? -1 : 1))
  const edit = async (index: number, column: EquipmentColumn, value: string) => {
    const s = useStore.getState()
    try {
      const draft = editEquipment(s.project, rows.slice(index).map((o) => o.id), column, value)
      if (/[\t\n]/.test(value)) {
        await saveRestorePoint(s.project, 'Before pasting equipment')
        if (useStore.getState().project !== s.project) throw new Error('The drawing changed. Paste the range again.')
      }
      s.commit((p) => { p.objects = draft.objects })
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const results = rows.slice(start, start + 100)
  return <section className="section"><h4>{finder ? 'Find and isolate' : 'Equipment table'}</h4>
    <input className="draft-search" placeholder="Name, layer, fixture ID, patch, circuit or rig point" aria-label="Filter equipment" value={query} onChange={(e) => { setQuery(e.target.value); setStart(0); setMarked([]) }} />
    <div className="btns">
      <button className="btn" disabled={!rows.length} onClick={() => locate(marked.length ? marked : rows.map((o) => o.id), true)}>Isolate {marked.length ? 'checked' : 'matches'}</button>
      <button className="btn" disabled={start === 0} onClick={() => setStart(start - 100)}>Previous</button>
      <button className="btn" disabled={start + 100 >= rows.length} onClick={() => setStart(start + 100)}>Next</button>
      <span>{rows.length ? Math.min(start + 1, rows.length) + '–' + Math.min(start + 100, rows.length) : 0} of {rows.length}</span>
    </div>
    {!finder && <p className="hint">Click a cell to paste a spreadsheet range. Edits apply in the current sorted and filtered order.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="draft-scroll"><table className="draft-table"><thead><tr><th>Locate</th>{(finder ? ['name', 'layer'] as const : EQUIPMENT_COLUMNS).map((column) =>
      <th key={column}><button className="btn small" onClick={() => { setDescending(sort === column && !descending); setSort(column); setStart(0) }}>{headings[column]}{sort === column ? descending ? ' ↓' : ' ↑' : ''}</button></th>)}{finder && <th>Patch / circuit</th>}</tr></thead>
      <tbody>{results.map((o, index) => <tr key={o.id}><td><div className="btns"><input type="checkbox" aria-label={'Check ' + o.name} checked={marked.includes(o.id)} onChange={(e) => setMarked(e.target.checked ? [...marked, o.id] : marked.filter((id) => id !== o.id))} />
        <button className="btn small" onClick={() => locate([o.id], true)}>Frame</button></div></td>
        {finder ? <><td>{o.name}</td><td>{o.layer}</td><td>{o.kind === 'fixture' && o.address > 0 ? o.universe + '.' + o.address : '—'} / {circuits[o.id] ?? o.circuit ?? '—'}</td></> : EQUIPMENT_COLUMNS.map((column) => {
          const value = equipmentValue(o, column)
          return <td key={column}><input key={value} aria-label={o.name + ' ' + headings[column]} defaultValue={value} readOnly={o.locked}
            onBlur={(e) => { if (e.target.value !== value) { const entered = e.target.value; e.target.value = value; edit(start + index, column, entered) } }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onPaste={(e) => { const entered = e.clipboardData.getData('text'); if (/[\t\n]/.test(entered)) { e.preventDefault(); edit(start + index, column, entered) } }} /></td>
        })}
      </tr>)}</tbody></table></div>
  </section>
}

function SeatingTools() {
  const saved = useStore((s) => s.project.drafting?.seating)
  const [layout, set] = useState<SeatingLayout>({ id: uid(), name: 'Audience', kind: 'theatre', width: 12, depth: 8, aisle: 1.2, rowPitch: .9, columnPitch: .55, seatsPerTable: 6, pos: { x: 0, y: -5, z: 0 } })
  let issue = ''
  let positions: ReturnType<typeof seatingPositions> = []
  try { positions = seatingPositions(layout) } catch (e) { issue = (e as Error).message }
  const counts = new Map<string, number>()
  for (const seat of positions) if (seat.type === 'chair') counts.set(seat.section, (counts.get(seat.section) ?? 0) + 1)
  return <section className="section"><h4>Seating layout</h4>
    {!!saved?.length && <Field label="Saved layout"><select value={saved.some((item) => item.id === layout.id) ? layout.id : ''} onChange={(e) => set(saved.find((item) => item.id === e.target.value) ?? { ...layout, id: uid() })}><option value="">New layout</option>{saved.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
    <Field label="Section name"><input value={layout.name} onChange={(e) => set({ ...layout, name: e.target.value })} /></Field>
    <Field label="Layout"><select value={layout.kind} onChange={(e) => {
      const kind = e.target.value as SeatingLayout['kind']
      set({ ...layout, kind, seatsPerTable: Math.min(kind === 'cabaret' ? 6 : 10, layout.seatsPerTable), rowPitch: kind === 'theatre' ? .9 : 2.8, columnPitch: kind === 'theatre' ? .55 : 2.8 })
    }}><option value="theatre">Theatre rows</option><option value="banquet">Banquet tables</option><option value="cabaret">Cabaret tables</option></select></Field>
    {(['width', 'depth', 'aisle', 'rowPitch', 'columnPitch'] as const).map((key, i) => <Field key={key} label={['Width', 'Depth', 'Centre aisle', 'Row pitch', 'Column pitch'][i]}><MM value={layout[key]} onChange={(value) => set({ ...layout, [key]: value })} /></Field>)}
    {layout.kind !== 'theatre' && <Field label="Seats per table"><Num value={layout.seatsPerTable} onChange={(n) => set({ ...layout, seatsPerTable: Math.min(layout.kind === 'cabaret' ? 6 : 10, Math.max(2, Math.round(n))) })} /></Field>}
    <p className="hint">Layout centre and floor height</p><VectorFields value={layout.pos} onChange={(pos) => set({ ...layout, pos })} />
    <p>{issue || [...counts].map(([section, n]) => section + ' ' + n + ' seats').join(' · ') || 'No seats fit this room.'}</p>
    {!!positions.length && <svg className="seating-preview" viewBox={[-layout.width / 2, -layout.depth / 2, layout.width, layout.depth].join(' ')} aria-label="Seating preview" role="img">
      <rect x={-layout.aisle / 2} y={-layout.depth / 2} width={layout.aisle} height={layout.depth} fill="#394450" />
      {positions.map((o, i) => <circle key={i} cx={o.x - layout.pos.x} cy={layout.pos.y - o.y} r={o.type === 'chair' ? .23 : .78} fill={o.type === 'chair' ? '#94c8ed' : '#986a4c'} />)}
    </svg>}
    <button className="btn primary" disabled={!positions.length || !layout.name.trim()} onClick={() => {
      const chair = FURNITURE.find((item) => item.name === 'Chair')!
      const objects = positions.map((entry, i) => {
        const isChair = entry.type === 'chair'
        const size = isChair ? chair.size : { x: 1.56, y: 1.56, z: .75 }
        const o = makeBox(layout.name + ' ' + entry.section + ' ' + entry.type + ' ' + (i + 1),
          { x: entry.x, y: entry.y, z: layout.pos.z + size.z / 2 }, size, 'set', isChair ? '#394b62' : '#926640', 'Seating')
        o.rot.z = entry.yaw
        o.seatingGroup = layout.id
        o.seatingSection = entry.section
        if (isChair) o.furnitureParts = chair.parts
        else o.shape = 'cylinder'
        return o
      })
      useStore.getState().commit((p) => {
        if (!p.layers.some((l) => l.name === 'Seating')) p.layers.push({ name: 'Seating', visible: true, color: '#608bb0' })
        p.objects = [...p.objects.filter((o) => o.kind !== 'box' || o.seatingGroup !== layout.id), ...objects]
        const data = p.drafting ??= {}
        data.seating = [...(data.seating ?? []).filter((item) => item.id !== layout.id), layout]
      })
      locate([objects[0].id])
    }}>Generate seating</button>
    <button className="btn" onClick={() => set({ ...layout, id: uid(), name: 'Audience' })}>New layout</button>
  </section>
}

function ModelTools() {
  const [models, setModels] = useState<ModelAsset[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = useStore((s) => s.project.objects.find((o) => o.id === s.selection[0]))
  const config = selected?.kind === 'box' ? selected.model : undefined
  useEffect(() => { void window.api.libLoad('custom-models').then((data) => { if (Array.isArray(data)) setModels(data) }).catch(() => setError('Could not load the model library.')) }, [])
  const update = (change: Partial<NonNullable<typeof config>>) => {
    if (selected?.kind === 'box' && config) useStore.getState().updateObj(selected.id, { model: { ...config, ...change } })
  }
  return <section className="section"><h4>Custom 3D models</h4>
    <p className="hint">Import a self-contained GLB or an OBJ mesh. GLB preserves embedded materials. Attachment markers are visual references.</p>
    <button className="btn" disabled={busy} onClick={async () => {
      setBusy(true); setError('')
      try {
        const files = await window.api.openFiles([{ name: '3D model', extensions: ['glb', 'obj', 'fbx', 'dae', '3ds', 'stl'] }])
        if (!files?.[0]) return
        const asset = await importModel(files[0], uid())
        const next = [...models, asset]
        await window.api.libSave('custom-models', next)
        setModels(next)
      } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
    }}>{busy ? 'Importing…' : 'Import model…'}</button>
    {error && <p role="alert">{error}</p>}
    {models.map((asset) => <div key={asset.id} className="btns"><span>{asset.name}</span><button className="btn small" onClick={() => {
      const o = makeBox(asset.name, { x: 0, y: 0, z: asset.size.z / 2 }, asset.size, 'set')
      o.model = { asset }
      useStore.getState().addObjects([o])
      useStore.getState().set({ selection: [o.id] })
    }}>Add to drawing</button></div>)}
    {config && selected?.kind === 'box' && <>
      <h4>{selected.name}</h4><p className="hint">Size</p>
      <VectorFields value={selected.size} onChange={(size) => { if (axes.every((axis) => size[axis] > 0)) useStore.getState().updateObj(selected.id, { size }) }} />
      <p className="hint">Geometry offset from insertion origin</p><VectorFields value={config.origin ?? zero} onChange={(origin) => update({ origin })} />
      <button className="btn" onClick={() => update({ attachments: [...(config.attachments ?? []), { name: 'Attachment ' + ((config.attachments?.length ?? 0) + 1), offset: { ...zero } }] })}>Add attachment marker</button>
      {config.attachments?.map((point, i) => <div key={i}>
        <Field label="Marker name"><input value={point.name} onChange={(e) => update({ attachments: config.attachments!.map((p, j) => i === j ? { ...p, name: e.target.value } : p) })} /></Field>
        <VectorFields value={point.offset} onChange={(offset) => update({ attachments: config.attachments!.map((p, j) => i === j ? { ...p, offset } : p) })} />
        <button className="btn small" onClick={() => update({ attachments: config.attachments!.filter((_, j) => i !== j) })}>Remove marker</button>
      </div>)}
    </>}
  </section>
}

interface ShowTemplate { name: string; layers: Project['layers']; titleBlock: Project['titleBlock']; units: Project['units']; pages: PageId[]; preferred: string[] }
const builtInTemplates: ShowTemplate[] = [
  { name: 'Festival', layers: ['Stage', 'Rigging', 'Lighting', 'Audio', 'LED', 'Site'], pages: ['lighting', 'rigging', 'audio', 'hoists', 'power', 'led-build'], preferred: ['Line arrays', 'Outdoor LED', 'Box truss'] },
  { name: 'Theatre', layers: ['Stage', 'Rigging', 'Lighting', 'Audio', 'Scenery', 'Seating'], pages: ['lighting', 'rigging', 'front', 'schedule', 'patch'], preferred: ['Profiles', 'Fresnels', 'Point-source fills'] },
  { name: 'Corporate', layers: ['Stage', 'Lighting', 'Audio', 'Video', 'Broadcast', 'Seating'], pages: ['lighting', 'audio', 'camera', 'projection', 'power'], preferred: ['Projection', 'Lavalier systems', 'LED wash'] }
].map(({ name, layers, pages, preferred }, i) => ({ name, layers: layers.map((name) => ({ name, visible: true, color: '#608bb0' })), pages: pages as PageId[], titleBlock: { ...defaultTitleBlock(), template: i === 1 ? 'sidebar' : 'standard' }, units: 'metric', preferred }))
function TemplateTools() {
  const p = useStore((s) => s.project)
  const [custom, setCustom] = useState<ShowTemplate[]>([])
  const [name, setName] = useState('')
  const selection = useStore((s) => s.selection)
  const [preferred, setPreferred] = useState(p.drafting?.preferredTypes?.join(', ') ?? '')
  const [pages, setPages] = useState<PageId[]>(p.drafting?.defaultPages ?? ['lighting', 'rigging', 'front', 'schedule'])
  const [message, setMessage] = useState('')
  useEffect(() => { void window.api.libLoad('show-templates').then((data) => { if (Array.isArray(data)) setCustom(data) }).catch(() => setMessage('Could not load saved templates.')) }, [])
  return <section className="section"><h4>Show templates</h4>
    <p className="hint">Applying a template adds its layers and sets the title block style, units and default paperwork. Existing equipment and show details stay in place.</p>
    {[...builtInTemplates, ...custom].map((t, index) => <div key={index} className="btns">
      <button className="btn" onClick={() => {
        useStore.getState().commit((draft) => {
          draft.layers.push(...t.layers.filter((l) => !draft.layers.some((old) => l.name === old.name)))
          draft.units = t.units
          draft.titleBlock = { ...t.titleBlock, values: draft.titleBlock.values, logo: draft.titleBlock.logo || t.titleBlock.logo }
          draft.drafting = { ...draft.drafting, defaultPages: t.pages, preferredTypes: t.preferred, template: t.name }
        })
        setPreferred(t.preferred.join(', ')); setPages(t.pages); setMessage('Applied ' + t.name)
      }}>{t.name}</button><span>{t.preferred.join(' · ')}</span>
    </div>)}
    <Field label="Template name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
    <Field label="Preferred equipment"><input value={preferred} onChange={(e) => setPreferred(e.target.value)} placeholder="Separate entries with commas" /></Field>
    <button className="btn small" disabled={!selection.length} onClick={() => {
      const types = p.objects.filter((o) => selection.includes(o.id)).map((o) =>
        o.kind === 'fixture' ? p.fixtureTypes[o.typeId]?.name ?? o.name : o.name)
      setPreferred([...new Set([...preferred.split(',').map((x) => x.trim()).filter(Boolean), ...types])].join(', '))
    }}>Add selected equipment to preferences</button>
    <details><summary>Default PDF pages</summary>{PAGES.map((page) => <label key={page.id} className="chk"><input type="checkbox" checked={pages.includes(page.id)} onChange={(e) => setPages(e.target.checked ? [...pages, page.id] : pages.filter((id) => id !== page.id))} />{page.title}</label>)}</details>
    <button className="btn" disabled={!name.trim()} onClick={async () => {
      const t: ShowTemplate = { name: name.trim(), layers: p.layers, titleBlock: { ...p.titleBlock, values: {} }, units: p.units, pages, preferred: preferred.split(',').map((x) => x.trim()).filter(Boolean) }
      const next = [...custom.filter((item) => item.name !== t.name), t]
      try { await window.api.libSave('show-templates', next); setCustom(next); setMessage('Saved ' + t.name) } catch (e) { setMessage((e as Error).message) }
    }}>Save current setup as template</button>
    <p role="status">{message}</p>
  </section>
}

export function DraftingTools({ find = false }: { find?: boolean }) {
  const [tab, setTab] = useState('Arrange')
  if (find) return <EquipmentTools finder />
  return <>
    <div className="btns">{['Arrange', 'Equipment', 'Seating', '3D models', 'Templates', 'Find'].map((item) => <button key={item} className={'btn small' + (tab === item ? ' primary' : '')} onClick={() => setTab(item)}>{item}</button>)}</div>
    {tab === 'Arrange' && <LayoutTools />}
    {tab === 'Equipment' && <EquipmentTools key="table" finder={false} />}
    {tab === 'Find' && <EquipmentTools key="finder" finder />}
    {tab === 'Seating' && <SeatingTools />}
    {tab === '3D models' && <ModelTools />}
    {tab === 'Templates' && <TemplateTools />}
  </>
}
