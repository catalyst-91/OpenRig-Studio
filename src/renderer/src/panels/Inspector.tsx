import { fixtureEmitters } from '../library/fixtureEmitters'
import { fixtureControls } from '../library/fixtureControls'
import { fixtureRenderModel } from '../library/customModels'
import { useFixturePreview } from '../lib/fixturePreview'
import { isLocked } from '../engine/classes'
import { surfaceBelow } from '../engine/conflicts'
import { validateDraft } from '../engine/drafting'
import { createLinks } from '../engine/linkedLayout'
import { fixtureForProject } from '../library/specRegistry'
import { resizeRigSpan, rigConnections } from '../engine/rigLayout'
import { originalSpecId } from '../library/specRegistry'
import { ConnectionReviewQueue, LoadPathReview } from './LoadPathReview'
import { triangleRoll } from '../engine/trussChords'
import { CouplerTools } from './CouplerTools'
import { LoadTableCheck } from './LoadTableCheck'
import { cataloguePart, partsFor, stockLengths } from '../library/structuralDb'
import { SlingSelect } from './SlingSelect'
import { factValue } from '../engine/structuralCatalogue'
import { RigLayout } from './RigLayout'
import { ChordMount } from './ChordMount'
import { breakdown, breakdownText } from '../engine/trussSections'
import { BeamFields } from './BeamFields'
import { planPower } from '../engine/power'
import { footprintOf } from '../engine/patchcheck'
import { ProjectionFields } from './Projection'
import { offerLedSupport } from './VenueRigging'
import { housePoints, reviewedHousePoint } from '../engine/houseRigging'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { makeBox, useStore } from '../lib/store'
import { SPEAKER_ROLES } from '../lib/types'
import type { FixtureObj, HoistObj, Project, SceneObj, SlingMaterial, SpeakerArrayObj, TrussObj, Vec3, BoxObj } from '../lib/types'
import { HOIST_TYPES, SPEAKER_TYPES, TRUSS_TYPES, findHoist, findSpeaker, findTruss, bumpersFor, GENERIC_FIXTURES } from '../library/builtin'
import { hangAlong, hangStations, type HangOptions } from '../engine/hangTools'
import { chordLength, nearestBottomChord, trussChords } from '../engine/trussChords'
import { arrayGeometry, arrayPickPoints, suggestFramePicks, type Analysis } from '../engine/analysis'
import { cubeKg, isVertical } from '../engine/joints'
import { UprightStabilityCard } from './UprightStability'
import { Globe } from 'lucide-react'
import { LED_PANELS, specSearchUrl } from '../library/power'
import { ledBuild, elecOf } from '../engine/led'
import { ObjectArtwork } from './ImagePicker'
import { MATERIALS } from '../views/setMeshes'
import { ROOF_ATTACH, TRUSS_ATTACH, defaultRig, motorSpec, rigStack, type RigSettings } from '../library/hardware'
import { SLING_MATERIALS, steelMakeUp } from '../engine/rigmath'
import { Field, MM, Num, Txt, Util, UtilBar, mmTxt } from './ui'
import { chairCapacity, seatsTable, setTableChairs, stageCentre, tableChairs } from '../engine/tableSeating'
import { uid } from '../lib/store'
import { PatchEquipmentFields } from './PatchEquipment'
import { EffectPatch } from './EffectPatch'
import { clearRoomHaze, useRoomHaze } from '../lib/roomHaze'
import { isAirEffect, ROOM_HAZE_DEFAULTS, SFX_DEFAULTS, SFX_NOTES, type SfxSettings } from '../engine/sfx'
import { estimatedLumens, iesOf, parseIes } from '../engine/photometrics'
import { GuysEditor, LineLoadsEditor } from './TrussExtras'
import { DECK_KINDS, DECK_MODULES, deckParts, deckSystemOf, hollowDeck, type DeckSystem } from '../engine/deckSystem'

export function Inspector({ analysis }: { analysis: Analysis }) {
  const sel = useStore((s) => s.selection)
  const objects = useStore((s) => s.project.objects)
  const byId = new Map(objects.map((o) => [o.id, o]))
  const objs = sel.flatMap((id) => { const object = byId.get(id); return object ? [object] : [] })
  if (!objs.length)
    return (
      <div className="pb">
        <p className="hint">Nothing selected. Click an object in the view, or pick from the library on the left and click in the view to place it.</p>
        <ConnectionReviewQueue analysis={analysis} />
        <RigSummary analysis={analysis} />
      </div>
    )
  if (objs.length > 1) return <MultiInspector objs={objs} analysis={analysis} />
  return <Single o={objs[0]} analysis={analysis} />
}

function RigSummary({ analysis }: { analysis: Analysis }) {
  const t = analysis.totals
  const errs = analysis.warnings.filter((w) => w.level === 'error').length
  const warns = analysis.warnings.filter((w) => w.level === 'warn').length
  return (
    <div className="section">
      <h4>Rig summary</h4>
      <div className="kv">
        <span>Flown weight</span><span>{t.flownKg.toFixed(1)} kg</span>
        <span>Ground weight</span><span>{t.groundKg.toFixed(1)} kg</span>
        <span>Hoists / points</span><span>{t.hoists}</span>
        <span>Fixtures</span><span>{t.fixtures}</span>
        <span>Power (known)</span><span>{(t.powerW / 1000).toFixed(1)} kW</span>
        <span>Checks</span><span className={errs ? 'bad' : warns ? 'warn' : 'ok'}>{errs ? `${errs} errors` : warns ? `${warns} warnings` : 'OK'}</span>
      </div>
    </div>
  )
}

function XYZ({ v, onChange, deg }: { v: Vec3; onChange: (v: Vec3) => void; deg?: boolean }) {
  const C = deg ? ({ value, onChange: oc }: { value: number; onChange: (n: number) => void }) => <Num value={value} unit="°" step={1} onChange={oc} /> : MM
  return (
    <div className="xyz">
      <C value={v.x} onChange={(x) => onChange({ ...v, x })} />
      <C value={v.y} onChange={(y) => onChange({ ...v, y })} />
      <C value={v.z} onChange={(z) => onChange({ ...v, z })} />
    </div>
  )
}

function Single({ o, analysis }: { o: SceneObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const layers = useStore((s) => s.project.layers)
  const trussStep = useStore((s) => s.step === 'truss')
  const u = (patch: Partial<SceneObj>) => update(o.id, patch)
  return (
    <div className="pb">
      {o.kind === 'fixture' && <FixtureAssignments fixture={o} />}
      <div className="section">
        <h4>{kindLabel(o.kind)}</h4>
        <Field label="Name"><Txt value={o.name} onChange={(name) => u({ name })} /></Field>
        <Field label="Layer">
          <select value={o.layer} onChange={(e) => u({ layer: e.target.value })}>
            {layers.map((l) => <option key={l.name}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="X / Y / Z" unit="mm"><XYZ v={o.pos} onChange={(pos) => u({ pos })} /></Field>
        <Field label="Rotation" unit="°"><XYZ v={o.rot} deg onChange={(rot) => u({ rot })} /></Field>
        <label className="chk"><input type="checkbox" checked={!o.hideFromPaperwork} onChange={(e) => u({ hideFromPaperwork: !e.target.checked || undefined })} /> Include in PDF paperwork</label>
        <Field label="Locked"><input type="checkbox" checked={!!o.locked} onChange={(e) => u({ locked: e.target.checked })} /></Field>
      </div>
      <LoadPathReview key={o.id + '-load-path'} object={o} analysis={analysis} />
      <DirectMountFields objects={[o]} />
      {o.kind === 'truss' && <TrussFields key={o.id} o={o} analysis={analysis} />}
      {o.kind === 'hoist' && <HoistFields o={o} analysis={analysis} />}
      {!o.directMount && (o.kind === 'fixture' || (o.kind === 'box' && o.role === 'load')) && <ChordMount object={o} />}
      {o.kind === 'fixture' && <FixtureFields o={o} analysis={analysis} />}
      {o.kind === 'speaker' && <SpeakerFields o={o} analysis={analysis} />}
      {o.kind === 'box' && seatsTable(o) && <TableSeatingFields o={o} />}
      {o.kind === 'box' && o.seatsAt && <SeatFields o={o} />}
      {o.kind === 'box' && <BoxFields o={o} />}
      <div className="section">
        <h4>Notes</h4>
        <textarea rows={2} defaultValue={o.notes ?? ''} onBlur={(e) => e.target.value !== (o.notes ?? '') && u({ notes: e.target.value })} />
      </div>
      {trussStep && <RigLayout key={o.id} objects={[o]} analysis={analysis} />}
      {trussStep && o.kind === 'truss' && <CouplerTools key={o.id} first={o} attached={analysis.attached} />}
    </div>
  )
}

const kindLabel = (k: SceneObj['kind']) => ({ truss: 'Truss', hoist: 'Hoist / rig point', fixture: 'Fixture', speaker: 'Speaker / array', focus: 'Focus point', box: 'Object' })[k]

/** Parametric truss: the run drawn as stock sections with couplers. */
function SectionBar({ length, stock, onRound }: { length: number; stock?: number[]; onRound: (l: number) => void }) {
  const b = breakdown(length, stock)
  const parts = [...b.sections.map((s) => ({ s, spacer: false })), ...(b.spacer ? [{ s: b.spacer, spacer: true }] : [])]
  const rounded = Math.max(0.25, Math.round(length * 4) / 4)
  return (
    <div className="section-bar-wrap">
      <div className="section-bar" title={breakdownText(length, stock)}>
        {parts.map((p, i) => <span key={i} className={p.spacer ? 'sp' : ''} style={{ flex: p.s }}>{p.s >= 0.75 ? (p.spacer ? Math.round(p.s * 1000) + ' mm' : p.s + ' m') : ''}</span>)}
      </div>
      <div className="hint" style={{ margin: '3px 0 0' }}>{breakdownText(length, stock)} · {b.joints} coupler{b.joints === 1 ? '' : 's'}
        {b.spacer > 0 && <button className="btn small ghost" style={{ marginLeft: 6 }} onClick={() => onRound(rounded)}>Round to {rounded} m</button>}
      </div>
    </div>
  )
}

function TrussFields({ o, analysis }: { o: TrussObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const r = analysis.trusses[o.id]
  const tt = findTruss(o.typeId)
  const stock = stockLengths(o.typeId)
  const dataSheet = tt.loadTableUrl ?? findTruss(originalSpecId(o.typeId)).loadTableUrl
  const [lengthChoice, setLengthChoice] = useState<number>()
  const nearestStock = Math.max(.25, Math.round((lengthChoice ?? o.length) * 4) / 4)
  const [connectedChoice, setConnectedChoice] = useState<{ length: number; customLength: boolean }>()
  const chooseLength = (length: number, customLength = false, adjustConnected?: boolean) => {
    const state = useStore.getState()
    const graph = rigConnections(state.project, analysis.attached)
    const hasConnected = state.project.objects.some((object) => object.kind === 'truss' && graph.get(o.id)?.has(object.id))
    if (length !== o.length && adjustConnected === undefined && hasConnected) {
      setLengthChoice(undefined)
      setConnectedChoice({ length, customLength })
      return
    }
    try {
      if (length === o.length) update(o.id, { customLength })
      else {
        const draft = resizeRigSpan(state.project, o, graph, length, adjustConnected)
        const span = draft.objects.find((object) => object.id === o.id)
        if (span?.kind === 'truss') span.customLength = customLength
        state.commit((project) => { project.objects = draft.objects })
      }
      setLengthChoice(undefined)
      setConnectedChoice(undefined)
    } catch (error) { state.setStatus((error as Error).message) }
  }
  return (
    <>
      <div className="section">
        <h4>Truss</h4>
        <Field label="Type">
          <select value={o.typeId} onChange={(e) => update(o.id, { typeId: e.target.value })}>
            {!TRUSS_TYPES.some((t) => t.id === o.typeId) && <option value={o.typeId}>{tt.maker} {tt.model} · project spec</option>}
            {TRUSS_TYPES.map((t) => <option key={t.id} value={t.id}>{t.maker} {t.model}</option>)}
          </select>
        </Field>
        {<details className="section">
          <summary>Structural data</summary>
          {dataSheet && <p><a href={dataSheet} target="_blank" rel="noreferrer">Manufacturer load data</a></p>}
          <p className="hint">Enter values for this installed orientation, restraint and load case. {o.piece === 'cube' ? ' The corner model assumes a rigid joint.' : ' Blank stiffness uses a geometric estimate.'}</p>
          <Field label="Reference"><Txt value={o.structural?.reference ?? ''} onChange={(reference) => update(o.id, { structural: { momentKNm: tt.allowMoment, shearKN: tt.allowShear, ...o.structural, reference } })} /></Field>
          {([
            ['momentKNm', 'Moment limit', 'kN·m'], ['shearKN', 'Shear limit', 'kN'],
            ['strongEIkNm2', 'Local Y stiffness', 'kN·m²'], ['weakEIkNm2', 'Local Z stiffness', 'kN·m²']
          ] as const).filter(([key]) => o.piece !== 'cube' || key === 'momentKNm' || key === 'shearKN').map(([key, label, unit]) => <Field key={key} label={label}><Num min={0} unit={unit}
            value={o.structural?.[key] ?? (key === 'momentKNm' ? tt.allowMoment : key === 'shearKN' ? tt.allowShear : 0)}
            onChange={(value) => update(o.id, { structural: { reference: '', momentKNm: tt.allowMoment, shearKN: tt.allowShear, ...o.structural, [key]: value } })} /></Field>)}
        </details>}
        {o.piece === 'cube' && partsFor('corner', o.typeId).length > 0 && <>
          <Field label="Corner part"><select value={o.partId ?? ''} onChange={(e) => update(o.id, { partId: e.target.value || undefined })}>
            <option value="">Not chosen</option>{partsFor('corner', o.typeId).map((part) => <option key={part.id} value={part.id}>{part.sku} · {part.name}</option>)}</select></Field>
          {o.partId && <p className="hint">Eurotruss publishes no mass or strength for this corner. Enter both from the supplier.</p>}
        </>}
        {o.piece === 'cube' && <Field label="Installed corner weight"><Num min={0} unit="kg" value={o.cornerWeightKg ?? cubeKg(o.typeId)}
          onChange={(cornerWeightKg) => update(o.id, { cornerWeightKg })} /></Field>}
        {o.piece === 'ring' ? <>
          <Field label="Centreline diameter"><MM value={o.ringDiameter ?? 4} onChange={(value) => {
            const ringDiameter = Math.max(1, value)
            update(o.id, { ringDiameter, length: Math.PI * ringDiameter })
          }} /></Field>
          <p className="hint">For a ring frame model, enter ring-specific ratings and stiffness in Structural data, assign its hoists explicitly, and review the 3D Frame Check.</p>
        </> : o.piece === 'cube' ? <p className="hint">{o.triCorner
          ? 'Triangular corner · layout only. Confirm the exact part, mass and load path.'
          : `Corner cube / junction block, ${mmTxt(tt.depth)} – about ${cubeKg(o.typeId)} kg.`}</p> : <>
        <Field label="Orientation">
          <div className="seg">
            <button className={!isVertical(o) ? 'on' : ''} onClick={() => update(o.id, { rot: { ...o.rot, y: 0 } })}>Horizontal</button>
            <button className={isVertical(o) ? 'on' : ''} onClick={() => update(o.id, { rot: { ...o.rot, x: 0, y: -90 }, pos: { ...o.pos, z: 0 } })}>Upright</button>
          </div>
        </Field>
        {tt.shape === 'tri' && <Field label="Triangle roll"><div className="seg">
          <button disabled={!triangleRoll(o, true)} onClick={() => update(o.id, { rot: triangleRoll(o, true)! })}>Apex up · flat down</button>
          <button disabled={!triangleRoll(o, false)} onClick={() => update(o.id, { rot: triangleRoll(o, false)! })}>Apex down · flat up</button>
        </div></Field>}
        <Field label="Length"><MM key={connectedChoice?.length ?? lengthChoice ?? o.length} value={connectedChoice?.length ?? lengthChoice ?? o.length} onChange={(value) => {
          setConnectedChoice(undefined)
          const length = Math.max(.25, value)
          if (length === o.length) setLengthChoice(undefined)
          else if (breakdown(length, stock).sections.length === 1 && !breakdown(length, stock).spacer) chooseLength(length)
          else setLengthChoice(length)
        }} /></Field>
        {connectedChoice && <div className="section">
          <p>Adjust connected trusses to follow the new length?</p>
          <div className="btns">
            <button className="btn small primary" onClick={() => chooseLength(connectedChoice.length, connectedChoice.customLength, true)}>Adjust connected trusses</button>
            <button className="btn small" onClick={() => chooseLength(connectedChoice.length, connectedChoice.customLength, false)}>Resize this truss only</button>
            <button className="btn small" onClick={() => setConnectedChoice(undefined)}>Cancel</button>
          </div>
        </div>}
        {lengthChoice !== undefined && <div className="section">
          <p>Keep the entered length or build the run from standard sections?</p>
          <div className="btns">
            <button className="btn small" onClick={() => chooseLength(lengthChoice, true)}>Keep {mmTxt(lengthChoice)} custom</button>
            <button className="btn small" onClick={() => chooseLength(nearestStock)}>Join {breakdownText(nearestStock, stock)}</button>
            <button className="btn small" onClick={() => setLengthChoice(undefined)}>Cancel</button>
          </div>
          <p className="hint">Joined stock total {mmTxt(nearestStock)}. Confirm availability for this truss model.</p>
        </div>}
        <div className="btns">
          {[1, 2, 2.5, 3, 4, 6, 8, 10, 12].map((l) => <button key={l} className="btn small" onClick={() => chooseLength(l)}>{l} m</button>)}
        </div>
        <Field label="Allowance"><Num value={o.extraKg ?? 0} unit="kg/m" step={0.5} min={0} onChange={(extraKg) => update(o.id, { extraKg })} /></Field>
        {o.customLength ? <p className="hint">Custom single length · {mmTxt(o.length)}</p> : <SectionBar length={o.length} stock={stock} onRound={chooseLength} />}
        <div className="kv">
          <span>Self weight</span><span>{(tt.weightPerM * o.length).toFixed(1)} kg</span>
          {tt.layoutOnly ? <><span>Structural rating</span><span>{o.structural?.reference.trim() && o.structural.momentKNm > 0 && o.structural.shearKN > 0 ? 'Project data' : r?.basis === 'chart' ? 'Manufacturer table' : 'Capacity required'}</span></> : <><span>{tt.indicative ? 'Indicative moment / shear' : 'Allow. moment / shear'}</span><span>{tt.allowMoment} kNm / {tt.allowShear} kN</span></>}
          {analysis.towers[o.id] && <><span>Load from spans</span><span>{analysis.towers[o.id].loadKg.toFixed(1)} kg</span><span>Total to floor</span><span>{(analysis.towers[o.id].loadKg + analysis.towers[o.id].selfKg).toFixed(1)} kg</span></>}
        </div>
        {isVertical(o) && <div className="section">
          <h5>Base plate</h5>
          <Field label="Catalogue plate"><select value={o.basePlate?.partId ?? ''} onChange={(e) => {
            const part = cataloguePart(e.target.value)
            if (!part) { if (o.basePlate) update(o.id, { basePlate: { ...o.basePlate, partId: undefined } }); return }
            update(o.id, { basePlate: { thickness: .012, ...o.basePlate, partId: part.id, width: Number(factValue(part, 'plateWidthMm')) / 1000, depth: Number(factValue(part, 'plateDepthMm')) / 1000,
              weightKg: Number(factValue(part, 'massKg')), reference: undefined, rotationalKNmRad: undefined } })
          }}><option value="">Not chosen</option>{partsFor('base-plate').filter((part) => ['plateWidthMm', 'plateDepthMm', 'massKg'].every((field) => factValue(part, field))).map((part) => <option key={part.id} value={part.id}>{part.maker} {part.sku}</option>)}</select></Field>
          {o.basePlate?.partId && <p className="hint">Size and mass are published. Thickness, capacity and stiffness are not, so the base stays unresolved until you enter a reference and a stiffness.</p>}
          {!o.basePlate ? <button className="btn small" onClick={() => update(o.id, {
            basePlate: { width: .8, depth: .8, thickness: .012, weightKg: 0 },
          })}>Add base plate</button> : <>
            <div className="xyz">
              {(['width', 'depth', 'thickness'] as const).map((field) => <Field key={field} label={field}>
                <MM value={o.basePlate![field]} onChange={(value) => update(o.id, { basePlate: { ...o.basePlate!, [field]: Math.max(.001, value) } })} />
              </Field>)}
            </div>
            <Field label="Plate weight"><Num value={o.basePlate.weightKg} min={0} unit="kg" onChange={(value) => update(o.id, { basePlate: { ...o.basePlate!, weightKg: Math.max(0, value) } })} /></Field>
            <Field label="Base restraint reference"><Txt value={o.basePlate.reference ?? ''} onChange={(reference) => update(o.id, { basePlate: { ...o.basePlate!, reference } })} /></Field>
            <Field label="Base restraint"><select value={o.basePlate.rotationalKNmRad === undefined ? '' : o.basePlate.rotationalKNmRad ? 'spring' : 'pin'}
              onChange={(e) => update(o.id, { basePlate: { ...o.basePlate!, rotationalKNmRad: { '': undefined, pin: 0, spring: 50 }[e.target.value] } })}>
              <option value="">Not known (assumed nearly fixed)</option><option value="pin">Free to tip</option><option value="spring">Stiffness from a document</option></select></Field>
            {!!o.basePlate.rotationalKNmRad && <Field label="Rotational stiffness"><Num value={o.basePlate.rotationalKNmRad} min={1} unit="kN·m/rad"
              onChange={(rotationalKNmRad) => update(o.id, { basePlate: { ...o.basePlate!, rotationalKNmRad } })} /></Field>}
            <button className="btn small" onClick={() => update(o.id, { basePlate: undefined })}>Remove plate</button>
          </>}
        </div>}
        {isVertical(o) && analysis.towers[o.id] && <UprightStabilityCard id={o.id} analysis={analysis} />}
        {isVertical(o) && <GuysEditor o={o} />}
        {!isVertical(o) && <LineLoadsEditor o={o} />}
        </>}
      </div>
      {r && <LoadTableCheck o={o} analysis={analysis} />}
      {r && (
        <div className="section">
          <h4>Structural</h4>
          {!r.beam.ok ? <p className="bad">{r.beam.error}</p> : (
            <div className="kv">
              <span>Utilisation</span><span>{r.basis === 'none' ? 'No strength rating' : <Util u={r.util} />}</span>
              <span>Bending</span><span>{r.beam.maxMomentKNm.toFixed(2)} kNm {r.basis === 'project' || r.basis === 'indicative' ? <Util u={r.utilMoment} /> : null}</span>
              <span>Shear</span><span>{r.beam.maxShearKN.toFixed(2)} kN {r.basis === 'project' || r.basis === 'indicative' ? <Util u={r.utilShear} /> : null}</span>
              <span>Deflection</span><span>{(r.beam.maxDeflection * 1000).toFixed(1)} mm <Util u={r.utilDefl} /></span>
              <span>Max span</span><span>{mmTxt(r.beam.maxSpan)}</span>
              <span>Max cantilever</span><span>{mmTxt(r.beam.maxCantilever)}</span>
              <span>Applied load</span><span>{r.loads.reduce((s, l) => s + l.kg, 0).toFixed(1)} kg</span>
              {r.beam.reactions.map((x) => (
                <Fragment key={x.id}>
                  <span className="kv-sub">↳ {useStore.getState().project.objects.find((h) => h.id === x.id)?.name ?? x.id} @ {mmTxt(x.s)}</span>
                  <span className={x.kg < 0 ? 'bad' : ''}>{x.kg.toFixed(1)} kg</span>
                </Fragment>
              ))}
            </div>
          )}
          {r.beam.ok && <MomentDiagram r={r} />}
        </div>
      )}
      {o.piece !== 'cube' && <HangTool o={o} />}
    </>
  )
}

/** Hang a run of fixtures along this truss (and any other selected trusses) in one action. */
function HangTool({ o }: { o: TrussObj }) {
  const { project, selection, addObjects, addFixtureType, set } = useStore()
  const types = useMemo(() => {
    const own = Object.values(project.fixtureTypes)
    return [...own, ...GENERIC_FIXTURES.filter((g) => !own.some((t) => t.id === g.id))]
  }, [project.fixtureTypes])
  const [opts, setOpts] = useState<HangOptions>({ typeId: types[0]?.id ?? '', mode: 'even', count: 6, pitch: 0.5, margin: 0.25, alternate: false, avoid: 0.2 })
  const targets = project.objects.filter((t): t is TrussObj => t.kind === 'truss' && t.piece !== 'cube' && (t.id === o.id || (selection.includes(o.id) && selection.includes(t.id))))
  const chords = trussChords(o)
  const preview = targets.reduce((n, t) => n + hangStations(t, opts).length, 0)
  const u = (patch: Partial<HangOptions>) => setOpts((v) => ({ ...v, ...patch }))
  const hang = () => {
    let typeId = opts.typeId
    const generic = GENERIC_FIXTURES.find((g) => g.id === typeId)
    if (generic && !project.fixtureTypes[typeId]) typeId = addFixtureType(generic)
    const fixtures = hangAlong(useStore.getState().project, targets, { ...opts, typeId })
    if (!fixtures.length) { set({ status: 'No free positions on the truss for those settings.' }); return }
    addObjects(fixtures)
    set({ status: `Hung ${fixtures.length} fixtures on ${targets.length === 1 ? o.name : targets.length + ' trusses'}. Patch them in the Patch step.` })
  }
  return (
    <div className="section">
      <h4>Hang fixtures</h4>
      <Field label="Fixture"><select value={opts.typeId} onChange={(e) => u({ typeId: e.target.value })}>
        {types.map((t) => <option key={t.id} value={t.id}>{t.manufacturer ? t.manufacturer + ' ' : ''}{t.name}</option>)}</select></Field>
      <Field label="Spacing"><select value={opts.mode} onChange={(e) => u({ mode: e.target.value as HangOptions['mode'] })}>
        <option value="even">Spread a number evenly</option><option value="pitch">One every…</option></select></Field>
      {opts.mode === 'even' ? <Field label="How many"><Num value={opts.count} min={1} max={200} onChange={(count) => u({ count })} /></Field>
        : <Field label="Pitch" unit="mm"><MM value={opts.pitch} onChange={(pitch) => u({ pitch })} /></Field>}
      <Field label="End margin" unit="mm"><MM value={opts.margin} onChange={(margin) => u({ margin })} /></Field>
      {!opts.alternate && chords.length > 1 && <Field label="Chord"><select value={opts.chord ?? ''} onChange={(e) => u({ chord: e.target.value || undefined })}>
        <option value="">Default (bottom)</option>{chords.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>}
      {chords.length > 1 && <Field label="Front and back"><input type="checkbox" checked={!!opts.alternate} onChange={(e) => u({ alternate: e.target.checked })} /></Field>}
      <Field label="Skip occupied"><input type="checkbox" checked={!!opts.avoid} onChange={(e) => u({ avoid: e.target.checked ? 0.2 : 0 })} /></Field>
      <div className="btns"><button className="btn primary" disabled={!opts.typeId || !preview} onClick={hang}>Hang {preview} fixture{preview === 1 ? '' : 's'}{targets.length > 1 ? ` on ${targets.length} trusses` : ''}</button></div>
      <p className="hint">Select several trusses first to hang the same run on each. Fixtures clamp to the chord and move with the truss; weights go into the load checks.</p>
    </div>
  )
}

function MomentDiagram({ r }: { r: Analysis['trusses'][string] }) {
  const d = r.beam.diagram
  const L = d[d.length - 1]?.s || 1
  const maxM = Math.max(...d.map((x) => Math.abs(x.M)), 0.001)
  const maxV = Math.max(...d.map((x) => Math.abs(x.v)), 1e-6)
  const W = 270, H = 54
  const path = (f: (x: (typeof d)[number]) => number, m: number) => d.map((x, i) => `${i ? 'L' : 'M'}${(x.s / L) * W} ${H / 2 - (f(x) / m) * (H / 2 - 3)}`).join(' ')
  return (
    <svg width={W} height={H * 2 + 10} style={{ marginTop: 6, display: 'block' }}>
      <text x={0} y={9} fontSize={9} fill="#8b939e">Bending moment</text>
      <line x1={0} x2={W} y1={H / 2 + 6} y2={H / 2 + 6} stroke="#3c4450" />
      <path d={path((x) => x.M, maxM)} transform="translate(0 6)" fill="none" stroke="#3d8bd9" />
      <text x={0} y={H + 19} fontSize={9} fill="#8b939e">Deflection (exaggerated)</text>
      <line x1={0} x2={W} y1={H * 1.5 + 16} y2={H * 1.5 + 16} stroke="#3c4450" />
      <path d={path((x) => x.v, maxV)} transform={`translate(0 ${H + 16})`} fill="none" stroke="#d9a03a" />
      {r.beam.reactions.map((x) => <path key={x.id} d={`M${(x.s / L) * W} ${H / 2 + 6} l-4 7 h8 z`} fill="#8b939e" />)}
    </svg>
  )
}

function RigHardware({ o }: { o: HoistObj }) {
  const update = useStore((s) => s.updateObj)
  const rig = o.rig
  const stack = rigStack(o)
  const setRig = (patch: Partial<RigSettings>) => {
    const next = { ...(rig ?? defaultRig(o)), ...patch }
    const st = rigStack({ ...o, rig: next })
    update(o.id, { rig: next, hookHeight: st ? Math.round(st.hookZ * 1000) / 1000 : o.hookHeight })
  }
  if (!rig) {
    return (
      <div className="section">
        <h4>Rigging hardware</h4>
        <p className="hint">Add the roof attachment, motor and truss attachment to get chain length, headroom and hardware weight to the mm.</p>
        <div className="btns"><button className="btn small primary" onClick={() => setRig({})}>Add rig stack</button></div>
      </div>
    )
  }
  const m = motorSpec(o.typeId)
  return (
    <div className="section">
      <h4>Rigging hardware</h4>
      {o.suspension !== 'bridle2' && <Field label="Steel / point"><MM value={rig.steelZ} onChange={(steelZ) => setRig({ steelZ })} /></Field>}
      <Field label="Roof attach">
        <select value={rig.roofItem} onChange={(e) => { const it = ROOF_ATTACH.find((x) => x.id === e.target.value)!; setRig({ roofItem: it.id, roofDrop: it.drop }) }}>
          {ROOF_ATTACH.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <Field label="Roof drop"><MM value={rig.roofDrop} onChange={(roofDrop) => setRig({ roofDrop })} /></Field>
      <Field label="Motor">
        <div className="seg">
          <button className={rig.mode === 'hook-up' ? 'on' : ''} onClick={() => setRig({ mode: 'hook-up' })}>Hook up</button>
          <button className={rig.mode === 'climbing' ? 'on' : ''} onClick={() => setRig({ mode: 'climbing' })}>Climbing</button>
        </div>
      </Field>
      {m.lift > 0 && <Field label="Chain fitted"><MM value={rig.lift} onChange={(lift) => setRig({ lift })} /></Field>}
      <Field label="Truss attach">
        <select value={rig.trussItem} onChange={(e) => { const it = TRUSS_ATTACH.find((x) => x.id === e.target.value)!; setRig({ trussItem: it.id, trussDrop: it.drop }) }}>
          {TRUSS_ATTACH.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <Field label="Truss drop"><MM value={rig.trussDrop} onChange={(trussDrop) => setRig({ trussDrop })} /></Field>
      {stack && (
        <>
          <StackDiagram stack={stack} />
          <div className="kv">
            <span>Chain out</span><span className={stack.chainOut < 0 ? 'bad' : ''}>{mmTxt(stack.chainOut)}</span>
            {m.lift > 0 && <><span>Left in bag</span><span className={stack.chainSpare < 0 ? 'bad' : ''}>{mmTxt(stack.chainSpare)}</span></>}
            <span>Motor closed height</span><span>{mmTxt(m.headroom)}</span>
            <span>Roof to truss top</span><span>{mmTxt(stack.levels[0].z - o.pos.z)}</span>
            <span>Hardware weight</span><span>{stack.hardwareKg.toFixed(1)} kg</span>
          </div>
          {stack.warnings.map((w, i) => <p key={i} className="bad" style={{ fontSize: 11.5, margin: '4px 0' }}>{w}</p>)}
        </>
      )}
      <div className="btns"><button className="btn small" onClick={() => update(o.id, { rig: undefined })}>Remove stack</button></div>
    </div>
  )
}

const STACK_COL: Record<string, string> = { steel: '#8f9aa8', roof: '#c9b37a', motor: '#e8762b', chain: '#d0d4da', truss: '#c9b37a', load: '#b9c2ce' }
/** Vertical drawing of the rig stack, drawn to scale, with lengths in mm. */
function StackDiagram({ stack }: { stack: NonNullable<ReturnType<typeof rigStack>> }) {
  const top = stack.levels[0].z
  const bottom = stack.levels[stack.levels.length - 1].z
  const H = 190, pad = 10
  const span = Math.max(0.5, top - bottom)
  const y = (z: number) => pad + ((top - z) / span) * (H - pad * 2)
  return (
    <svg viewBox={`0 0 260 ${H}`} className="stack-svg" role="img" aria-label="Rig stack">
      <rect x="20" y={y(top) - 6} width="70" height="6" fill="#59616d" />
      {stack.levels.slice(1).map((l, i) => {
        const z1 = l.z + l.len, z0 = l.z
        const y1 = y(z1), y0 = y(z0)
        const c = STACK_COL[l.kind]
        const midY = (y0 + y1) / 2
        return (
          <g key={i}>
            {l.kind === 'motor' ? <rect x="44" y={y1} width="22" height={Math.max(4, y0 - y1)} rx="3" fill="#2a1d14" stroke={c} />
              : l.kind === 'chain' ? <line x1="55" y1={y1} x2="55" y2={y0} stroke={c} strokeWidth="2.5" strokeDasharray="3 2" />
              : l.kind === 'load' ? <rect x="25" y={y0} width="60" height="10" fill="none" stroke={c} />
              : <line x1="55" y1={y1} x2="55" y2={y0} stroke={c} strokeWidth="2" />}
            {l.len > 0 && (
              <>
                <line x1="100" y1={y1} x2="100" y2={y0} stroke="#4a525e" />
                <line x1="96" y1={y1} x2="104" y2={y1} stroke="#4a525e" />
                <text x="110" y={midY} dominantBaseline="central" fontSize="10" fill="#d5d9df">{Math.round(l.len * 1000)} mm</text>
                <text x="168" y={midY} dominantBaseline="central" fontSize="9.5" fill="#8b939e">{l.kind === 'roof' ? 'roof' : l.kind === 'truss' ? 'truss' : l.kind}</text>
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function HoistFields({ o, analysis }: { o: HoistObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const objects = useStore((s) => s.project.objects)
  const supportRuns = objects.filter((item): item is TrussObj => item.kind === 'truss' && item.piece !== 'cube')
  const r = analysis.hoists[o.id]
  const setLeg = (i: number, patch: Partial<HoistObj['legs'][number]>) => update(o.id, { legs: o.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  const addBridle = () =>
    update(o.id, {
      suspension: 'bridle2',
      apexZ: o.hookHeight ?? o.pos.z + 2,
      legs: [
        { anchor: { x: o.pos.x - 3, y: o.pos.y, z: (o.hookHeight ?? o.pos.z + 2) + 3 }, anchorName: 'Beam A', material: 'wirerope', wllKg: 2000 },
        { anchor: { x: o.pos.x + 3, y: o.pos.y, z: (o.hookHeight ?? o.pos.z + 2) + 3 }, anchorName: 'Beam B', material: 'wirerope', wllKg: 2000 }
      ]
    })
  const anchors = housePoints(useStore((state) => state.project)).filter(({ point }) => reviewedHousePoint(point))
  const assignAnchor = (id: string) => {
    const anchor = anchors.find(({ point }) => point.id === id)
    if (!anchor) {
      update(o.id, { housePointId: undefined, pointName: o.name })
      return
    }
    const rig = { ...(o.rig ?? defaultRig(o)), steelZ: anchor.world.z }
    const pos = { ...o.pos, x: anchor.world.x, y: anchor.world.y }
    const hookHeight = rigStack({ ...o, pos, rig })?.hookZ ?? o.hookHeight
    update(o.id, { housePointId: id, pointName: anchor.point.label, pos, rig, hookHeight })
  }
  return (
    <>
      <div className="section">
        <h4>Hoist</h4>
        {supportRuns.length > 0 && <Field label="Assigned support truss"><select value={o.supportTrussId ?? ''} onChange={(event) => update(o.id, { supportTrussId: event.target.value || undefined })}>
          <option value="">Detect straight span by position</option>
          {supportRuns.map((run) => <option key={run.id} value={run.id}>{run.name}</option>)}
        </select></Field>}
        <Field label="Type">
          <select value={o.typeId} onChange={(e) => update(o.id, { typeId: e.target.value, suspension: e.target.value === 'tower-gs' ? 'ground' : o.suspension === 'ground' ? 'direct' : o.suspension })}>
            {HOIST_TYPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <p className="hint">{findHoist(o.typeId).partId ? 'Capacity and weights are the maker’s figures. The closed height is an estimate.' : 'Typical figures. Check the motor you are hiring.'}</p>
        <Field label="Suspension">
          <select value={o.suspension} onChange={(e) => (e.target.value === 'bridle2' && o.legs.length < 2 ? addBridle() : update(o.id, { suspension: e.target.value as HoistObj['suspension'] }))}>
            <option value="direct">Direct to rig point</option>
            <option value="bridle2">2-leg bridle</option>
            <option value="ground">Ground support</option>
          </select>
        </Field>
        {o.suspension === 'direct' && (anchors.length > 0 || o.housePointId) && <Field label="House roof point">
          <select value={o.housePointId ?? ''} onChange={(e) => assignAnchor(e.target.value)}>
            <option value="">Unassigned roof point</option>
            {o.housePointId && !anchors.some(({ point }) => point.id === o.housePointId) && <option value={o.housePointId}>Unavailable point</option>}
            {anchors.map(({ point }) => <option key={point.id} value={point.id}>{point.label} · {point.maxKg} kg</option>)}
          </select>
        </Field>}
        {o.suspension !== 'ground' && <Field label="Top of chain"><MM value={o.hookHeight ?? o.pos.z + 2} onChange={(hookHeight) => update(o.id, { hookHeight })} /></Field>}
        <Field label="Dynamic factor"><Num value={o.dynamicFactor} step={0.05} min={1} max={2} onChange={(dynamicFactor) => update(o.id, { dynamicFactor })} /></Field>
      </div>
      {o.suspension !== 'ground' && o.typeId !== 'tower-gs' && <RigHardware o={o} />}
      {r && (
        <div className="section">
          <h4>Load</h4>
          <div className="kv">
            <span>Load on hook</span><span>{r.loadKg.toFixed(1)} kg</span>
            <span>Design (× DF)</span><span>{r.designKg.toFixed(1)} kg</span>
            <span>Capacity</span><span>{r.capacityKg} kg <Util u={r.util} /></span>
            {o.suspension !== 'ground' && <><span>Chain out</span><span>{mmTxt(r.chainLength)}</span></>}
            {o.suspension !== 'ground' && <><span>To structure</span><span>{r.buildingKg.toFixed(1)} kg</span></>}
            {r.sources.map((s, i) => (
              <span key={i} style={{ display: 'contents' }}>
                <span>↳ {useStore.getState().project.objects.find((x) => x.id === s.from)?.name ?? s.from}</span>
                <span>{s.kg.toFixed(1)} kg</span>
              </span>
            ))}
          </div>
        </div>
      )}
      {o.suspension === 'bridle2' && (
        <div className="section">
          <h4>Bridle</h4>
          <Field label="Apex height"><MM value={o.apexZ ?? o.hookHeight ?? 0} onChange={(apexZ) => update(o.id, { apexZ })} /></Field>
          {o.legs.map((l, i) => {
            const lr = r?.bridle?.legs[i]
            const mu = lr ? steelMakeUp(lr.length) : null
            return (
              <div key={i} className="card" style={{ marginBottom: 6 }}>
                <Field label={`Leg ${i + 1} anchor`}><Txt value={l.anchorName ?? ''} onChange={(anchorName) => setLeg(i, { anchorName })} /></Field>
                <Field label="X / Y / Z" unit="mm"><XYZ v={l.anchor} onChange={(anchor) => setLeg(i, { anchor })} /></Field>
                <SlingSelect value={l.partId} onChange={(next) => setLeg(i, next)} />
                <Field label="Material">
                  <select value={l.material} onChange={(e) => setLeg(i, { material: e.target.value as SlingMaterial, partId: undefined })}>
                    {Object.entries(SLING_MATERIALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="WLL"><Num value={l.wllKg} unit="kg" step={50} onChange={(wllKg) => setLeg(i, { wllKg, partId: undefined })} /></Field>
                {lr && (
                  <div className="kv">
                    <span>Length (pin–pin)</span><span>{mmTxt(lr.length)}</span>
                    <span>Angle from vertical</span><span>{lr.angleFromVertical.toFixed(1)}°</span>
                    <span>Tension</span><span className={lr.tensionKg > l.wllKg ? 'bad' : ''}>{lr.tensionKg.toFixed(1)} kg</span>
                    <span>Horizontal on beam</span><span>{lr.horizontalKg.toFixed(1)} kg</span>
                    <span>Steel make-up</span><span>{mu!.parts.filter((p) => p.label.includes('steel')).map((p) => p.length).join(' + ')} m</span>
                    <span>Deck chain / adjust</span><span>{mmTxt(mu!.deckChain)}</span>
                  </div>
                )}
              </div>
            )
          })}
          {r?.bridle && <div className="kv"><span>Included angle</span><span className={r.bridle.includedAngle > 120 ? 'bad' : r.bridle.includedAngle > 90 ? 'warn' : ''}>{r.bridle.includedAngle.toFixed(1)}°</span></div>}
        </div>
      )}
    </>
  )
}

function FixtureAssignments({ fixture }: { fixture: FixtureObj }) {
  const project = useStore((s) => s.project)
  const power = useMemo(() => planPower(project), [project])
  const fixtureType = project.fixtureTypes[fixture.typeId]
  const watts = fixture.powerW ?? fixtureType?.powerW
  const load = power.loads.find((l) => l.id === fixture.id)
  const house = power.house.find((h) => h.loads.some((l) => l.id === fixture.id))
  const distro = power.distros.find((d) => d.circuits.some((c) => c.loads.some((l) => l.id === fixture.id)))
  const index = distro?.circuits.findIndex((c) => c.loads.some((l) => l.id === fixture.id)) ?? -1
  const planned = house ? { name: house.name, phase: house.phase, breaker: house.amps }
    : distro && index >= 0 ? { name: distro.name + '/' + (index + 1), phase: distro.circuits[index].phase,
      breaker: distro.circuits[index].breakerA } : undefined
  const footprint = footprintOf(project, fixture)
  const end = fixture.address + footprint - 1
  const patch = fixture.address > 0 ? fixture.universe + '.' + String(fixture.address).padStart(3, '0') : undefined
  return <div className="section fixture-assignments">
    <h4>Fixture {fixture.fid} · Patch & power</h4>
    <div className="kv">
      <span>Position</span><span>{fixture.position?.trim() || 'Not assigned'}</span>
      <span>DMX patch</span><span className={patch && end > 512 ? 'bad' : ''}>
        {patch ? patch + (end > fixture.address ? '–' + String(end).padStart(3, '0') : '') : 'Not assigned'}
      </span>
      <span>Mode / channels</span><span>{fixture.mode ? fixture.mode + ' · ' + footprint + ' ch' : 'Not assigned'}</span>
      <span>Power draw</span><span>{watts !== undefined && watts > 0 ? watts + ' W' + (load ? ' · ' + load.amps.toFixed(2) + ' A at ' + power.settings.voltage + ' V' : '') : 'Not assigned'}</span>
      <span>Assigned circuit</span><span>{fixture.circuit?.trim() || 'Not assigned'}</span>
      {planned && <>
        <span>Power plan</span><span>{planned.name} · {planned.phase} · {planned.breaker} A</span>
      </>}
    </div>
    {patch && end > 512 && <p className="bad">Patch runs past channel 512.</p>}
  </div>
}

function FixtureFields({ o, analysis }: { o: FixtureObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const ft = useStore((s) => s.project.fixtureTypes[o.typeId])
  const controls = fixtureControls(ft, o.mode)
  const preview = useFixturePreview((s) => s.active)
  const previewing = preview?.id === o.id ? preview : undefined
  useEffect(() => () => {
    if (useFixturePreview.getState().active?.id === o.id) useFixturePreview.setState({ active: undefined })
  }, [o.id, o.mode])
  const activeModel = fixtureRenderModel(ft, o.useBuiltInGeometry)
  const emitters = fixtureEmitters(ft, o.mode)
  const mapped = ft?.modes.find((mode) => mode.name === o.mode)?.pixels ?? []
  const pixels = mapped.flatMap((pixel, index) => {
    const slots = pixel.channels.flatMap((channel) => channel.offsets).sort((x, y) => x - y)
    return slots.length ? [{ name: pixel.name, index, first: slots[0] + 1 }] : []
  }).sort((a, b) => a.first - b.first)
  const previewPixel = (direction: number) => {
    const current = pixels.findIndex((pixel) => pixel.index === previewing?.pixel)
    const next = current < 0 ? direction > 0 ? 0 : pixels.length - 1 : (current + direction + pixels.length) % pixels.length
    useFixturePreview.setState({ active: { id: o.id, pixel: pixels[next].index } })
  }
  const objects = useStore((s) => s.project.objects)
  const available = useStore((s) => s.project.fixtureTypes)
  const downloaded = useStore((s) => s.library.gdtfFiles)
  const replacements = useMemo(() => [...new Map([...Object.values(available), ...downloaded].map((item) => [item.id, item])).values()]
    .sort((a, b) => (a.manufacturer + a.name).localeCompare(b.manufacturer + b.name)), [available, downloaded])
  const replace = (id: string) => {
    const type = replacements.find((item) => item.id === id)
    if (!type) return
    const state = useStore.getState()
    const draft = structuredClone(state.project)
    const spec = fixtureForProject(draft.fixtureTypes, type)
    draft.fixtureTypes[spec.id] = spec
    const fixture = draft.objects.find((item) => item.id === o.id)
    if (fixture?.kind !== 'fixture') return
    const prior = ft?.modes.find((mode) => mode.name === o.mode)
    const mode = spec.modes.find((entry) => entry.name === prior?.name && entry.footprint === prior.footprint) ??
      spec.modes.find((entry) => entry.footprint === prior?.footprint) ?? spec.modes[0]
    fixture.typeId = spec.id
    fixture.mode = mode?.name ?? 'Default'
    try {
      validateDraft(state.project, draft)
      state.commit((project) => { project.objects = draft.objects; project.fixtureTypes = draft.fixtureTypes })
      state.setStatus('Replaced fixture ' + o.fid + ' with ' + spec.name + '.')
    } catch (error) { state.setStatus((error as Error).message) }
  }
  const focus = useMemo(() => objects.filter((x) => x.kind === 'focus'), [objects])
  const u = (patch: Partial<FixtureObj>) => update(o.id, patch)
  return (
    <>
      <div className="section">
        <h4>Fixture</h4>
        <div className="kv" style={{ marginBottom: 6 }}>
          <span>Type</span><span>{ft ? `${ft.manufacturer} ${ft.shortName || ft.name}` : o.typeId}</span>
          <span>Weight</span><span>{ft?.weightKg ?? '?'} kg + {o.clampKg} kg clamp</span>
          <span>Photometrics</span><span><Photometrics typeId={o.typeId} /></span>
          <span>Hangs on</span><span>{analysis.attached[o.id] ? useStore.getState().project.objects.find((x) => x.id === analysis.attached[o.id])?.name ?? analysis.attached[o.id] : <span className="warn">nothing</span>}</span>
        </div>
        <Field label="Replace fixture"><select value="" onChange={(event) => replace(event.target.value)}>
          <option value="">Choose a fixture type…</option>
          {replacements.filter((item) => item.id !== o.typeId).map((item) => <option key={item.id} value={item.id}>{item.manufacturer} {item.name}</option>)}
        </select></Field>
        <Field label="3D model">
          <select value={o.useBuiltInGeometry ? 'built-in' : 'auto'} onChange={(e) => u({ useBuiltInGeometry: e.target.value === 'built-in' || undefined })}>
            <option value="auto">{activeModel?.embedded || ft?.embeddedModel && !ft.renderModel ? 'GDTF geometry' : ft?.renderModel ? 'Custom model' : 'Automatic'}</option>
            <option value="built-in">Built-in geometry</option>
          </select>
        </Field>
        <p className="hint">{emitters.length} emitters · {pixels.length} individually mapped in this mode{activeModel ? ' · ' + activeModel.name : ''}</p>
        <div className="row">
          {controls.tilt && <button className="btn" onClick={() => useFixturePreview.setState({ active: { id: o.id, sweep: true } })}>Sweep tilt</button>}
          {pixels.length > 0 && <><button className="btn" onClick={() => previewPixel(-1)}>Previous pixel</button>
            <button className="btn" onClick={() => previewPixel(1)}>Next pixel</button></>}
          {previewing && <button className="btn" onClick={() => useFixturePreview.setState({ active: undefined })}>Stop preview</button>}
        </div>
        {previewing?.pixel !== undefined && <p className="hint">{pixels.find((pixel) => pixel.index === previewing.pixel)?.name} · DMX slot {pixels.find((pixel) => pixel.index === previewing.pixel)?.first}</p>}
        <Field label="Fixture ID"><Num value={o.fid} onChange={(fid) => u({ fid })} /></Field>
        <Field label="Unit #"><Num value={o.unit} onChange={(unit) => u({ unit })} /></Field>
        <Field label="Position"><Txt value={o.position ?? ''} onChange={(position) => u({ position })} placeholder="e.g. LX1" /></Field>
        <Field label="Purpose"><Txt value={o.purpose ?? ''} onChange={(purpose) => u({ purpose })} /></Field>
        <Field label="Colour / gel"><Txt value={o.color ?? ''} onChange={(color) => u({ color })} placeholder="e.g. L201" /></Field>
        <Field label="Mode">
          <select value={o.mode} onChange={(e) => u({ mode: e.target.value })}>
            {(ft?.modes ?? []).map((m) => <option key={m.name} value={m.name}>{m.name} ({m.footprint} ch)</option>)}
          </select>
        </Field>
        <Field label="Universe / addr">
          <div className="row"><Num value={o.universe} min={1} onChange={(universe) => u({ universe })} /><Num value={o.address} min={0} max={512} onChange={(address) => u({ address })} /></div>
        </Field>
        <Field label="Clamp hardware"><select value={o.clampType ?? ''} onChange={(e) => {
          const clampType = (['half-coupler', 'hook', 'trigger'].includes(e.target.value) ? e.target.value : undefined) as FixtureObj['clampType']
          u({ clampType, ...(clampType && o.trussMount ? { trussMount: { ...o.trussMount, fixing: 'clamp' } } : {}) })
        }}><option value="">Weight allowance only</option><option value="half-coupler">O clamp / half coupler</option><option value="hook">Hook clamp</option><option value="trigger">Trigger clamp</option></select></Field>
        <Field label="Clamp weight"><Num value={o.clampKg} unit="kg" step={0.1} onChange={(clampKg) => u({ clampKg })} /></Field>
      </div>
      <div className="section">
        <h4>Power</h4>
        <PowerField o={o} libW={ft?.powerW} maker={ft?.manufacturer} model={ft?.shortName || ft?.name} />
        {ft?.autoPowerSource && <p className="hint">Power filled from {ft.autoPowerSource}.</p>}
        {ft?.autoWeightSource && <p className="hint">Weight filled from {ft.autoWeightSource}.</p>}
        {ft?.specStatus?.state === 'needs-review' && <p className="warn">Fixture specs need review: {ft.specStatus.issues[0]} Open Tools › Show data › Equipment specs.</p>}
        {ft?.specStatus?.state === 'unavailable' && !ft.powerW && <p className="hint">No source-backed power figure found for this fixture. Power stays unknown until entered.</p>}
      </div>
      <div className="section">
        <h4>Light</h4>
        {controls.dimmer && <Field label="Intensity"><input type="range" min={0} max={1} step={0.01} value={o.intensity} onChange={(e) => u({ intensity: Number(e.target.value) })} /></Field>}
        {(controls.rgb || controls.cmy || controls.colourWheel) && <Field label="Beam colour"><input type="color" value={o.beamColor} onChange={(e) => u({ beamColor: e.target.value })} /></Field>}
        {controls.zoom && <Field label="Zoom"><Num value={o.zoom} unit="°" min={1} max={120} onChange={(zoom) => u({ zoom })} /></Field>}
        {controls.pan && controls.tilt && <Field label="Focus on">
          <select value={o.focusId ?? ''} onChange={(e) => u({ focusId: e.target.value || undefined })}>
            <option value="">— manual pan/tilt —</option>
            {focus.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Field>}
        {!(o.focusId && controls.pan && controls.tilt) && (
          <>
            {controls.pan && <Field label="Pan"><Num value={o.pan} unit="°" onChange={(pan) => u({ pan, focusId: undefined })} /></Field>}
            {controls.tilt && <Field label="Tilt"><Num value={o.tilt} unit="°" onChange={(tilt) => u({ tilt, focusId: undefined })} /></Field>}
          </>
        )}
      </div>
      <BeamFields o={o} ids={[o.id]} />
    </>
  )
}

function SpeakerFields({ o, analysis }: { o: SpeakerArrayObj; analysis: Analysis }) {
  const update = useStore((s) => s.updateObj)
  const user = useStore((s) => s.library.userSpeakers)
  const u = (patch: Partial<SpeakerArrayObj>) => update(o.id, patch)
  const t = findSpeaker(o.typeId, user)
  const g = arrayGeometry(o, user)
  const all = [...user, ...SPEAKER_TYPES].filter((s) => s.kind !== 'bumper')
  const frames = bumpersFor(t, user)
  return (
    <>
      <div className="section">
        <h4>Speaker array</h4>
        <Field label="Role">
          <select value={o.role ?? 'main'} onChange={(e) => u({ role: e.target.value as SpeakerArrayObj['role'] })}>
            {Object.entries(SPEAKER_ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <Field label="Element">
          <select value={o.typeId} onChange={(e) => {
            const nt = findSpeaker(e.target.value, user)
            const fb = bumpersFor(nt, user)[0]
            u({ typeId: e.target.value, bumperId: undefined, bumperExt: false, framePickHoles: undefined, ...(fb ? { bumperKg: fb.weightKg, ...(fb.rig?.pickSpanM ? { pickSpacing: fb.rig.pickSpanM } : {}) } : {}) })
          }}>
            {!all.some((s) => s.id === o.typeId) && <option value={o.typeId}>{t.maker} {t.model} · project spec</option>}
            {all.map((s) => <option key={s.id} value={s.id}>{s.maker} {s.model}</option>)}
          </select>
        </Field>
        <Field label="Quantity">
          <Num value={o.count} min={1} max={32} onChange={(count) => u({ count, splays: Array.from({ length: Math.max(0, count - 1) }, (_, i) => o.splays[i] ?? o.splays[o.splays.length - 1] ?? (t.minSplay === t.maxSplay ? t.minSplay ?? 2 : 2)) })} />
        </Field>
        <Field label="Ground stack"><input type="checkbox" checked={o.stack} onChange={(e) => u({ stack: e.target.checked })} /></Field>
        {t.rigging && <p className="hint">{t.rigging}</p>}
        {!o.stack && (
          <>
            <Field label="Site angle"><Num value={o.siteAngle} unit="°" step={0.5} onChange={(siteAngle) => u({ siteAngle })} /></Field>
            {frames.length > 0 && (
              <Field label="Flying frame">
                <select value={g.bumper?.id ?? ''} onChange={(e) => {
                  const fb = frames.find((f) => f.id === e.target.value)
                  if (fb) u({ bumperId: fb.id, framePickHoles: undefined, bumperKg: fb.weightKg + (o.bumperExt ? fb.rig?.extKg ?? 0 : 0), ...(fb.rig?.pickSpanM ? { pickSpacing: fb.rig.pickSpanM } : {}) })
                }}>
                  {frames.map((f) => <option key={f.id} value={f.id}>{f.model}</option>)}
                </select>
              </Field>
            )}
            {g.bumper?.rig?.maxBoxesExt && (
              <Field label={g.bumper.rig.extName ?? 'Extension'}>
                <input type="checkbox" checked={!!o.bumperExt} onChange={(e) => u({ bumperExt: e.target.checked, bumperKg: (g.bumper?.weightKg ?? 0) + (e.target.checked ? g.bumper?.rig?.extKg ?? 0 : 0) })} />
              </Field>
            )}
            <Field label="Frame weight"><Num value={o.bumperKg} unit="kg" onChange={(bumperKg) => u({ bumperKg })} /></Field>
            {g.bumper?.rig && (
              <div className="rig-card">
                <div><b>{g.bumper.model}</b> · max {o.bumperExt && g.bumper.rig.maxBoxesExt ? g.bumper.rig.maxBoxesExt : g.bumper.rig.maxBoxes} boxes{g.bumper.rig.stackMax ? `, stack ${g.bumper.rig.stackMax}` : ''}</div>
                <div>{g.bumper.rig.picks === 1 ? 'Single pick' : `${g.bumper.rig.picks} picks`}{g.bumper.rig.pickSpanM ? `, ${Math.round(g.bumper.rig.pickSpanM * 1000)} mm apart` : ''}{g.bumper.rig.pickHoles ? `, ${g.bumper.rig.pickHoles} holes @ ${g.bumper.rig.holePitchMm} mm` : ''}{g.bumper.rig.wllKg ? `, WLL ${g.bumper.rig.wllKg} kg` : ''}</div>
                {g.bumper.rig.notes && <div>{g.bumper.rig.notes}</div>}
                <UtilBar u={o.count / (o.bumperExt && g.bumper.rig.maxBoxesExt ? g.bumper.rig.maxBoxesExt : g.bumper.rig.maxBoxes)} />
              </div>
            )}
            <Field label="Lift">
              <select value={o.pickMode} onChange={(e) => u({ pickMode: e.target.value as SpeakerArrayObj['pickMode'] })}>
                <option value="single">Single motor</option>
                <option value="front-rear">Dual motor (front / rear)</option>
              </select>
            </Field>
            <Field label="Frame holes (mm)" wide>
              <Txt value={(o.framePickHoles ?? []).map((hole) => Math.round(hole * 1000)).join(', ')}
                placeholder="e.g. -250, 0, 250"
                onChange={(value) => {
                  const parts = value.trim().split(/[;,\s]+/).filter(Boolean)
                  if (parts.every((part) => Number.isFinite(Number(part)))) u({ framePickHoles: parts.map((part) => Number(part) / 1000) })
                }} />
            </Field>
            <p className="hint">Enter permitted fore/aft holes from the frame drawing for the selected lift. Use the frame origin as zero and negative offsets towards the audience.</p>
            {o.pickMode === 'front-rear' && <Field label="Motor spacing"><MM value={o.pickSpacing} onChange={(pickSpacing) => u({ pickSpacing })} /></Field>}
            <Field label={o.pickMode === 'single' ? 'Motor offset' : 'Pair centre offset'}><MM value={o.pickOffset ?? 0} onChange={(pickOffset) => u({ pickOffset })} /></Field>
            <div className="btns"><button className="btn small" disabled={!suggestFramePicks(o.framePickHoles ?? [], g.cogY, o.pickMode).length} onClick={() => {
              const [front, rear] = suggestFramePicks(o.framePickHoles ?? [], g.cogY, o.pickMode)
              if (front === undefined) return
              u(rear === undefined ? { pickOffset: front } : { pickOffset: (front + rear) / 2, pickSpacing: rear - front })
            }}>Use suggested frame positions</button></div>
            <p className="hint">Estimated balance: {mmTxt(g.cogY)}. {o.pickMode === 'single' ? 'Suggests the closest entered hole.' : 'Suggests the widest entered pair that brackets the estimated balance.'} Verify the frame configuration and loads in the manufacturer’s rigging software.</p>
            <div className="kv">
              {arrayPickPoints(o).map((point, index) => <Fragment key={index}>
                <span>{o.pickMode === 'single' ? 'Motor' : index === 0 ? 'Front motor' : 'Rear motor'}</span>
                <span>X {mmTxt(point.x)} · Y {mmTxt(point.y)} · Z {mmTxt(point.z)}</span>
              </Fragment>)}
            </div>
          </>
        )}
      </div>
      <div className="section">
        <h4>Power</h4>
        <PowerField o={o} maker={t.maker} model={t.model} />
        <p className="hint">For powered speakers or amp racks: total watts for this {o.count > 1 ? 'array' : 'cabinet'}. Leave at 0 for passive boxes.</p>
      </div>
      {o.count > 1 && (
        <div className="section">
          <h4>Inter-element angles {t.minSplay === t.maxSplay && t.minSplay ? `(${t.minSplay}° fixed)` : t.maxSplay ? `(0–${t.maxSplay}°)` : ''}</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {o.splays.map((a, i) => (
              <div key={i}>
                <div style={{ fontSize: 10, color: 'var(--text-faint)' }}>{i + 1}–{i + 2}</div>
                <Num value={t.minSplay === t.maxSplay ? t.minSplay ?? a : a} disabled={t.minSplay === t.maxSplay && t.minSplay !== undefined} step={0.5} min={t.minSplay ?? 0} max={t.maxSplay ?? 15} onChange={(v) => u({ splays: o.splays.map((x, j) => (j === i ? v : x)) })} />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="section">
        <h4>Rigging</h4>
        <div className="kv">
          <span>Total weight</span><span>{g.totalKg.toFixed(1)} kg</span>
          {!o.stack && o.pickMode === 'front-rear' && <><span>Front pick</span><span className={g.front < 0 ? 'bad' : ''}>{g.front.toFixed(1)} kg</span><span>Rear pick</span><span className={g.rear < 0 ? 'bad' : ''}>{g.rear.toFixed(1)} kg</span></>}
          {!o.stack && <><span>Bottom trim</span><span>{mmTxt(o.pos.z + g.bottomZ)}</span></>}
          <span>Array length</span><span>{mmTxt(Math.abs(g.bottomZ))}</span>
          <span>Total splay</span><span>{(g.els.at(-1)?.angle ?? o.siteAngle).toFixed(1)}°</span>
          <span>Attached to</span><span>{analysis.attached[o.id] ?? '—'}</span>
        </div>
        {t.approx && <p className="hint" style={{ marginTop: 6 }}>Approximate data. Confirm in the manufacturer's prediction software.</p>}
      </div>
    </>
  )
}

/** A table's chairs: how many, laid out towards the stage, and whether they move with the table. */
function TableSeatingFields({ o }: { o: BoxObj }) {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const chairs = tableChairs(project, o.id)
  const max = chairCapacity(o)
  const grouped = !!o.seating?.grouped
  const stage = stageCentre(project)
  const change = (n: number) => {
    let placed = 0
    commit((p) => { const t = p.objects.find((x) => x.id === o.id); if (t && t.kind === 'box') placed = setTableChairs(p, t, n, uid) })
    set({ status: n > max ? `${o.name} seats ${max} at most; ${placed} chairs set.` : `${placed} chairs set at ${o.name}${stage ? ', laid out towards the stage' : ''}.` })
  }
  return (
    <div className="section">
      <h4>Seating</h4>
      <Field label="Chairs">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="btn" aria-label="Remove a chair" disabled={!chairs.length} onClick={() => change(chairs.length - 1)}>−</button>
          <Num value={chairs.length} min={0} max={max} step={1} onChange={(v) => change(v)} />
          <button className="btn" aria-label="Add a chair" disabled={chairs.length >= max} onClick={() => change(chairs.length + 1)}>+</button>
          <span className="hint">of {max}</span>
        </div>
      </Field>
      <Field label="Move with table"><input type="checkbox" checked={grouped} onChange={(e) => commit((p) => { const t = p.objects.find((x) => x.id === o.id); if (t && t.kind === 'box') t.seating = { grouped: e.target.checked } })} /></Field>
      <div className="btns">
        <button className="btn" disabled={!chairs.length} onClick={() => change(chairs.length)}>Re-set chairs towards the stage</button>
        <button className="btn" disabled={!chairs.length} onClick={() => set({ selection: [o.id, ...chairs.map((c) => c.id)] })}>Select table and chairs</button>
      </div>
      <p className="hint">{stage ? 'The first chairs go on the far side from the stage, more work round both sides, and the seat with its back to the stage is filled last.' : 'No stage in the scene yet: chairs face the top of the plan. Add a stage and re-set them.'}{grouped ? ' The chairs move and turn with the table.' : ''}</p>
    </div>
  )
}

/** A chair set at a table. */
function SeatFields({ o }: { o: BoxObj }) {
  const project = useStore((s) => s.project)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  const table = project.objects.find((t) => t.id === o.seatsAt)
  if (!table) return null
  return (
    <div className="section">
      <h4>Seat</h4>
      <p className="hint">At <b>{table.name}</b>{table.kind === 'box' && table.seating?.grouped ? ', grouped with the table' : ''}.</p>
      <div className="btns">
        <button className="btn" onClick={() => set({ selection: [table.id] })}>Select table</button>
        <button className="btn" onClick={() => commit((p) => { const c = p.objects.find((x) => x.id === o.id); if (c && c.kind === 'box') delete c.seatsAt })}>Take off the table</button>
      </div>
    </div>
  )
}

function BeamClampPicker({ beam }: { beam: BoxObj }) {
  const [station, setStation] = useState(beam.size.x / 2)
  return <div className="section">
    <Field label="Clamp from beam start"><MM value={station} onChange={(value) => setStation(Math.min(beam.size.x, Math.max(0, value)))} /></Field>
    <button className="btn small" onClick={() => {
      const state = useStore.getState()
      const heading = beam.rot.z * Math.PI / 180
      const offset = Math.min(beam.size.x, station) - beam.size.x / 2
      const clamp = makeBox('I-beam clamp', {
        x: beam.pos.x + offset * Math.cos(heading), y: beam.pos.y + offset * Math.sin(heading),
        z: beam.pos.z - beam.size.z / 2 - .045,
      }, { x: .14, y: beam.size.y + .04, z: .15 }, 'set', '#414d5c', beam.layer)
      clamp.shape = 'beam-clamp'
      clamp.rot = { ...beam.rot }
      state.commit((p) => {
        p.objects.push(clamp)
        p.layoutLinks = createLinks(p, beam.id, [clamp.id], 'offset', uid)
      })
      state.select([clamp.id])
    }}>Add I-beam clamp</button>
    <p className="hint">Layout hardware. For a hoist load, select a verified beam clamp in its roof attachment stack.</p>
  </div>
}

function BoxFields({ o }: { o: BoxObj }) {
  const update = useStore((s) => s.updateObj)
  return (
    <div className="section">
      <h4>Object</h4>
      {o.shape === 'i-beam' && <BeamClampPicker key={o.id} beam={o} />}

      <Field label="Size" unit="mm">
        <div className="xyz">
          <MM value={o.size.x} onChange={(x) => update(o.id, { size: { ...o.size, x } })} />
          <MM value={o.size.y} onChange={(y) => update(o.id, { size: { ...o.size, y } })} />
          <MM value={o.size.z} onChange={(z) => update(o.id, { size: { ...o.size, z } })} />
        </div>
      </Field>
      <Field label="Role">
        <select value={o.role} onChange={(e) => update(o.id, { role: e.target.value as BoxObj['role'] })}>
          <option value="deck">Stage deck</option>
          <option value="set">Set piece</option>
          <option value="screen">Screen / LED</option>
          <option value="load">Flown load</option>
        </select>
      </Field>
      <Field label="Weight"><Num value={o.weightKg} unit="kg" onChange={(weightKg) => update(o.id, { weightKg })} /></Field>
      <Field label="Colour"><input type="color" value={o.color} onChange={(e) => update(o.id, { color: e.target.value })} /></Field>
      {o.role === 'set' && <label className="chk" title="Its weight, and wind uplift and drag, go into the truss under it in the 3D frame check"><input type="checkbox" checked={!!o.canopy} onChange={(e) => update(o.id, { canopy: e.target.checked || undefined })} /> Roof canopy over the truss</label>}
      {o.role !== 'deck' && <label className="chk" title="Laser beams bounce off it (up to 8 times) and spot beams reflect once, from its two largest faces"><input type="checkbox" checked={!!o.mirror} onChange={(e) => update(o.id, { mirror: e.target.checked || undefined })} /> Mirror surface (reflects beams)</label>}
      {o.role === 'screen' && !o.projection && <ObjectArtwork object={o} kind="media" />}
      {o.role !== 'screen' && <SetFields o={o} />}
      {o.projection ? <ProjectionFields screen={o} /> : o.role === 'screen' ? <LedWallFields o={o} /> : <PowerField o={o} />}
    </div>
  )
}

function SfxFields({ o }: { o: BoxObj }) {
  const update = useStore((s) => s.updateObj)
  const fx = { ...SFX_DEFAULTS[o.sfx!.kind], ...o.sfx! }
  const set = (change: Partial<SfxSettings>) => update(o.id, { sfx: { ...o.sfx!, ...change } })
  const triggerLabel = fx.kind === 'co2' ? (fx.on ? 'Reset burst' : 'Fire burst') : (fx.on ? 'Running · stop' : 'Fire')
  return <>
    <Field label="Effect"><button className={'btn small' + (fx.on ? ' primary' : '')} onClick={() => set({ on: !fx.on })}>{triggerLabel}</button></Field>
    <Field label="Colour"><input type="color" value={fx.colour} onChange={(e) => set({ colour: e.target.value })} /></Field>
    {fx.kind === 'laser' ? <>
      <Field label="Pattern"><select value={fx.pattern} onChange={(e) => set({ pattern: e.target.value as SfxSettings['pattern'] })}>
        <option value="fan">Fan</option><option value="beam">Moving beams</option><option value="tunnel">Tunnel</option><option value="sheet">Light sheet</option></select></Field>
      <Field label="Beams"><Num value={fx.count!} min={1} max={48} onChange={(count) => set({ count: Math.round(count) })} /></Field>
      <Field label="Spread"><Num value={fx.spread!} unit="°" min={1} max={120} onChange={(spread) => set({ spread })} /></Field>
      <Field label="Tilt up"><Num value={fx.tilt!} unit="°" min={-30} max={80} onChange={(tilt) => set({ tilt })} /></Field>
      <Field label="Reach"><Num value={fx.reach!} unit="m" min={2} max={200} onChange={(reach) => set({ reach })} /></Field>
      <Field label="Speed"><Num value={fx.speed!} min={0} max={5} step={0.1} onChange={(speed) => set({ speed })} /></Field>
    </> : fx.kind === 'fog' || fx.kind === 'haze' || fx.kind === 'low-fog' ? <>
      <Field label="Throw distance"><Num value={fx.reach2!} unit="m" min={.1} max={60} step={0.5} onChange={(reach2) => set({ reach2 })} /></Field>
      <Field label="Spread"><Num value={fx.spread!} unit="°" min={1} max={180} onChange={(spread) => set({ spread })} /></Field>
      <Field label={fx.kind === 'low-fog' ? 'Depth' : 'Plume lift'}><Num value={fx.height!} unit="m" min={0.1} max={15} step={0.1} onChange={(height) => set({ height })} /></Field>
      {fx.kind !== 'low-fog' && <Field label="Tilt"><Num value={fx.tilt!} unit="°" min={-60} max={80} onChange={(tilt) => set({ tilt })} /></Field>}
    </> : <>
      <Field label="Height"><Num value={fx.height!} unit="m" min={0.5} max={fx.kind === 'confetti' ? 30 : 15} step={0.5} onChange={(height) => set({ height })} /></Field>
      <Field label="Tilt"><Num value={fx.tilt ?? 0} unit="°" min={-60} max={60} onChange={(tilt) => set({ tilt })} /></Field>
      {(fx.kind === 'co2' || fx.kind === 'flame') && <Field label="Burst"><Num value={fx.burst!} unit="s" min={0} max={10} step={0.25} onChange={(burst) => set({ burst })} /></Field>}
      {fx.kind === 'confetti' && <Field label="Second colour"><input type="color" value={fx.colour2 ?? '#ffd34d'} onChange={(e) => set({ colour2: e.target.value })} /></Field>}
    </>}
    {isAirEffect(fx.kind) && <>
      <Field label="Preview output"><Num value={fx.output ?? 100} unit="%" min={0} max={100} onChange={(output) => set({ output })} /></Field>
      <RoomHazeFields />
    </>}
    <p className="hint">{SFX_NOTES[fx.kind]}</p>
  </>
}

function RoomHazeFields() {
  const values = useStore((s) => s.project.settings.roomHaze) ?? ROOM_HAZE_DEFAULTS
  const commit = useStore((s) => s.commit)
  const density = useRoomHaze((s) => s.density)
  return <details>
    <summary>Room haze · {Math.round(density * 100)}%</summary>
    <Field label="Room volume"><Num value={values.volumeM3} unit="m³" min={1} onChange={(volumeM3) => commit((p) => { p.settings.roomHaze = { ...values, volumeM3 } })} /></Field>
    <Field label="Clearing half-life"><Num value={values.halfLifeS} unit="s" min={1} onChange={(halfLifeS) => commit((p) => { p.settings.roomHaze = { ...values, halfLifeS } })} /></Field>
    <button className="btn small" onClick={clearRoomHaze}>Clear preview haze</button>
    <p className="hint">Visual estimate for previz. Half-life is the time for existing haze to reduce by half after the emitters stop.</p>
  </details>
}

function DeckFields({ o }: { o: BoxObj }) {
  const update = useStore((s) => s.updateObj)
  const sys = deckSystemOf(o)
  const set = (change: Partial<DeckSystem>) => update(o.id, { deckSystem: { ...sys, ...change } })
  const parts = hollowDeck(o) ? deckParts(o) : null
  return <>
    <Field label="Built as"><select value={sys.kind} onChange={(e) => set({ kind: e.target.value as DeckSystem['kind'] })} title={DECK_KINDS.find((k) => k.id === sys.kind)?.hint}>
      {DECK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
    {sys.kind !== 'solid' && <Field label="Deck module"><select value={`${sys.moduleX}x${sys.moduleY}`} onChange={(e) => { const [x, y] = e.target.value.split('x').map(Number); set({ moduleX: x, moduleY: y }) }}>
      {DECK_MODULES.map(([x, y]) => <option key={x + 'x' + y} value={`${x}x${y}`}>{x} × {y} m</option>)}</select></Field>}
    <Field label="Skirt"><select value={sys.skirt ?? 'none'} onChange={(e) => set({ skirt: e.target.value as DeckSystem['skirt'] })}>
      <option value="none">None</option><option value="front">Front</option><option value="three">Front and sides</option><option value="all">All round</option></select></Field>
    {sys.skirt && sys.skirt !== 'none' && <Field label="Skirt colour"><input type="color" value={sys.skirtColour ?? '#121316'} onChange={(e) => set({ skirtColour: e.target.value })} /></Field>}
    {parts && <p className="hint">{parts.panels} deck panels ({parts.module}), {parts.legs} legs at {(parts.legLength * 1000).toFixed(0)} mm{sys.kind === 'layher' ? `, about ${parts.ledgers} ledgers and ${parts.diagonals} diagonals` : parts.diagonals ? `, ${parts.diagonals} braces` : ''}{parts.skirtM ? `, ${parts.skirtM.toFixed(1)} m of skirt` : ''}.</p>}
    {o.size.z < 0.15 && <p className="hint">Decks under 150 mm are drawn solid.</p>}
  </>
}

function SetFields({ o }: { o: BoxObj }) {
  const update = useStore((s) => s.updateObj)
  return (
    <>
      {o.cameraSymbol && <div className="section">
        <h4>{o.cameraSymbol.ptz ? 'PTZ camera' : 'Camera'}</h4>
        <Field label="Show sight lines"><input type="checkbox" checked={o.cameraSymbol.show !== false} onChange={(event) => update(o.id, { cameraSymbol: { ...o.cameraSymbol!, show: event.target.checked } })} /></Field>
        <Field label="Focal length"><Num value={o.cameraSymbol.focalMm ?? 12} min={1} unit="mm" onChange={(focalMm) => update(o.id, { cameraSymbol: { ...o.cameraSymbol!, focalMm: Math.max(1, focalMm) } })} /></Field>
        <Field label="Lens tilt"><Num value={o.cameraSymbol.tilt ?? 0} min={-89} max={89} unit="°" onChange={(tilt) => update(o.id, { cameraSymbol: { ...o.cameraSymbol!, tilt } })} /></Field>
      </div>}

      <Field label="Shape">
        <select value={o.shape ?? 'box'} onChange={(e) => update(o.id, { shape: e.target.value as BoxObj['shape'] })}>
          <option value="box">Block / riser</option>
          <option value="cylinder">Round / column</option>
          <option value="wedge">Ramp</option>
          <option value="stairs">Stairs</option>
          <option value="arch">Arch</option>
          <option value="flat">Flat / cut-out</option>
          <option value="drape">Drape</option>
          {o.outline && <option value="outline">Traced outline</option>}
        </select>
      </Field>
      {o.role === 'deck' && <DeckFields o={o} />}
      {o.patchEquipment && <PatchEquipmentFields object={o} />}
      {(o.beatCharacter !== undefined || o.furnitureParts && /^(performer|singer|guitarist|presenter|audience member|seated person|wheelchair user)/i.test(o.name)) &&
        <label className="chk"><input type="checkbox" checked={o.beatCharacter ?? true} onChange={(event) => update(o.id, { beatCharacter: event.target.checked })} /> Move to detected beat</label>}
      {(o.sfx || o.effectId) && <EffectPatch box={o} />}
      {o.sfx && <SfxFields o={o} />}
      {o.shape === 'drape' && <Field label="Cloth fullness"><Num value={o.drapeFullness ?? 2} min={1} max={3} step={.1} onChange={(drapeFullness) => update(o.id, { drapeFullness })} /></Field>}
      {o.shape === 'stairs' && <Field label="Treads"><Num value={o.steps ?? 5} min={1} max={40} onChange={(steps) => update(o.id, { steps })} /></Field>}
      {o.shape === 'stairs' && <p className="hint">Riser {(o.size.z / (o.steps ?? 5) * 1000).toFixed(0)} mm, going {(o.size.y / (o.steps ?? 5) * 1000).toFixed(0)} mm.</p>}
      <Field label="Surface">
        <select value={o.material ?? 'paint'} onChange={(e) => update(o.id, { material: e.target.value as BoxObj['material'] })}>
          {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Opacity"><input type="range" min={0.05} max={1} step={0.05} value={o.opacity ?? 1} onChange={(e) => update(o.id, { opacity: Number(e.target.value) })} /></Field>
      {!o.projection && <ObjectArtwork object={o} kind="surface" />}
      {o.image && (
        <Field label="On faces">
          <select value={o.imageFaces ?? 'front'} onChange={(e) => update(o.id, { imageFaces: e.target.value as BoxObj['imageFaces'] })}>
            <option value="front">Front</option><option value="front-back">Front and back</option><option value="all">All sides</option>
          </select>
        </Field>
      )}
    </>
  )
}

/** Power figure for any object, with a web lookup for the spec sheet. */
function PowerField({ o, libW, maker, model }: { o: SceneObj; libW?: number; maker?: string; model?: string }) {
  const update = useStore((s) => s.updateObj)
  return (
    <>
      <Field label="Power">
        <div className="row">
          <Num value={o.powerW ?? libW ?? 0} unit="W" min={0} onChange={(powerW) => update(o.id, { powerW: powerW || undefined })} />
          {maker && <button className="btn small" title="Search the web for the manufacturer's spec sheet" onClick={() => window.open(specSearchUrl(maker, model ?? ''))}><Globe size={13} />Spec</button>}
        </div>
      </Field>
      {o.powerW == null && libW ? <p className="hint" style={{ marginTop: -2 }}>From the fixture library. Type a figure to override.</p> : null}
      {o.circuit && <div className="kv"><span>Circuit</span><span>{o.circuit}</span></div>}
    </>
  )
}

function LedWallFields({ o }: { o: BoxObj }) {
  const update = useStore((s) => s.updateObj)
  const set = useStore((s) => s.set)
  const power = useStore((s) => s.project.power)
  const led = o.led
  const lw = led ? ledBuild(o, elecOf(power)) : null
  const setLed = (patch: Partial<NonNullable<BoxObj['led']>>) => update(o.id, { led: { ...(led ?? { panelId: LED_PANELS[0].id }), ...patch } })
  if (!led || !lw) return <div className="btns"><button className="btn small primary" onClick={() => { setLed({}); offerLedSupport({ ...o, led: { panelId: 'generic-500' } }) }}>Build as LED wall</button></div>
  const errs = lw.warnings.length
  return (
    <>
      <h4 style={{ marginTop: 10 }}>{originalSpecId(led.panelId) === 'generic-pixel-strip' ? 'LED pixel strip' : 'LED wall'}</h4>
      {originalSpecId(led.panelId) === 'generic-pixel-strip' && <Field label="Pixels per strip">
        <Num value={led.stripPixels ?? 60} min={1} step={1} onChange={(value) => setLed({ stripPixels: Math.max(1, Math.round(value)) })} />
      </Field>}
      <Field label="Panel">
        <select value={led.panelId} onChange={(e) => setLed({ panelId: e.target.value, bendDeg: undefined, panelW: undefined, panelH: undefined, maxW: undefined, avgW: undefined, kg: undefined, rigId: undefined, dataRuns: undefined, powerRuns: undefined, hidden: undefined, portRoutes: undefined })}>
          {!LED_PANELS.some((p) => p.id === led.panelId) && <option value={led.panelId}>{lw.panel.name} · project spec</option>}
          {[...new Set(LED_PANELS.map((p) => p.maker))].map((m) => (
            <optgroup key={m} label={m}>{LED_PANELS.filter((p) => p.maker === m).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pitch} mm</option>)}</optgroup>
          ))}
        </select>
      </Field>
      <Field label="Panel W × H"><div className="row"><MM value={led.panelW ?? lw.panel.w} onChange={(panelW) => setLed({ panelW })} /><MM value={led.panelH ?? lw.panel.h} onChange={(panelH) => setLed({ panelH })} /></div></Field>
      <Field label="Max / avg"><div className="row"><Num value={lw.maxPer} unit="W" onChange={(maxW) => setLed({ maxW })} /><Num value={lw.avgPer} unit="W" onChange={(avgW) => setLed({ avgW })} /></div></Field>
      <Field label="Panel weight"><Num value={led.kg ?? lw.panel.kg} unit="kg" step={0.1} onChange={(kg) => setLed({ kg })} /></Field>
      <div className="kv">
        <span>Build</span><span>{lw.cols} × {lw.rows} = {lw.n} panels</span>
        <span>Wall size</span><span>{mmTxt(lw.widthM)} × {mmTxt(lw.heightM)}</span>
        <span>Resolution</span><span>{lw.resW} × {lw.resH} px</span>
        <span>Power max / avg</span><span>{(lw.maxW / 1000).toFixed(2)} / {(lw.avgW / 1000).toFixed(2)} kW</span>
        <span>Current</span><span>{lw.ampsMax.toFixed(1)} A · {lw.ampsPerPhase.toFixed(1)} A/phase</span>
        <span>Data / power runs</span><span>{lw.dataRuns.length} / {lw.powerRuns.length}</span>
        <span>Total weight</span><span>{lw.totalKg.toFixed(0)} kg {lw.mount === 'flown' ? `· ${lw.hang.length} points` : lw.mount === 'ground' ? '· ground stack' : '· floor'}</span>
      </div>
      {errs > 0 && <p className="hint" style={{ color: 'var(--warn)' }}>{errs} LED check{errs > 1 ? 's' : ''} need attention – open LED setup.</p>}
      <div className="btns">
        <button className="btn small primary" onClick={() => set({ ledSetup: o.id })}>LED setup: cabling, rigging…</button>
        <button className="btn small" onClick={() => update(o.id, { weightKg: Math.round(lw.totalKg) })} title="Panels + rigging + cable">Use as weight</button>
        <button className="btn small" onClick={() => update(o.id, { size: { ...o.size, x: lw.widthM, z: lw.heightM } })}>Snap size to panels</button>
        <button className="btn small" onClick={() => window.open(specSearchUrl(lw.panel.maker, lw.panel.name))}><Globe size={13} />Spec sheet</button>
      </div>
      {lw.panel.approx && <p className="hint">Panel figures are typical – check the spec sheet.</p>}
    </>
  )
}

function DirectMountFields({ objects }: { objects: SceneObj[] }) {
  const updateMany = useStore((s) => s.updateMany)
  const ids = objects.map((o) => o.id)
  const first = objects[0]
  const mode = first.kind === 'fixture' && first.floorMounted ? 'floor' : first.directMount?.surface ?? ''
  const mixed = objects.some((o) => (o.kind === 'fixture' && o.floorMounted ? 'floor' : o.directMount?.surface ?? '') !== mode)
  const mount = objects.length === 1 ? first.directMount : undefined
  const change = (patch: Partial<NonNullable<SceneObj['directMount']>>) => updateMany(ids, (o) => {
    if (o.directMount) o.directMount = { ...o.directMount, ...patch }
  })
  return <div className="section">
    <h4>Mounting</h4>
    <Field label="Support"><select value={mixed ? 'mixed' : mode} onChange={(e) => {
      const surface = e.target.value
      updateMany(ids, (o) => {
        if (o.kind === 'fixture') {
          o.floorMounted = surface === 'floor'
          if (o.floorMounted) {
            delete o.trussMount
            o.pos.z = surfaceBelow(useStore.getState().project, { ...o.pos, z: 50 })
            o.rot = { ...o.rot, x: 180, y: 0 }
          }
        }
        if (surface !== 'ceiling' && surface !== 'wall') { delete o.directMount; return }
        if (o.directMount?.surface !== surface) o.directMount = { surface }
        delete o.trussMount
      })
    }}>
      {mixed && <option value="mixed" disabled>Mixed supports</option>}
      <option value="">Standard placement</option>
      {objects.every((o) => o.kind === 'fixture') && <option value="floor">Floor or stage deck</option>}
      <option value="ceiling">Direct to ceiling</option>
      <option value="wall">Direct to wall</option>
    </select></Field>
    {mount && first.kind !== 'focus' && <>
      <Field label="Mount reference"><Txt value={mount.reference ?? ''} placeholder="Anchor or bracket ID" onChange={(reference) => change({ reference })} /></Field>
      <Field label="Confirmed vertical limit"><Num value={mount.limitKg ?? 0} unit="kg" min={0} onChange={(value) => change({ limitKg: value > 0 ? value : undefined })} /></Field>
      {first.kind === 'box' && first.led && <Field label="Mount hardware weight"><Num value={mount.ledHardwareKg ?? 0} unit="kg" min={0} onChange={(ledHardwareKg) => change({ ledHardwareKg })} /></Field>}
      {first.kind === 'truss' && !isVertical(first) && first.piece !== 'ring' && first.piece !== 'cube' && <>
        <Field label="Support 1 from truss start"><MM value={mount.stations?.[0] ?? 0} onChange={(value) => change({ stations: [value, mount.stations?.[1] ?? 0] })} /></Field>
        <Field label="Support 2 from truss start"><MM value={mount.stations?.[1] ?? 0} onChange={(value) => change({ stations: [mount.stations?.[0] ?? 0, value] })} /></Field>
        <p className="hint">Enter two verified support positions and the total vertical limit for the mounting assembly.</p>
      </>}
      <p className="hint">Set position and rotation above. Confirm the anchor and bracket design separately, including pull-out, shear and any offset from the surface.</p>
    </>}
  </div>
}

function MultiInspector({ objs, analysis }: { objs: SceneObj[]; analysis: Analysis }) {
  const updateMany = useStore((s) => s.updateMany)
  const trussStep = useStore((s) => s.step === 'truss')
  const fixtureTypes = useStore((s) => s.project.fixtureTypes)
  const ids = objs.map((o) => o.id)
  const fixtures = objs.filter((o): o is FixtureObj => o.kind === 'fixture' && !o.effectFixtureFor)
  const controls = fixtures.map((fixture) => fixtureControls(fixtureTypes[fixture.typeId], fixture.mode))
  const [batchMessage, setBatchMessage] = useState('')
  const applyFixtureChanges = (change: (fixture: FixtureObj, project: Project) => void) => {
    const state = useStore.getState()
    const fixtureIds = new Set(fixtures.map((o) => o.id))
    try {
      const draft = structuredClone(state.project)
      for (const fixture of draft.objects) if (fixture.kind === 'fixture' && fixtureIds.has(fixture.id) && !isLocked(draft, fixture)) change(fixture, draft)
      validateDraft(state.project, draft)
      state.commit((p) => { p.objects = draft.objects })
      setBatchMessage('')
    } catch (error) { setBatchMessage((error as Error).message) }
  }
  const spaceEvenly = (axis: 'x' | 'y') => {
    const sorted = [...objs].sort((a, b) => a.pos[axis] - b.pos[axis])
    const a = sorted[0].pos[axis], b = sorted[sorted.length - 1].pos[axis]
    const step = (b - a) / Math.max(1, sorted.length - 1)
    const order = new Map(sorted.map((o, i) => [o.id, i]))
    updateMany(ids, (o) => (o.pos = { ...o.pos, [axis]: Math.round((a + step * order.get(o.id)!) * 1000) / 1000 }))
  }
  return (
    <div className="pb">
      <div className="section">
        <h4>{objs.length} objects selected</h4>
        <Field label="Layer"><select value={objs.every((o) => o.layer === objs[0].layer) ? objs[0].layer : ''} onChange={(event) => {
          const layer = event.target.value
          if (layer) updateMany(ids, (o) => { if (!o.locked) o.layer = layer })
        }}><option value="">Mixed layers</option>{useStore.getState().project.layers.map((layer) => <option key={layer.name}>{layer.name}</option>)}</select></Field>
        <div className="btns">
          <button className="btn small" onClick={() => updateMany(ids, (o) => { o.hideFromPaperwork = undefined })}>Include in PDF</button>
          <button className="btn small" onClick={() => updateMany(ids, (o) => { o.hideFromPaperwork = true })}>Hide from PDF</button>
          <button className="btn small" onClick={() => updateMany(ids, (o) => { o.locked = true })}>Lock all</button>
          <button className="btn small" onClick={() => updateMany(ids, (o) => { o.locked = false })}>Unlock all</button>
        </div>
        <Field label="Power per item"><Num value={objs.every((o) => o.powerW === objs[0].powerW) ? objs[0].powerW ?? 0 : 0} min={0} unit="W"
          onChange={(powerW) => updateMany(ids, (o) => { if (!o.locked) o.powerW = powerW || undefined })} /></Field>
        <div className="btns">
          <button className="btn small" onClick={() => spaceEvenly('x')}>Space evenly X</button>
          <button className="btn small" onClick={() => spaceEvenly('y')}>Space evenly Y</button>
          <button className="btn small" onClick={() => { const z = objs[0].pos.z; updateMany(ids, (o) => (o.pos = { ...o.pos, z })) }}>Same height</button>
        </div>
      </div>
      <DirectMountFields objects={objs} />
      {fixtures.length > 0 && (
        <div className="section">
          <h4>{fixtures.length} fixtures</h4>
          {batchMessage && <p className="bad" role="status">{batchMessage}</p>}
          {fixtures.length > 1 && <button className="btn small" onClick={() => applyFixtureChanges((fixture) => {
            const first = fixtures[0]
            Object.assign(fixture, { typeId: first.typeId, mode: first.mode, zoom: first.zoom, pan: first.pan,
              tilt: first.tilt, intensity: first.intensity, focusId: first.focusId, beamColor: first.beamColor, gobo: first.gobo,
              shutters: first.shutters ? { ...first.shutters } : undefined, iris: first.iris, mix: first.mix ? { ...first.mix } : undefined })
          })}>Copy first fixture’s profile and light settings</button>}
          {fixtures.some((f) => f.trussMount) && <div className="btns">
            <button className="btn small" onClick={() => applyFixtureChanges((fixture, project) => {
              const mount = fixture.trussMount
              const truss = mount && project.objects.find((item): item is TrussObj => item.kind === 'truss' && item.id === mount.trussId)
              if (!mount || !truss) return
              const station = Math.min(chordLength(truss), mount.station)
              const chord = nearestBottomChord(truss, station, fixture.pos)
              if (!chord) return
              fixture.trussMount = { ...mount, chord: chord.id, station, side: 'under' }
              if (!mount.followAngle) fixture.rot = { ...fixture.rot, x: 0, y: 0 }
            })}>Hang on bottom chords</button>
            <button className="btn small" onClick={() => updateMany(ids, (o) => { if (o.kind === 'fixture' && o.trussMount && !o.locked) o.trussMount.followAngle = true })}>Follow truss angles</button>
            <button className="btn small" onClick={() => updateMany(ids, (o) => { if (o.kind === 'fixture' && o.trussMount && !o.locked) o.trussMount.followAngle = false })}>Stop following angles</button>
          </div>}
          {controls.every((entry) => entry.zoom) && <Field label="Zoom"><Num value={fixtures[0].zoom} min={1} max={120} unit="°" onChange={(zoom) => updateMany(fixtures.map((f) => f.id), (o) => { if (o.kind === 'fixture' && !o.locked) o.zoom = zoom })} /></Field>}
          {fixtures.every((f) => f.typeId === fixtures[0].typeId) && <Field label="DMX mode"><select
            value={fixtures.every((f) => f.mode === fixtures[0].mode) ? fixtures[0].mode : ''} onChange={(e) => {
              const mode = e.target.value
              if (mode) applyFixtureChanges((fixture) => { fixture.mode = mode })
            }}>
            <option value="">Mixed modes</option>
            {useStore.getState().project.fixtureTypes[fixtures[0].typeId]?.modes.map((mode) => <option key={mode.name}>{mode.name}</option>)}
          </select></Field>}
          <Field label="Position"><Txt value="" placeholder="set for all" onChange={(v) => updateMany(ids, (o) => o.kind === 'fixture' && (o.position = v))} /></Field>
          <Field label="Colour / gel"><Txt value="" placeholder="set for all" onChange={(v) => updateMany(ids, (o) => o.kind === 'fixture' && (o.color = v))} /></Field>
          <Field label="Purpose"><Txt value="" placeholder="set for all" onChange={(v) => updateMany(ids, (o) => o.kind === 'fixture' && (o.purpose = v))} /></Field>
          {controls.every((entry) => entry.rgb || entry.cmy || entry.colourWheel) && <Field label="Beam colour"><input type="color" defaultValue="#ffffff" onChange={(e) => updateMany(fixtures.map((f) => f.id), (o) => o.kind === 'fixture' && (o.beamColor = e.target.value))} /></Field>}
          {controls.every((entry) => entry.dimmer) && <Field label="Intensity"><input type="range" min={0} max={1} step={0.01} defaultValue={1} onChange={(e) => updateMany(fixtures.map((f) => f.id), (o) => o.kind === 'fixture' && (o.intensity = Number(e.target.value)))} /></Field>}
          <div className="btns">
            <button className="btn small" onClick={() => { let u = 1; const sorted = [...fixtures].sort((a, b) => a.pos.x - b.pos.x); const order = new Map(sorted.map((f) => [f.id, u++])); updateMany(ids, (o) => o.kind === 'fixture' && (o.unit = order.get(o.id)!)) }}>Number units L→R</button>
          </div>
        </div>
      )}
      {fixtures.length > 1 && <BeamFields o={fixtures[0]} ids={fixtures.map((f) => f.id)} />}
      {trussStep && <RigLayout key={objs.map((o) => o.id).join(',')} objects={objs} analysis={analysis} />}
      {trussStep && objs.length === 2 && objs[0].kind === 'truss' && objs[1].kind === 'truss' &&
        <CouplerTools key={objs[0].id + ':' + objs[1].id} first={objs[0]} second={objs[1]} attached={analysis.attached} />}
    </div>
  )
}

/** IES file (or an output figure) for a fixture type: drives the lux map. */
function Photometrics({ typeId }: { typeId: string }) {
  const ft = useStore((s) => s.project.fixtureTypes[typeId])
  const commit = useStore((s) => s.commit)
  const setStatus = useStore((s) => s.setStatus)
  const ies = iesOf(ft)
  const load = async () => {
    const [f] = await window.api.openFiles([{ name: 'IES photometric file', extensions: ['ies', 'IES'] }])
    if (!f) return
    const text = new TextDecoder().decode(f.data)
    try {
      const d = parseIes(text)
      commit((p) => { const t = p.fixtureTypes[typeId]; if (t) { t.ies = text; t.iesName = f.name; if (!t.beamAngle) t.beamAngle = Math.round(d.beam) } }, 'Load IES file')
      setStatus(`${f.name}: ${Math.round(d.lumens).toLocaleString()} lm, beam ${d.beam.toFixed(1)}°, field ${d.field.toFixed(1)}°, peak ${Math.round(d.peak).toLocaleString()} cd. Applies to every ${ft?.shortName || ft?.name || 'fixture'} in the show.`)
    } catch (e) { setStatus(String((e as Error).message)) }
  }
  if (!ft) return <>—</>
  return <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
    {ies ? <span title={ft.iesName}>IES · {Math.round(ies.lumens).toLocaleString()} lm · {ies.beam.toFixed(0)}°</span> : <span title="Estimated from the type's power and beam angle">≈ {estimatedLumens(ft).toLocaleString()} lm</span>}
    <button className="btn small" onClick={() => void load()}>{ies ? 'Replace IES' : 'Load IES…'}</button>
    {ies && <button className="btn small" onClick={() => commit((p) => { const t = p.fixtureTypes[typeId]; if (t) { delete t.ies; delete t.iesName } }, 'Remove IES file')}>Remove</button>}
  </span>
}
