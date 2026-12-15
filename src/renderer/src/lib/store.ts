import { syncEffectFixtures } from '../engine/effectPatch'
import { stopAutoViz } from './autoViz'
import { resetRoomHaze } from './roomHaze'
import { stageAirEffect, SFX_DEFAULTS, sfxKindOf } from '../engine/sfx'
import { SPECIAL_EFFECTS } from '../library/db/specialFx'
import { validateDraft } from '../engine/drafting'
import { pinEquipment } from '../engine/specReview'
import { fixtureForProject } from '../library/specRegistry'
import { syncChordMounts } from '../engine/trussChords'
import { blockedFixture } from '../engine/fixtureClearance'
import { resolveHandoverPaths } from '../engine/handoverPaths'
import { create } from 'zustand'
import type { TitleBlock, FixtureObj, FixtureType, HoistObj, Project, SceneObj, SpeakerArrayObj, SpeakerType, TrussObj, Vec3, BoxObj, FocusObj } from './types'
import { GENERIC_FIXTURES, findSpeaker } from '../library/builtin'
import type { ShareEntry } from '../library/gdtf'
import { cornerKey, applyJoint, findJoints, type JointCandidate } from '../engine/joints'
import { analyse } from '../engine/analysis'
import { isLocked } from '../engine/classes'
import { followTable } from '../engine/tableSeating'
import { reflowSeating } from '../engine/seatingSections'
import { applyResizes, followResizes, gapResizes, type TrussResize } from '../engine/trussResize'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const WORKFLOW = [
  { id: 'venue', label: 'Venue & Stage' },
  { id: 'rigging', label: 'Rig Points & Hoists' },
  { id: 'truss', label: 'Truss' },
  { id: 'lighting', label: 'Lighting' },
  { id: 'audio', label: 'Audio / PA' },
  { id: 'led', label: 'LED Walls' },
  { id: 'projection', label: 'Projection' },
  { id: 'structural', label: 'Structural Check' },
  { id: 'patch', label: 'Patch & Power' },
  { id: 'visualise', label: 'Visualise & DMX' },
  { id: 'plot', label: 'Plot & Paperwork' },
  { id: 'export', label: 'Console Export' }
] as const
export type StepId = (typeof WORKFLOW)[number]['id']

export type Tier = 'low' | 'medium' | 'high' | 'ultra'
export type RenderMode = 'wire' | 'white-wireframe' | 'shaded' | 'render' | 'real'

export type CamView = 'persp' | 'top' | 'front' | 'side' | 'iso'
export type ViewLayout = 'single' | 'h2' | 'v2' | 'quad'
export interface SnapSettings { grid: boolean; end: boolean; centre: boolean; chord: boolean; mount: boolean }
export interface UiPrefs {
  showFocusPoints: boolean
  trussAngleStep: number
  trussResize: 'ask' | 'auto' | 'off'
  askJoins: boolean
  hoverInfo: boolean
  symbols2D: boolean
  snaps: SnapSettings
  swapPanels: boolean
  leftCollapsed: boolean
  rightCollapsed: boolean
  viewbarHidden: string[]
  keymap: Record<string, string>
  /** look up missing fixture specs on manufacturer websites (identifiers only) */
  onlineSpecLookup: boolean
}
const UI_KEY = 'openrig-ui'
const DEFAULT_UI: UiPrefs = {
  showFocusPoints: true,
  trussAngleStep: 0,
  trussResize: 'ask', askJoins: true, hoverInfo: true, symbols2D: true,
  snaps: { grid: true, end: true, centre: true, chord: true, mount: true },
  swapPanels: false, leftCollapsed: false, rightCollapsed: false, viewbarHidden: ['previews', 'walk', 'drafting', 'find', 'drag', 'cables', 'symbols'], keymap: {},
  onlineSpecLookup: true
}
function loadUi(): UiPrefs {
  if (typeof window === 'undefined') return DEFAULT_UI
  try {
    const raw = JSON.parse(localStorage.getItem(UI_KEY) ?? 'null')
    return raw ? { ...DEFAULT_UI, ...raw, snaps: { ...DEFAULT_UI.snaps, ...raw.snaps } } : DEFAULT_UI
  } catch { return DEFAULT_UI }
}
function saveUi(u: UiPrefs) { if (typeof window === 'undefined') return; try { localStorage.setItem(UI_KEY, JSON.stringify(u)) } catch { /* optional */ } }

/** Live camera of the main viewport, read when saving a view. */
export const liveCamera: { pos: [number, number, number]; target: [number, number, number]; fov?: number; zoom?: number } = { pos: [14, 10, 16], target: [0, 2, 0] }

export function newProject(): Project {
  return {
    format: 'openrig-project',
    version: 1,
    name: 'Untitled Show',
    units: 'metric',
    objects: [],
    fixtureTypes: Object.fromEntries(GENERIC_FIXTURES.map((f) => [f.id, f])),
    layers: [
      { name: 'Stage', visible: true, color: '#8a8f98' },
      { name: 'Rigging', visible: true, color: '#d9a441' },
      { name: 'Truss', visible: true, color: '#c8ccd2' },
      { name: 'Lighting', visible: true, color: '#5aa0e6' },
      { name: 'Audio', visible: true, color: '#7bbf6a' },
      { name: 'Video', visible: true, color: '#c77de0' },
      { name: 'Venue', visible: true, color: '#a3876a' }
    ],
    titleBlock: defaultTitleBlock(),
    underlays: [],
    settings: { safetyFactorTruss: 1, deflectionLimit: 200, defaultDynamicFactor: 1.2, cableKgPerFixture: 1.5 }
  }
}

interface State {
  project: Project
  filePath?: string
  dirty: boolean
  selection: string[]
  isolatedIds?: string[]
  step: StepId
  view: '3d' | 'plot' | 'paperwork' | 'split'
  renderMode: RenderMode
  pauseImportedModels: boolean
  tier: Tier
  tierAuto: boolean
  showAssistant: boolean
  showRigCalc: boolean
  showSettings: boolean
  past: Project[]
  future: Project[]
  library: {
    gdtfFiles: FixtureType[]
    share: ShareEntry[]
    shareLoggedIn: boolean
    userSpeakers: SpeakerType[]
  }
  placing?: { kind: SceneObj['kind']; typeId: string; vertical?: boolean; speakerRole?: SpeakerArrayObj['role'] }
  joinPrompt?: JointCandidate | null
  dismissedCorner?: string
  dismissCorner: () => void
  askJoins: boolean
  resizePrompt: TrussResize[] | null
  ui: UiPrefs
  setUi: (patch: Partial<UiPrefs>) => void
  checkResize: (trussId: string) => void
  applyTrussResize: (rs: TrussResize[]) => void
  viewLayout: ViewLayout
  paneViews: CamView[]
  activePane: number
  camReq?: { camera: NonNullable<import('./types').SavedView['camera']>; t: number }
  showTransform: boolean
  showLibrary: boolean
  hoverId?: string
  snapHint?: { pos: Vec3; label: string } | null
  measure: boolean
  /** a saved script to run when the Scripts panel opens */
  runScriptId?: string
  /** drawing a seating section boundary or an aisle on the plan */
  runTool?: import('../panels/DrawRun').RunTool
  drawnRun?: import('../panels/DrawRun').DrawnRun
  drawPoly?: { mode: 'section' | 'aisle'; sectionId?: string; pts: { x: number; y: number }[] }
  showPalette: boolean
  showShortcuts: boolean
  frameReq: number
  patchView: 'dmx' | 'power'
  status: string
  snap: number
  camView: CamView
  showLoadPathFor?: string
  transformConnected: boolean
  couplerPick?: { first: string; second: string; revision: string }
  openCouplerFit: (first: string, second: string) => void
  autoFixtureLayout?: import('../engine/rigLayout').FixtureLayout & { trussId: string }
  gizmo: 'translate' | 'rotate'
  rotationSnapDeg: number
  setGizmo: (mode: 'translate' | 'rotate') => void
  showLabels: boolean
  paperworkCaptureIds?: Set<string>
  showBeams: boolean
  heatmap: boolean
  /** draw the 3D frame solver's deflected shape, exaggerated */
  showDeflected: boolean
  showFrameLinks: boolean
  showExport: boolean
  alignUnderlayId?: string
  crewTab?: import('../panels/CrewPlanning').CrewTab
  showDayTab?: import('../panels/ShowDayDesk').ShowDayTab
  venueDrawingId?: string
  /** seat id → sightline state, drawn on the seats in 3D */
  sightShade?: Record<string, import('../engine/sightlines').SightState>
  /** seats coloured by box-office status (seat kills) */
  killShade?: Record<string, import('../engine/seatKills').SeatStatus>
  /** load-in step-through in 3D: the minute of the build being shown */
  buildMinute?: number
  showTools: 'preflight' | 'revisions' | 'handover' | 'cables' | 'pick' | 'variants' | 'crew' | 'loadin' | 'field' | 'preview' | 'signals' | 'readings' | 'impact' | 'failure' | 'assemblies' | 'merge' | 'drafting' | 'drawings' | 'worksheets' | 'resources' | 'references' | 'finder' | 'survey' | 'restore' | 'issue' | 'substitute' | 'align' | 'scale' | 'crew-planning' | 'spec-review' | 'structural-data' | 'linked-layout' | 'roof-options' | 'problem-snapshots' | 'show-day' | 'audio-patch' | 'venue-drawing' | 'sightlines' | 'timeline' | 'focus' | 'console-link' | 'generator' | 'tracking' | 'cameras' | 'forecast' | 'tech-spec' | 'sfx-safety' | 'egress' | 'field-viewer' | 'walkthrough' | 'load-cells' | 'motor-cues' | 'kinetics' | 'seat-kills' | 'noise' | 'seating-sections' | 'carbon' | 'pixel-map' | 'scripts' | 'engineer' | 'rig-changes' | null
  showVenueTemplates: boolean
  showConsoleCompare: boolean
  cableRoute: string | null
  drawingCable: boolean
  directDrag: boolean
  showCables: boolean
  autoHang: boolean
  showUnderlay: boolean
  importVivien?: boolean
  ledSupportWall: string | null
  showHousePoints: boolean
  ledSetup: string | null // LED wall id open in the LED setup window
  haze: number // 0..1 atmosphere in Render / Realistic
  houseLights: number // 0..1 work/house light level in Realistic
  autosave: { enabled: boolean; minutes: number; toFile: boolean; last?: number }
  machine?: import('../engine/perf').MachineProfile

  set: (p: Partial<State>) => void
  showWhiteWireframe: () => void
  setStatus: (s: string) => void
  commit: (fn: (p: Project) => void, label?: string) => void
  updateObj: (id: string, patch: Partial<SceneObj>) => void
  updateMany: (ids: string[], fn: (o: SceneObj) => void) => void
  addObjects: (objs: SceneObj[]) => void
  removeSelected: () => void
  duplicateSelected: () => void
  undo: () => void
  redo: () => void
  select: (ids: string[], additive?: boolean) => void
  loadProject: (p: Project, path?: string) => void
  addFixtureType: (t: FixtureType) => string
  /** After a truss is placed or moved: ask whether to add a corner cube where it meets another truss. */
  checkJoins: (trussId: string) => void
  joinTrusses: (j: JointCandidate, triangular?: boolean, fitLength?: boolean) => void
  nudge: (dx: number, dy: number, dz: number) => void
  frameSelection: () => void
}


/** Copy of an object with a fresh id and no links to other objects. */
export function cloneObject(o: SceneObj, fid?: number, offset: Vec3 = { x: 0, y: 0, z: 0 }, name = o.name + ' copy'): SceneObj {
  const c = JSON.parse(JSON.stringify(o)) as SceneObj
  c.id = uid()
  c.name = name
  c.pos = { x: c.pos.x + offset.x, y: c.pos.y + offset.y, z: c.pos.z + offset.z }
  delete c.trussMount
  if (c.kind === 'fixture') { if (fid !== undefined) c.fid = fid; delete c.consoleUuid }
  if (c.kind === 'focus') delete c.consoleUuid
  if (c.kind === 'truss') delete c.ledWallId
  if (c.kind === 'hoist') { delete c.housePointId; delete c.supportTrussId; delete c.directLoadId }
  return c
}

export const useStore = create<State>((set, get) => ({
  project: newProject(),
  dirty: false,
  selection: [],
  step: 'venue',
  view: '3d',
  renderMode: 'shaded',
  pauseImportedModels: false,
  tier: 'medium',
  tierAuto: true,
  showAssistant: false,
  showRigCalc: false,
  showSettings: false,
  past: [],
  future: [],
  library: { gdtfFiles: [], share: [], shareLoggedIn: false, userSpeakers: [] },
  status: 'Ready',
  snap: 0.05,
  camView: 'persp',
  transformConnected: false,
  openCouplerFit: (first, second) => set({
    selection: [first, second], couplerPick: { first, second, revision: uid() }, joinPrompt: null, resizePrompt: null,
    status: 'Review the suggested chord stations and hardware in the Inspector.',
  }),
  gizmo: 'translate',
  rotationSnapDeg: 0,
  setGizmo: (gizmo) => set({ gizmo, directDrag: false }),
  showLabels: true,
  showBeams: true,
  heatmap: false,
  showDeflected: false,
  showFrameLinks: false,
  showExport: false,
  showTools: null,
  showVenueTemplates: false,
  showConsoleCompare: false,
  cableRoute: null,
  drawingCable: false,
  directDrag: false,
  showCables: false,
  autoHang: true,
  showUnderlay: false,
  ledSupportWall: null,
  showHousePoints: false,
  ledSetup: null,
  haze: 0.35,
  houseLights: 0.55,
  autosave: { enabled: true, minutes: 2, toFile: false },
  joinPrompt: null,
  askJoins: loadUi().askJoins,
  resizePrompt: null,
  ui: loadUi(),
  setUi: (patch) => {
    const ui = { ...get().ui, ...patch }
    saveUi(ui)
    set({ ui, ...(patch.askJoins !== undefined ? { askJoins: patch.askJoins } : {}) })
  },
  checkResize: (trussId) => {
    const st = get()
    const mode = st.ui.trussResize
    if (mode === 'off') return
    const prev = st.past[st.past.length - 1]
    const follow = prev ? followResizes(prev, st.project, trussId) : []
    const rs = (follow.length ? follow : gapResizes(st.project, trussId)).filter((resize) => {
      const span = st.project.objects.find((object) => object.id === resize.id)
      return span?.kind === 'truss' && !isLocked(st.project, span) && !span.guys?.length &&
        !st.project.trussCouplers?.some((joint) => joint.a.trussId === span.id || joint.b?.trussId === span.id)
    })
    const seen = new Set<string>()
    const uniq = rs.filter((r) => { const k = r.id + (Math.abs(r.shift.x) + Math.abs(r.shift.y) + Math.abs(r.shift.z) > 0 ? 0 : 1); if (seen.has(k)) return false; seen.add(k); return true })
    if (!uniq.length) { if (st.resizePrompt) set({ resizePrompt: null }); return }
    if (mode === 'auto') get().applyTrussResize(uniq)
    else set({ resizePrompt: uniq })
  },
  applyTrussResize: (rs) => {
    const st = get()
    try {
      const draft = structuredClone(st.project)
      applyResizes(draft, rs)
      validateDraft(st.project, draft)
      st.commit((p) => { p.objects = draft.objects })
      set({ resizePrompt: null, status: rs.map((r) => `${r.name} ${r.from.toFixed(2)} → ${r.to.toFixed(2)} m`).join(', ') })
    } catch (error) { set({ resizePrompt: null, status: (error as Error).message }) }
  },
  viewLayout: 'single',
  paneViews: ['persp', 'top', 'front', 'iso'],
  activePane: 0,
  showTransform: false,
  showLibrary: false,
  snapHint: null,
  measure: false,
  showPalette: false,
  showShortcuts: false,
  frameReq: 0,
  patchView: 'dmx',

  set: (p) => {
    const st = get()
    if (p.camView && p.activePane === undefined && st.viewLayout !== 'single') {
      const paneViews = [...st.paneViews]; paneViews[st.activePane] = p.camView
      set({ ...p, paneViews })
    } else set(p)
  },
  showWhiteWireframe: () => set(({ step }) => ({
    renderMode: 'white-wireframe', camView: 'persp', step: step === 'plot' || step === 'patch' ? 'venue' : step
  })),
  setStatus: (status) => set({ status }),
  commit: (fn) => {
    const { project, past } = get()
    const next = structuredClone(project)
    fn(next)
    pinEquipment(next, get().library.userSpeakers)
    syncChordMounts(next)
    reflowSeating(next)
    syncEffectFixtures(next)
    set({ project: next, past: [...past.slice(-199), project], future: [], dirty: true })
  },
  updateObj: (id, patch) => {
    const project = get().project
    const source = project.objects.find((o) => o.id === id)
    if (!source) return
    if (source.kind === 'fixture' && patch.pos) {
      const conflict = blockedFixture(project, { ...source, pos: patch.pos })
      if (conflict) {
        set({ status: 'Cannot move ' + source.name + ' here. Check pan/tilt clearance from ' + conflict.name + '.' })
        return
      }
    }
    get().commit((p) => {
      const o = p.objects.find((x) => x.id === id)
      if (o) {
        if (patch.pos && !('trussMount' in patch)) delete o.trussMount
        const before = { pos: { ...o.pos }, rot: { ...o.rot } }
        Object.assign(o, patch)
        if (o.kind === 'box' && o.seating?.grouped && (patch.pos || patch.rot)) followTable(p, o, before)
      }
    })
  },
  updateMany: (ids, fn) =>
    get().commit((p) => {
      p.objects.filter((o) => ids.includes(o.id)).forEach(fn)
    }),
  addObjects: (objs) => {
    get().commit((p) => {
      p.objects.push(...objs)
    })
    set({ selection: objs.map((o) => o.id) })
  },
  removeSelected: () => {
    const sel = get().selection
    if (!sel.length) return
    get().commit((p) => {
      const gone = new Set(p.objects.filter((o) => sel.includes(o.id) && !isLocked(p, o)).map((o) => o.id))
      if (p.trussCouplers) p.trussCouplers = p.trussCouplers.filter((c) => !gone.has(c.a.trussId) && (!c.b || !gone.has(c.b.trussId)))
      // a grouped table takes its chairs with it
      p.objects = p.objects.filter((o) => !gone.has(o.id) && !(o.kind === 'box' && o.seatsAt && gone.has(o.seatsAt) &&
        p.objects.some((t) => t.id === o.seatsAt && t.kind === 'box' && t.seating?.grouped)))
    })
    set({ selection: [] })
  },
  duplicateSelected: () => {
    const { selection, project } = get()
    const copies = project.objects
      .filter((o) => selection.includes(o.id) && !(o.kind === 'fixture' && o.effectFixtureFor))
      .map((o, i) => cloneObject(o, nextFid(project) + i, { x: 0.5, y: 0, z: 0 }))
    get().addObjects(copies)
    const flownWall = copies.find((o) => o.kind === 'box' && o.role === 'screen' && o.led?.mount === 'flown')
    if (flownWall) set({ ledSupportWall: flownWall.id })
  },
  undo: () => {
    const { past, project, future } = get()
    if (!past.length) return
    set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], dirty: true })
  },
  redo: () => {
    const { past, project, future } = get()
    if (!future.length) return
    set({ project: future[0], future: future.slice(1), past: [...past, project], dirty: true })
  },
  select: (ids, additive) => {
    const cur = get().selection
    set({ selection: additive ? [...new Set([...cur.filter((c) => !ids.includes(c)), ...ids.filter((i) => !cur.includes(i))])] : ids })
  },
  loadProject: (p, path) => {
    if (path) resolveHandoverPaths(p, path)
    pinEquipment(p, get().library.userSpeakers, true)
    syncChordMounts(p)
    const base = newProject()
    p.fixtureTypes = { ...base.fixtureTypes, ...p.fixtureTypes }
    p.settings = { ...base.settings, ...p.settings }
    stopAutoViz()
    resetRoomHaze()
    for (const object of p.objects) {
      if (object.kind !== 'box') continue
      if (object.sfx?.kind === 'fog' && object.sfx.output == null) object.sfx.kind = 'low-fog'
      if (object.sfx) continue
      const kind = object.effectId
        ? sfxKindOf(SPECIAL_EFFECTS.find((effect) => effect.id === object.effectId)?.kind ?? '')
        : object.furnitureParts && stageAirEffect(object.name)
      if (kind) object.sfx = { ...SFX_DEFAULTS[kind] }
    }
    p.underlays = p.underlays ?? []
    p.titleBlock = { ...base.titleBlock, ...p.titleBlock, values: { ...base.titleBlock.values, ...p.titleBlock?.values } }
    syncEffectFixtures(p)
    set({ project: p, filePath: path, past: [], future: [], selection: [], isolatedIds: undefined, showLoadPathFor: undefined, cableRoute: null, drawingCable: false, ledSupportWall: null, showHousePoints: false, joinPrompt: null, resizePrompt: null, dismissedCorner: undefined, runTool: undefined, drawnRun: undefined, dirty: false })
  },
  dismissCorner: () => {
    const j = get().joinPrompt
    set({ joinPrompt: null, dismissedCorner: j ? cornerKey(j) : undefined })
  },
  checkJoins: (trussId) => {
    const state = get()
    if (!state.askJoins) return
    const candidates = findJoints(state.project, trussId, .35, true)
    const dismissed = candidates.some((candidate) => cornerKey(candidate) === state.dismissedCorner) ? state.dismissedCorner : undefined
    set({ resizePrompt: null, joinPrompt: candidates.find((candidate) => cornerKey(candidate) !== dismissed) ?? null, dismissedCorner: dismissed })
  },
  joinTrusses: (j, triangular = false, fitLength = false) => {
    const st = get()
    const a = analyse(st.project, st.library.userSpeakers)
    const hung = Object.entries(a.attached).filter(([, to]) => to.split(', ').includes(j.b)).map(([id]) => id)
    const ids = new Set([j.b, ...hung])
    const blocked = st.project.objects.find((o) => ids.has(o.id) && (isLocked(st.project, o) || o.directMount ||
      (o.kind === 'hoist' && (o.housePointId || o.legs.length))))
    if (blocked) { set({ status: blocked.name + ' is locked or fixed to a support.' }); return }
    try {
      const draft = structuredClone(st.project)
      const corner = applyJoint(draft, j, hung, uid, triangular, fitLength)
      if (!corner) throw new Error('Could not join those trusses. Review existing connections first.')
      validateDraft(st.project, draft)
      st.commit((p) => { p.objects = draft.objects })
      set({ joinPrompt: null, resizePrompt: null, selection: [corner.id], status: 'Added ' + corner.name + ' and joined ' + j.label.replace(' meets ', ' to ') + '.' })
    } catch (error) { set({ status: (error as Error).message }) }
  },
  frameSelection: () => set({ frameReq: Date.now() }),
  nudge: (dx, dy, dz) => {
    const st = get()
    const ids = st.selection.filter((id) => { const o = st.project.objects.find((x) => x.id === id); return o && !isLocked(st.project, o) })
    if (!ids.length) return
    const r = (v: number) => Math.round(v * 1000) / 1000
    st.commit((p) => {
      for (const o of p.objects.filter((x) => ids.includes(x.id))) {
        delete o.trussMount
        const before = { pos: { ...o.pos }, rot: { ...o.rot } }
        o.pos = { x: r(o.pos.x + dx), y: r(o.pos.y + dy), z: r(o.pos.z + dz) }
        if (o.kind === 'hoist' && o.hookHeight != null && dz) o.hookHeight = r(o.hookHeight + dz)
        // grouped chairs follow their table, unless they were nudged with it
        if (o.kind === 'box' && o.seating?.grouped) followTable({ ...p, objects: p.objects.filter((c) => !ids.includes(c.id)) }, o, before)
      }
    })
  },
  addFixtureType: (t) => {
    const { project } = get()
    const type = fixtureForProject(project.fixtureTypes, t)
    set({ project: { ...project, fixtureTypes: { ...project.fixtureTypes, [type.id]: type } } })
    return type.id
  }
}))

export function nextFid(p: Project) {
  return p.objects.reduce((m, o) => (o.kind === 'fixture' ? Math.max(m, o.fid) : m), 100) + 1
}

// ---------- factories ----------
const base = (name: string, layer: string, pos: Vec3) => ({ id: uid(), name, layer, pos, rot: { x: 0, y: 0, z: 0 } })

export function makeTruss(typeId: string, pos: Vec3, length: number, name = 'Truss'): TrussObj {
  return { ...base(name, 'Truss', pos), kind: 'truss', typeId, length, extraKg: 2 }
}
export function makeHoist(typeId: string, pos: Vec3, name = 'H1', hookHeight?: number): HoistObj {
  return {
    ...base(name, 'Rigging', pos),
    kind: 'hoist',
    typeId,
    hookHeight: hookHeight ?? pos.z + 2,
    suspension: typeId === 'tower-gs' ? 'ground' : 'direct',
    legs: [],
    dynamicFactor: 1.2,
    pointName: name
  }
}
export function makeFixture(p: Project, typeId: string, pos: Vec3, extra: Partial<FixtureObj> = {}): FixtureObj {
  const ft = p.fixtureTypes[typeId]
  const fid = extra.fid ?? nextFid(p)
  return {
    ...base(`${ft?.shortName || ft?.name || 'Fixture'} ${fid}`, 'Lighting', pos),
    kind: 'fixture',
    typeId,
    fid,
    unit: 1,
    universe: 1,
    address: 0,
    mode: ft?.modes[0]?.name ?? 'Default',
    intensity: 1,
    beamColor: '#ffffff',
    pan: 0,
    tilt: 0,
    zoom: ft?.beamAngle ?? 20,
    clampKg: 0.9,
    ...extra
  }
}
export function makeArray(typeId: string, pos: Vec3, count: number, bumperKg: number, name = 'PA L'): SpeakerArrayObj {
  const type = findSpeaker(typeId)
  const frame = type.bumperId ? findSpeaker(type.bumperId) : undefined
  return {
    ...base(name, 'Audio', pos),
    kind: 'speaker',
    typeId,
    count,
    splays: Array.from({ length: Math.max(0, count - 1) }, (_, i) => type.minSplay === type.maxSplay ? (type.minSplay ?? Math.min(10, 1 + i * 0.8)) : Math.min(10, 1 + i * 0.8)),
    siteAngle: 0,
    bumperKg,
    pickMode: frame?.rig?.picks === 1 ? 'single' : 'front-rear',
    pickSpacing: 0.6,
    frontPickFrac: 0.5,
    stack: false
  }
}
export function makeBox(name: string, pos: Vec3, size: Vec3, role: BoxObj['role'] = 'deck', color = '#3a3f47', layer = 'Stage'): BoxObj {
  return { ...base(name, layer, pos), kind: 'box', size, color, weightKg: 0, role }
}
export function makeFocus(pos: Vec3, name = 'FP'): FocusObj {
  return { ...base(name, 'Lighting', pos), kind: 'focus' }
}

/** Auto-patch: assigns consecutive addresses across universes for the given fixtures. */
export function autoPatch(p: Project, ids: string[], universe: number, start: number) {
  let u = universe, a = start
  for (const o of p.objects) {
    if (o.kind !== 'fixture' || !ids.includes(o.id)) continue
    const ft = p.fixtureTypes[o.typeId]
    const fp = ft?.modes.find((m) => m.name === o.mode)?.footprint ?? 1
    if (a + fp - 1 > 512) (u += 1), (a = 1)
    o.universe = u
    o.address = a
    a += fp
  }
}

export function defaultTitleBlock(): TitleBlock {
  const c = (id: string, field: TitleBlock['custom']['cells'][number]['field'], label: string, col: number, row: number, colSpan = 1, rowSpan = 1, size = 8, bold = false) =>
    ({ id, field, label, col, row, colSpan, rowSpan, size, bold })
  return {
    template: 'standard',
    values: { date: new Date().toISOString().slice(0, 10), revision: 'A', scale: '1:100' },
    accent: '#1f2937',
    custom: {
      cols: 6,
      rows: 3,
      placement: 'bottom',
      cells: [
        c('logo', 'logo', '', 1, 1, 1, 3),
        c('show', 'show', 'Production', 2, 1, 2, 1, 12, true),
        c('page', 'pageTitle', 'Drawing', 4, 1, 2, 1, 12, true),
        c('sheet', 'sheet', 'Sheet', 6, 1),
        c('venue', 'venue', 'Venue', 2, 2, 2),
        c('designer', 'designer', 'Designer', 4, 2),
        c('drawn', 'drawnBy', 'Drawn', 5, 2),
        c('rev', 'revision', 'Rev', 6, 2),
        c('client', 'client', 'Client', 2, 3, 2),
        c('date', 'date', 'Date', 4, 3),
        c('scale', 'scale', 'Scale', 5, 3),
        c('dwg', 'drawingNo', 'Dwg No', 6, 3)
      ]
    }
  }
}
