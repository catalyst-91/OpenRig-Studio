// Browse the sourced structural catalogue: facts and ratings with their source, what is unknown, where sources
// disagree, SKUs listed twice, and what another catalogue revision would change.
import { useDeferredValue, useMemo, useState } from 'react'
import { diffCatalogues, duplicateSkus, factConflicts, fieldLabel, lookalikes, PART_KINDS, validateCatalogue, type CatalogueChange, type CatalogueItem, type CatalogueSource, type LoadCase, type SimpleSpanCase, type StructuralCatalogue as Catalogue } from '../engine/structuralCatalogue'
import { STRUCTURAL_CATALOGUE } from '../library/structuralDb'

const { items } = STRUCTURAL_CATALOGUE
const duplicates = duplicateSkus(items)
const duplicateIds = new Set(duplicates.flatMap((d) => d.ids))
const conflicted = new Set(items.filter((i) => factConflicts(i).length).map((i) => i.id))

export function SourceLink({ source }: { source: CatalogueSource }) {
  return <a href={source.url} target="_blank" rel="noreferrer" title={source.url + '\nRead ' + source.retrieved}>
    {new URL(source.url).hostname.replace(/^www\./, '')}{source.page ? ', page ' + source.page : ''}{source.revision ? ', ' + source.revision : ''}</a>
}

export function SpanTable({ chart }: { chart: SimpleSpanCase }) {
  const limited = (row: SimpleSpanCase['rows'][number], key: NonNullable<typeof row.connectionLimited>[number]) => row.connectionLimited?.includes(key) ? '*' : ''
  const cell = (v?: number, star = '', sag?: number) => v === undefined ? '—' : <span title={sag ? 'Published sag ' + sag + ' mm' : 'Sag not known'}>{v}{star}</span>
  return <>
    <div className="production-table"><table className="grid-table">
      <thead><tr><th>Span m</th><th>Spread kg/m</th><th>1 centre kg</th><th>2 × kg</th><th>3 × kg</th><th>4 × kg</th></tr></thead>
      <tbody>{chart.rows.map((r) => <tr key={r.spanM}><td>{r.spanM}</td><td>{cell(r.udlKgM, limited(r, 'udl'), r.sagMm?.udl)}</td><td>{cell(r.centreKg, limited(r, 'centre'), r.sagMm?.centre)}</td>
        <td>{cell(r.thirdKg, limited(r, 'third'), r.sagMm?.third)}</td><td>{cell(r.quarterKg, limited(r, 'quarter'), r.sagMm?.quarter)}</td><td>{cell(r.fifthKg, limited(r, 'fifth'), r.sagMm?.fifth)}</td></tr>)}</tbody>
    </table></div>
    <CaseNotes c={chart} />
  </>
}

function CaseNotes({ c }: { c: LoadCase }) {
  return <>
    {c.reviewOnly && <p className="warn">For reading only. {c.reviewOnly}</p>}
    {c.notes?.map((n) => <p key={n} className="hint">{n}</p>)}
    <p className="hint">{c.basis ? c.basis + '. ' : ''}<SourceLink source={c.source} /></p>
  </>
}

const caseTitle = (c: LoadCase) => c.type === 'simple-span' ? 'Simple span, two supports' + (c.conditions.maxUnrestrainedM ? ', main tube held every ' + c.conditions.maxUnrestrainedM + ' m' : '') : c.type === 'tower' ? 'Maker’s maximum' : c.type === 'cantilever' ? c.label ?? 'Cantilever' : c.type === 'wll' ? c.direction === 'in-line' ? 'Working load limit, in line' : 'Working load limit, straight pull' : 'Area load'

function Part({ item }: { item: CatalogueItem }) {
  const conflicts = factConflicts(item), same = lookalikes(item, items)
  return <div className="catalogue-part">
    <h4>{item.maker} {item.sku}</h4>
    {item.name !== item.sku && <p>{item.name}</p>}
    {!!item.altSkus?.length && <p className="hint">Other codes: {item.altSkus.join(', ')}</p>}
    {duplicates.filter((d) => d.ids.includes(item.id)).map((d) => <p key={d.sku} className="warn">{d.sku} is listed on {d.ids.length} records. Check which page is current.</p>)}
    {conflicts.map((c) => <p key={c.field} className="warn">The manufacturer gives more than one value for {fieldLabel(c.field).toLowerCase()}: {c.facts.map((f) => f.value + ' ' + (f.unit ?? '')).join(' and ')}.</p>)}
    {!!item.facts.length && <table className="grid-table"><thead><tr><th>Fact</th><th>Value</th><th>Source</th></tr></thead>
      <tbody>{item.facts.map((f, i) => <tr key={i}><td>{fieldLabel(f.field)}</td><td>{f.value} {f.unit}</td><td><SourceLink source={f.source} /></td></tr>)}</tbody></table>}
    {!!item.pieces?.length && <><h5>{item.kind === 'sling' ? 'Lengths' : 'Stock lengths'}</h5><p>{item.pieces.map((p) => p.sku + ' (' + p.lengthM + ' m' + (p.massKg ? ', ' + p.massKg + ' kg' : '') + ')').join(', ')}</p></>}
    {item.loadCases.map((c) => <div key={c.id}>
      <h5>{caseTitle(c)}</h5>
      {c.type === 'simple-span' ? <SpanTable chart={c} /> : <>
        {c.type === 'cantilever' && <table className="grid-table"><thead><tr><th>Length m</th><th>Tip load kg</th>{c.rows.some((r) => r.udlKgM) && <th>Spread kg/m</th>}</tr></thead><tbody>{c.rows.map((r) => <tr key={r.lengthM}><td>{r.lengthM}</td><td>{r.pointKg}</td>{c.rows.some((x) => x.udlKgM) && <td>{r.udlKgM ?? '—'}</td>}</tr>)}</tbody></table>}
        {c.type === 'wll' && <div className="kv">{c.liftingKg && <><span>Lifting</span><span>{c.liftingKg} kg</span></>}{c.staticKg && <><span>Static</span><span>{c.staticKg} kg</span></>}</div>}
        {c.type === 'wll' && c.modes && <><table className="grid-table"><thead><tr><th>Choke</th><th>Basket</th><th>60° between legs</th><th>90°</th><th>120°</th></tr></thead>
          <tbody><tr><td>× {c.modes.choke}</td><td>× {c.modes.basket}</td><td>× {c.modes.included60}</td><td>× {c.modes.included90}</td><td>× {c.modes.included120}</td></tr></tbody></table><p className="hint">Factors: <SourceLink source={c.modes.source} /></p></>}
        {c.type === 'tower' && <div className="kv"><span>Up to</span><span>{c.maxKg} kg</span></div>}
        {c.type === 'areal' && <div className="kv"><span>Evenly spread</span><span>{c.kgPerM2} kg/m²</span>{c.requiredLegs && <><span>Legs required</span><span>{c.requiredLegs}</span></>}</div>}
        <CaseNotes c={c} />
      </>}
    </div>)}
    {!!item.unknown.length && <><h5>Not published</h5><p>{item.unknown.map(fieldLabel).join(', ')}</p></>}
    {item.notes.map((n) => <p key={n} className="hint">{n}</p>)}
    {!!same.length && <p className="hint">Same main sizes, different range: {same.map((s) => s.maker + ' ' + s.sku).join(', ')}. Matching sizes do not make parts interchangeable.</p>}
  </div>
}

export function StructuralCatalogue() {
  const [query, setQuery] = useState(''), [kind, setKind] = useState(''), [show, setShow] = useState<'all' | 'rated' | 'attention'>('all')
  const [id, setId] = useState('eurotruss:FD32')
  const [compare, setCompare] = useState<{ name: string; errors: string[]; changes: CatalogueChange[] }>()
  const search = useDeferredValue(query)
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter((i) => (!kind || i.kind === kind) && (show === 'all' || (show === 'rated' ? i.loadCases.some((c) => !c.reviewOnly) : duplicateIds.has(i.id) || conflicted.has(i.id) || i.loadCases.some((c) => c.reviewOnly))) &&
      words.every((w) => [i.maker, i.sku, i.name, ...(i.altSkus ?? []), ...(i.pieces ?? []).map((p) => p.sku)].join(' ').toLowerCase().includes(w)))
  }, [search, kind, show])
  const item = found.find((i) => i.id === id) ?? found[0]
  const load = async (file?: File) => {
    if (!file) return
    try {
      const data: unknown = JSON.parse(await file.text()), errors = validateCatalogue(data)
      setCompare({ name: file.name, errors, changes: errors.length ? [] : diffCatalogues(items, (data as Catalogue).items) })
    } catch { setCompare({ name: file.name, errors: ['The file is not valid JSON.'], changes: [] }) }
  }
  return <section className="section"><h4>Truss and hardware data</h4>
    <p className="hint">{items.length} manufacturer parts, {items.filter((i) => i.facts.length).length} with sourced figures and the rest listed by name only. Version {STRUCTURAL_CATALOGUE.date}. A rating applies only to the load case it is listed under. Nothing here approves a rig by itself.</p>
    <div className="row">
      <input type="search" aria-label="Search parts" placeholder="Maker, code or name" value={query} onChange={(e) => setQuery(e.target.value)} />
      <select aria-label="Part type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{Object.entries(PART_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Filter" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="all">All records</option><option value="rated">With published ratings</option><option value="attention">Needs review</option></select>
    </div>
    <div className="catalogue-split">
      <div className="catalogue-list">{found.slice(0, 200).map((i) => <button key={i.id} className={'li' + (i.id === item?.id ? ' on' : '')} aria-pressed={i.id === item?.id} onClick={() => setId(i.id)}>
        <span className="t"><span className="a">{i.maker} {i.sku}</span><span className="b">{i.name === i.sku ? PART_KINDS[i.kind] : i.name}</span></span>
        {duplicateIds.has(i.id) || conflicted.has(i.id) ? <span className="pill warn">Review</span> : i.loadCases.some((c) => !c.reviewOnly) ? <span className="pill">Rated</span> : i.loadCases.length ? <span className="pill">Reading only</span> : null}</button>)}
        {found.length > 200 && <p className="hint">{found.length - 200} more. Narrow the search to see them.</p>}
        {!found.length && <p className="hint">No parts match. Clear the search or choose another type.</p>}
      </div>
      {item && <Part key={item.id} item={item} />}
    </div>
    <details><summary>Compare with another catalogue file</summary>
      <p className="hint">Shows what a different revision would change. Nothing is imported.</p>
      <input type="file" accept=".json,application/json" aria-label="Catalogue file" onChange={(e) => void load(e.target.files?.[0])} />
      {compare && (compare.errors.length ? <><p className="warn">{compare.name} cannot be used. {compare.errors.length} problem{compare.errors.length === 1 ? '' : 's'}:</p><ul>{compare.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul></>
        : <><p>{compare.changes.length ? compare.changes.length + ' differences in ' + compare.name : compare.name + ' matches this catalogue.'}</p>
          <ul>{compare.changes.slice(0, 100).map((c) => <li key={c.change + c.id}><b>{c.name}</b> {c.change}{c.details.length ? ': ' + c.details.join('; ') : ''}</li>)}</ul></>)}
    </details>
  </section>
}
