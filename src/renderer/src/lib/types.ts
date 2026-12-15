import type { LedRigItem } from '../library/db/led'

// Coordinate system: stage space, metres. X = stage left/right (+X to stage left from audience view is house right),
// Y = upstage (+Y away from audience), Z = up. Same handedness as MVR / GDTF / grandMA.
export type Vec3 = { x: number; y: number; z: number }

export type FixtureClass = 'moving' | 'wash' | 'profile' | 'par' | 'bar' | 'blinder' | 'strobe' | 'fresnel' | 'other'

export interface FixtureType {
  id: string // stable key
  catalogueId?: string // original ID for an imported specification revision
  source: 'gdtf-share' | 'gdtf-file' | 'rigframe' | 'generic' | 'database'
  manufacturer: string
  name: string
  shortName?: string
  cls: FixtureClass
  weightKg: number
  weightEstimated?: boolean
  autoWeightSource?: string
  autoPowerSource?: string
  dims: { w: number; d: number; h: number } // metres
  modes: { name: string; footprint: number; channels?: string[]; pixels?: import('../library/fixtureEmitters').FixturePixels }[]
  beamAngle?: number // degrees
  emitterGeometry?: import('../library/fixtureEmitters').EmitterGeometry
  /** output, lumens (for light levels when there is no IES file) */
  lumens?: number
  /** IES LM-63 photometric file, as text */
  ies?: string
  iesName?: string
  renderModel?: import('../library/customModels').ModelAsset
  embeddedModel?: import('../library/customModels').ModelAsset
  gdtfGuid?: string
  gdtfPath?: string // local cache file
  gdtfRid?: number
  powerW?: number
  /** source-backed figures pinned into the project, keyed by field/basis/supply/source (engine/fixtureSpecs) */
  specFields?: Record<string, import('../engine/fixtureSpecs').FieldRecord>
  /** fields the show has fixed by hand; lookups never change these */
  specPinned?: ('powerW' | 'weightKg')[]
  /** last lookup outcome, kept with the show so reopening offline shows the same state */
  specStatus?: { state: 'resolved' | 'needs-review' | 'unavailable'; at: string; catalogue: number; issues: string[]; proposed?: { powerW?: number; weightKg?: number } }
}

export interface TrussType {
  id: string
  maker: string
  model: string
  shape: 'box' | 'tri' | 'ladder' | 'pole'
  depth: number // outer size, m
  width?: number // outer width for rectangular sections, m
  sourceUrl?: string
  chordSpacing: number // chord centre-to-centre, m
  chordD: number // chord OD, m
  chordT: number // chord wall, m
  braceD: number
  weightPerM: number // kg/m
  allowMoment: number // kNm (indicative – verify with manufacturer tables)
  allowShear: number // kN
  E?: number // Pa, default aluminium 70 GPa
  indicative?: boolean
  layoutOnly?: boolean
  fifthChord?: boolean
  loadTableUrl?: string
}

export interface SpeakerType {
  id: string
  maker: string
  model: string
  kind: 'line-array' | 'sub' | 'point-source' | 'bumper'
  weightKg: number
  dims: { w: number; h: number; d: number } // m
  maxFlownElements?: number
  maxSplay?: number // deg
  minSplay?: number
  splaySteps?: number[]
  bumperId?: string
  approx?: boolean
  maxSpl?: number // dB SPL @ 1 m, peak
  acousticBands?: import('../engine/splBands').AcousticBand[]
  hCov?: number // horizontal coverage, deg (-6 dB)
  vCov?: number // vertical coverage per element, deg
  active?: boolean // self-powered cabinet
  powerW?: number // typical long-term draw for active boxes (W)
  rigging?: string // how the elements join (e.g. 'compression links, 0.25° steps')
  bumperIds?: string[] // every frame that takes this box (first = default)
  rig?: BumperRig // for kind 'bumper'
}

/** Flying frame / bumper limits. Indicative – always confirm with the manufacturer's rigging manual and modelling software. */
export interface BumperRig {
  maxBoxes: number // max elements under the frame (standard config)
  maxBoxesExt?: number // with extension bar / pull-back / second frame
  extName?: string
  extKg?: number
  picks: 1 | 2 | 4 // pick points on the frame
  pickSpanM?: number // front–rear pick spacing (m) for 2-point
  pickHoles?: number // holes along the bar for single-point balance
  holePitchMm?: number
  wllKg?: number // frame WLL
  stackMax?: number // max boxes ground-stacked on the frame
  notes?: string
}

export interface HoistType {
  id: string
  name: string
  capacityKg: number
  bodyKg: number
  chainKgPerM: number
  standard: 'D8' | 'D8+' | 'C1' | 'BGV-C1'
  /** structural catalogue record the figures come from; without one they are typical values */
  partId?: string
  manual?: boolean // hand-operated chain block
  /** fixed lifting speed, m/min (4 if not given) */
  speedMpm?: number
  /** variable-speed automation hoist: speed range up to this, m/min */
  maxSpeedMpm?: number
}

export type SlingMaterial = 'roundsling' | 'wirerope' | 'chain80' | 'gac'
export type HitchStyle = 'straight' | 'choke' | 'basket' | 'basket-wrap' | 'bridle2' | 'bridle3' | 'bridle4' | 'choke-wrap'

export interface BaseObj {
  equipmentSpec?: import('../library/specRegistry').EquipmentSnapshot
  id: string
  name: string
  layer: string
  pos: Vec3
  rot: Vec3 // degrees, stage frame Euler XYZ
  locked?: boolean
  hideFromPaperwork?: boolean
  notes?: string
  powerW?: number // overrides library power figure
  circuit?: string // assigned power circuit
  directMount?: {
    surface: 'ceiling' | 'wall'
    reference?: string
    ledHardwareKg?: number
    limitKg?: number
    stations?: [number, number]
  }
  trussMount?: import('../engine/trussChords').TrussMount
  cls?: import('../engine/classes').ClassId // drawing class override
}

export interface TrussObj extends BaseObj {
  customLength?: boolean
  structural?: { reference: string; momentKNm: number; shearKN: number; strongEIkNm2?: number; weakEIkNm2?: number }
  /** the maker's load table, with the conditions someone confirmed for this span */
  chart?: import('../engine/loadChart').ChartUse
  /** exact catalogue part for a corner */
  partId?: string
  cornerWeightKg?: number
  basePlate?: { width: number; depth: number; thickness: number; weightKg: number; rotationalKNmRad?: number; reference?: string; partId?: string }
  /** Local chord centres at each flange of a layout-only triangular corner. */
  triCorner?: { a: Vec3[]; b: Vec3[] }
  kind: 'truss'
  typeId: string
  length: number // m, along local +X
  extraKg?: number // cable & accessories allowance per metre
  piece?: 'cube' | 'ring'
  ledWallId?: string // dedicated LED support
  ringDiameter?: number // centreline diameter in metres // corner cube / junction block (length = section depth)
  /** an outrigger laid on the floor to steady this upright (its id): not a span */
  ballastFor?: string
  /** distributed loads along part of a span: cable looms, drape, a pipe of lamps (kg per metre from → to, metres from the start) */
  lineLoads?: LineLoad[]
  /** guy wires from an upright's head (or a point along it) down to a ground anchor */
  guys?: Guy[]
}
export interface LineLoad { from: number; to: number; kgPerM: number; label: string }
export interface Guy { anchor: Vec3; atM?: number; wllKg: number; label?: string }

export interface Leg {
  anchor: Vec3 // rig point / beam anchor
  anchorName?: string
  material: SlingMaterial
  wllKg: number
  /** catalogue sling the rating came from */
  partId?: string
}

export interface HoistObj extends BaseObj {
  kind: 'hoist'
  typeId: string
  hookHeight?: number // z of hook (top) in m – pos.z is the load hook point (bottom)
  suspension: 'direct' | 'bridle2' | 'ground'
  legs: Leg[] // used for bridle
  apexZ?: number
  dynamicFactor: number
  pointName?: string
  supportTrussId?: string
  directLoadId?: string
  housePointId?: string
  rig?: import('../library/hardware').RigSettings // roof attachment → motor → chain → truss attachment
}

export interface FixtureObj extends BaseObj {
  useBuiltInGeometry?: boolean
  consoleUuid?: string
  effectFixtureFor?: string
  kind: 'fixture'
  typeId: string
  fid: number // fixture id
  unit: number
  channel?: number
  universe: number
  address: number
  mode: string
  position?: string // lighting position name e.g. "LX1"
  purpose?: string
  color?: string // gel / colour
  intensity: number // 0..1
  beamColor: string
  pan: number
  tilt: number
  zoom: number // degrees
  focusId?: string
  clampKg: number
  clampType?: 'half-coupler' | 'hook' | 'trigger'
  floorMounted?: boolean
  // beam visualisation
  gobo?: string // gobo id from library/gobos (undefined = open)
  goboSpin?: number // degrees per second
  shutters?: { top: number; bottom: number; left: number; right: number; angle?: number } // 0..0.5 cut depth from each edge
  iris?: number // 0..1 (1 = open)
  sharpness?: number // 0..1 focus (1 = hard edge)
  mix?: { mode: 'rgb' | 'cmy'; a: number; b: number; c: number } // 0..1 each, sets beamColor
  fx?: { kind: 'none' | 'circle' | 'sweep' | 'fan' | 'tilt' | 'ballyhoo'; size: number; speed: number; offset?: number }
  /** tracking: follow this performer (its id) every frame */
  follow?: string
  /** height above the floor to aim at on the performer, m */
  followHeight?: number
}

export const SPEAKER_ROLES = {
  main: 'Main',
  sub: 'Sub',
  'front-fill': 'Front fill',
  'side-fill': 'Side fill',
  'out-fill': 'Out fill',
  delay: 'Delay'
} as const

export interface SpeakerArrayObj extends BaseObj {
  kind: 'speaker'
  typeId: string
  count: number
  splays: number[] // per joint, degrees
  siteAngle: number // bumper tilt
  bumperKg: number
  bumperId?: string // flying frame chosen (defaults to the element's first frame)
  bumperExt?: boolean // extension bar / pull-back fitted
  pickMode: 'single' | 'front-rear'
  framePickHoles?: number[] // measured fore/aft offsets in metres from the frame origin
  pickSpacing: number // m
  pickOffset?: number // m, pick centre along the array's local +Y (rearwards)
  frontPickFrac: number // 0..1 – computed by solver normally
  stack: boolean // ground stack instead of flown
  role?: keyof typeof SPEAKER_ROLES
  delayRefId?: string // array this one is time-aligned to
  delayMs?: number // manual override
  gainDb?: number
  subPattern?: 'omni' | 'cardioid'
  acousticBands?: import('../engine/splBands').AcousticBand[]
}

export interface FocusObj extends BaseObj {
  kind: 'focus'
  consoleUuid?: string
}

export interface VenueModel {
  kind: 'banquet-chair' | 'round-table' | 'trestle-table' | 'cocktail-table' | 'lectern' | 'presenter'
  /** chair frame finish */
  frame?: 'chrome' | 'gold' | 'black'
  /** table linen colour */
  cloth?: string
  /** round tables: centrepiece and place settings */
  setting?: boolean
}
export interface BoxObj extends BaseObj {
  venueMarker?: { underlayId: string; markId: string; kind: import('../engine/venueDrawing').VenueMarkKind }
  stageIo?: import('../engine/autoCable').StageIo
  ampRack?: import('../engine/autoCable').AmpRack
  effectId?: string
  patchEquipment?: import('../engine/patchEquipment').PatchEquipment
  beatCharacter?: boolean
  /** previz for lasers, cold sparks and CO2 */
  sfx?: import('../engine/sfx').SfxSettings
  /** safety distances for this effect, overriding the defaults */
  sfxZone?: Partial<import('../engine/sfxSafety').SfxZone>
  /** reflects laser and spot beams from its largest faces */
  mirror?: boolean
  /** ballast tied to this upright (its id), on its plate or at the end of its outrigger */
  ballastFor?: string
  drapeFullness?: number
  seatingGroup?: string
  seatingSection?: string
  model?: import('../library/customModels').ModelPlacement
  /** placed from a symbol definition in drafting.symbols */
  symbol?: import('../engine/symbols').SymbolLink
  symbolWeight?: number
  furnitureParts?: import('../library/furniture').FurniturePart[]
  /** realistic event furniture or a person, drawn instanced (chairs, clothed tables, lectern, presenter) */
  venueModel?: VenueModel
  /** a chair set at this table (the table's id) */
  seatsAt?: string
  /** a table's chairs: grouped chairs move and turn with it */
  seating?: { grouped: boolean }
  projectorSource?: { id: string; index: number }
  projection?: import('../engine/projection').ProjectionConfig
  kind: 'box'
  size: Vec3
  color: string
  weightKg: number
  role: 'deck' | 'set' | 'screen' | 'load'
  /** a roof skin over a grid: its weight and wind (uplift, drag) go into the truss under it */
  canopy?: boolean
  media?: ScreenMedia
  artworkSourceId?: string
  imageFit?: import('../engine/artworkMapping').ImageFit
  cameraSymbol?: { ptz: boolean; show?: boolean; focalMm?: number; tilt?: number }
  led?: LedConfig // LED wall build
  // set design
  shape?: SetShape
  /** plan outline for shape 'outline', as fractions of size x/y about the centre */
  outline?: { x: number; y: number }[]
  /** stage decks: how the deck is built (drawn hollow on legs unless solid) */
  deckSystem?: import('../engine/deckSystem').DeckSystem
  material?: SetMaterial
  steps?: number // stairs: number of treads
  image?: string // dataURL of an imported picture (scenic art, cut-out, backdrop)
  imageFaces?: 'front' | 'front-back' | 'all'
  opacity?: number // 0..1 (scrims, gauze)
}
export type SetShape = 'beam-clamp' | 'i-beam' | 'box' | 'cylinder' | 'wedge' | 'stairs' | 'arch' | 'flat' | 'drape' | 'outline'
export type SetMaterial = 'paint' | 'stage-black' | 'marley-black' | 'marley-white' | 'wood' | 'plywood' | 'metal' | 'mirror' | 'glass' | 'gauze' | 'velour' | 'concrete' | 'carpet'

/** LED wall build: panel, processing, rigging and the data/power runs drawn in the LED configuration window. */
export interface LedConfig {
  /** Configurable horizontal pixel count for a custom strip. */
  stripPixels?: number
  receiverRotation?: number
  receiverAddress?: string
  receiverOrigin?: { x: number; y: number }
  bendDeg?: number // horizontal arc angle per flexible cabinet
  panelId: string
  panelW?: number
  panelH?: number
  maxW?: number
  avgW?: number
  kg?: number
  bitDepth?: 8 | 10 | 12
  fps?: number
  processorId?: string
  mount?: 'flown' | 'ground' | 'floor'
  rigId?: string // hanging bar / stacking frame (library/db/led.ts LED_RIG)
  hidden?: number[] // panel cells left out (index = row * cols + col, row 0 at the top)
  dataRuns?: LedRun[]
  powerRuns?: LedRun[]
  dataLimit?: number // override panels per data run
  powerLimit?: number // override panels per power run
  /** Optional: loop panels back with a redundant data line at the end of every run. */
  redundant?: boolean
  extenders?: LedExtenderGroup[]
  portMode?: 'auto' | 'manual'
  portRoutes?: Record<string, LedPortRoute>
  customRig?: LedRigItem
  canvasLeader?: string
  canvasProcessorCount?: number
  canvasPortMode?: 'auto' | 'manual'
  canvasPortRoutes?: Record<string, LedPortRoute>
}
export interface LedExtenderGroup { id: string; modelId: string; quantity: number; outputLimit?: number }
export interface LedPortRoute { primary?: string; secondary?: string }
export interface LedRun { id: string; name: string; cells: number[] }

export interface ScreenMedia {
  kind: 'image' | 'video' | 'camera' | 'window' | 'none'
  path?: string // image / video file
  imageData?: string // embedded artwork for project portability
  deviceId?: string // camera (NDI Webcam, Syphon virtual camera, OBS virtual cam, capture card)
  sourceId?: string // desktopCapturer window/screen id
  label?: string
  brightness: number
}

export interface HouseRigPoint {
  id: string
  label: string
  x: number // underlay-local metres
  y: number
  source: 'symbol' | 'label'
  layer?: string
  selected?: boolean
  referenceForPointId?: string
  heightM?: number // confirmed stage height, independent of the underlay Z
  maxKg?: number // confirmed maximum allowable load at the house point
}

export interface Underlay {
  sourceDrawing?: { name: string; format: 'vwx' | 'vvn' }
  venueEvidence?: import('../engine/venueEvidence').VenueEvidence
  venueDrawing?: import('../engine/venueDrawing').VenueDrawingReview
  /** PDF sheets: the source file and page size, so sheets from one set can share a confirmed scale */
  pdfSet?: { file: string; page: number; widthPt: number; heightPt: number }
  id: string
  name: string
  kind: 'pdf' | 'dxf' | 'image' | 'point-cloud'
  scanPoints?: number[] // sampled XYZ coordinates in metres
  image?: string // data URL (pdf page render / image)
  widthM?: number // real-world width of the image
  heightM?: number
  segments?: Record<string, number[]> // dxf: per layer, flat [x1,y1,x2,y2,...] metres
  segments3D?: Record<string, number[]> // layer XYZ line pairs in metres
  layersOn?: string[]
  link?: import('../engine/references').ReferenceLink
  revision?: import('../engine/references').ReferenceRevision
  clash?: import('../engine/references').ReferenceClash
  rigPoints?: HouseRigPoint[]
  offset: { x: number; y: number }
  rotation: number // deg
  z: number
  opacity: number
  visible: boolean
  color: string
}

export type SceneObj = TrussObj | HoistObj | FixtureObj | SpeakerArrayObj | FocusObj | BoxObj

export interface Project {
  format: 'openrig-project'
  version: 1
  name: string
  venue?: string
  designer?: string
  date?: string
  units: 'metric' | 'imperial'
  objects: SceneObj[]
  fixtureTypes: Record<string, FixtureType>
  /** named focus for every fixture: recorded, recalled, printed as focus charts and sent to the console */
  focusPalettes?: import('../engine/focusPalettes').FocusPalette[]
  /** tracked performers and their paths on the show timeline */
  performers?: import('../engine/tracking').Performer[]
  /** broadcast / IMAG cameras */
  cameras?: import('../engine/cameras').ShowCamera[]
  layers: { name: string; visible: boolean; color: string; locked?: boolean }[]
  classes?: Partial<Record<import('../engine/classes').ClassId, import('../engine/classes').ClassState>>
  savedViews?: SavedView[]
  titleBlock: TitleBlock
  underlays: Underlay[]
  showDay?: import('../engine/showDay').ShowDay
  problemSnapshots?: import('../export/problemSnapshots').ProblemSnapshot[]
  connectionReviews?: Record<string, import('../engine/loadPaths').ConnectionReview>
  riggingHardware?: import('../engine/hardwareSchedule').HardwareSchedule
  /** connection references for pieces joined directly, by sorted 'id:id' */
  jointReferences?: Record<string, string>
  trussCouplers?: import('../engine/rigHardwareSelection').TrussCoupler[]
  layoutLinks?: import('../engine/linkedLayout').LayoutLink[]
  specHistory?: import('../engine/specReview').SpecDecision[]
  issues?: import('../engine/issueTools').IssueRecord[]
  revisions?: import('../engine/revisions').ShowRevision[]
  venueSurvey?: import('../engine/venueSurvey').VenueSurvey
  drafting?: import('../engine/drawingSheets').DraftingData
  preview?: import('../engine/showPreview').PreviewPlan
  fieldWork?: import('../engine/fieldWork').FieldWork
  crewPlanning?: import('../engine/crewPlanning').CrewPlanning
  crewCableEnds?: Record<string, { from: string; to: string; adapters: string }>
  production?: import('../engine/production').ProductionData
  variants?: import('../engine/production').ShowVariant[]
  activeVariant?: string
  loadIn?: import('../engine/loadIn').LoadInTask[]
  crewCalls?: import('../engine/loadInTimeline').CrewCall[]
  loadInStart?: number // minutes from midnight
  weather?: import('../engine/weather').Weather
  audience?: import('../views/Audience').AudienceSettings
  show?: import('../engine/showTimeline').ShowData
  paperwork?: import('../lib/paperwork').PaperworkAttachment[]
  venueReference?: import('../engine/venueTemplates').VenueReference
  autoDesign?: import('../engine/autoDesign').AutoDesignRecord
  settings: {
    safetyFactorTruss: number
    deflectionLimit: number // span / N
    defaultDynamicFactor: number
    cableKgPerFixture: number
    /** how the 3D frame check combines load cases: working loads against the truss tables, ANSI E1.21 (ASD) or EN 13814 / EN 1990 partial factors */
    designCode?: 'working' | 'ansi-e121' | 'en13814'
    /** hoist trim tolerance for the out-of-level check, metres */
    levelToleranceM?: number
    roomHaze?: import('../engine/sfx').RoomHazeSettings
    audio?: AudioSettings
  }
  power?: Partial<import('../engine/power').PowerSettings>
  generator?: Partial<import('../engine/generator').GeneratorSettings>
  egress?: Partial<import('../engine/egress').EgressSettings>
  loadCells?: Partial<import('../engine/loadCells').LoadCellSettings>
  motorCues?: Partial<import('../engine/motorCues').MotorCueSettings>
  /** box-office seat kills, holds and wheelchair spaces */
  seatKills?: Partial<import('../engine/seatKills').SeatKillSettings>
  kinetics?: import('../engine/kinetics').KineticArray[]
  /** off-site noise receivers and the show level at the mix position */
  noise?: Partial<import('../engine/noise').NoiseSettings>
  /** drawn seating sections that fill and re-flow themselves */
  seatingSections?: import('../engine/seatingSections').SeatingSection[]
  /** carbon report inputs */
  carbon?: Partial<import('../engine/carbon').CarbonSettings>
  /** saved scripts and plugins */
  scripts?: import('../engine/scripting').ShowScript[]
}

export interface SavedView {
  id: string
  name: string
  camView: 'persp' | 'top' | 'front' | 'side' | 'iso'
  camera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number; zoom?: number }
  renderMode?: string
  layers?: Record<string, boolean>
  classes?: Record<string, boolean>
  isolatedIds?: string[]
  haze?: number
}

export type TitleField =
  | 'show' | 'venue' | 'address' | 'client' | 'company' | 'contact' | 'designer' | 'drawnBy' | 'checkedBy'
  | 'date' | 'revision' | 'scale' | 'sheet' | 'pageTitle' | 'notes' | 'production' | 'productionManager'
  | 'riggingSupervisor' | 'loadInDate' | 'drawingNo'

export interface TitleCell {
  id: string
  field?: TitleField | 'logo' | 'text'
  label: string
  text?: string // for field === 'text'
  col: number // 1-based grid column
  row: number
  colSpan: number
  rowSpan: number
  size: number // font pt
  bold?: boolean
}

export interface TitleBlock {
  template: 'standard' | 'strip' | 'sidebar' | 'custom'
  values: Partial<Record<TitleField, string>>
  logo?: string // data URL
  accent: string
  custom: { cols: number; rows: number; cells: TitleCell[]; placement: 'bottom' | 'right' }
}

export interface AudioSettings {
  listenZ: number // m above floor
  temperatureC: number
  haasMs: number
  audience: { x0: number; x1: number; y0: number; y1: number } // stage coords (house is −Y)
  showSpl: boolean
  splFreq: import('../engine/splBands').SplBand
  splReferenceDb?: number
  splSourceId?: string
}
