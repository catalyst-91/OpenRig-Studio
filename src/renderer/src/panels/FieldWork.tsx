import { changeImpact } from '../engine/showOperations'
import { importPaperwork } from '../library/paperwork'
import { defaultAudio, splGrid } from '../engine/acoustics'
import { housePoints, reviewedHousePoint } from '../engine/houseRigging'
import { objectWatts } from '../engine/power'
import { useEffect, useMemo, useState } from 'react'
import { analyse } from '../engine/analysis'
import { exportCrewView } from '../export/crewView'
import { applySurvey, prepareCrewMarkups, powerFeedRows, voltageDrop, zoneIntersections, type AudioChannel, type CrewMarkup, type PowerFeed, type VenueZone } from '../engine/fieldWork'
import { applyVenue, type VenueTemplate } from '../engine/venueTemplates'
import { checkPatch } from '../engine/patchcheck'
import { fixtureConflicts } from '../engine/fixtureClearance'
import { LED_PANELS } from '../library/power'
import { SPEAKER_TYPES, findSpeaker } from '../library/builtin'
import { caseLabels, labelSheets } from '../export/productionReports'
import { fieldPdf, mmCoords, powerLinePage, rigPickPages, table } from '../export/fieldReports'
import { uid, useStore } from '../lib/store'
import type { BoxObj, FixtureObj, Project, SceneObj, Vec3 } from '../lib/types'
import { Field, MM, Num, Txt } from './ui'

const sections = ['Rigging picks', 'Power feeds', 'As-built', 'Venue setup', 'Audio deployment', 'Substitute', 'Cable labels', 'Crew markups', 'Tour comparison', 'Data sources'] as const
const axes = ['x', 'y', 'z'] as const
const origin = { x: 0, y: 0, z: 0 }
const emptyFeed: PowerFeed = { connector: '', lengthM: 0, areaMm2: 0, phaseMode: 'single' }

function Coordinates({ value, change }: { value: Vec3; change: (value: Vec3) => void }) {
  return <>{axes.map((axis) => <Field key={axis} label={axis.toUpperCase()}><MM value={value[axis]} onChange={(n) => change({ ...value, [axis]: n })} /></Field>)}</>
}

export function FieldWork() {
  const { project, commit, library, selection, set } = useStore()
  const [tab, setTab] = useState<typeof sections[number]>('Rigging picks')
  const [selected, choose] = useState(selection[0] ?? '')
  const [message, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const object = project.objects.find((o) => o.id === selected)
  const field = project.fieldWork ?? {}
  const speakers = library.userSpeakers
  const save = async (name: string, html: string) => {
    setBusy(true)
    try {
      if (await window.api.savePdf(project.name + '-' + name + '.pdf', html, true, 'A4')) notify('Saved ' + name + '.')
    } catch (error) { notify(String(error)) }
    finally { setBusy(false) }
  }
  const select = <Field label="Object"><select value={object?.id ?? ''} onChange={(e) => choose(e.target.value)}>
    <option value="">Select an object</option>{project.objects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
  </select></Field>
  const reveal = (id: string) => { set({ showTools: null, selection: [id], step: 'structural' }); useStore.getState().frameSelection() }
  return <>
    <Field label="Workflow"><select value={tab} onChange={(e) => { setTab(e.target.value as typeof tab); notify('') }}>{sections.map((name) => <option key={name}>{name}</option>)}</select></Field>
    {tab === 'Rigging picks' && <button className="btn primary" disabled={busy} onClick={() => {
      const pages = rigPickPages(project, speakers)
      if (pages.length) void save('rigging-picks', fieldPdf(project, pages))
      else notify('Add a flown hoist before exporting.')
    }}>Export one sheet per pick…</button>}
    {tab === 'Power feeds' && <><PowerFeeds /><button className="btn primary" disabled={busy} onClick={() => void save('power-single-line', fieldPdf(project, [powerLinePage(project)]))}>Export power feeds…</button></>}
    {tab === 'As-built' && <>{select}{object && <Survey key={object.id} object={object} notify={notify} />}</>}
    {tab === 'Venue setup' && <VenueSetup reveal={reveal} notify={notify} />}
    {tab === 'Audio deployment' && <AudioDeployment busy={busy} save={save} />}
    {tab === 'Substitute' && <Substitute notify={notify} />}
    {tab === 'Cable labels' && <><p className="hint">Print paired labels for both ends of each planned cable route.</p>
      <button className="btn primary" disabled={busy || !project.production?.routes?.length} onClick={() => void save('cable-labels', labelSheets(project, caseLabels(project, speakers, [], true), 'large', true))}>Export paired cable labels…</button></>}
    {tab === 'Crew markups' && <CrewMarkups reveal={reveal} notify={notify} />}
    {tab === 'Tour comparison' && <TourComparison />}
    {tab === 'Data sources' && <>{select}{object && <SourceReview key={object.id} object={object} />}</>}
    {message && <p role="status">{message}</p>}
  </>
}

function Survey({ object, notify }: { object: SceneObj; notify: (text: string) => void }) {
  const { project, commit } = useStore()
  const [pos, setPos] = useState(object.pos)
  const [size, setSize] = useState(object.kind === 'box' ? object.size : undefined)
  const [note, setNote] = useState('')
  const delta = { x: pos.x - object.pos.x, y: pos.y - object.pos.y, z: pos.z - object.pos.z }
  return <>
    <p>Planned XYZ {mmCoords(object.pos)} · Difference {mmCoords(delta)}</p>
    <Coordinates value={pos} change={setPos} />
    {size && <details><summary>Measured dimensions</summary><Coordinates value={size} change={setSize} /></details>}
    <Field label="Site notes"><Txt value={note} onChange={setNote} /></Field>
    <button className="btn" onClick={() => commit((p) => {
      const fields = p.fieldWork ??= {}
      ;(fields.surveys ??= []).push({ id: uid(), objectId: object.id, pos, size, note, at: new Date().toISOString() })
    })}>Save measurement</button>
    {(project.fieldWork?.surveys ?? []).filter((row) => row.objectId === object.id).map((row) =>
      <div className="row" key={row.id}><span>{mmCoords(row.pos)} · {row.note} · {new Date(row.at).toLocaleString()}</span>
        <button className="btn small" onClick={() => {
          if (!applySurvey(structuredClone(project), row)) { notify('The object is locked or the reading does not align with its chord.'); return }
          commit((p) => { applySurvey(p, row) })
          notify('Applied measurement. Review the structural and clearance checks.')
        }}>Apply to plan</button></div>)}
  </>
}

function PowerFeeds() {
  const { project, commit } = useStore()
  const rows = useMemo(() => powerFeedRows(project), [project])
  const [key, setKey] = useState('')
  const row = rows.find((r) => r.id === key)
  if (!rows.length) return <p className="hint">Build a power plan to see its supply and circuit paths.</p>
  const feed = row && project.fieldWork?.feeds?.[row.id] || { ...emptyFeed, phaseMode: row?.phase === '3 phase' ? 'three' : 'single' } as PowerFeed
  const change = (patch: Partial<PowerFeed>) => row && commit((p) => { ((p.fieldWork ??= {}).feeds ??= {})[row.id] = { ...feed, ...patch } })
  const drop = row && voltageDrop(feed, row.current)
  return <><Field label="Feed"><select value={key} onChange={(e) => setKey(e.target.value)}><option value="">Choose a feed</option>
    {rows.map((r) => <option key={r.id} value={r.id}>{r.path} · {r.current.toFixed(1)} A</option>)}</select></Field>
    {row && <><Field label="Via sub-distro"><Txt value={feed.via ?? ''} onChange={(via) => change({ via })} /></Field>
      <Field label="Connector"><Txt value={feed.connector} onChange={(connector) => change({ connector })} /></Field>
      <Field label="Length"><Num value={feed.lengthM} min={0} unit="m" onChange={(lengthM) => change({ lengthM })} /></Field>
      <Field label="Copper area"><Num value={feed.areaMm2} min={0} unit="mm²" onChange={(areaMm2) => change({ areaMm2 })} /></Field>
      <p>{drop == null ? 'Enter the cable length and conductor area.' : 'Estimated drop · ' + drop.toFixed(2) + ' V'}</p></>}
  </>
}

function VenueSetup({ reveal, notify }: { reveal: (id: string) => void; notify: (text: string) => void }) {
  const { project, commit, set } = useStore()
  const [drawing, setDrawing] = useState('')
  const [shown, setShown] = useState(1)
  const [known, setKnown] = useState(1)
  const [zoneId, setZoneId] = useState('')
  const zone = project.fieldWork?.zones?.find((item) => item.id === zoneId)
  const update = (patch: Partial<VenueZone>) => commit((p) => {
    const item = p.fieldWork?.zones?.find((candidate) => candidate.id === zoneId)
    if (item) Object.assign(item, patch)
  })
  return <>
    <Field label="Drawing"><select value={drawing} onChange={(e) => setDrawing(e.target.value)}><option value="">Choose imported drawing</option>
      {project.underlays.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
    <Field label="Distance on plan"><MM value={shown} onChange={setShown} /></Field>
    <Field label="Known distance"><MM value={known} onChange={setKnown} /></Field>
    <button className="btn" disabled={!drawing || !(known > 0 && shown > 0)} onClick={() => {
      const ratio = known / shown
      commit((p) => {
        const u = p.underlays.find((item) => item.id === drawing)
        if (!u) return
        if (u.widthM) u.widthM *= ratio
        if (u.heightM) u.heightM *= ratio
        if (u.segments) for (const layer of Object.keys(u.segments)) u.segments[layer] = u.segments[layer].map((n) => n * ratio)
        for (const point of u.rigPoints ?? []) { point.x *= ratio; point.y *= ratio }
      })
      setShown(known)
      notify('Updated the drawing scale and its rig point positions.')
    }}>Calibrate drawing</button>
    <h4>Stage datum</h4>
    <Coordinates value={project.fieldWork?.datum ?? origin} change={(datum) => commit((p) => { (p.fieldWork ??= {}).datum = datum })} />
    <div className="row"><select value={zoneId} aria-label="Venue zone" onChange={(e) => setZoneId(e.target.value)}>
      <option value="">Choose a venue zone</option>{project.fieldWork?.zones?.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
    </select><button className="btn" onClick={() => {
      const id = uid()
      commit((p) => { ((p.fieldWork ??= {}).zones ??= []).push({ id, name: 'New zone', kind: 'keep clear', pos: { x: 0, y: 0, z: 1 }, size: { x: 2, y: 2, z: 2 } }) })
      setZoneId(id)
    }}>Add zone</button></div>
    {zone && <><Field label="Name"><Txt value={zone.name} onChange={(name) => update({ name })} /></Field>
      <Field label="Use"><select value={zone.kind} onChange={(e) => update({ kind: e.target.value as VenueZone['kind'] })}><option>access</option><option>keep clear</option><option>audience</option></select></Field>
      <h4>Centre</h4><Coordinates value={zone.pos} change={(pos) => update({ pos })} />
      <h4>Dimensions</h4><Coordinates value={zone.size} change={(size) => update({ size })} />
      {zoneIntersections(project, zone).map((item) => <button className="btn small warn" key={item.id} onClick={() => reveal(item.id)}>{item.name} intersects {zone.name}</button>)}
      <button className="btn small" onClick={() => { commit((p) => { p.fieldWork!.zones = p.fieldWork!.zones?.filter((z) => z.id !== zoneId) }); setZoneId('') }}>Remove zone</button>
    </>}
    <button className="btn" onClick={() => set({ showTools: null, showVenueTemplates: true })}>Save as venue template…</button>
  </>
}

const emptyChannel: AudioChannel = { rack: '', amp: '', dsp: '', circuit: '', polarity: 'normal', measurement: '' }

function AudioDeployment({ busy, save }: { busy: boolean; save: (name: string, html: string) => void }) {
  const { project, commit } = useStore()
  const [id, setId] = useState('')
  const arrays = project.objects.filter((o) => o.kind === 'speaker')
  const value = project.fieldWork?.audio?.[id] ?? emptyChannel
  const update = (patch: Partial<AudioChannel>) => commit((p) => { ((p.fieldWork ??= {}).audio ??= {})[id] = { ...value, ...patch } })
  const exportAudio = () => {
    const groups = new Map<string, unknown[][]>()
    for (const a of arrays) {
      const channel = project.fieldWork?.audio?.[a.id] ?? emptyChannel
      const key = channel.rack || a.name
      const rows = groups.get(key) ?? []
      rows.push([a.name, a.role, channel.amp, channel.dsp, channel.circuit, channel.polarity,
        a.delayMs ?? 0, arrays.find((item) => item.id === a.delayRefId)?.name, channel.measurement])
      groups.set(key, rows)
    }
    save('audio-deployment', fieldPdf(project, [...groups].map(([title, rows]) => ({ title: title + ' · Audio deployment',
      body: table(['Hang / zone', 'Role', 'Amp channel', 'DSP output', 'Speaker circuit', 'Polarity', 'Delay ms', 'Delay reference', 'Measurement point'], rows) }))))
  }
  return <><Field label="Hang or zone"><select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose speaker</option>
    {arrays.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
    {id && <>
      {([['rack', 'Rack'], ['amp', 'Amplifier / channel'], ['dsp', 'DSP output'], ['circuit', 'Speaker circuit'], ['measurement', 'Measurement point']] as const)
        .map(([key, label]) => <Field key={key} label={label}><Txt value={value[key]} onChange={(text) => update({ [key]: text })} /></Field>)}
      <Field label="Polarity"><select value={value.polarity} onChange={(e) => update({ polarity: e.target.value as AudioChannel['polarity'] })}><option>normal</option><option>reversed</option></select></Field>
    </>}
    <button className="btn primary" disabled={busy || !arrays.length} onClick={exportAudio}>Export audio deployment…</button>
  </>
}

function Substitute({ notify }: { notify: (text: string) => void }) {
  const { project, selection, commit, library } = useStore()
  const [typeId, choose] = useState('')
  const objects = project.objects.filter((o) => selection.includes(o.id))
  const kind = objects.every((o) => o.kind === 'fixture') ? 'fixture' : objects.every((o) => o.kind === 'speaker') ? 'speaker'
    : objects.every((o) => o.kind === 'box' && o.led) ? 'led' : undefined
  const speakers = [...library.userSpeakers, ...SPEAKER_TYPES]
  const choices = kind === 'fixture' ? [...new Map([...library.gdtfFiles, ...Object.values(project.fixtureTypes)].filter((f) => f.gdtfPath)
    .map((f) => [f.id, { id: f.id, name: f.manufacturer + ' ' + f.name, fixture: f }])).values()]
    : kind === 'speaker' ? speakers.filter((s) => s.kind !== 'bumper').map((s) => ({ id: s.id, name: s.maker + ' ' + s.model, fixture: undefined }))
      : LED_PANELS.map((p) => ({ id: p.id, name: p.maker + ' ' + p.name, fixture: undefined }))
  const choice = choices.find((item) => item.id === typeId)
  const substitute = (p: Project) => {
    if (choice?.fixture) p.fixtureTypes[choice.id] = choice.fixture
    for (const o of p.objects) {
      if (!selection.includes(o.id) || o.locked) continue
      if (o.kind === 'fixture' && choice?.fixture) {
        const current = o.mode
        o.typeId = typeId
        o.mode = choice.fixture.modes.find((mode) => mode.name === current)?.name ?? choice.fixture.modes[0]?.name ?? ''
      } else if (o.kind === 'speaker') {
        const type = findSpeaker(typeId, library.userSpeakers)
        o.typeId = typeId
        o.bumperId = type.bumperId
        o.bumperKg = type.bumperId ? findSpeaker(type.bumperId, library.userSpeakers).weightKg : 0
        o.bumperExt = undefined
        o.framePickHoles = undefined
        o.splays = o.splays.map((angle) => Math.max(type.minSplay ?? 0, Math.min(angle, type.maxSplay ?? angle)))
      } else if (o.kind === 'box' && o.led) {
        o.led = { panelId: typeId, mount: o.led.mount, fps: o.led.fps, bitDepth: o.led.bitDepth }
      }
    }
  }
  if (!objects.length || !kind) return <p>Select fixtures, speakers or LED walls from one equipment category in the drawing before opening this tool.</p>
  const draft = choice ? structuredClone(project) : undefined
  if (draft) substitute(draft)
  const patch = draft && checkPatch(draft).issues.filter((row) => row.level === 'error').length
  const clearance = draft && fixtureConflicts(draft).filter((pair) => pair.some((o) => selection.includes(o.id))).length
  const counts = (p: Project) => {
    const a = analyse(p, library.userSpeakers)
    return [a.totals.flownKg, p.objects.reduce((sum, o) => sum + (objectWatts(p, o) ?? 0), 0), a.warnings.filter((w) => w.level === 'error').length]
  }
  const before = draft && counts(project)
  const after = draft && counts(draft)
  return <><p>{objects.length} selected · {objects.filter((o) => o.locked).length} locked</p>
    <Field label="Replacement"><select value={typeId} onChange={(e) => choose(e.target.value)}><option value="">Choose replacement</option>
      {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {before && after && <><p>Flown load {before[0].toFixed(1)} → {after[0].toFixed(1)} kg · Estimated equipment power {before[1]} → {after[1]} W</p>
      <p>{patch} patch errors · {after[2]} structural errors · {clearance} selected fixture clearances to check</p>
      {draft && <details><summary>Cross-department impact</summary>
        <div className="production-table" dangerouslySetInnerHTML={{ __html: table(['Department', 'Item', 'Change'],
          changeImpact(project, draft, library.userSpeakers).map((row) => [row.section, row.name, row.detail])) }} />
      </details>}
      {kind === 'led' && <p>Replacement walls regenerate cabinet layout, rigging options and cable runs.</p>}
      <button className="btn primary" onClick={() => { commit(substitute); notify('Applied replacement to the unlocked selection.') }}>Apply replacement</button></>}
  </>
}

function CrewMarkups({ reveal, notify }: { reveal: (id: string) => void; notify: (text: string) => void }) {
  const { project, commit, library } = useStore()
  const [incoming, setIncoming] = useState<ReturnType<typeof prepareCrewMarkups> & { base: Project }>()
  const [selected, setSelected] = useState<string[]>([])
  const [showReviewed, setShowReviewed] = useState(false)
  const importNotes = async () => {
    try {
      setIncoming(undefined)
      const [file] = await window.api.openFiles([{ name: 'OpenRig crew report', extensions: ['json'] }])
      if (!file) return
      if (useStore.getState().project !== project) throw new Error('The project changed while opening the file. Open the report again.')
      const report = prepareCrewMarkups(project, JSON.parse(new TextDecoder().decode(file.data)))
      setIncoming({ ...report, base: project })
      setSelected(report.rows.map((m) => m.id))
      notify('')
    } catch (error) { notify(String(error)) }
  }
  const name = (id: string) => project.objects.find((o) => o.id === id)?.name
  const detail = (m: CrewMarkup) => <>
    {(m.revision || m.author || m.at) && <small>{[m.revision && 'Revision ' + m.revision, m.author, m.at && new Date(m.at).toLocaleString()].filter(Boolean).join(' · ')}</small>}
    <p>{m.videoSeconds != null && <strong>{m.videoSeconds.toFixed(1)} s · </strong>}{m.note}</p>
    {m.photo && <img src={m.photo} alt="Crew markup attachment" style={{ maxWidth: 'min(100%, 280px)' }} />}
  </>
  return <>
    <p className="hint">Send an offline markup pack to the crew. They can pick objects on the plan, add notes and photos, then return a JSON report for review.</p>
    <div className="btns"><button className="btn" disabled={!project.objects.length} onClick={async () => {
      try {
        const path = await window.api.saveFile(project.name + '-field-markup.html', [{ name: 'Offline field markup', extensions: ['html'] }],
          exportCrewView(project, library.userSpeakers, { markupOnly: true }))
        if (path) notify('Field markup pack saved.')
      } catch (error) { notify(String(error)) }
    }}>Export field markup pack…</button><button className="btn" onClick={() => void importNotes()}>Review returned report…</button></div>
    {incoming && <section className="section"><h4>Incoming report</h4>
      <p>{incoming.rows.length} ready · {incoming.missing} missing objects · {incoming.duplicates} already present · {incoming.invalid} invalid or over limit</p>
      {incoming.rows.map((m) => <article className="section" key={m.id}><label className="chk">
        <input type="checkbox" checked={selected.includes(m.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, m.id] : selected.filter((id) => id !== m.id))} />
        {name(m.objectId) ?? 'Missing object'}</label>{detail(m)}</article>)}
      {incoming.base !== project && <p className="warn">The project changed. Reopen the report to confirm its object links.</p>}
      <div className="btns"><button className="btn primary" disabled={!selected.length || incoming.base !== project} onClick={() => {
        const rows = incoming.rows.filter((m) => selected.includes(m.id))
        commit((p) => { ((p.fieldWork ??= {}).markups ??= []).push(...rows) })
        setIncoming(undefined); notify('Added ' + rows.length + ' markups to the review queue.')
      }}>Add selected to review queue</button><button className="btn" onClick={() => setIncoming(undefined)}>Close report</button></div>
    </section>}
    <h4>Review queue</h4>
    <label className="chk"><input type="checkbox" checked={showReviewed} onChange={(e) => setShowReviewed(e.target.checked)} />Show reviewed markups</label>
    {project.fieldWork?.markups?.filter((m) => showReviewed || !m.reviewed).map((m) => <article className="section" key={m.id}>
      <div className="btns"><button className="btn small" disabled={!name(m.objectId)} onClick={() => reveal(m.objectId)}>{name(m.objectId) ?? 'Missing object'}</button>
        <button className="btn small" onClick={() => commit((p) => {
          const row = p.fieldWork?.markups?.find((item) => item.id === m.id)
          if (row) row.reviewed = !row.reviewed
        })}>{m.reviewed ? 'Reopen markup' : 'Mark reviewed'}</button></div>
      {detail(m)}
    </article>)}
  </>
}

function TourComparison() {
  const { project, library } = useStore()
  const [venues, setVenues] = useState<VenueTemplate[]>([])
  const [chosen, choose] = useState<string[]>([])
  const [message, notify] = useState('')
  useEffect(() => { void window.api.libLoad('venue-templates').then((data) => { if (Array.isArray(data)) setVenues(data) }).catch(() => notify('Could not read venue templates.')) }, [])
  const report = venues.filter((v) => chosen.includes(v.id)).map((venue) => {
    const candidate = structuredClone(project)
    delete candidate.venueReference
    // Start from the show rig; each candidate contributes its own drawings and stage.
    candidate.underlays = []
    candidate.objects = candidate.objects.filter((o) => o.kind !== 'box' || !['Stage', 'Set'].includes(o.layer) || o.led || o.projection)
    let index = 0
    applyVenue(candidate, venue, () => 'tour-' + venue.id + '-' + ++index, true)
    const analysis = analyse(candidate, library.userSpeakers)
    const feeds = powerFeedRows(candidate)
    const room = venue.stage.find((o) => o.role === 'deck')
    const anchors = housePoints(candidate).filter(({ point }) => reviewedHousePoint(point))
    const hoists = candidate.objects.filter((object) => object.kind === 'hoist' && object.suspension !== 'ground')
    const aligned = hoists.filter((hoist) => anchors.some(({ world, point }) =>
      Math.hypot(world.x - hoist.pos.x, world.y - hoist.pos.y) <= .005 &&
      world.z > hoist.pos.z && point.maxKg! >= (analysis.hoists[hoist.id]?.buildingKg ?? Infinity))).length
    const audience = venue.zones?.find((z) => z.kind === 'audience')
    if (audience) {
      const { pos, size } = audience
      candidate.settings.audio = { ...(candidate.settings.audio ?? defaultAudio()), audience: {
        x0: pos.x - size.x / 2, x1: pos.x + size.x / 2, y0: pos.y - size.y / 2, y1: pos.y + size.y / 2
      } }
    }
    const coverage = candidate.objects.some((o) => o.kind === 'speaker') ? splGrid(candidate, library.userSpeakers, 2) : undefined
    return { venue, power: feeds.filter((row) => row.phase === '3 phase').length,
      height: Math.max(0, ...candidate.objects.filter((o) => o.kind === 'truss' || o.kind === 'hoist').map((o) => o.pos.z)),
      rig: analysis.warnings.filter((w) => w.level === 'error').length, room, aligned, hoists: hoists.length, coverage }
  })
  return <><p className="hint">Compare this rig against saved venue drawings and house circuits. Reconfirm rig point assignments at each stop.</p>
    {venues.map((venue) => <label key={venue.id} className="chk"><input type="checkbox" checked={chosen.includes(venue.id)}
      onChange={(e) => choose(e.target.checked ? [...chosen, venue.id] : chosen.filter((id) => id !== venue.id))} /> {venue.name}</label>)}
    {!venues.length && <p className="hint">Save venue templates to compare stops.</p>}
    {report.map(({ venue, power, height, rig, room, aligned, hoists, coverage }) => <p key={venue.id}><strong>{venue.name}</strong> · {venue.house.length} house circuits · {power} distros · {height.toFixed(2)} m highest trim · {rig} structural findings
      {room && ' · Stage ' + room.size.x + ' × ' + room.size.y + ' m'} · {venue.underlays.reduce((n, u) => n + (u.rigPoints?.length ?? 0), 0)} house picks · {aligned}/{hoists} aligned candidate positions{coverage && Number.isFinite(coverage.min) ? ' · Estimated ' + coverage.min.toFixed(0) + '–' + coverage.max.toFixed(0) + ' dB over audience grid' : ''}</p>)}
    {message && <p role="status">{message}</p>}
  </>
}

function SourceReview({ object }: { object: SceneObj }) {
  const { project, commit } = useStore()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const source = project.fieldWork?.sources?.[object.id] ?? { url: '', revision: '', verified: false, attachmentId: undefined }
  const attachment = project.paperwork?.find((item) => item.id === source.attachmentId)
  const id = object.id
  const attach = async () => {
    setBusy(true)
    try {
      const [file] = await window.api.openFiles([{ name: 'Equipment spec sheet', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }])
      if (!file) return
      const document = await importPaperwork(file, uid())
      commit((p) => {
        if (!p.objects.some((item) => item.id === id)) return
        const files = p.paperwork ??= []
        files.push(document)
        const sources = (p.fieldWork ??= {}).sources ??= {}
        sources[id] = { ...(sources[id] ?? { url: '', revision: '' }), attachmentId: document.id, verified: false }
      })
    } catch (error) { setStatus(String(error)) }
    finally { setBusy(false) }
  }
  const change = (patch: Partial<typeof source>) => commit((p) => {
    ((p.fieldWork ??= {}).sources ??= {})[object.id] = { ...source, ...patch }
  })
  return <>
    <Field label="Spec sheet URL"><Txt value={source.url} onChange={(url) => change({ url, verified: false })} /></Field>
    <Field label="Document revision"><Txt value={source.revision} onChange={(revision) => change({ revision, verified: false })} /></Field>
    <button className="btn" disabled={busy} onClick={() => void attach()}>Attach spec sheet…</button>
    {attachment && <p>{attachment.name} is available in Imported paperwork.</p>}
    {status && <p role="status">{status}</p>}
    <label className="chk"><input type="checkbox" disabled={(!attachment && !source.url.trim()) || !source.revision.trim()} checked={source.verified && (!!attachment || !!source.url.trim())}
      onChange={(e) => change({ verified: e.target.checked })} /> Verified for this object</label>
  </>
}
