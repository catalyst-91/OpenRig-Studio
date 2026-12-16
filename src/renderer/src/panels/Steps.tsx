import { VendorCatalogue } from './VendorCatalogue'
import { FrameCheck } from './FrameCheck'
import { WeatherPanel } from './WeatherPanel'
import { StageDetails } from './StageDetails'
import { LayersPanel } from './LayersPanel'
import { SpecialEffects } from './SpecialEffects'
import { placementDrag, sceneryDrag } from '../lib/placementDrag'
import { ImagePickerButton, ObjectArtwork } from './ImagePicker'
import { planFixtureReplacements, sameFixtureModel } from '../engine/fixtureMatching'
import { validateDraft } from '../engine/drafting'
import { fixtureForProject } from '../library/specRegistry'
import { rigConnections, moveRig } from '../engine/rigLayout'
import { selectionCentre } from '../engine/transforms'
import { toWorld } from '../engine/rigChanges'
import { importModel, MODEL_EXTENSIONS } from '../library/customModels'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ProjectionSide } from './Projection'
import { offerLedSupport } from './VenueRigging'
import { housePoints, reviewedHousePoint } from '../engine/houseRigging'
import { ledBuild, elecOf } from '../engine/led'
import { MATERIALS, loadSetImage } from '../views/setMeshes'
import { useStore, makeBox, makeTruss, autoPatch, uid } from '../lib/store'
import { DECK_KINDS, DECK_MODULES, type DeckKind, type SkirtSides } from '../engine/deckSystem'
import type { BoxObj, FixtureObj, FixtureType, HoistObj, SceneObj, SetMaterial, SpeakerType, Vec3 } from '../lib/types'
import { ROOF_ATTACH, TRUSS_ATTACH, motorSpec, rigStack } from '../library/hardware'
import { HOIST_TYPES, SPEAKER_TYPES, TRUSS_TYPES } from '../library/builtin'
import { spanCharts } from '../library/structuralDb'
import { mergeGdtfFiles, parseGdtf, type ShareEntry } from '../library/gdtf'
import { analyse, BASIS_LABEL, type Analysis } from '../engine/analysis'
import { unhungObjects } from '../engine/hang'
import { findCouplerCrossings } from '../engine/rigHardwareSelection'
import { findJoints } from '../engine/joints'
import { checkPatch, autoPopulate, previewAddress, footprintOf, type PatchOrder } from '../engine/patchcheck'
import { Field, MM, Num, Txt, Util, UtilBar } from './ui'
import { Glyph, Ring, Tile, fixtureGlyph } from './icons'

const hintFor: Record<string, string> = {
  venue: 'Start here. Name the show, then build the stage and add any venue drawing (PDF or DXF) as an underlay to trace over.',
  rigging: 'Add rig points and chain hoists. Click a hoist type, then click in the view. Hoists snap onto the nearest truss. Use the Rigging Calculator for bridles, slings and steel.',
  truss: 'Click a truss type, then click in the view to place it. Set length and trim height in the Inspector. Each truss needs at least two hoists or towers. Switch to Upright to stand truss vertically; where trusses meet you will be offered a corner cube.',
  lighting: 'Choose a local .gdtf file or download a fixture from GDTF Share. Click in the view to place it.',
  projection: 'Plan projector positions and edge blends. Preview mapped artwork on walls, tables and set pieces.',
  led: 'Build LED walls, set up data and power runs, and plan flown support.',
  audio: 'Place line arrays, subs and point sources. Set quantity, splay angles and pick points in the Inspector. Picks attach to a hoist directly above them.',
  structural: 'Live check of every truss span, hoist and bridle. Red means over the limit. Turn on the heat map to see utilisation in 3D.',
  patch: 'Give each fixture an ID, universe and address. Auto-patch fills universes in order without splitting fixtures across universes.',
  visualise: 'Drive the visualiser from a console over Art-Net / sACN, or use the built-in faders. Screens can show an image, video, camera (NDI / Syphon virtual camera) or a window.',
  plot: 'Fill in the title block, preview drawings and paperwork, then export a PDF set.',
  export: 'Export positions and patch to your console or visualiser.'
}

export function StepPanel({ analysis }: { analysis: Analysis }) {
  const step = useStore((s) => s.step)
  return (
    <>
      <div className="ph">{stepTitle(step)}</div>
      <div className="pb">
        <p className="hint">{hintFor[step]}</p>
        <button className="btn" onClick={()=>useStore.getState().set({showSmartProduction:true})}>Smart Production Design…</button>
        {step === 'venue' && <VenueStep />}
        {step === 'rigging' && <RiggingStep />}
        {step === 'truss' && <TrussStep />}
        {step === 'lighting' && <LightingStep />}
        {step === 'audio' && <AudioStep />}
        {step === 'led' && <LedSide />}
        {step === 'projection' && <ProjectionSide />}
        {step === 'structural' && <StructuralStep analysis={analysis} />}
        {step === 'patch' && <>
          <div className="btns">
            <button className="btn small" onClick={() => useStore.getState().set({ showTools: 'cables' })}>Cable routes…</button>
            <button className="btn small" onClick={() => useStore.getState().set({ showTools: 'pick' })}>Pick list…</button>
          </div>
          <PatchPowerSide />
        </>}
        {step === 'visualise' && <VisualiseSide />}
        {step === 'plot' && <PlotSide />}
        {step === 'export' && <>
          <button className="btn" onClick={() => useStore.getState().set({ showTools: 'preflight' })}>Run preflight…</button>
          <ExportSide />
        </>}
      </div>
    </>
  )
}

function stepTitle(s: string) {
  return { venue: 'Venue & Stage', rigging: 'Rig Points & Hoists', truss: 'Truss', lighting: 'Lighting', audio: 'Audio / PA', led: 'LED Walls', projection: 'Projection', structural: 'Structural Check', patch: 'Patch & Power', visualise: 'Visualise & DMX', plot: 'Plot & Paperwork', export: 'Console Export' }[s] ?? s
}

// ---------------- 1 venue ----------------
function VenueStep() {
  const p = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const addObjects = useStore((s) => s.addObjects)
  const drawingId = useStore((s) => s.venueDrawingId)
  const room = p.underlays.find((u) => u.id === drawingId && u.venueDrawing?.room?.outline.length) ??
    p.underlays.find((u) => u.venueDrawing?.room?.outline.length)
  const walls = p.objects.filter((o) => o.layer === 'Venue walls')
  const centreDesign = () => {
    const objects = p.objects.filter((o) => !o.layer.startsWith('Venue walls') && !(o.kind === 'hoist' && o.housePointId))
    const anchor = objects[0]
    if (!anchor) return
    const points = room?.venueDrawing?.room?.outline.map(toWorld(room))
    const mid = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2
    const target = points?.length ? { x: mid(points.map((q) => q.x)), y: mid(points.map((q) => q.y)) } : selectionCentre(walls)
    const centre = selectionCentre(objects)
    try {
      const ids = new Set(objects.map((o) => o.id))
      const graph = rigConnections(p, analyse(p, useStore.getState().library.userSpeakers).attached)
      for (const member of ids) for (const connected of graph.get(member) ?? []) {
        if (!ids.has(connected)) throw new Error('A design item is connected to a fixed venue object. Review the connection before centring.')
      }
      const draft = moveRig(p, anchor, ids, { x: anchor.pos.x + target.x - centre.x, y: anchor.pos.y + target.y - centre.y, z: anchor.pos.z }, anchor.rot)
      commit((project) => { project.objects = draft.objects })
      set({ status: 'Centred the design in the room.' })
    } catch (error) { set({ status: (error as Error).message }) }
  }
  const tv = p.titleBlock.values
  const setTV = (k: keyof typeof tv, v: string) => commit((x) => { x.titleBlock.values[k] = v; if (k === 'show') x.name = v })
  return (
    <>
      <div className="section">
        <h4>Production</h4>
        <Field label="Show"><Txt value={tv.show ?? p.name} onChange={(v) => setTV('show', v)} /></Field>
        <Field label="Venue"><Txt value={tv.venue ?? ''} onChange={(v) => setTV('venue', v)} /></Field>
        <Field label="Client"><Txt value={tv.client ?? ''} onChange={(v) => setTV('client', v)} /></Field>
        <Field label="Designer"><Txt value={tv.designer ?? ''} onChange={(v) => setTV('designer', v)} /></Field>
      </div>
      <StageBuilder />
      <button className="btn" disabled={!room && !walls.length} onClick={centreDesign}>Centre design in room</button>
      <WeatherPanel />
      <SetDesign />
      <StageDetails floor={stageTop(p.objects)} />
      <div className="section">
        <h4>Venue drawings</h4>
        <button className="btn" onClick={() => set({ showTools: 'crew-planning', crewTab: 'rebook' })}>Rebook to another venue…</button>
        <button className="btn" onClick={() => set({ showTools: 'crew-planning', crewTab: 'setout' })}>Set-out sheets…</button>
        <button className="btn" onClick={() => set({ showTools: 'survey' })}>Venue survey…</button>
        <p className="hint">Import a PDF page or DXF layers as a scaled underlay. Vectorworks and AutoCAD files: export DXF, PDF or MVR first.</p>
        <div className="btns">
          <button className="btn" onClick={() => set({ showUnderlay: true })}>Import drawing or scan…</button>
          <button className="btn" onClick={() => set({ showTools: 'venue-drawing', venueDrawingId: undefined })}>Interpret venue drawings…</button>
          <button className="btn" onClick={() => set({ showUnderlay: true, importVivien: true })}>Import CAST Vivien…</button>
          <button className="btn" onClick={() => set({ showVenueTemplates: true })}>Venue templates…</button>
        </div>
        <UnderlayList />
      </div>
      <LayersPanel />
    </>
  )
}

type StageShape = 'rect' | 'thrust' | 'catwalk' | 'round' | 'wings' | 'drum'
const STAGE_SHAPES: { id: StageShape; label: string; hint: string }[] = [
  { id: 'rect', label: 'Rectangle', hint: 'One deck, full width' },
  { id: 'thrust', label: 'Thrust', hint: 'Main deck with a thrust downstage' },
  { id: 'catwalk', label: 'Catwalk / B-stage', hint: 'Runway out to a B-stage' },
  { id: 'round', label: 'Round', hint: 'Circular stage' },
  { id: 'wings', label: 'With wings', hint: 'Main deck plus side-stage wings' },
  { id: 'drum', label: 'With risers', hint: 'Main deck with a drum riser and two band risers' }
]

/** Shaped stage built from decks. Positions: stage front edge on y = 0, upstage +Y. */
function buildStage(shape: StageShape, w: number, d: number, h: number, ext: number, mat: SetMaterial): BoxObj[] {
  const deck = (name: string, x: number, y: number, sw: number, sd: number, sh = h, z0 = 0) => {
    const b = makeBox(name, { x, y, z: z0 + sh / 2 }, { x: sw, y: sd, z: sh }, 'deck', '#2e3238')
    b.material = mat
    return b
  }
  const out: BoxObj[] = []
  if (shape === 'round') {
    const b = deck('Stage', 0, d / 2, w, w)
    b.shape = 'cylinder'
    b.size.y = w
    b.pos.y = w / 2
    return [b]
  }
  out.push(deck('Stage', 0, d / 2, w, d))
  if (shape === 'thrust') out.push(deck('Thrust', 0, -ext / 2, Math.min(w, Math.max(2, w / 3)), ext))
  if (shape === 'catwalk') {
    out.push(deck('Catwalk', 0, -ext / 2, 2, ext))
    const bs = deck('B-stage', 0, -ext - 2, 4, 4)
    bs.shape = 'cylinder'
    out.push(bs)
  }
  if (shape === 'wings') { out.push(deck('Wing SL', w / 2 + ext / 2, d / 2, ext, d)); out.push(deck('Wing SR', -w / 2 - ext / 2, d / 2, ext, d)) }
  if (shape === 'drum') {
    const r = (name: string, x: number, y: number, rw: number, rd: number, rh: number) => { const b = makeBox(name, { x, y, z: h + rh / 2 }, { x: rw, y: rd, z: rh }, 'set', '#24272c', 'Set'); b.material = 'stage-black'; return b }
    out.push(r('Drum riser', 0, d - 1.8, 2.4, 2.4, 0.6))
    out.push(r('Riser SL', w / 4 + 0.6, d - 1.5, 2.4, 2, 0.4))
    out.push(r('Riser SR', -w / 4 - 0.6, d - 1.5, 2.4, 2, 0.4))
  }
  return out
}

function StageBuilder() {
  const addObjects = useStore((s) => s.addObjects)
  const [st, setSt] = useState({ shape: 'rect' as StageShape, w: 12, d: 8, h: 0.6, ext: 4, mat: 'marley-black' as SetMaterial, skirt: 'three' as SkirtSides, kind: 'generic' as DeckKind, module: '2x1' })
  const [mx, my] = st.module.split('x').map(Number)
  const decks = Math.ceil(st.w / mx) * Math.ceil(st.d / my)
  const add = () => {
    const objs: BoxObj[] = buildStage(st.shape, st.w, st.d, st.h, st.ext, st.mat)
    for (const o of objs) if (o.role === 'deck' && o.shape !== 'cylinder') o.deckSystem = { kind: st.kind, moduleX: mx, moduleY: my, skirt: st.skirt }
    if (st.skirt !== 'none' && st.shape === 'round') {
      const sk = makeBox('Stage skirt', { x: 0, y: -0.03, z: st.h / 2 }, { x: st.w, y: 0.05, z: st.h }, 'set', '#111214', 'Set')
      sk.shape = 'drape'
      sk.material = 'velour'
      objs.push(sk)
    }
    addObjects(objs)
  }
  return (
    <div className="section">
      <h4>Stage</h4>
      <div className="shape-pick">
        {STAGE_SHAPES.map((x) => (
          <button key={x.id} className={st.shape === x.id ? 'on' : ''} title={x.hint} onClick={() => setSt({ ...st, shape: x.id })}>
            <StageIcon shape={x.id} /><span>{x.label}</span>
          </button>
        ))}
      </div>
      <Field label={st.shape === 'round' ? 'Diameter' : 'Width'}><MM value={st.w} onChange={(w) => setSt({ ...st, w })} /></Field>
      {st.shape !== 'round' && <Field label="Depth"><MM value={st.d} onChange={(d) => setSt({ ...st, d })} /></Field>}
      <Field label="Height"><MM value={st.h} onChange={(h) => setSt({ ...st, h })} /></Field>
      {(st.shape === 'thrust' || st.shape === 'catwalk' || st.shape === 'wings') && <Field label={st.shape === 'wings' ? 'Wing width' : 'Length'}><MM value={st.ext} onChange={(ext) => setSt({ ...st, ext })} /></Field>}
      <Field label="Surface">
        <select value={st.mat} onChange={(e) => setSt({ ...st, mat: e.target.value as SetMaterial })}>{MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
      </Field>
      <Field label="Built as"><select value={st.kind} onChange={(e) => setSt({ ...st, kind: e.target.value as DeckKind })}>{DECK_KINDS.map((k) => <option key={k.id} value={k.id} title={k.hint}>{k.label}</option>)}</select></Field>
      {st.kind !== 'solid' && <Field label="Deck module"><select value={st.module} onChange={(e) => setSt({ ...st, module: e.target.value })}>{DECK_MODULES.map(([x, y]) => <option key={x + 'x' + y} value={`${x}x${y}`}>{x} × {y} m</option>)}</select></Field>}
      <Field label="Skirt"><select value={st.skirt} onChange={(e) => setSt({ ...st, skirt: e.target.value as SkirtSides })}>
        <option value="none">None</option><option value="front">Front</option><option value="three">Front and sides</option><option value="all">All round</option></select></Field>
      {st.shape !== 'round' && <p className="hint" style={{ margin: '2px 0 6px' }}>About {decks} decks of {mx} × {my} m for the main stage{st.kind === 'layher' ? ', on scaffold standards with ledgers every 0.5 m' : ''}.</p>}
      <div className="btns">
        <button className="btn primary" onClick={add}>Add stage</button>
        <button className="btn" onClick={() => { const b = makeBox('LED screen', { x: 0, y: st.d - 0.3, z: st.h + 3 }, { x: 8, y: 0.15, z: 4.5 }, 'screen', '#0b0c0e'); b.media = { kind: 'none', brightness: 1 }; b.led = { panelId: 'generic-500', mount: 'flown' }; addObjects([b]); useStore.getState().set({ step: 'led' }); offerLedSupport(b) }}>Add LED screen</button>
      </div>
    </div>
  )
}

function StageIcon({ shape }: { shape: StageShape }) {
  const f = 'currentColor'
  return (
    <svg viewBox="0 0 40 30" width="34" height="26" aria-hidden>
      {shape === 'round' ? <circle cx="20" cy="15" r="11" fill={f} opacity=".85" /> : <rect x="6" y="4" width="28" height="13" fill={f} opacity=".85" />}
      {shape === 'thrust' && <rect x="14" y="17" width="12" height="9" fill={f} opacity=".6" />}
      {shape === 'catwalk' && <><rect x="18" y="17" width="4" height="7" fill={f} opacity=".6" /><circle cx="20" cy="26" r="3.5" fill={f} opacity=".6" /></>}
      {shape === 'wings' && <><rect x="0" y="4" width="5" height="13" fill={f} opacity=".5" /><rect x="35" y="4" width="5" height="13" fill={f} opacity=".5" /></>}
      {shape === 'drum' && <><rect x="16" y="5" width="8" height="5" fill="var(--panel)" /><rect x="8" y="6" width="6" height="4" fill="var(--panel)" /><rect x="26" y="6" width="6" height="4" fill="var(--panel)" /></>}
    </svg>
  )
}

type SetKind = 'riser' | 'round' | 'ramp' | 'stairs' | 'arch' | 'flat' | 'column' | 'drape' | 'legs' | 'gauze'
const SET_PIECES: { id: SetKind; label: string }[] = [
  { id: 'riser', label: 'Riser' }, { id: 'round', label: 'Round riser' }, { id: 'ramp', label: 'Ramp' }, { id: 'stairs', label: 'Stairs' },
  { id: 'arch', label: 'Arch' }, { id: 'flat', label: 'Scenic flat' }, { id: 'column', label: 'Column' }, { id: 'drape', label: 'Backdrop drape' },
  { id: 'legs', label: 'Masking legs' }, { id: 'gauze', label: 'Gauze / scrim' }
]

function stageTop(objects: SceneObj[]) {
  let t = 0
  for (const o of objects) if (o.kind === 'box' && o.role === 'deck') t = Math.max(t, o.pos.z + o.size.z / 2)
  return t
}

function makeSetPiece(kind: SetKind, top: number): BoxObj[] {
  const mk = (name: string, x: number, y: number, size: Vec3, shape: BoxObj['shape'], material: SetMaterial, color = '#3a3f47') => {
    const b = makeBox(name, { x, y, z: top + size.z / 2 }, size, 'set', color, 'Set')
    b.shape = shape
    b.material = material
    return b
  }
  switch (kind) {
    case 'riser': return [mk('Riser', 0, 4, { x: 2, y: 2, z: 0.4 }, 'box', 'stage-black')]
    case 'round': return [mk('Round riser', 0, 4, { x: 2.4, y: 2.4, z: 0.4 }, 'cylinder', 'stage-black')]
    case 'ramp': return [mk('Ramp', 0, 2, { x: 1.2, y: 3, z: 0.4 }, 'wedge', 'stage-black')]
    case 'stairs': { const h = top > 0.2 ? top : 1; const b = mk('Stairs', 0, -h * 0.75, { x: 1.2, y: Math.max(0.6, h * 1.4), z: h }, 'stairs', 'stage-black'); b.steps = Math.max(2, Math.round(h / 0.18)); b.pos.z = h / 2; return [b] }
    case 'arch': return [mk('Arch', 0, 6, { x: 4, y: 0.3, z: 4 }, 'arch', 'paint', '#6b6f78')]
    case 'flat': return [mk('Flat', 0, 6, { x: 2.4, y: 0.08, z: 3 }, 'flat', 'paint', '#7a7f88')]
    case 'column': return [mk('Column', 0, 5, { x: 0.5, y: 0.5, z: 4 }, 'cylinder', 'paint', '#c9c5bb')]
    case 'drape': return [mk('Backdrop', 0, 7.8, { x: 12, y: 0.1, z: 7 }, 'drape', 'velour', '#141416')]
    case 'gauze': return [mk('Gauze', 0, 1.5, { x: 10, y: 0.02, z: 6 }, 'flat', 'gauze', '#d9d9d9')]
    case 'legs': return [-1, 1].map((s) => mk(s < 0 ? 'Leg SR' : 'Leg SL', s * 5.5, 4, { x: 1.5, y: 0.1, z: 6 }, 'drape', 'velour', '#141416'))
  }
}

function SetDesign() {
  const addObjects = useStore((s) => s.addObjects)
  const objects = useStore((s) => s.project.objects)
  const selection = useStore((s) => s.selection)
  const set = useStore((s) => s.set)
  const [opt, setOpt] = useState({ as: 'cutout' as 'cutout' | 'flat' | 'backdrop' | 'selected', removeBg: true, height: 3 })
  const target = objects.find((o) => o.kind === 'box' && selection.includes(o.id)) as BoxObj | undefined
  const importImage = async (art: { url: string; name: string }) => {
    let url = art.url
    let aspect: number
    try {
      if (opt.as === 'cutout' && opt.removeBg) {
        const data = new Uint8Array(await (await fetch(art.url)).arrayBuffer())
        const image = await loadSetImage(data, art.url.startsWith('data:image/jpeg') ? 'artwork.jpg' : 'artwork.png', { removeBg: true })
        url = image.url
        aspect = image.aspect
      } else {
        const image = new Image()
        image.src = art.url
        await image.decode()
        aspect = image.naturalWidth / image.naturalHeight
      }
    } catch {
      set({ status: 'Could not load the selected set picture.' })
      return
    }
    const top = stageTop(objects)
    const name = art.name.replace(/\.[^.]+$/, '')
    const h = opt.as === 'backdrop' ? 7 : opt.height
    const w = Math.round(h * aspect * 1000) / 1000
    const b = makeBox(name, { x: 0, y: opt.as === 'backdrop' ? 7.8 : 5, z: top + h / 2 }, { x: w, y: opt.as === 'cutout' ? 0.02 : 0.08, z: h }, 'set', '#7a7f88', 'Set')
    b.shape = 'flat'
    b.material = 'paint'
    b.image = url
    addObjects([b])
    set({ status: `Added ${name} (${w.toFixed(2)} × ${h.toFixed(2)} m). Resize it in the inspector – the picture follows.` })
  }
  return (
    <div className="section">
      <h4>Set design</h4>
      <Field label="Wall height"><MM value={opt.height} onChange={(height) => setOpt({ ...opt, height: Math.max(.1, height) })} /></Field>
      <button className="btn" onClick={() => set({ camView: 'top', placing: undefined, runTool: { kind: 'wall', elevation: opt.height } })}>Draw wall</button>
      <div className="set-pick">
        {SET_PIECES.map((x) => (
          <button key={x.id} className="btn small" {...sceneryDrag(() => makeSetPiece(x.id, stageTop(objects)))} onClick={() => addObjects(makeSetPiece(x.id, stageTop(objects)))}>{x.label}</button>
        ))}
        <button className="btn small" {...placementDrag({ kind: 'box', typeId: 'box' })} onClick={() => set({ placing: { kind: 'box', typeId: 'box' } })}>Custom block…</button>
      </div>
      <h5 style={{ margin: '10px 0 4px' }}>Set pictures</h5>
      <p className="hint" style={{ margin: '0 0 6px' }}>Bring in renders, scenic art or photos. A cut-out knocks out the plain background so only the piece shows.</p>
      <Field label="Use as">
        <select value={opt.as} onChange={(e) => setOpt({ ...opt, as: e.target.value as typeof opt.as })}>
          <option value="cutout">Cut-out (transparent background)</option>
          <option value="flat">Painted flat</option>
          <option value="backdrop">Backdrop (7 m high)</option>
          <option value="selected" disabled={!target}>Picture on selected object</option>
        </select>
      </Field>
      {(opt.as === 'cutout' || opt.as === 'flat') && <Field label="Height"><MM value={opt.height} onChange={(height) => setOpt({ ...opt, height })} /></Field>}
      {opt.as === 'cutout' && <Field label="Remove background"><input type="checkbox" checked={opt.removeBg} onChange={(e) => setOpt({ ...opt, removeBg: e.target.checked })} /></Field>}
      {opt.as === 'selected'
        ? target && <ObjectArtwork object={target} kind={target.role === 'screen' || target.projection ? 'media' : 'surface'} />
        : <ImagePickerButton label="Choose set picture…" onApply={(art) => void importImage(art)} />}
    </div>
  )
}

function UnderlayList() {
  const u = useStore((s) => s.project.underlays)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  if (!u.length) return null
  return (
    <div className="list" style={{ marginTop: 6 }}>
      {u.map((x, i) => (
        <div key={x.id} className="li" style={{ display: 'block' }}>
          <div className="row" style={{ marginBottom: 4 }}>
            <label className="chk" style={{ flex: 3 }}><input type="checkbox" checked={x.visible} onChange={(e) => commit((p) => { p.underlays[i].visible = e.target.checked })} /> {x.name}</label>
            {x.kind === 'pdf' && <button className="btn small" onClick={() => set({ showTools: 'venue-drawing', venueDrawingId: x.id })}>Review symbols…</button>}
            {(x.kind === 'dxf' || x.link) && <button className="btn small" style={{ flex: 'none' }} onClick={() => set({ showTools: 'references' })}>Link & update…</button>}
            <button className="btn small" style={{ flex: 'none' }} onClick={() => set({ showTools: 'align', alignUnderlayId: x.id })}>Align…</button>
            <button className="btn small danger" style={{ flex: 'none' }} onClick={() => commit((p) => { p.underlays.splice(i, 1) })}>Remove</button>
          </div>
          <Field label="Offset X / Y"><div className="row"><MM value={x.offset.x} onChange={(v) => commit((p) => { p.underlays[i].offset.x = v })} /><MM value={x.offset.y} onChange={(v) => commit((p) => { p.underlays[i].offset.y = v })} /></div></Field>
          {x.kind === 'point-cloud' && <Field label="Elevation offset"><MM value={x.z} onChange={(v) => commit((p) => { p.underlays[i].z = v })} /></Field>}
          <Field label="Rotation"><Num value={x.rotation} unit="°" onChange={(v) => commit((p) => { p.underlays[i].rotation = v })} /></Field>
          <Field label="Opacity"><input type="range" min={0.05} max={1} step={0.05} value={x.opacity} onChange={(e) => commit((p) => { p.underlays[i].opacity = Number(e.target.value) })} /></Field>
        </div>
      ))}
    </div>
  )
}

// ---------------- 2 rigging ----------------
function RiggingStep() {
  const set = useStore((s) => s.set)
  const placing = useStore((s) => s.placing)
  const points = housePoints(useStore((state) => state.project))
  return (
    <>
      <div className="section">
        <h4>House rigging points</h4>
        <p className="hint">{points.filter(({ point }) => reviewedHousePoint(point)).length} reviewed of {points.length} detected</p>
        <div className="btns">
          <button className="btn small" onClick={() => set({ showUnderlay: true })}>Import venue drawing</button>
          <button className="btn small" disabled={!points.length} onClick={() => set({ showHousePoints: true })}>Review house points</button>
          <button className="btn small" disabled={!points.length} onClick={() => set({ showTools: 'roof-options' })}>Compare roof pairs…</button>
        </div>
      </div>
      <div className="section">
        <h4>Hoists & supports</h4>
        <div className="list">
          {HOIST_TYPES.map((h) => (
            <div key={h.id} {...placementDrag({ kind: 'hoist', typeId: h.id })} className={`li${placing?.typeId === h.id ? ' on' : ''}`} onClick={() => set({ placing: { kind: 'hoist', typeId: h.id }, status: `Click in the view to place ${h.name}. Shift-click to keep placing.` })}>
              <Tile cat="rigging">{h.id === 'tower-gs' ? <Glyph.ground /> : <Glyph.hoist />}</Tile>
              <div className="t"><div className="a">{h.name}</div><div className="b">{h.capacityKg} kg WLL · body {h.bodyKg} kg{h.chainKgPerM ? ` · chain ${h.chainKgPerM} kg/m` : ''}{h.partId ? ' · maker’s figures' : ' · typical'}</div></div>
              <span className="tag">{h.standard}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="btns">
        <button className="btn primary" onClick={() => set({ showRigCalc: true })}>Rigging Calculator…</button>
      </div>
      <RigStacks />
      <p className="hint">To bridle a point: select the hoist and set Suspension to "2-leg bridle". Enter the beam anchor positions. Leg lengths, angles, tensions and steel make-up are worked out to the millimetre.</p>
    </>
  )
}

/** Apply one rig stack (roof attachment → motor → chain → truss attachment) to every motor at once. */
function RigStacks() {
  const p = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const [r, setR] = useState({ steelZ: 14, roofItem: 'rs-basket-1', trussItem: 'rs-choke-1', lift: 20, onlyMissing: true })
  const motors = p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && o.suspension !== 'ground' && o.typeId !== 'tower-gs')
  const withStack = motors.filter((h) => h.rig)
  const bad = motors.map((h) => ({ h, st: rigStack(h) })).filter((x) => x.st?.warnings.length)
  const apply = () =>
    commit((x) => {
      for (const o of x.objects) {
        if (o.kind !== 'hoist' || o.suspension === 'ground' || o.typeId === 'tower-gs') continue
        if (r.onlyMissing && o.rig) continue
        const roof = ROOF_ATTACH.find((i) => i.id === r.roofItem)!
        const tr = TRUSS_ATTACH.find((i) => i.id === r.trussItem)!
        o.rig = { steelZ: r.steelZ, roofItem: roof.id, roofDrop: roof.drop, trussItem: tr.id, trussDrop: tr.drop, lift: motorSpec(o.typeId).lift ? r.lift : 0, mode: 'hook-up' }
        const st = rigStack(o)
        if (st) o.hookHeight = Math.round(st.hookZ * 1000) / 1000
      }
    })
  return (
    <div className="section">
      <h4>Motors, chain & attachments</h4>
      <p className="hint">{withStack.length} of {motors.length} motors have a rig stack. Set the roof height and hardware once for all of them, then fine-tune any point in the Inspector.</p>
      <Field label="Roof steel at"><MM value={r.steelZ} onChange={(steelZ) => setR({ ...r, steelZ })} /></Field>
      <Field label="Roof attach"><select value={r.roofItem} onChange={(e) => setR({ ...r, roofItem: e.target.value })}>{ROOF_ATTACH.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
      <Field label="Truss attach"><select value={r.trussItem} onChange={(e) => setR({ ...r, trussItem: e.target.value })}>{TRUSS_ATTACH.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
      <Field label="Chain fitted"><MM value={r.lift} onChange={(lift) => setR({ ...r, lift })} /></Field>
      <label className="chk"><input type="checkbox" checked={r.onlyMissing} onChange={(e) => setR({ ...r, onlyMissing: e.target.checked })} /> Only motors without a stack</label>
      <div className="btns"><button className="btn primary" disabled={!motors.length} onClick={apply}>Apply to {r.onlyMissing ? motors.length - withStack.length : motors.length} motors</button></div>
      {bad.length > 0 && <div className="warnlist">{bad.map(({ h, st }) => <div key={h.id} className="w error" onClick={() => useStore.getState().select([h.id])}>{h.name}: {st!.warnings[0]}</div>)}</div>}
    </div>
  )
}

// ---------------- 3 truss ----------------
function TrussStep() {
  const angleStep = useStore((s) => s.ui.trussAngleStep)
  const setUi = useStore((s) => s.setUi)
  const set = useStore((s) => s.set)
  const placing = useStore((s) => s.placing)
  const addObjects = useStore((s) => s.addObjects)
  const [q, setQ] = useState({ type: TRUSS_TYPES[0].id, len: 10, trim: 7, y: 2 })
  const [vertical, setVertical] = useState(false)
  const [diameter, setDiameter] = useState(4)
  const [catalogueQuery, setCatalogueQuery] = useState('')
  return (
    <>
      <div className="section">
        <h4>Truss types</h4>
        <div className="seg" style={{ marginBottom: 8 }}>
          <button className={!vertical ? 'on' : ''} onClick={() => { setVertical(false); if (placing?.kind === 'truss') set({ placing: { ...placing, vertical: false } }) }}>Horizontal run</button>
          <button className={vertical ? 'on' : ''} onClick={() => { setVertical(true); if (placing?.kind === 'truss') set({ placing: { ...placing, vertical: true } }) }}>Upright / tower leg</button>
        </div>
        <div className="list" style={{ maxHeight: 280 }}>
          {TRUSS_TYPES.map((t) => (
            <div key={t.id} {...placementDrag({ kind: 'truss', typeId: t.id, vertical })} className={`li${placing?.typeId === t.id ? ' on' : ''}`} onClick={() => { setQ((current) => ({ ...current, type: t.id })); set({ placing: { kind: 'truss', typeId: t.id, vertical }, status: `Click in the view to place ${vertical ? 'an upright' : 'a run'} of ${t.model}` }) }}>
              <Tile cat="truss">{vertical ? <Glyph.upright /> : <Glyph.truss />}</Tile>
              <div className="t"><div className="a">{t.maker} {t.model}</div><div className="b">{t.layoutOnly ? spanCharts(t.id).length ? `${t.weightPerM} kg/m · load table available` : 'Capacity data required' : `${t.weightPerM} kg/m · M ${t.allowMoment} kNm · V ${t.allowShear} kN`}</div></div>
              {t.sourceUrl && <a href={t.sourceUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Specs ↗</a>}
              <span className="tag">{t.fifthChord ? '5 chord' : t.shape}</span>
            </div>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 6 }}>Allowable values are indicative. Enter your manufacturer's certified figures for sign-off.</p>
      </div>
      <div className="section">
        <h4>Draw or add a straight run</h4>
        <Field label="Angle snap"><select value={angleStep} onChange={(e) => setUi({ trussAngleStep: Number(e.target.value) })}>
          <option value={0}>Off</option>{[5, 15, 30, 45, 90].map((angle) => <option key={angle} value={angle}>{angle}° increments</option>)}
        </select></Field>
        <Field label="Type"><select value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>{TRUSS_TYPES.map((t) => <option key={t.id} value={t.id}>{t.fifthChord ? '5 chord' : t.shape} · {t.maker} {t.model}</option>)}</select></Field>
        <button className="btn primary" onClick={() => set({ camView: 'top', placing: undefined, runTool: { kind: 'truss', typeId: q.type, elevation: q.trim } })}>Draw truss line</button>
        <button className="btn" onClick={() => set({ camView: 'top', placing: undefined, runTool: { kind: 'steel', elevation: q.trim } })}>Draw ceiling I-beam at trim</button>
        <Field label="Length"><MM value={q.len} onChange={(len) => setQ({ ...q, len })} /></Field>
        <Field label="Trim"><MM value={q.trim} onChange={(trim) => setQ({ ...q, trim })} /></Field>
        <Field label="Upstage Y"><MM value={q.y} onChange={(y) => setQ({ ...q, y })} /></Field>
        <div className="btns"><button className="btn primary" onClick={() => addObjects([makeTruss(q.type, { x: -q.len / 2, y: q.y, z: q.trim }, q.len, `Truss ${useStore.getState().project.objects.filter((o) => o.kind === 'truss').length + 1}`)])}>Add centred run</button></div>
      </div>
      <div className="section">
        <h4>Round truss</h4>
        <Field label="Centreline diameter"><MM value={diameter} onChange={(value) => setDiameter(Math.max(1, value))} /></Field>
        <p className="hint">Uses the section, trim and Y position above. Round truss is shown in the layout and exports. It requires a separate structural check.</p>
        <button className="btn primary" onClick={() => addObjects([{
          ...makeTruss(q.type, { x: 0, y: q.y, z: q.trim }, Math.PI * diameter, 'Round truss'),
          piece: 'ring', ringDiameter: diameter
        }])}>Add round truss</button>
      </div>
      <details className="section">
        <summary>Global Truss &amp; CLS catalogues</summary>
        <input type="search" aria-label="Search truss catalogue" placeholder="Search item or part number…" value={catalogueQuery} onChange={(e) => setCatalogueQuery(e.target.value)} />
        <VendorCatalogue vendors={['Global Truss', 'CLS']} query={catalogueQuery} />
      </details>
      <TrussJoints />
      <div className="btns"><button className="btn" onClick={() => set({ showRigCalc: true })}>Span calculator…</button></div>
    </>
  )
}

/** Open corners where two trusses meet without a cube, with one-click joining. */
function TrussJoints() {
  const p = useStore((s) => s.project)
  const askJoins = useStore((s) => s.askJoins)
  const ui = useStore((s) => s.ui)
  const setUi = useStore((s) => s.setUi)
  const join = useStore((s) => s.joinTrusses)
  const select = useStore((s) => s.select)
  const openFit = useStore((s) => s.openCouplerFit)
  const selection = useStore((s) => s.selection)
  const list = useMemo(() => findJoints(p, undefined, .35, true), [p])
  const crossings = useMemo(() => findCouplerCrossings(p, selection, (truss) =>
    p.layers.find((layer) => layer.name === truss.layer)?.visible !== false), [p, selection])
  return (
    <div className="section warnlist">
      <h4>Corners & joints</h4>
      <details open={crossings.length > 0 ? true : undefined}>
        <summary>Detected coupler joins ({crossings.length})</summary>
        {!crossings.length && <p className="hint">Select a straight truss near another at an angle, or clear the selection to scan the drawing.</p>}
        {crossings.map(({ first, second, crossing }) => <div className="row" key={first.id + ':' + second.id}>
          <span>{first.name} / {second.name}{crossing.compatible ? '' : ' · Check tube size'}</span>
          <button className="btn small" onClick={() => openFit(first.id, second.id)}>
            {crossing.kind === 'fixed' ? 'Review 90° coupler' : 'Review swivel coupler'}
          </button>
        </div>)}
      </details>
      <label className="chk"><input type="checkbox" checked={askJoins} onChange={(e) => setUi({ askJoins: e.target.checked })} /> Offer a corner piece when trusses meet</label>
      <label className="row" style={{ gap: 6, margin: '4px 0' }}>Resize joined truss
        <select value={ui.trussResize} onChange={(e) => setUi({ trussResize: e.target.value as typeof ui.trussResize })}>
          <option value="ask">Ask each time</option><option value="auto">Automatically</option><option value="off">Never</option>
        </select>
      </label>
      {list.length === 0 ? <p className="hint">No open corners.</p> : list.map((j) => (
        <div key={j.a + j.ka + j.b + j.kb} className="w info" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={() => select([j.a, j.b])}>
          <span style={{ flex: 1 }}>{j.label} – {Math.round(j.gap * 1000)} mm apart{j.kind === 'tower' ? ' (upright)' : ''}</span>
          <button className="btn small" onClick={(e) => { e.stopPropagation(); join(j) }}>Add cube & join</button>
          {j.triangular && <button className="btn small" onClick={(e) => { e.stopPropagation(); join(j, true) }}>Add triangular corner</button>}
        </div>
      ))}
    </div>
  )
}

// ---------------- 4 lighting ----------------
function LightingStep() {
  const [tab, setTab] = useState<'local' | 'share' | 'catalogue' | 'fx'>('local')
  const [q, setQ] = useState('')
  const [maker, setMaker] = useState('')
  const set = useStore((s) => s.set)
  return (
    <>
      <div className="tabs">
        <button className={tab === 'local' ? 'on' : ''} onClick={() => setTab('local')}>GDTF Files</button>
        <button className={tab === 'share' ? 'on' : ''} onClick={() => setTab('share')}>GDTF Share</button>
        <button className={tab === 'catalogue' ? 'on' : ''} onClick={() => setTab('catalogue')}>Catalogues</button>
        <button className={tab === 'fx' ? 'on' : ''} onClick={() => setTab('fx')}>Special FX</button>
      </div>
      <input type="search" aria-label="Search GDTF fixtures" placeholder="Search by maker or model…" value={q} onChange={(e) => setQ(e.target.value)} />
      {tab === 'local' && <GdtfFiles query={q} />}
      {tab === 'share' && <ShareLib query={q} maker={maker} onMaker={setMaker} />}
      {tab === 'catalogue' && <VendorCatalogue vendors={['Event Lighting', 'Show Technology Australia', 'Chauvet Professional', 'Martin', 'ACME', 'Astera']} query={q} searchGdtf={(name, vendor) => {
        setQ(name); setMaker(vendor === 'Show Technology Australia' ? '' : vendor); setTab('share')
      }} />}
      {tab === 'fx' && <SpecialEffects query={q} />}
      <div className="btns" style={{ marginTop: 10 }}>
        <button className="btn" {...placementDrag({ kind: 'focus', typeId: 'focus' })} onClick={() => set({ placing: { kind: 'focus', typeId: 'focus' }, status: 'Click to place a focus point' })}>Place focus point</button>
      </div>
      <div className="btns"><button className="btn" onClick={() => {
        const state = useStore.getState()
        const strip = makeBox('1 m LED pixel strip', { x: 0, y: 0, z: .03 }, { x: 1, y: .025, z: .025 }, 'screen', '#202226', 'Lighting')
        strip.led = { panelId: 'generic-pixel-strip', mount: 'floor' }
        strip.media = { kind: 'none', brightness: 1 }
        state.addObjects([strip])
        state.set({ selection: [strip.id], status: 'Added a video-mappable LED pixel strip. Set its hardware and artwork in the Inspector.' })
      }}>Add 1 m LED pixel strip</button></div>
      <LightingHang />
    </>
  )
}

function FixtureList({ types, query }: { types: FixtureType[]; query: string }) {
  const set = useStore((s) => s.set)
  const addFixtureType = useStore((s) => s.addFixtureType)
  const placing = useStore((s) => s.placing)
  const filtered = useMemo(() => {
    const qq = query.toLowerCase().split(/\s+/).filter(Boolean)
    return types.filter((t) => qq.every((w) => `${t.manufacturer} ${t.name} ${t.shortName ?? ''}`.toLowerCase().includes(w)))
  }, [query, types])
  const groups = useMemo(() => {
    const m = new Map<string, FixtureType[]>()
    for (const fixture of filtered) {
      const group = m.get(fixture.manufacturer)
      if (group) group.push(fixture)
      else m.set(fixture.manufacturer, [fixture])
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [filtered])
  const pick = (real: FixtureType) => {
    if (!real.gdtfPath) return
    const typeId = addFixtureType(real)
    set({ placing: { kind: 'fixture', typeId }, status: `Click on a truss to hang ${real.shortName || real.name}. Shift-click to keep placing.` })
  }
  return (
    <>
      <div className="list" style={{ marginTop: 6, maxHeight: 'calc(100vh - 400px)' }}>
        {groups.map(([maker, list]) => (
          <div key={maker}>
            <div className="group-h">{maker}</div>
            {list.map((t) => (
              <div key={t.id} {...(t.gdtfPath ? placementDrag({ kind: 'fixture', typeId: t.id }, t) : {})} className={`li${placing?.typeId === t.id ? ' on' : ''}`} onClick={() => pick(t)}>
                <Tile cat="lighting">{(() => { const G = fixtureGlyph(t.cls); return <G /> })()}</Tile>
                <div className="t"><div className="a">{t.shortName || t.name}</div><div className="b">{t.weightKg} kg{t.powerW ? ` · ${t.powerW} W` : ''} · {t.modes.length} mode{t.modes.length === 1 ? '' : 's'}</div></div>
                <span className="tag">{t.cls}</span>
              </div>
            ))}
          </div>
        ))}
        {!filtered.length && <div className="li"><span className="t b">No matches</span></div>}
      </div>
    </>
  )
}

const fixtureMakers: Record<string, string[]> = {
  'Event Lighting': ['event lighting'],
  'Show Technology Australia': ['show technology', 'showpro'],
  'Chauvet Professional': ['chauvet professional', 'chauvet'],
  Martin: ['martin', 'martin professional'],
  ACME: ['acme'],
  Astera: ['astera', 'astera led technology']
}
const SHARE_PAGE_SIZE = 75

function ShareLib({ query, maker, onMaker }: { query: string; maker: string; onMaker: (maker: string) => void }) {
  const lib = useStore((s) => s.library)
  const set = useStore((s) => s.set)
  const [cred, setCred] = useState({ user: '', password: '', remember: true })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async (refresh: boolean) => {
    try {
      const result = await window.api.gdtfList(refresh)
      if (!result.result) throw new Error(result.error ?? 'Could not load GDTF Share.')
      set({ library: { ...useStore.getState().library, share: result.list as ShareEntry[] } })
      setErr('')
    } catch (error) {
      setErr(String(error))
    }
  }
  useEffect(() => {
    const connect = async () => {
      try {
        if (!useStore.getState().library.shareLoggedIn) {
          if (!await window.api.gdtfHasCreds()) return
          const result = await window.api.gdtfLogin()
          if (!result.ok) return
          set({ library: { ...useStore.getState().library, shareLoggedIn: true } })
        }
        await load(false)
      } catch (error) {
        setErr(String(error))
      }
    }
    void connect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const login = async () => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      const result = await window.api.gdtfLogin(cred)
      if (!result.ok) throw new Error(result.error ?? 'GDTF Share sign-in failed.')
      set({ library: { ...useStore.getState().library, shareLoggedIn: true } })
      setCred({ ...cred, password: '' })
      await load(true)
    } catch (error) {
      setErr(String(error))
    } finally {
      setBusy(false)
    }
  }
  const [sharePage, setSharePage] = useState(0)
  useEffect(() => setSharePage(0), [query, maker])
  const results = useMemo(() => {
    const qq = query.toLowerCase().split(/\s+/).filter(Boolean)
    const aliases = fixtureMakers[maker]
    return lib.share.filter((e) => (!aliases || aliases.includes(e.manufacturer.toLowerCase().trim())) &&
      qq.every((w) => `${e.manufacturer} ${e.fixture} ${e.longName ?? ''}`.toLowerCase().includes(w)))
  }, [query, maker, lib.share])
  const shareFrom = Math.min(sharePage, Math.max(0, Math.ceil(results.length / SHARE_PAGE_SIZE) - 1)) * SHARE_PAGE_SIZE
  const place = async (e: ShareEntry) => {
    setBusy(true)
    setErr('')
    try {
      const d = await window.api.gdtfDownload(e.rid, `${e.manufacturer}@${e.fixture}`)
      const ft = await parseGdtf(d.data, d.path, 'gdtf-share')
      if (e.uuid && e.uuid.toUpperCase() !== ft.gdtfGuid?.toUpperCase()) {
        throw new Error('The GDTF fixture ID did not match the selected revision.')
      }
      ft.gdtfRid = e.rid
      const current = useStore.getState()
      const typeId = current.addFixtureType(ft)
      set({ library: { ...current.library, gdtfFiles: mergeGdtfFiles([ft], current.library.gdtfFiles) } })
      set({ placing: { kind: 'fixture', typeId }, status: `Downloaded ${ft.name}. Click on a truss to hang it.` })
    } catch (x) {
      setErr(String(x))
    }
    setBusy(false)
  }
  return (
    <>
      {!lib.shareLoggedIn ? (
        <div className="card" style={{ marginBottom: 8 }}>
          <h5>Sign in to GDTF Share</h5>
          <p className="hint">Free account at gdtf-share.com. Your login is stored encrypted on this computer only.</p>
          <Field label="Username"><input type="text" value={cred.user} onChange={(e) => setCred({ ...cred, user: e.target.value })} /></Field>
          <Field label="Password"><input type="password" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && login()} /></Field>
          <label className="chk"><input type="checkbox" checked={cred.remember} onChange={(e) => setCred({ ...cred, remember: e.target.checked })} /> Remember on this computer</label>
          <div className="btns"><button className="btn primary" disabled={busy} onClick={login}>Sign in</button></div>
        </div>
      ) : (
        <div className="row" style={{ marginBottom: 6 }}>
          <span className="hint ok" style={{ margin: 0, flex: 3 }}>Signed in · {lib.share.length.toLocaleString()} fixtures</span>
          <button className="btn small" style={{ flex: 'none' }} onClick={() => load(true)}>Refresh</button>
          <button className="btn small" style={{ flex: 'none' }} onClick={async () => { await window.api.gdtfLogout(); set({ library: { ...useStore.getState().library, shareLoggedIn: false } }) }}>Sign out</button>
        </div>
      )}
      {err && <p className="bad">{err}</p>}
      {lib.shareLoggedIn && (
        <>
          <Field label="Manufacturer"><select value={maker} onChange={(e) => onMaker(e.target.value)}>
            <option value="">All manufacturers</option>
            {Object.keys(fixtureMakers).map((key) => <option key={key}>{key}</option>)}
          </select></Field>
          <div className="list" style={{ marginTop: 6, maxHeight: 'calc(100vh - 420px)' }}>
            {!results.length && <p className="hint">No matching GDTF fixtures. Try a different search or refresh the list.</p>}
            {results.slice(shareFrom, shareFrom + SHARE_PAGE_SIZE).map((e) => (
              <div key={e.rid} className="li" onClick={() => !busy && place(e)}>
                <Tile cat="lighting"><Glyph.moving /></Tile>
                <div className="t"><div className="a">{e.fixture}</div><div className="b">{e.manufacturer} · rev {e.revision}{e.uploader ? ` · ${e.uploader === 'Manuf.' ? 'Manufacturer' : e.uploader}` : ''}{e.modes?.length ? ` · ${e.modes.map((m) => m.dmxfootprint).join('/')} ch` : ''}</div></div>
                {e.rating && <span className="tag">★ {e.rating}</span>}
              </div>
            ))}
          </div>
          {results.length > SHARE_PAGE_SIZE && <div className="btns">
            <button className="btn small" disabled={!shareFrom} onClick={() => setSharePage(shareFrom / SHARE_PAGE_SIZE - 1)}>Previous</button>
            <span className="hint">{shareFrom + 1}–{Math.min(results.length, shareFrom + SHARE_PAGE_SIZE)} of {results.length}</span>
            <button className="btn small" disabled={shareFrom + SHARE_PAGE_SIZE >= results.length} onClick={() => setSharePage(shareFrom / SHARE_PAGE_SIZE + 1)}>Next</button>
          </div>}
        </>
      )}
    </>
  )
}

function GdtfFiles({ query }: { query: string }) {
  const types = useStore((s) => s.library.gdtfFiles)
  const set = useStore((s) => s.set)
  const [busy, setBusy] = useState(false)
  const [replace, setReplace] = useState(false)
  const loading = useRef(false)
  const loadLocal = async () => {
    if (loading.current) return
    loading.current = true
    setBusy(true)
    try {
      const paths = await window.api.gdtfLocal()
      const files: FixtureType[] = []
      for (const path of paths) {
        try {
          files.push(await parseGdtf(await window.api.readFile(path), path))
        } catch {
          // Skip invalid archives discovered automatically.
        }
      }
      const library = useStore.getState().library
      set({ library: { ...library, gdtfFiles: mergeGdtfFiles(files, library.gdtfFiles) } })
    } catch {
      set({ status: 'Could not refresh local GDTF files.' })
    } finally {
      loading.current = false
      setBusy(false)
    }
  }
  const importFiles = async () => {
    const files = await window.api.openFiles([{ name: 'GDTF fixture', extensions: ['gdtf'] }], true)
    const types: FixtureType[] = []
    for (const file of files) {
      try {
        if (!/\.gdtf$/i.test(file.name)) throw new Error('Choose a .gdtf file.')
        const fixture = await parseGdtf(file.data)
        fixture.gdtfPath = await window.api.gdtfImport(file.name, file.data)
        types.push(fixture)
      } catch (error) {
        set({ status: `${file.name}: ${error}` })
      }
    }
    const library = useStore.getState().library
    set({ library: { ...library, gdtfFiles: mergeGdtfFiles(types, library.gdtfFiles) } })
    if (!replace) return
    const state = useStore.getState()
    const plan = planFixtureReplacements(state.project, types)
    const ready = plan.filter((entry) => !!entry.mode)
    const skipped = plan.length - ready.length
    if (!ready.length) {
      state.setStatus(skipped ? 'Matching fixtures have no compatible DMX mode.' : 'No unambiguous fixture matches in this drawing.')
      return
    }
    if (!window.confirm('Replace ' + ready.length + ' fixtures with imported GDTF? ' + skipped + ' with incompatible DMX modes will be skipped.')) return
    try {
      const draft = structuredClone(state.project)
      for (const { fixture, type, mode } of ready) {
        const current = draft.objects.find((o) => o.id === fixture.id)
        if (current?.kind !== 'fixture' || !mode) continue
        const customModel = draft.fixtureTypes[current.typeId]?.renderModel
        const spec = fixtureForProject(draft.fixtureTypes, customModel ? { ...type, renderModel: customModel } : type)
        draft.fixtureTypes[spec.id] = spec
        current.typeId = spec.id
        current.mode = mode.name
      }
      validateDraft(state.project, draft)
      state.commit((p) => { p.objects = draft.objects; p.fixtureTypes = draft.fixtureTypes })
      state.setStatus('Replaced ' + ready.length + ' fixtures with GDTF. Skipped ' + skipped + ' incompatible modes.')
    } catch (error) { state.setStatus((error as Error).message) }
  }
  const importFixtureModel = async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'Fixture geometry', extensions: MODEL_EXTENSIONS }])
      if (!file) return
      const asset = await importModel(file, uid())
      const name = asset.name
      const state = useStore.getState()
      const matches = Object.values(state.project.fixtureTypes).filter((type) =>
        sameFixtureModel(type, { ...type, name, shortName: undefined }))
      if (!matches.length) throw new Error('No matching fixture types. Use the fixture model name as the geometry filename.')
      const ids = new Set(matches.map((type) => type.id))
      const count = state.project.objects.filter((o) => o.kind === 'fixture' && ids.has(o.typeId)).length
      if (count && window.confirm('Use this geometry for ' + count + ' fixtures? DMX modes and addresses are preserved.')) {
        state.commit((p) => { for (const id of ids) p.fixtureTypes[id].renderModel = asset })
        state.setStatus('Updated geometry for ' + count + ' fixtures.')
      }
    } catch (error) { set({ status: (error as Error).message }) }
  }
  useEffect(() => {
    void loadLocal()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="btns" style={{ marginTop: 6 }}>
        <button className="btn primary" onClick={importFiles}>Import .gdtf…</button>
        <button className="btn" disabled={busy} onClick={() => void loadLocal()}>{busy ? 'Scanning…' : 'Refresh files'}</button>
      </div>
      <label className="chk"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace matching fixtures on GDTF import</label>
      <button className="btn" onClick={() => void importFixtureModel()}>Import geometry for matching fixtures…</button>
      <p className="hint">{types.length} local fixture types · Downloads and OpenRig’s GDTF cache</p>
      <FixtureList types={types} query={query} />
    </>
  )
}

// ---------------- 5 audio ----------------
function AudioStep() {
  const set = useStore((s) => s.set)
  const user = useStore((s) => s.library.userSpeakers)
  const placing = useStore((s) => s.placing)
  const [q, setQ] = useState('')
  const [fill, setFill] = useState<'' | 'front-fill' | 'side-fill'>('')
  const all = [...user, ...SPEAKER_TYPES].filter((s) => s.kind !== 'bumper' && (!fill || s.kind !== 'sub')).filter((s) => `${s.maker} ${s.model}`.toLowerCase().includes(q.toLowerCase()))
  const makers = [...new Set(all.map((s) => s.maker))]
  const importSpeakers = async () => {
    const files = await window.api.openFiles([{ name: 'Speaker data', extensions: ['json', 'csv'] }])
    if (!files.length) return
    const txt = new TextDecoder().decode(files[0].data)
    let list: SpeakerType[] = []
    if (files[0].name.endsWith('.json')) list = JSON.parse(txt)
    else {
      const [head, ...rows] = txt.split(/\r?\n/).filter(Boolean).map((r) => r.split(','))
      const h = head.map((x) => x.trim().toLowerCase())
      const col = (r: string[], k: string) => r[h.indexOf(k)]?.trim()
      list = rows.map((r, i) => ({
        id: `user-${Date.now()}-${i}`, maker: col(r, 'maker') ?? 'User', model: col(r, 'model') ?? `Speaker ${i + 1}`,
        kind: (col(r, 'kind') as SpeakerType['kind']) ?? 'line-array', weightKg: Number(col(r, 'weight_kg')) || 0,
        dims: { w: Number(col(r, 'width_mm')) / 1000 || 0.5, h: Number(col(r, 'height_mm')) / 1000 || 0.3, d: Number(col(r, 'depth_mm')) / 1000 || 0.4 },
        maxSplay: Number(col(r, 'max_splay')) || 10,
        maxSpl: Number(col(r, 'max_spl')) || undefined,
        hCov: Number(col(r, 'h_cov')) || undefined,
        vCov: Number(col(r, 'v_cov')) || undefined
      }))
    }
    const next = [...user, ...list]
    await window.api.libSave('speakers', next)
    set({ library: { ...useStore.getState().library, userSpeakers: next }, status: `Imported ${list.length} speakers` })
  }
  return (
    <>
      <Field label="Place as">
        <select value={fill} onChange={(e) => {
          const next = e.target.value as typeof fill
          setFill(next)
          if (placing?.kind === 'speaker') set({ placing: undefined, status: 'Select a speaker to place.' })
        }}>
          <option value="">Main / sub</option>
          <option value="front-fill">Front fill</option>
          <option value="side-fill">Side fill</option>
        </select>
      </Field>
      <input type="search" placeholder="Search speakers…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list" style={{ marginTop: 6, maxHeight: 'calc(100vh - 380px)' }}>
        {makers.map((m) => (
          <div key={m}>
            <div className="group-h">{m}</div>
            {all.filter((s) => s.maker === m).map((s) => (
              <div key={s.id} {...placementDrag({ kind: 'speaker', typeId: s.id, speakerRole: fill || undefined })} className={`li${placing?.typeId === s.id ? ' on' : ''}`} onClick={() => set({ placing: { kind: 'speaker', typeId: s.id, speakerRole: fill || undefined }, status: `Click in the view to place ${s.model}` })}>
                <Tile cat="audio">{s.kind === 'line-array' ? <Glyph.array /> : s.kind === 'sub' ? <Glyph.sub /> : <Glyph.speaker />}</Tile>
                <div className="t"><div className="a">{s.model}</div><div className="b">{s.weightKg} kg · {Math.round(s.dims.w * 1000)}×{Math.round(s.dims.h * 1000)}×{Math.round(s.dims.d * 1000)} mm</div></div>
                <span className="tag">{s.kind === 'line-array' ? 'line array' : s.kind}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="btns" style={{ marginTop: 8 }}>
        <button className="btn" onClick={importSpeakers}>Import speakers (CSV / JSON)…</button>
      </div>
      <p className="hint">CSV columns: maker, model, kind, weight_kg, width_mm, height_mm, depth_mm, max_splay, max_spl, h_cov, v_cov. Built-in data is approximate. Check the manufacturer's rigging software.</p>
      <div className="section"><h4>Audio I/O</h4><button className="btn" onClick={() => set({ showTools: 'audio-patch' })}>Stageboxes and amp patch…</button></div>
      <PowerEquipment audioOnly />
      <AudioTools />
    </>
  )
}

// ---------------- 6 structural ----------------
function StructuralStep({ analysis }: { analysis: Analysis }) {
  const objects = useStore((s) => s.project.objects)
  const settings = useStore((s) => s.project.settings)
  const commit = useStore((s) => s.commit)
  const select = useStore((s) => s.select)
  const heatmap = useStore((s) => s.heatmap)
  const set = useStore((s) => s.set)
  return (
    <>
      <label className="chk"><input type="checkbox" checked={heatmap} onChange={(e) => set({ heatmap: e.target.checked })} /> Show utilisation heat map in 3D</label>
      <HangChecker analysis={analysis} />
      <FrameCheck analysis={analysis} />
      <div className="section" style={{ marginTop: 8 }}>
        <h4>Design settings</h4>
        <Field label="Dynamic factor"><Num value={settings.defaultDynamicFactor} step={0.05} onChange={(v) => commit((p) => { p.settings.defaultDynamicFactor = v })} /></Field>
        <Field label="Deflection limit"><Num value={settings.deflectionLimit} unit="L/" onChange={(v) => commit((p) => { p.settings.deflectionLimit = v })} /></Field>
        <Field label="Extra safety ×"><Num value={settings.safetyFactorTruss} step={0.1} min={1} onChange={(v) => commit((p) => { p.settings.safetyFactorTruss = v })} /></Field>
        <Field label="Cable / fixture"><Num value={settings.cableKgPerFixture} unit="kg" step={0.5} onChange={(v) => commit((p) => { p.settings.cableKgPerFixture = v })} /></Field>
      </div>
      <div className="section">
        <h4>Trusses</h4>
        {objects.filter((o) => o.kind === 'truss' && analysis.trusses[o.id]).map((t) => {
          const r = analysis.trusses[t.id]
          return (
            <div key={t.id} className="li" onClick={() => select([t.id])}>
              <div className="t"><div className="a">{t.name}</div>{r?.beam.ok ? <>{r.basis !== 'none' && <UtilBar u={r.util} />}<div className="b">{BASIS_LABEL[r.basis]}</div></> : <div className="b bad">{r?.beam.error}</div>}</div>
              {r?.beam.ok && <Util u={r.basis === 'none' ? NaN : r.util} />}
            </div>
          )
        })}
      </div>
      <div className="section">
        <h4>Hoists</h4>
        {objects.filter((o) => o.kind === 'hoist').map((h) => {
          const r = analysis.hoists[h.id]
          return (
            <div key={h.id} className="li" onClick={() => select([h.id])}>
              {r && <Ring u={r.util} size={30} />}
              <div className="t"><div className="a">{h.name}</div><div className="b">{r?.loadKg.toFixed(0)} kg on hook · {r?.capacityKg} kg WLL</div></div>
            </div>
          )
        })}
      </div>
    </>
  )
}

// ---------------- 7 patch ----------------
function PatchPowerSide() {
  const view = useStore((s) => s.patchView)
  const set = useStore((s) => s.set)
  return (
    <>
      <div className="tabs">
        <button className={view === 'dmx' ? 'on' : ''} onClick={() => set({ patchView: 'dmx' })}>DMX patch</button>
        <button className={view === 'power' ? 'on' : ''} onClick={() => set({ patchView: 'power' })}>Power plan</button>
      </div>
      {view === 'dmx' ? <PatchStepSide /> : <PowerSide />}
    </>
  )
}

function LedSide() {
  const objects = useStore((s) => s.project.objects)
  const power = useStore((s) => s.project.power)
  const set = useStore((s) => s.set)
  const update = useStore((s) => s.updateObj)
  const walls = useMemo(() => objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'screen' && !o.projection), [objects])
  const addWall = (mount: 'flown' | 'ground') => {
    const stage = objects.find((o): o is BoxObj => o.kind === 'box' && o.role === 'deck')
    const wall = makeBox(`LED wall ${walls.length + 1}`, {
      x: stage?.pos.x ?? 0,
      y: stage ? stage.pos.y + stage.size.y / 2 - 0.3 : 3,
      z: mount === 'flown' ? 4 : 1.5
    }, { x: 6, y: 0.15, z: 3 }, 'screen', '#0b0c0e')
    wall.led = { panelId: 'generic-500', mount }
    wall.media = { kind: 'none', brightness: 1 }
    useStore.getState().addObjects([wall])
    if (mount === 'flown') offerLedSupport(wall)
  }
  return (
    <>
    <div className="btns"><button className="btn primary" onClick={() => set({showSmartLed:true})}>Smart LED Creation</button></div>
    <p className="hint">Automatically design conventional or creative wall layouts from your cabinet inventory.</p>
    <div className="btns"><button className="btn primary" onClick={() => addWall('flown')}>Add flown wall</button>
      <button className="btn" onClick={() => addWall('ground')}>Add ground wall</button></div>
    <div className="list" style={{ padding: 6 }}>
      {walls.map((w) => {
        const b = w.led ? ledBuild(w, elecOf(power)) : null
        return (
          <div key={w.id} className="section">
            <h4>{w.name}</h4>
            {b ? (
              <>
                <div className="kv">
                  <span>Panels</span><span>{b.cols} × {b.rows} {b.panel.name}</span>
                  <span>Resolution</span><span>{b.resW} × {b.resH}</span>
                  <span>Data</span><span>{b.dataRuns.length} runs, max {b.dataLimit}/run ({b.bitDepth}-bit {b.fps} Hz)</span>
                  <span>Power</span><span>{b.powerRuns.length} runs, {(b.maxW / 1000).toFixed(1)} kW, {b.ampsPerPhase.toFixed(1)} A/φ</span>
                  <span>Weight</span><span>{b.totalKg.toFixed(0)} kg</span>
                </div>
                {b.warnings.length > 0 && <p className="hint" style={{ color: 'var(--warn)' }}>{b.warnings.length} check{b.warnings.length > 1 ? 's' : ''} to look at</p>}
                <div className="btns"><button className="btn small primary" onClick={() => set({ ledSetup: w.id })}>Open LED setup</button>
                  {b.mount === 'flown' && !objects.some((o) => o.kind === 'truss' && o.ledWallId === w.id) && <button className="btn small" onClick={() => offerLedSupport(w)}>Plan dedicated truss</button>}
                </div>
              </>
            ) : (
              <div className="btns"><button className="btn small" onClick={() => { const led = { panelId: 'generic-500' }; update(w.id, { led }); set({ ledSetup: w.id }); offerLedSupport({ ...w, led }) }}>Build as LED wall</button></div>
            )}
          </div>
        )
      })}
    </div>
    </>
  )
}

function PatchStepSide() {
  const p = useStore((s) => s.project)
  const sel = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const [o, setO] = useState({ universe: 1, address: 1, order: 'fid' as PatchOrder, newUniversePerType: false, gap: 0, keepExisting: false, onlySel: false })
  const chk = useMemo(() => checkPatch(p), [p])
  const fx = p.objects.filter((x): x is FixtureObj => x.kind === 'fixture')
  const selFx = fx.filter((f) => sel.includes(f.id))
  const run = () => commit((pp) => autoPopulate(pp, o.onlySel && selFx.length ? selFx.map((f) => f.id) : null, o))
  return (
    <>
      <div className="section">
        <h4>Auto-populate</h4>
        <Field label="Start at"><div className="row"><Num value={o.universe} min={1} onChange={(universe) => setO({ ...o, universe })} /><Num value={o.address} min={1} max={512} onChange={(address) => setO({ ...o, address })} /></div></Field>
        <Field label="Order">
          <select value={o.order} onChange={(e) => setO({ ...o, order: e.target.value as PatchOrder })}>
            <option value="fid">Fixture ID</option>
            <option value="position">Position, unit</option>
            <option value="type">Fixture type</option>
          </select>
        </Field>
        <Field label="Gap"><Num value={o.gap} min={0} unit="ch" onChange={(gap) => setO({ ...o, gap })} /></Field>
        <label className="chk"><input type="checkbox" checked={o.newUniversePerType} onChange={(e) => setO({ ...o, newUniversePerType: e.target.checked })} /> New universe for each fixture type</label>
        <label className="chk"><input type="checkbox" checked={o.keepExisting} onChange={(e) => setO({ ...o, keepExisting: e.target.checked })} /> Work around fixtures already patched</label>
        <label className="chk"><input type="checkbox" checked={o.onlySel} onChange={(e) => setO({ ...o, onlySel: e.target.checked })} /> Only selected fixtures ({selFx.length})</label>
        <div className="btns">
          <button className="btn primary" onClick={run}>Auto-populate</button>
          <button className="btn" onClick={() => commit((pp) => { let id = 101; pp.objects.filter((x): x is FixtureObj => x.kind === 'fixture').sort((a, b) => (a.position ?? '').localeCompare(b.position ?? '') || a.pos.x - b.pos.x).forEach((f) => (f.fid = id++)) })}>Renumber IDs</button>
          <button className="btn danger" onClick={() => commit((pp) => pp.objects.forEach((x) => x.kind === 'fixture' && (x.address = 0)))}>Unpatch all</button>
        </div>
      </div>
      <div className="section">
        <h4>Universes</h4>
        {chk.universes.length === 0 && <p className="hint">Nothing patched yet.</p>}
        {chk.universes.map((u) => (
          <div key={u.universe} style={{ marginBottom: 6 }}>
            <div className="row" style={{ fontSize: 11.5 }}><span>Universe {u.universe}</span><span style={{ textAlign: 'right', color: 'var(--text-dim)' }}>{u.used}/512 · {u.fixtures} fx</span></div>
            <UtilBar u={u.used / 512 > 0.9 ? 1.01 : (u.used / 512) * 0.8} />
          </div>
        ))}
      </div>
      <div className="section warnlist">
        <h4>DMX checker</h4>
        {chk.issues.length === 0 ? <p className="ok">Patch is clean.</p> : chk.issues.map((i, k) => <div key={k} className={`w ${i.level}`} onClick={() => i.id && useStore.getState().select([i.id])}>{i.text}</div>)}
      </div>
      {selFx.length === 1 && <AddressPreview f={selFx[0]} />}
    </>
  )
}

function AddressPreview({ f }: { f: FixtureObj }) {
  const p = useStore((s) => s.project)
  const [u, setU] = useState(f.universe)
  const [a, setA] = useState(f.address || 1)
  const msg = previewAddress(p, f, u, a)
  return (
    <div className="section">
      <h4>Patch {f.name}</h4>
      <Field label="Universe.addr"><div className="row"><Num value={u} min={1} onChange={setU} /><Num value={a} min={1} max={512} onChange={setA} /></div></Field>
      <p className={msg ? 'warn' : 'ok'} style={{ fontSize: 11.5 }}>{msg ?? `OK – uses ${a}–${a + footprintOf(p, f) - 1}`}</p>
      <div className="btns"><button className="btn" onClick={() => useStore.getState().updateObj(f.id, { universe: u, address: a })}>Apply</button></div>
    </div>
  )
}

export function PatchTable() {
  const p = useStore((s) => s.project)
  const sel = useStore((s) => s.selection)
  const select = useStore((s) => s.select)
  const update = useStore((s) => s.updateObj)
  const chk = useMemo(() => checkPatch(p), [p])
  const bad = new Set(chk.issues.filter((i) => i.level === 'error').map((i) => i.id))
  const fx = p.objects.filter((x): x is FixtureObj => x.kind === 'fixture').sort((a, b) => a.fid - b.fid)
  return (
    <div className="doc-view" style={{ background: 'var(--bg)', padding: 0 }}>
      <table className="grid-table">
        <thead><tr><th>ID</th><th>Name</th><th>Type</th><th>Mode</th><th className="num">Ch</th><th>Univ</th><th>Addr</th><th>Range</th><th>Position</th><th>Unit</th><th>Purpose</th><th>Colour</th></tr></thead>
        <tbody>
          {fx.map((f) => {
            const ft = p.fixtureTypes[f.typeId]
            const fp = footprintOf(p, f)
            return (
              <tr key={f.id} className={sel.includes(f.id) ? 'on' : ''} onClick={(e) => select([f.id], e.shiftKey || e.metaKey)}>
                <td style={{ minWidth: 60 }}><Num value={f.fid} onChange={(fid) => update(f.id, { fid })} /></td>
                <td>{f.name}</td>
                <td>{ft?.manufacturer} {ft?.shortName || ft?.name}</td>
                <td style={{ minWidth: 120 }}><select value={f.mode} onChange={(e) => update(f.id, { mode: e.target.value })}>{ft?.modes.map((m) => <option key={m.name}>{m.name}</option>)}</select></td>
                <td className="num">{fp}</td>
                <td style={{ minWidth: 54 }}><Num value={f.universe} min={1} onChange={(universe) => update(f.id, { universe })} /></td>
                <td style={{ minWidth: 60 }}><Num value={f.address} min={0} max={512} onChange={(address) => update(f.id, { address })} /></td>
                <td className={bad.has(f.id) ? 'bad' : ''}>{f.address ? `${f.address}–${f.address + fp - 1}` : '—'}</td>
                <td style={{ minWidth: 110 }}><Txt value={f.position ?? ''} onChange={(position) => update(f.id, { position })} /></td>
                <td style={{ minWidth: 50 }}><Num value={f.unit} onChange={(unit) => update(f.id, { unit })} /></td>
                <td><Txt value={f.purpose ?? ''} onChange={(purpose) => update(f.id, { purpose })} /></td>
                <td style={{ minWidth: 80 }}><Txt value={f.color ?? ''} onChange={(color) => update(f.id, { color })} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!fx.length && <p className="hint" style={{ padding: 16 }}>No fixtures yet. Add some in step 4, Lighting.</p>}
    </div>
  )
}

export { autoPatch }

// placeholders filled in by separate modules
import { VisualiseSide } from './Visualise'
import { AudioTools } from './AudioTools'
import { PlotSide } from './PlotPanel'
import { ExportSide } from './ExportPanel'
import { PowerEquipment, PowerSide } from './PowerPanel'

export function HangChecker({ analysis }: { analysis: Analysis }) {
  const p = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const select = useStore((s) => s.select)
  const autoHang = useStore((s) => s.autoHang)
  const set = useStore((s) => s.set)
  const list = useMemo(() => unhungObjects(p, analysis), [p, analysis])
  const fixable = list.filter((x) => x.pos)
  const hook = (ids: string[]) =>
    commit((pp) => {
      for (const s of list) if (ids.includes(s.id) && s.pos) { const o = pp.objects.find((x) => x.id === s.id); if (o) { o.pos = s.pos; if (o.kind === 'fixture' && s.trussName) o.position = o.position || s.trussName } }
    })
  return (
    <div className="section warnlist" style={{ marginTop: 8 }}>
      <h4>Connection check</h4>
      <label className="chk"><input type="checkbox" checked={autoHang} onChange={(e) => set({ autoHang: e.target.checked })} /> Auto-hang when dropped near a truss</label>
      {list.length === 0 ? <p className="ok">Everything in the air is connected.</p> : (
        <>
          {list.map((x) => (
            <div key={x.id} className={`w ${x.pos ? 'warn' : 'error'}`} style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={() => select([x.id])}>
              <span style={{ flex: 1 }}>{x.name} – {x.pos ? `${Math.round(x.distance * 1000)} mm from ${x.trussName}` : x.kind === 'speaker' ? 'no hoist or truss above its picks' : 'no truss nearby'}</span>
              {x.pos && <button className="btn small" onClick={(e) => { e.stopPropagation(); hook([x.id]) }}>Hook on</button>}
            </div>
          ))}
          {fixable.length > 1 && <div className="btns"><button className="btn primary" onClick={() => hook(fixable.map((f) => f.id))}>Hang all {fixable.length}</button></div>}
        </>
      )}
    </div>
  )
}

function LightingHang() {
  const p = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const analysis = useMemo(() => analyse(p, user), [p, user])
  return <HangChecker analysis={analysis} />
}
