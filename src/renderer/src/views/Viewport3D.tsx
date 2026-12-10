import { AutoVizDriver } from './AutoVizDriver'
import { useAutoViz } from '../lib/autoViz'
import { RoomHaze } from './RoomHaze'
import { useRoomHaze } from '../lib/roomHaze'
import { DrawRunOverlay } from '../panels/DrawRun'
import { fixtureEmitters } from '../library/fixtureEmitters'
import { hydratedFixture, useFixtureEmitterGeometry } from './useFixtureEmitterGeometry'
import { LoadPathOverlay } from './LoadPathOverlay'
import { UnresolvedOverlay } from './UnresolvedOverlay'
import { findCouplerCrossings, inspectCoupler } from '../engine/rigHardwareSelection'
import { arrangeFixtures, assertMovable, connectedIds, moveRig, rigConnections, rigTransform } from '../engine/rigLayout'
import { validateDraft } from '../engine/drafting'
import { stageBoxFor } from '../library/db/stageBoxes'
import { PreviewPlayback, usePreview } from './previewPlayback'
import { between, previewBounds, verticalFov, type Shot } from '../engine/showPreview'
import { chordPosition, defaultChord, mountStation, nearestBottomChord, type TrussMount } from '../engine/trussChords'
import { blockedFixture } from '../engine/fixtureClearance'
import { consumePlacement, PLACEMENT_MIME, type Placement } from '../lib/placementDrag'
import { routePoint, type RoutePoint } from '../engine/production'
import { Fragment, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, createPortal, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { create } from 'zustand'
import type { Vec3 } from '../lib/types'
import { Environment, Lightformer, Line, Grid, Html, OrbitControls, OrthographicCamera, PerspectiveCamera, PerformanceMonitor, TransformControls } from '@react-three/drei'
import * as THREE from 'three'
import { useStore, uid, makeTruss, makeHoist, makeFixture, makeArray, makeBox, makeFocus, liveCamera, type CamView } from '../lib/store'
import { classVisible, isLocked } from '../engine/classes'
import { SNAP_LABEL, snapObject } from '../engine/snapping'
import { PlanSymbol } from './symbols'
import { circuitNames, objectWatts, planPower } from '../engine/power'
import type { BoxObj, SceneObj, TrussObj, FocusObj } from '../lib/types'
import { TIERS, stepTier } from '../engine/perf'
import { BoxMesh, BridleLines, FixtureMesh, FocusMesh, HoistMesh, SpeakerMesh, TrussMesh, eulerOf } from './meshes'
import { findSpeaker, findTruss } from '../library/builtin'
import { solveFrame } from '../engine/frame3d'
import { sfxSafety } from '../engine/sfxSafety'
import { checkCells } from '../engine/loadCells'
import { hoverInfo, powerIndex } from '../engine/hoverInfo'
import { KineticArrays } from './KineticArrays'
import { analyse, ratingText } from '../engine/analysis'
import { useLive } from '../lib/live'
import { aimHeight, performerAt } from '../engine/tracking'
import { fov as camFov } from '../engine/cameras'
import { showTime } from '../lib/showPlayback'
import { trussEnds3 } from '../engine/joints'
import { stationOnTruss, rotZ, trussEnds, type Analysis } from '../engine/analysis'
import { useDmx, lookFromDmx } from '../lib/dmx'
import { UnderlayMesh } from './media'
import { TEX } from './setMeshes'
import { nearestTruss } from '../engine/hang'
import { isBeam } from '../engine/joints'
import { SplOverlay, SplLegend } from '../panels/AudioTools'
import { SIGHT_COLOURS } from '../engine/sightlines'
import { STATUS_COLOURS, STATUS_LABEL, type SeatStatus } from '../engine/seatKills'
import { newSection } from '../engine/seatingSections'
import { VenueInstances } from './VenueInstances'
import { AudienceLayer } from './Audience'
import { ShowDriver } from './ShowDriver'
import { ShowFx } from './ShowFx'
import { BeamReflections, LuxOverlay } from './LightLevels'
import { BuildBar, useBuildState } from '../panels/LoadInTimeline'
import { WeatherParticles, WeatherSky } from './WeatherLayer'

let glRef: THREE.WebGLRenderer | null = null
let sceneRef: THREE.Scene | null = null
let camRef: THREE.Camera | null = null
/** The live renderer and scene of the main view, for 3D export and VR. */
export const liveThree = () => (glRef && sceneRef && camRef ? { gl: glRef, scene: sceneRef, camera: camRef } : null)
export function captureViewport(): string | null {
  if (!glRef || !sceneRef || !camRef) return null
  glRef.render(sceneRef, camRef)
  return glRef.domElement.toDataURL('image/png')
}

export function captureShot(shot: Shot): string | undefined {
  if (!glRef || !sceneRef || !camRef) return
  const gl = glRef, scene = sceneRef
  if (![shot.focalMm, shot.sensorMm].every((n) => Number.isFinite(n) && n > 0)) return
  const width = 640, height = 360
  const camera = new THREE.PerspectiveCamera(verticalFov(shot, width / height), width / height, .05, 600)
  camera.position.set(shot.eye.x, shot.eye.z, -shot.eye.y)
  camera.lookAt(shot.target.x, shot.target.z, -shot.target.y)
  camera.updateMatrixWorld()
  const target = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace })
  const before = gl.getRenderTarget()
  const pixels = new Uint8Array(width * height * 4)
  try {
    gl.setRenderTarget(target)
    gl.render(scene, camera)
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels)
  } finally {
    gl.setRenderTarget(before)
    target.dispose()
  }
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const image = ctx.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    const offset = (height - 1 - y) * width * 4
    image.data.set(pixels.subarray(offset, offset + width * 4), y * width * 4)
  }
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL('image/jpeg', .9)
}

/** Render the live scene off screen at any size, returning top-down RGBA pixels. Without a view
 *  the current camera is used (perspective only, re-aspected to fit). */
export function renderPixels(width: number, height: number, view?: { eye: Vec3; target: Vec3; focalMm: number }): Uint8Array | undefined {
  if (!glRef || !sceneRef || !camRef) return
  const gl = glRef, scene = sceneRef
  let camera: THREE.Camera
  if (view) {
    const c = new THREE.PerspectiveCamera(verticalFov({ focalMm: view.focalMm, sensorMm: 36 } as Shot, width / height), width / height, .05, 2000)
    c.position.set(view.eye.x, view.eye.z, -view.eye.y)
    c.lookAt(view.target.x, view.target.z, -view.target.y)
    camera = c
  } else {
    const c = camRef.clone() as THREE.Camera
    if (c instanceof THREE.PerspectiveCamera) { c.aspect = width / height; c.far = Math.max(c.far, 2000); c.updateProjectionMatrix() }
    camera = c
  }
  camera.updateMatrixWorld()
  const max = gl.capabilities.maxTextureSize
  if (width > max || height > max) throw new Error(`This graphics card renders at most ${max} pixels across.`)
  const target = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace, samples: Math.min(4, gl.capabilities.maxSamples) })
  const before = gl.getRenderTarget()
  const pixels = new Uint8Array(width * height * 4)
  try {
    gl.setRenderTarget(target)
    gl.render(scene, camera)
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels)
  } finally {
    gl.setRenderTarget(before)
    target.dispose()
  }
  const out = new Uint8Array(pixels.length), row = width * 4
  for (let y = 0; y < height; y++) out.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row)
  return out
}

function Capture() {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    glRef = gl
    sceneRef = scene
    camRef = camera
  }, [gl, scene, camera])
  return null
}

const utilColor = (u: number) => (u > 1 ? '#d64545' : u > 0.85 ? '#e0a030' : u > 0.6 ? '#c9c34a' : '#4fae6a')

const NO_MARKS: Record<string, { level: 'error' | 'warn'; text?: string }> = {}
const VIEW_LABEL: Record<CamView, string> = { persp: 'Perspective', top: 'Top', front: 'Front', side: 'Side', iso: 'Isometric' }

export function Viewport3D({ analysis, checkMarks, paused = false }: {
  analysis: Analysis; checkMarks: Record<string, { level: 'error' | 'warn'; text?: string }>; paused?: boolean
}) {
  const layout = useStore((s) => s.viewLayout)
  const paneViews = useStore((s) => s.paneViews)
  const active = useStore((s) => s.activePane)
  const camView = useStore((s) => s.camView)
  const set = useStore((s) => s.set)
  // one stable structure for every layout so pane 0 never remounts (Html portals break if a canvas is re-parented)
  const n = layout === 'quad' ? 4 : layout === 'single' ? 1 : 2
  return (
    <div className={'viewport split split-' + layout}>
      {Array.from({ length: n }, (_, i) => {
        const view = i === active ? camView : paneViews[i]
        return (
          <div key={i} className={'vp-pane' + (i === active && n > 1 ? ' on' : '')}
            onPointerDownCapture={() => { if (i !== active) set({ activePane: i, camView: paneViews[i] }) }}>
            <Pane primary={i === active} view={view} analysis={analysis} checkMarks={i === active ? checkMarks : NO_MARKS} paused={paused} />
            {n > 1 && <div className="vp-pane-label">{VIEW_LABEL[view]}</div>}
          </div>
        )
      })}
    </div>
  )
}

function Pane({ analysis, checkMarks, paused, primary, view }: {
  analysis: Analysis; checkMarks: Record<string, { level: 'error' | 'warn'; text?: string }>; paused?: boolean; primary: boolean; view: CamView
}) {
  const tierName = useStore((s) => s.tier)
  const tierAuto = useStore((s) => s.tierAuto)
  const set = useStore((s) => s.set)
  const tier = TIERS[tierName]
  const renderMode = useStore((s) => s.renderMode)
  const weather = useStore((s) => s.project.weather)
  const [fps, setFps] = useState(0)
  const recording = usePreview((s) => s.recording)

  return (
    <div className="viewport-pane">
      <Canvas
        key={`${tier.antialias}`}
        frameloop={paused ? 'never' : primary ? 'always' : 'demand'}
        shadows={tier.shadows && (renderMode === 'render' || renderMode === 'real') ? 'percentage' : false}
        dpr={tier.dpr}
        gl={{ antialias: tier.antialias, preserveDrawingBuffer: true, toneMapping: renderMode === 'render' || renderMode === 'real' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping }}
        onPointerMissed={(e) => e.target instanceof HTMLCanvasElement && e.button === 0 && !useStore.getState().placing && !useStore.getState().measure && set({ selection: [] })}
      >
        {primary && <Capture />}
        {primary && <CameraSync />}
        {primary && <PerformanceMonitor
          flipflops={3}
          onDecline={() => !recording && tierAuto && set({ tier: stepTier(useStore.getState().tier, -1), status: 'Auto-optimise: lowered render quality to keep the view smooth' })}
          onIncline={() => {
            const m = useStore.getState().machine
            const cur = useStore.getState().tier
            if (!recording && tierAuto && m && ['low', 'medium', 'high', 'ultra'].indexOf(cur) < ['low', 'medium', 'high', 'ultra'].indexOf(m.tier)) set({ tier: stepTier(cur, 1) })
          }}
        />}
        {primary && <FrameMeter report={setFps} />}
        {primary && <RoomHaze />}
        <Atmosphere mode={renderMode} />
        <Cameras view={view} />
        {primary && <Framer />}
        {primary && <PreviewPlayback />}
        <Lights />
        {renderMode !== 'real' && renderMode !== 'white-wireframe' && (
          <Grid
            args={[200, 200]}
            cellSize={0.5}
            sectionSize={5}
            cellColor={renderMode === 'render' ? '#15171a' : '#2a2e35'}
            sectionColor={renderMode === 'render' ? '#202328' : '#3b414a'}
            fadeDistance={120}
            infiniteGrid
            position={[0, 0.001, 0]}
          />
        )}
        {renderMode === 'real' && <VenueFloor />}
        <Suspense fallback={null}>
          <group name="openrig-stage" rotation={[-Math.PI / 2, 0, 0]}>
            <Scene analysis={analysis} checkMarks={checkMarks} primary={primary} view={view} />
            <MeasureLayer />
            <SectionLayer />
            {weather?.on && renderMode !== 'white-wireframe' && <WeatherParticles w={weather} />}
          </group>
        </Suspense>
      </Canvas>
      {primary && renderMode !== 'white-wireframe' && <SplLegend />}
      {primary && <SightLegend />}
      {primary && <BuildBar />}
      {primary && <div className="viewport-hud">
        <span>{tierName.toUpperCase()}{tierAuto ? ' · auto' : ''}</span>
        <PerformanceReadings fps={paused ? 0 : fps} />
      </div>}
    </div>
  )
}

function FrameMeter({ report }: { report: (fps: number) => void }) {
  const sample = useRef({ frames: 0, start: 0 })
  useFrame(() => {
    const now = performance.now()
    const frame = sample.current
    if (!frame.start || now - frame.start > 2000) { frame.frames = 0; frame.start = now; return }
    frame.frames++
    if (now - frame.start < 1000) return
    report(Math.round(1000 * frame.frames / (now - frame.start)))
    frame.frames = 0
    frame.start = now
  })
  return null
}

function PerformanceReadings({ fps }: { fps: number }) {
  const [cpu, setCpu] = useState<number>()
  useEffect(() => {
    let active = true
    let previous: { idle: number; total: number } | undefined
    let timer: ReturnType<typeof setTimeout>
    const sample = async () => {
      try {
        const next = await window.api.cpuTimes()
        if (!active) return
        const ticks = previous ? next.total - previous.total : 0
        if (previous && ticks > 0) {
          const usage = 100 * (1 - (next.idle - previous.idle) / ticks)
          setCpu(Math.round(Math.min(100, Math.max(0, usage))))
        }
        previous = next
      } catch { if (active) setCpu(undefined) }
      if (active) timer = setTimeout(sample, 1000)
    }
    void sample()
    return () => { active = false; clearTimeout(timer) }
  }, [])
  return <><span>{fps > 0 ? fps : '–'} FPS</span><span>CPU {cpu === undefined ? '–' : `${cpu}%`}</span></>
}

/** Mouse-over highlight and card: patch, power, weight, load and connections for fixtures, speakers, LED
 * walls, truss, motors and kinetic winches. */
const HOVER_KINDS = new Set(['fixture', 'speaker', 'hoist', 'truss', 'box'])
function HoverCard() {
  const id = useStore((s) => s.hoverId)
  const on = useStore((s) => s.ui.hoverInfo)
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const dragging = useStore((s) => !!s.placing || s.measure)
  const { scene } = useThree()
  const active = on && !!id && !dragging
  // the object may not be drawn yet (just added, or a model still loading): look again for a moment
  const [retry, setRetry] = useState(0)
  const [flip, setFlip] = useState(false)
  useEffect(() => setRetry(0), [id])
  const pw = useMemo(() => (active ? powerIndex(planPower(project)) : {}), [active, project])
  const an = useMemo(() => (active ? analyse(project, user) : null), [active, project, user])
  const info = useMemo(() => (active && an && id ? hoverInfo(project, an, pw, id) : null), [active, an, pw, id, project])
  const box = useMemo(() => {
    if (!active || !id) return null
    const obj = scene.getObjectByName(id)
    if (!obj) return null
    const w = new THREE.Box3().setFromObject(obj)
    if (w.isEmpty()) return null
    // world (Y up) back to the stage frame (Z up): x, −z, y
    return new THREE.Box3(new THREE.Vector3(w.min.x, -w.max.z, w.min.y), new THREE.Vector3(w.max.x, -w.min.z, w.max.y)).expandByScalar(0.04)
  }, [active, id, scene, project, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active || box || retry > 20) return
    const t = setTimeout(() => setRetry((r) => r + 1), 150)
    return () => clearTimeout(t)
  }, [active, box, retry])
  const c = box?.getCenter(new THREE.Vector3())
  // keep the card inside the view: on the right half of the screen it opens to the left of the object
  useFrame(({ camera }) => {
    if (!c || !box) return
    const f = new THREE.Vector3(c.x, box.max.z, -c.y).project(camera).x > 0.15
    if (f !== flip) setFlip(f)
  })
  if (!info || !box || !c) return null
  return (
    <group>
      <box3Helper args={[box, new THREE.Color('#5aa0e6')]} />
      <Html position={[c.x, c.y, box.max.z + 0.1]} style={{ pointerEvents: 'none' }} zIndexRange={[40, 30]}>
        <div className={flip ? 'hover-card flip' : 'hover-card'}>
          <div className="hc-t"><b>{info.title}</b>{info.sub ? <span className="dim"> · {info.sub}</span> : null}</div>
          <dl>{info.rows.map(([k, v, l], i) => <Fragment key={i}><dt>{k}</dt><dd className={l === 'dim' ? 'dim' : l ?? undefined}>{v}</dd></Fragment>)}</dl>
        </div>
      </Html>
    </group>
  )
}

/** Brief marker where the last object snap landed. */
/** Show time for tracking, ticked about 30 times a second while performers exist. */
const useTrackClock = create<{ t: number }>(() => ({ t: 0 }))

function Performers() {
  const performers = useStore((s) => s.project.performers) ?? []
  const t = useTrackClock((s) => s.t)
  const last = useRef(0)
  useFrame(() => {
    if (!performers.length) return
    const now = performance.now()
    if (now - last.current < 33) return
    last.current = now
    const st = showTime()
    if (Math.abs(st - useTrackClock.getState().t) > 1e-3) useTrackClock.setState({ t: st })
  })
  return <>{performers.map((pf) => {
    const at = performerAt(pf, t)
    return <group key={pf.id}>
      <group position={[at.x, at.y, 0]}>
        <mesh position={[0, 0, pf.heightM / 2]} rotation={[Math.PI / 2, 0, 0]}><capsuleGeometry args={[0.2, Math.max(0.1, pf.heightM - 0.4), 6, 12]} /><meshStandardMaterial color={pf.color} /></mesh>
        <Html center position={[0, 0, pf.heightM + 0.3]} style={{ pointerEvents: 'none' }}><span className="label3d">{pf.name}</span></Html>
      </group>
      {pf.path.length > 1 && <Line points={[...pf.path].sort((a, b) => a.t - b.t).map((k) => [k.x, k.y, 0.02] as [number, number, number])} color={pf.color} lineWidth={1.5} dashed dashSize={0.3} gapSize={0.2} />}
    </group>
  })}</>
}

function FollowFixture(props: Omit<Parameters<typeof FixtureMesh>[0], 'focus'>) {
  const pf = useStore((s) => s.project.performers?.find((x) => x.id === props.o.follow))
  const t = useTrackClock((s) => s.t)
  if (!pf) return <FixtureMesh {...props} />
  const at = performerAt(pf, t)
  const focus = { id: 'follow', kind: 'focus', name: pf.name, layer: '', pos: { ...at, z: aimHeight(props.o, pf) }, rot: { x: 0, y: 0, z: 0 } } as unknown as FocusObj
  return <FixtureMesh {...props} focus={focus} />
}

function CameraFrustums() {
  const p = useStore((s) => s.project)
  const cams = [...(p.cameras ?? []), ...p.objects.flatMap((o) => {
    if (o.kind !== 'box' || !o.cameraSymbol || o.cameraSymbol.show === false ||
      p.layers.find((layer) => layer.name === o.layer)?.visible === false || !classVisible(p, o)) return []
    const { focalMm = 12, tilt = 0 } = o.cameraSymbol
    const eye = new THREE.Vector3(0, -o.size.y * .36, o.size.z * .33).applyEuler(eulerOf(o)).add(o.pos)
    const forward = new THREE.Vector3(0, -Math.cos(tilt * Math.PI / 180), Math.sin(tilt * Math.PI / 180)).applyEuler(eulerOf(o))
    return [{ id: o.id, name: o.name, pos: eye, target: eye.clone().addScaledVector(forward, 15),
      sensor: 'b4' as const, focalMm, symbol: true }]
  })]
  return <>{cams.map((c) => {
    const f = camFov(c.sensor, c.focalMm)
    const L = Math.max(1, Math.hypot(c.target.x - c.pos.x, c.target.y - c.pos.y, c.target.z - c.pos.z))
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const fw = { x: (c.target.x - c.pos.x) / L, y: (c.target.y - c.pos.y) / L, z: (c.target.z - c.pos.z) / L }
      let rr = { x: fw.y, y: -fw.x, z: 0 }; const rl = Math.hypot(rr.x, rr.y) || 1; rr = { x: rr.x / rl, y: rr.y / rl, z: 0 }
      const up = { x: rr.y * fw.z - rr.z * fw.y, y: rr.z * fw.x - rr.x * fw.z, z: rr.x * fw.y - rr.y * fw.x }
      const hw = L * Math.tan((f.h * Math.PI) / 360) * u, hh = L * Math.tan((f.v * Math.PI) / 360) * v
      return [c.pos.x + fw.x * L + rr.x * hw + up.x * hh, c.pos.y + fw.y * L + rr.y * hw + up.y * hh, c.pos.z + fw.z * L + rr.z * hw + up.z * hh] as [number, number, number]
    })
    const P: [number, number, number] = [c.pos.x, c.pos.y, c.pos.z]
    return <group key={c.id}>
      {!('symbol' in c) && <mesh position={P}><boxGeometry args={[0.35, 0.35, 0.3]} /><meshStandardMaterial color="#c43b3b" /></mesh>}
      <Line points={[P, corners[0], corners[1], P, corners[2], corners[3], P, corners[0], corners[3], corners[2], corners[1]]} color="#e05555" lineWidth={1} />
      <Html center position={[c.pos.x, c.pos.y, c.pos.z + 0.4]} style={{ pointerEvents: 'none' }}><span className="label3d">{c.name} · {c.focalMm} mm</span></Html>
    </group>
  })}</>
}

function SfxZones() {
  const on = useStore((s) => s.showTools === 'sfx-safety')
  const project = useStore((s) => s.project)
  const rows = useMemo(() => (on ? sfxSafety(project) : []), [on, project])
  if (!on) return null
  return <>{rows.filter((r) => r.kind !== 'laser' && r.kind !== 'fog').map((r) => {
    const o = project.objects.find((x) => x.id === r.id)
    if (!o || o.kind !== 'box') return null
    const top = o.pos.z + o.size.z / 2
    const col = r.level === 'error' ? '#e04848' : '#3fbf6a'
    return <group key={r.id} position={[o.pos.x, o.pos.y, top]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, r.zone.overheadM / 2]}><cylinderGeometry args={[r.zone.sideM, r.zone.sideM, r.zone.overheadM, 32, 1, true]} /><meshBasicMaterial color={col} transparent opacity={0.16} side={2} depthWrite={false} /></mesh>
      <mesh position={[0, 0, -top + 0.02]}><ringGeometry args={[Math.max(0, r.zone.audienceM - 0.08), r.zone.audienceM, 64]} /><meshBasicMaterial color={col} side={2} /></mesh>
    </group>
  })}</>
}

function LiveLoads() {
  const cells = useLive((s) => s.cells)
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const has = Object.keys(cells).length > 0
  const a = useMemo(() => (has ? analyse(project, user) : null), [has, project, user])
  const rows = useMemo(() => (a ? checkCells(project, a, cells) : []), [a, project, cells])
  if (!a) return null
  const col = { ok: '#3fbf6a', warn: '#e0a030', alarm: '#e04848', over: '#e04848', stale: '#8a9099', unmapped: '#8a9099', waiting: '#8a9099' }
  return <>{rows.filter((r) => r.hoistId && r.kg !== undefined).map((r) => {
    const h = project.objects.find((o) => o.id === r.hoistId)!
    return <Html key={r.cellId} center position={[h.pos.x, h.pos.y, h.pos.z + 1.3]} style={{ pointerEvents: 'none' }}>
      <span className="label3d" style={{ background: col[r.status], color: '#fff', fontWeight: 600, whiteSpace: 'nowrap', padding: '1px 5px', borderRadius: 3 }}>{Math.round(r.kg!)} kg{r.diffKg !== undefined && r.status !== 'ok' ? ` (${r.diffKg > 0 ? '+' : ''}${Math.round(r.diffKg)})` : ''}</span>
    </Html>
  })}</>
}

function LiveTrackers() {
  const trackers = useLive((s) => s.trackers)
  return <>{trackers.map((t) => <group key={t.id} position={[t.pos.x, t.pos.y, t.pos.z]}>
    <mesh><sphereGeometry args={[0.12, 16, 12]} /><meshBasicMaterial color="#35c4e8" /></mesh>
    <Html center position={[0, 0, 0.3]} style={{ pointerEvents: 'none' }}><span className="label3d">{t.name}</span></Html>
  </group>)}</>
}

function GuyLines() {
  const objects = useStore((s) => s.project.objects)
  const lines: { key: string; pts: [number, number, number][] }[] = []
  for (const o of objects) {
    if (o.kind !== 'truss' || !o.guys?.length) continue
    const [a, b] = trussEnds3(o)
    const base = a.z <= b.z ? a : b, top = a.z <= b.z ? b : a
    o.guys.forEach((gy, i) => {
      const f = gy.atM !== undefined ? Math.min(1, gy.atM / o.length) : 1
      const at = { x: base.x + (top.x - base.x) * f, y: base.y + (top.y - base.y) * f, z: base.z + (top.z - base.z) * f }
      lines.push({ key: o.id + i, pts: [[at.x, at.y, at.z], [gy.anchor.x, gy.anchor.y, gy.anchor.z]] })
    })
  }
  return <>{lines.map((l) => <group key={l.key}>
    <Line points={l.pts} color="#b8bec8" lineWidth={1.5} />
    <mesh position={[l.pts[1][0], l.pts[1][1], 0.15]}><boxGeometry args={[0.5, 0.5, 0.3]} /><meshStandardMaterial color="#6b6f76" /></mesh>
  </group>)}</>
}

function DeflectedShape({ analysis }: { analysis: Analysis }) {
  const on = useStore((s) => s.showDeflected)
  const project = useStore((s) => s.project)
  const res = useMemo(() => (on ? solveFrame(project, analysis) : null), [on, project, analysis])
  if (!res || !res.members.length) return null
  // exaggerate so the largest movement shows as about 30 cm
  let max = 1e-6
  for (const m of res.shape.members) for (const q of m.points) max = Math.max(max, Math.hypot(q.d.x, q.d.y, q.d.z))
  const k = 0.3 / max
  const util = new Map(res.members.map((m) => [m.id, m.util]))
  return <group>{res.shape.members.map((m) => (
    <Line key={m.id} points={m.points.map((q) => [q.p.x + q.d.x * k, q.p.y + q.d.y * k, q.p.z + q.d.z * k] as [number, number, number])}
      color={utilColor(util.get(m.id) ?? 0)} lineWidth={3} dashed={false} depthTest={false} />
  ))}</group>
}

function SnapMarker() {
  const hint = useStore((s) => s.snapHint)
  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => useStore.getState().set({ snapHint: null }), 1600)
    return () => clearTimeout(t)
  }, [hint])
  if (!hint) return null
  return (
    <group position={[hint.pos.x, hint.pos.y, hint.pos.z]}>
      <mesh raycast={() => {}}><sphereGeometry args={[0.07, 12, 8]} /><meshBasicMaterial color="#ffd24a" depthTest={false} transparent /></mesh>
      <Html center style={{ pointerEvents: 'none' }} position={[0, 0, 0.25]}><span className="snap-tag">{hint.label}</span></Html>
    </group>
  )
}

// ---------- frame selection (F) ----------
function Framer() {
  const req = useStore((s) => s.frameReq)
  const { camera, controls, size } = useThree() as unknown as { camera: THREE.Camera & { zoom: number; updateProjectionMatrix: () => void }; controls: { target: THREE.Vector3; update: () => void } | null; size: { width: number; height: number } }
  useEffect(() => {
    if (!req || !controls) return
    const st = useStore.getState()
    const sel = st.project.objects.filter((o) => st.selection.includes(o.id))
    const list = sel.length ? sel : st.project.objects
    const box = new THREE.Box3()
    const w = (p: Vec3) => box.expandByPoint(new THREE.Vector3(p.x, p.z, -p.y)) // stage → world
    for (const o of list) {
      w(o.pos)
      if (o.kind === 'truss') trussEnds(o).forEach(w)
      if (o.kind === 'box') { w({ x: o.pos.x - o.size.x / 2, y: o.pos.y - o.size.y / 2, z: o.pos.z - o.size.z / 2 }); w({ x: o.pos.x + o.size.x / 2, y: o.pos.y + o.size.y / 2, z: o.pos.z + o.size.z / 2 }) }
    }
    if (!sel.length) for (const underlay of st.project.underlays) {
      if (!underlay.visible || !underlay.scanPoints) continue
      const points = underlay.scanPoints
      for (let i = 0; i < points.length; i += 3) {
        const point = rotZ({ x: points[i], y: points[i + 1], z: points[i + 2] }, underlay.rotation)
        w({ x: point.x + underlay.offset.x, y: point.y + underlay.offset.y, z: point.z + underlay.z })
      }
    }
    if (box.isEmpty()) return
    const c = box.getCenter(new THREE.Vector3())
    const ext = Math.max(box.getSize(new THREE.Vector3()).length(), 1.5)
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const dir = camera.position.clone().sub(controls.target).normalize()
      camera.position.copy(c.clone().add(dir.multiplyScalar(Math.max(4, ext * 1.3))))
    } else {
      camera.position.add(c.clone().sub(controls.target))
      camera.zoom = Math.max(2, Math.min(400, Math.min(size.width, size.height) / (ext * 1.25)))
      camera.updateProjectionMatrix()
    }
    controls.target.copy(c)
    controls.update()
  }, [req, controls]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

// ---------- measure (M) ----------
export const useMeasure = create<{ pts: Vec3[] }>(() => ({ pts: [] }))
export function addMeasurePoint(p: Vec3) {
  const r = (v: number) => Math.round(v * 1000) / 1000
  const q = { x: r(p.x), y: r(p.y), z: r(p.z) }
  useMeasure.setState((s) => ({ pts: s.pts.length >= 2 ? [q] : [...s.pts, q] }))
}
/** A click while drawing a seating section or an aisle. */
function addPolyPoint(q: { x: number; y: number }) {
  const st = useStore.getState(), dp = st.drawPoly
  if (!dp) return
  const pts = dp.pts
  if (dp.mode === 'aisle') {
    if (!pts.length) { st.set({ drawPoly: { ...dp, pts: [q] } }); return }
    finishPoly([pts[0], q])
    return
  }
  // a click on the first point closes the boundary
  if (pts.length >= 3 && Math.hypot(q.x - pts[0].x, q.y - pts[0].y) < 0.6) { finishPoly(pts); return }
  st.set({ drawPoly: { ...dp, pts: [...pts, q] } })
}
export function finishPoly(pts = useStore.getState().drawPoly?.pts ?? []) {
  const st = useStore.getState(), dp = st.drawPoly
  if (!dp) return
  st.set({ drawPoly: undefined, showTools: 'seating-sections' })
  if (dp.mode === 'aisle' && pts.length === 2 && dp.sectionId) {
    st.commit((p) => { const s = p.seatingSections?.find((x) => x.id === dp.sectionId); if (s) s.aisles.push({ id: uid(), a: pts[0], b: pts[1], width: 1.5 }) })
  } else if (dp.mode === 'section' && pts.length >= 3) {
    st.commit((p) => { const n = (p.seatingSections?.length ?? 0) + 1; (p.seatingSections ??= []).push(newSection(pts, `Section ${n}`, uid())) })
  }
}

/** Seating section outlines, aisles, data tags, and the boundary being drawn. */
function SectionLayer() {
  const sections = useStore((s) => s.project.seatingSections)
  const dp = useStore((s) => s.drawPoly)
  const set = useStore((s) => s.set)
  useEffect(() => {
    if (!dp) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set({ drawPoly: undefined })
      else if (e.key === 'Enter') finishPoly()
      else if (e.key === 'Backspace') set({ drawPoly: { ...dp, pts: dp.pts.slice(0, -1) } })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dp, set])
  const line = (pts: { x: number; y: number }[], z: number, closed: boolean, color: string, dashed = false) => {
    const g = new THREE.BufferGeometry().setFromPoints([...pts, ...(closed ? [pts[0]] : [])].map((q) => new THREE.Vector3(q.x, q.y, z)))
    const m = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.4, gapSize: 0.25, depthTest: false }) : new THREE.LineBasicMaterial({ color, depthTest: false })
    const l = new THREE.Line(g, m)
    if (dashed) l.computeLineDistances()
    l.renderOrder = 5
    return <primitive object={l} />
  }
  return (
    <group>
      {(sections ?? []).map((s) => {
        const c = s.boundary.reduce((a, q) => ({ x: a.x + q.x / s.boundary.length, y: a.y + q.y / s.boundary.length }), { x: 0, y: 0 })
        const z = (s.z ?? 0) + 0.03
        return <group key={s.id}>
          {s.boundary.length >= 2 && line(s.boundary, z, true, '#d7a24a')}
          {s.aisles.map((a) => <group key={a.id}>{line([a.a, a.b], z, false, '#d7a24a', true)}</group>)}
          {s.count && <Html position={[c.x, c.y, z + 0.2]} center style={{ pointerEvents: 'none' }} zIndexRange={[20, 10]}>
            <div className="section-tag"><b>{s.name}</b><span>{s.count.tables ? `${s.count.tables} tables · ` : ''}{s.count.chairs} chairs</span><span>{(s.spacingX * 1000).toFixed(0)} × {(s.spacingY * 1000).toFixed(0)} mm · {s.angle}°</span></div>
          </Html>}
        </group>
      })}
      {dp && dp.pts.length > 0 && <group>
        {dp.pts.length >= 2 && line(dp.pts, 0.05, false, '#5aa0e6')}
        {dp.pts.map((q, i) => <mesh key={i} position={[q.x, q.y, 0.05]}><sphereGeometry args={[i === 0 ? 0.18 : 0.1, 12, 8]} /><meshBasicMaterial color={i === 0 ? '#ffb020' : '#5aa0e6'} depthTest={false} /></mesh>)}
      </group>}
    </group>
  )
}

function MeasureLayer() {
  const on = useStore((s) => s.measure)
  const pts = useMeasure((s) => s.pts)
  if (!on || !pts.length) return null
  const [a, b] = pts
  const geo = b ? new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z)]) : null
  const mm = (v: number) => `${Math.round(v * 1000).toLocaleString()} mm`
  return (
    <group>
      {pts.map((p, i) => (
        <mesh key={i} position={[p.x, p.y, p.z]}>
          <sphereGeometry args={[0.06, 12, 8]} />
          <meshBasicMaterial color="#ffb020" depthTest={false} />
        </mesh>
      ))}
      {b && geo && (
        <>
          <primitive object={new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#ffb020', depthTest: false }))} />
          <Html position={[(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2]} center className="measure-lbl">
            <b>{mm(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))}</b>
            <span>ΔX {mm(b.x - a.x)} · ΔY {mm(b.y - a.y)} · ΔZ {mm(b.z - a.z)}</span>
            <span>Plan {mm(Math.hypot(b.x - a.x, b.y - a.y))}</span>
          </Html>
        </>
      )}
    </group>
  )
}

function Cameras({ view }: { view: CamView }) {
  if (view === 'persp')
    return (
      <>
        <PerspectiveCamera makeDefault position={[18, 14, 24]} fov={45} near={0.05} far={600} />
        <OrbitControls makeDefault target={[0, 3, 0]} enableDamping={false} />
      </>
    )
  // isometric: 45° azimuth, 35.264° elevation (equal foreshortening on all three axes)
  const pos: [number, number, number] = view === 'top' ? [0, 80, 0.0001] : view === 'front' ? [0, 4, 80] : view === 'iso' ? [40, 43, 40] : [80, 4, 0]
  return (
    <>
      <OrthographicCamera makeDefault position={pos} zoom={view === 'iso' ? 22 : 28} near={0.1} far={500} />
      <OrbitControls makeDefault enableRotate={false} target={view === 'top' ? [0, 0, 0] : view === 'iso' ? [0, 3, 0] : [0, 4, 0]} />
    </>
  )
}

/** Keeps `liveCamera` current for saved views, and applies camera requests from a restored view. */
function CameraSync() {
  const req = useStore((s) => s.camReq)
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera & THREE.OrthographicCamera; controls: { target: THREE.Vector3; update: () => void } | null }
  useFrame(() => {
    liveCamera.pos = [camera.position.x, camera.position.y, camera.position.z]
    if (controls) liveCamera.target = [controls.target.x, controls.target.y, controls.target.z]
    liveCamera.fov = camera.isPerspectiveCamera ? camera.fov : undefined
    liveCamera.zoom = camera.isOrthographicCamera ? camera.zoom : undefined
  })
  useEffect(() => {
    if (!req || !controls) return
    const c = req.camera
    camera.position.set(...c.pos)
    controls.target.set(...c.target)
    if (camera.isPerspectiveCamera && c.fov) camera.fov = c.fov
    if (camera.isOrthographicCamera && c.zoom) camera.zoom = c.zoom
    camera.updateProjectionMatrix()
    controls.update()
  }, [req, controls]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function Atmosphere({ mode }: { mode: string }) {
  const haze = useStore((s) => s.haze)
  const roomHaze = useRoomHaze((s) => s.density)
  const weather = useStore((s) => s.project.weather)
  if (mode === 'white-wireframe') return <color attach="background" args={['#ffffff']} />
  if (weather?.on) return <WeatherSky w={weather} roomHaze={roomHaze} />
  if (mode === 'real') return <><color attach="background" args={['#0a0b0e']} /><fogExp2 attach="fog" args={['#0d0f13']} density={0.004 + haze * 0.028 + roomHaze * .045} /></>
  if (mode === 'render') return <><color attach="background" args={['#07080a']} /><fog attach="fog" args={['#07080a']} near={(30 - haze * 20) / (1 + roomHaze * 3)} far={(110 - haze * 70) / (1 + roomHaze * 3)} /></>
  return <><color attach="background" args={['#1b1e23']} /><fogExp2 attach="fog" args={['#1b1e23']} density={roomHaze * .035} /></>
}

/** Concrete venue floor for the realistic view. */
function VenueFloor() {
  const tex = useMemo(() => { const t = TEX.concrete().clone(); t.repeat.set(40, 40); t.needsUpdate = true; return t }, [])
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
      <planeGeometry args={[240, 240]} />
      <meshStandardMaterial map={tex} roughness={0.9} metalness={0} color="#9a9a9a" />
    </mesh>
  )
}

function Lights() {
  const mode = useStore((s) => s.renderMode)
  const house = useStore((s) => s.houseLights)
  const tierShadows = TIERS[useStore((s) => s.tier)].shadows
  if (mode === 'real')
    return (
      <>
        {/* image-based light from soft "house" panels – built locally, no downloads */}
        <Environment resolution={128} frames={1} environmentIntensity={0.35 + house * 1.4}>
          <Lightformer form="rect" intensity={2.5} color="#fff4e6" scale={[30, 6, 1]} position={[0, 18, 10]} rotation-x={Math.PI / 2} />
          <Lightformer form="rect" intensity={1.2} color="#dfe8ff" scale={[20, 4, 1]} position={[-15, 8, -10]} rotation-y={Math.PI / 2} />
          <Lightformer form="rect" intensity={1.2} color="#dfe8ff" scale={[20, 4, 1]} position={[15, 8, -10]} rotation-y={-Math.PI / 2} />
          <Lightformer form="ring" intensity={0.8} color="#ffffff" scale={6} position={[0, 6, 25]} />
        </Environment>
        <hemisphereLight args={['#c8d0dc', '#202328', 0.15 + house * 0.9]} />
        <directionalLight position={[8, 22, 18]} intensity={0.3 + house * 2.4} color="#fff1dc" castShadow={tierShadows} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}
          shadow-camera-left={-25} shadow-camera-right={25} shadow-camera-top={25} shadow-camera-bottom={-25} shadow-camera-far={80} />
      </>
    )
  if (mode === 'render')
    return (
      <>
        <ambientLight intensity={0.08} />
        <hemisphereLight args={['#4a5260', '#0a0a0a', 0.15]} />
      </>
    )
  return (
    <>
      <hemisphereLight args={['#ffffff', '#3a3d42', 1.1]} />
      <directionalLight position={[10, 25, 15]} intensity={1.4} />
    </>
  )
}

function addCableWaypoint(point: RoutePoint, name?: string) {
  const store = useStore.getState()
  store.commit((p) => {
    const route = p.production?.routes?.find((r) => r.id === store.cableRoute)
    if (!route) return
    if (!route.points.length && !route.from && name) route.from = name
    else if (name && !route.to) route.to = name
    route.points.push(point)
    if (route.autoCable) route.autoCable.retained = true
  })
}

function WhiteWireframe({ groups, selection }: {
  groups: React.RefObject<Record<string, THREE.Group | null>>
  selection: string[]
}) {
  const materials = useMemo(() => ({
    normal: new THREE.MeshBasicMaterial({ color: '#242830', wireframe: true }),
    selected: new THREE.MeshBasicMaterial({ color: '#1260b0', wireframe: true })
  }), [])
  const originals = useMemo(() => new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>(), [])
  const selected = useMemo(() => new Set(selection), [selection])
  const lastGroups = useRef<(THREE.Group | null)[]>([])
  useFrame(() => {
    const entries = Object.entries(groups.current)
    lastGroups.current = entries.map(([, group]) => group)
    for (const [id, group] of entries) {
      const material = selected.has(id) ? materials.selected : materials.normal
      group?.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        if (object.material !== materials.normal && object.material !== materials.selected) originals.set(object, object.material)
        object.material = material
      })
    }
  })
  useLayoutEffect(() => () => {
    for (const group of lastGroups.current) {
      group?.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        const original = originals.get(object)
        if (original && (object.material === materials.normal || object.material === materials.selected)) object.material = original
      })
    }
    materials.normal.dispose()
    materials.selected.dispose()
  }, [materials, originals])
  return null
}

function Scene({ analysis, checkMarks, primary = true, view }: { analysis: Analysis; checkMarks: Record<string, { level: 'error' | 'warn'; text?: string }>; primary?: boolean; view: CamView }) {
  const project = useStore((s) => s.project)
  const directDrag = useStore((s) => s.directDrag)
  const measureScan = useStore((s) => s.measure)
  const { gl, camera, scene } = useThree()
  const controls = useThree((state) => state.controls) as { enabled: boolean } | null
  const drag = useRef<{ id: string; object: THREE.Group; plane: THREE.Plane; start: THREE.Vector3; origin: THREE.Vector3; ids: Set<string> } | null>(null)
  const drawingCable = useStore((s) => s.drawingCable)
  const showCables = useStore((s) => s.showCables)
  const cableRoute = useStore((s) => s.cableRoute)
  const selection = useStore((s) => s.selection)
  const select = useStore((s) => s.select)
  const placing = useStore((s) => s.placing)
  const gizmo = useStore((s) => s.gizmo)
  const setGizmo = useStore((s) => s.setGizmo)
  const transformConnected = useStore((s) => s.transformConnected)
  const rotationSnap = useStore((s) => s.rotationSnapDeg)
  const snap = useStore((s) => s.snap)
  const tier = TIERS[useStore((s) => s.tier)]
  const trussAngleStep = useStore((s) => s.ui.trussAngleStep)
  const showLabels = useStore((s) => s.showLabels) && primary
  const autoViz = useAutoViz((s) => s.running)
  const showBeams = useStore((s) => s.showBeams) || autoViz
  const heatmap = useStore((s) => s.heatmap)
  const mode = useStore((s) => s.renderMode)
  const userSpeakers = useStore((s) => s.library.userSpeakers)
  const whiteWireframe = mode === 'white-wireframe'
  const symbols2D = useStore((s) => s.ui.symbols2D) && view === 'top' && !whiteWireframe
  const live = useDmx((s) => s.live)
  const dmxFrame = useDmx((s) => (s.live ? s.frame : 0)) // re-render on new DMX frames while live
  const refs = useRef<Record<string, THREE.Group | null>>({})
  const [target, setTarget] = useState<THREE.Group | null>(null)
  const excludedPaperwork = useStore((s) => s.paperworkCaptureIds)
  const showFocusPoints = useStore((s) => s.ui.showFocusPoints)
  const isolatedIds = useStore((s) => s.isolatedIds)
  const isolated = useMemo(() => isolatedIds ? new Set(isolatedIds) : undefined, [isolatedIds])
  const layerVis = useMemo(() => Object.fromEntries(project.layers.map((l) => [l.name, l.visible])), [project.layers])
  const build = useBuildState()
  const instanced = useMemo(() => project.objects.filter((o): o is BoxObj => o.kind === 'box' && !excludedPaperwork?.has(o.id) && !!o.venueModel && !selection.includes(o.id) && !build?.hidden.has(o.id) &&
    (isolated ? isolated.has(o.id) : layerVis[o.layer] !== false && classVisible(project, o))), [project, selection, build, isolated, layerVis, excludedPaperwork])
  const focusMap = useMemo(() => Object.fromEntries(project.objects.filter((o): o is FocusObj => o.kind === 'focus').map((f) => [f.id, f])), [project.objects])

  const emitterGeometry = useFixtureEmitterGeometry(project.fixtureTypes)
  const profiles = useMemo(() => Object.fromEntries(Object.entries(project.fixtureTypes).map(([id, type]) =>
    [id, hydratedFixture(type, emitterGeometry)])), [project.fixtureTypes, emitterGeometry])
  const liveLooks = useMemo(() => {
    const looks = new Map<string, ReturnType<typeof lookFromDmx>>()
    if (live) for (const object of project.objects) {
      if (object.kind === 'fixture') looks.set(object.id, lookFromDmx(object, profiles[object.typeId]))
    }
    return looks
  }, [project.objects, profiles, live, dmxFrame])

  const lit = useMemo(() => {
    const budget = new Map<string, number>()
    if (mode !== 'render' && mode !== 'real') return budget
    const fixtures = project.objects.flatMap((o) => {
      if (o.kind !== 'fixture' || o.effectFixtureFor || build?.hidden.has(o.id) ||
        !(isolated ? isolated.has(o.id) : layerVis[o.layer] !== false && classVisible(project, o))) return []
      const intensity = liveLooks.get(o.id)?.intensity ?? (autoViz ? Math.max(.5, o.intensity) : o.intensity)
      return intensity > .05 ? [{ fixture: o, intensity }] : []
    }).sort((a, b) => b.intensity - a.intensity)
    let remaining = tier.maxSpotLights
    for (const { fixture } of fixtures) {
      if (!remaining) break
      const type = profiles[fixture.typeId]
      const count = fixtureEmitters(type, fixture.mode).length
      const offered = Math.min(remaining, count)
      budget.set(fixture.id, offered)
      remaining -= offered
    }
    return budget
  }, [project, mode, tier.maxSpotLights, profiles, build, isolated, layerVis, liveLooks, autoViz])

  const single = selection[0] ?? null
  const selectedObject = project.objects.find((o) => o.id === single)
  const trussStep = useStore((s) => s.step === 'truss')
  const crossings = useMemo(() => primary && (trussStep || selection.some((id) => project.objects.some((o) => o.id === id && o.kind === 'truss')))
    ? findCouplerCrossings(project, selection, (truss) => layerVis[truss.layer] !== false).slice(0, selection.length ? 8 : 12)
    : [], [primary, trussStep, project, selection, layerVis])
  const showTransform = primary && !!selectedObject && !isLocked(project, selectedObject) && !drawingCable && !placing && !measureScan
  const centrePivot = gizmo === 'rotate' && selectedObject?.kind === 'truss' &&
    selectedObject.piece !== 'cube' && selectedObject.piece !== 'ring' ? selectedObject.length / 2 : 0
  const pivot = useMemo(() => new THREE.Group(), [])
  const pivotOffset = useMemo(() => new THREE.Vector3(), [])
  useLayoutEffect(() => {
    if (!centrePivot || !target) return
    pivot.quaternion.copy(target.quaternion)
    pivot.position.copy(target.position).add(pivotOffset.set(centrePivot, 0, 0).applyQuaternion(target.quaternion))
  }, [centrePivot, target, selectedObject, pivot, pivotOffset])
  useEffect(() => {
    setTarget(single ? refs.current[single] ?? null : null)
  }, [single, project.objects])

  const liveRig = useRef<Set<string> | null>(null)
  const syncRigPreview = (ids: Set<string>, pose?: ReturnType<typeof rigTransform>, except?: string) => {
    for (const member of project.objects) {
      if (member.id === except || !ids.has(member.id)) continue
      const group = refs.current[member.id]
      if (!group) continue
      const next = pose ? pose(member) : member
      group.position.set(next.pos.x, next.pos.y, next.pos.z)
      const { x, y, z } = next.rot
      group.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z))
    }
  }

  const onPick = (e: ThreeEvent<PointerEvent>, id: string) => {
    if (drawingCable && e.button === 0) {
      e.stopPropagation()
      const obj = project.objects.find((o) => o.id === id)
      if (obj) addCableWaypoint({ objectId: id, pos: { ...obj.pos } }, obj.name)
      return
    }
    if (useStore.getState().drawPoly && e.button === 0) {
      e.stopPropagation()
      const sn = snap || 0.001
      addPolyPoint({ x: Math.round(e.point.x / sn) * sn, y: Math.round(-e.point.z / sn) * sn })
      return
    }
    if (placing || e.button !== 0 || liveRig.current) return
    e.stopPropagation()
    if (useStore.getState().measure) {
      if (e.button === 0) addMeasurePoint({ x: e.point.x, y: -e.point.z, z: e.point.y })
      return
    }
    if (directDrag && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const object = refs.current[id]
      const obj = project.objects.find((o) => o.id === id)
      if (object && obj && !isLocked(project, obj)) {
        const view = useStore.getState().camView
        const normal = view === 'front' || view === 'side' ? camera.getWorldDirection(new THREE.Vector3()) : new THREE.Vector3(0, 1, 0)
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, e.point)
        const start = e.ray.intersectPlane(plane, new THREE.Vector3())
        if (start) {
          const ids = transformIds(id)
          if (ids.size > 1) {
            try { assertMovable(project, ids) }
            catch (error) { useStore.getState().setStatus((error as Error).message); return }
          }
          ;(e.target as Element | null)?.setPointerCapture(e.pointerId)
          drag.current = { id, object, plane, start, origin: object.position.clone(), ids }
          if (controls) controls.enabled = false
        }
      }
    }
    const additive = e.shiftKey || e.metaKey || e.ctrlKey
    if (!directDrag || additive || !selection.includes(id)) select([id], additive)
  }

  const transformIds = (id: string) => {
    const ids = new Set(selection.includes(id) ? selection : [id])
    const connectedStarts = project.objects.filter((object) => ids.has(object.id) &&
      (transformConnected || (object.kind === 'box' && object.shape === 'i-beam')))
    if (connectedStarts.length) {
      const graph = rigConnections(project, analysis.attached)
      for (const object of connectedStarts) for (const member of connectedIds(graph, object.id)) ids.add(member)
    }
    if (!transformConnected) for (const member of project.objects) {
      if (member.trussMount && ids.has(member.trussMount.trussId)) ids.add(member.id)
    }
    return ids
  }

  const commitTransform = (object = target, id = single, moving = gizmo === 'translate') => {
    if (!object || !id) return
    const o = project.objects.find((x) => x.id === id)
    if (!o || isLocked(project, o)) return
    const r = (v: number) => Math.round(v * 1000) / 1000
    let pos = moving || centrePivot ? { x: r(object.position.x), y: r(object.position.y), z: r(object.position.z) } : o.pos
    const rot = { x: r(THREE.MathUtils.radToDeg(object.rotation.x)), y: r(THREE.MathUtils.radToDeg(object.rotation.y)), z: r(THREE.MathUtils.radToDeg(object.rotation.z)) }
    const changedPosition = pos.x !== o.pos.x || pos.y !== o.pos.y || pos.z !== o.pos.z
    if (!changedPosition && rot.x === o.rot.x && rot.y === o.rot.y && rot.z === o.rot.z) return
    const state = useStore.getState()
    {
      const ids = liveRig.current ?? transformIds(id)
      if (ids.size > 1) {
        try {
          const draft = moveRig(project, o, ids, pos, rot)
          state.commit((p) => { p.objects = draft.objects })
          state.setStatus('Transformed ' + ids.size + ' objects together.')
          if (moving && o.kind === 'truss') {
            if (!o.piece) state.checkJoins(id)
            if (!useStore.getState().joinPrompt) state.checkResize(id)
          }
        } catch (error) {
          syncRigPreview(ids)
          if (centrePivot && target) {
            pivot.quaternion.copy(target.quaternion)
            pivot.position.copy(target.position).add(pivotOffset.set(centrePivot, 0, 0).applyQuaternion(target.quaternion))
          }
          state.setStatus((error as Error).message)
        }
        return
      }
    }
    const auto = state.autoFixtureLayout
    let trussMount = moving ? undefined : o.trussMount
    if (!o.directMount && !(o.kind === 'fixture' && o.floorMounted) && (state.autoHang || (o.kind === 'fixture' && auto)) && moving && (o.kind === 'fixture' || (o.kind === 'box' && o.role === 'load'))) {
      const n = nearestTruss(project, { ...o, pos } as SceneObj, 0.6)
      if (n && (state.autoHang || n.t.id === auto?.trussId)) {
        const chord = n.t.id === o.trussMount?.trussId ? o.trussMount.chord : nearestBottomChord(n.t, n.station, pos)?.id
        if (chord) trussMount = { ...(n.t.id === o.trussMount?.trussId ? o.trussMount : undefined),
          trussId: n.t.id, chord, station: n.station }
        pos = trussMount ? chordPosition(n.t, trussMount, o) ?? n.pos : n.pos
        object.position.set(pos.x, pos.y, pos.z)
        useStore.getState().setStatus(`Hooked ${o.name} onto ${n.t.name} at ${Math.round(n.station * 1000)} mm`)
      }
    }
    if (moving && changedPosition && !trussMount) {
      const ui = useStore.getState().ui
      const any = ui.snaps.end || ui.snaps.centre || ui.snaps.chord || ui.snaps.mount
      if (any) {
        const r = snapObject(project, o, pos, ui.snaps, ui.snaps.grid ? snap : 0)
        if (r.kind !== 'grid') {
          pos = r.pos
          object.position.set(pos.x, pos.y, pos.z)
          useStore.getState().set({ snapHint: { pos: r.at, label: SNAP_LABEL[r.kind] + ' · ' + r.label }, status: `Snapped to ${r.label}` })
        }
      }
    }
    if (moving && o.kind === 'fixture' && auto && trussMount?.trussId === auto.trussId) {
      const t = project.objects.find((member): member is TrussObj => member.kind === 'truss' && member.id === auto.trussId)
      if (t) {
        try {
          const next = { ...project, objects: project.objects.map((member) => member.id === id ? { ...o, pos, trussMount } : member) }
          const ids = next.objects.filter((member) => member.kind === 'fixture' && member.trussMount?.trussId === t.id &&
            (member.id === id || member.trussMount.chord === auto.chord)).map((member) => member.id)
          const draft = validateDraft(project, arrangeFixtures(next, t, ids, auto))
          state.commit((p) => { p.objects = draft.objects })
          state.setStatus('Re-spaced ' + ids.length + ' fixtures.')
        } catch (error) {
          object.position.set(o.pos.x, o.pos.y, o.pos.z)
          state.setStatus((error as Error).message)
        }
        return
      }
    }
    if (moving && o.kind === 'fixture') {
      const conflict = blockedFixture(project, { ...o, pos })
      if (conflict) {
        object.position.set(o.pos.x, o.pos.y, o.pos.z)
        useStore.getState().setStatus('Cannot place fixture ' + o.fid + ' here. Increase pan/tilt clearance from ' + (conflict.kind === 'fixture' ? conflict.fid : conflict.name) + '.')
        return
      }
    }
    useStore.getState().updateObj(id, changedPosition ? { pos, trussMount, rot } : { rot })
    if (moving && o.kind === 'truss') {
      const current = useStore.getState()
      if (!o.piece) current.checkJoins(id)
      if (!useStore.getState().joinPrompt) current.checkResize(id)
    }
  }

  const place = (e: ThreeEvent<PointerEvent>) => {
    if (drawingCable && e.button === 0) {
      e.stopPropagation()
      const sn = snap || 0.001
      addCableWaypoint({ pos: { x: Math.round(e.point.x / sn) * sn, y: Math.round(-e.point.z / sn) * sn, z: 0 } })
      return
    }
    if (useStore.getState().drawPoly && e.button === 0) {
      e.stopPropagation()
      const sn = snap || 0.001
      addPolyPoint({ x: Math.round(e.point.x / sn) * sn, y: Math.round(-e.point.z / sn) * sn })
      return
    }
    if (useStore.getState().measure && !placing && e.button === 0) {
      e.stopPropagation()
      const sn = snap || 0.001
      addMeasurePoint({ x: Math.round(e.point.x / sn) * sn, y: Math.round(-e.point.z / sn) * sn, z: 0 })
      return
    }
    if (!placing || e.button !== 0) return
    e.stopPropagation()
    placeAt(e.point, placing, e.shiftKey)
  }

  const placeAt = (pt: THREE.Vector3, placing: Placement, keep: boolean) => {
    const st = useStore.getState()
    // World Y-up becomes stage Z-up.
    const sn = snap || 0.001
    const x = Math.round(pt.x / sn) * sn
    const y = Math.round(-pt.z / sn) * sn
    const objs: SceneObj[] = []
    const trusses = st.project.objects.filter((o): o is TrussObj => o.kind === 'truss' && isBeam(o))
    const nearestTruss = () => {
      let best: { t: TrussObj; s: number; off: number } | null = null
      for (const t of trusses) {
        const s = stationOnTruss(t, { x, y, z: t.pos.z })
        if (s.off < 1.5 && s.s >= 0 && s.s <= t.length && (!best || s.off < best.off)) best = { t, s: s.s, off: s.off }
      }
      return best
    }
    switch (placing.kind) {
      case 'truss':
        if (placing.vertical) {
          const t = makeTruss(placing.typeId, { x, y, z: 0 }, 6, `Upright ${st.project.objects.filter((o) => o.kind === 'truss' && Math.abs(o.rot.y) > 45).length + 1}`)
          t.rot = { x: 0, y: -90, z: 0 } // local +X points straight up
          objs.push(t)
        } else objs.push(makeTruss(placing.typeId, { x, y, z: 7 }, 6, `Truss ${trusses.length + 1}`))
        break
      case 'hoist': {
        const nt = nearestTruss()
        if (nt && placing.typeId !== 'tower-gs') {
          const d = rotZ({ x: nt.s, y: 0, z: 0 }, nt.t.rot.z)
          const tt = findTruss(nt.t.typeId)
          objs.push(makeHoist(placing.typeId, { x: nt.t.pos.x + d.x, y: nt.t.pos.y + d.y, z: nt.t.pos.z + tt.depth / 2 }, `H${countKind(st.project.objects, 'hoist') + 1}`, nt.t.pos.z + 3))
        } else objs.push(makeHoist(placing.typeId, { x, y, z: placing.typeId === 'tower-gs' ? 7 : 9 }, `H${countKind(st.project.objects, 'hoist') + 1}`, 12))
        break
      }
      case 'fixture': {
        const nt = nearestTruss()
        let pos = { x, y, z: 0 }
        let target: TrussObj | undefined
        let trussMount: TrussMount | undefined
        let best = 1.5
        for (const t of st.project.objects) {
          if (t.kind !== 'truss' || !(isBeam(t) || t.piece === 'ring')) continue
          const station = nt?.t.id === t.id ? nt.s : mountStation(t, { x, y, z: t.pos.z })
          const chord = nearestBottomChord(t, station, { x, y, z: t.pos.z })
          if (!chord) continue
          const mount = { trussId: t.id, chord: chord.id, station }
          const point = chordPosition(t, mount)
          if (!point) continue
          const distance = Math.hypot(x - point.x, y - point.y)
          if (distance < best) {
            best = distance
            pos = point
            target = t
            trussMount = mount
          }
        }
        const f = makeFixture(st.project, placing.typeId, pos, { position: target?.name })
        f.trussMount = trussMount
        const auto = st.autoFixtureLayout
        if (target && auto?.trussId === target.id && trussMount) {
          try {
            const ids = st.project.objects.filter((member) => member.kind === 'fixture' && member.trussMount?.trussId === auto.trussId &&
              member.trussMount.chord === auto.chord).map((member) => member.id)
            const draft = validateDraft(st.project, arrangeFixtures({ ...st.project, objects: [...st.project.objects, f] }, target, [...ids, f.id], auto))
            st.commit((p) => { p.objects = draft.objects })
            st.set({ selection: [f.id], ...(keep ? {} : { placing: undefined }), status: 'Placed fixture and re-spaced ' + (ids.length + 1) + ' fixtures.' })
          } catch (error) { st.setStatus((error as Error).message) }
          return
        }
        const conflict = blockedFixture(st.project, f)
        if (conflict) {
          st.setStatus('Fixture would interfere with ' + conflict.name + ' during pan/tilt. Choose a different position.')
          return
        }
        if (!target) f.rot = { x: 180, y: 0, z: 0 } // standing on the floor
        objs.push(f)
        break
      }
      case 'speaker': {
        const t = findSpeaker(placing.typeId, st.library.userSpeakers)
        const b = t.bumperId ? findSpeaker(t.bumperId, st.library.userSpeakers) : undefined
        const role = placing.speakerRole ?? (t.kind === 'sub' ? 'sub' : 'main')
        const fill = role === 'front-fill' || role === 'side-fill'
        const name = role === 'front-fill' ? `Front fill · ${t.model}` : role === 'side-fill' ? `Side fill · ${t.model}` : t.model
        const array = t.kind === 'line-array' && !fill
        const a = array
          ? makeArray(t.id, { x, y, z: 10 }, Math.min(10, t.maxFlownElements ?? 10), b?.weightKg ?? 50, `${name} array`)
          : makeArray(t.id, { x, y, z: 0 }, 1, 0, name)
        if (array && t.maxSplay != null) a.splays = a.splays.map((splay) => Math.min(splay, t.maxSplay!))
        a.role = role
        a.stack = !array
        objs.push(a)
        break
      }
      case 'focus':
        objs.push(makeFocus({ x, y, z: 1.7 }, `FP${countKind(st.project.objects, 'focus') + 1}`))
        break
      case 'box': {
        const model = placing.typeId.startsWith('stagebox:') ? stageBoxFor(placing.typeId.slice('stagebox:'.length)) : undefined
        if (model) {
          const box = makeBox(model.name, { x, y, z: .09 }, { x: .48, y: .3, z: .18 }, 'load', '#4e5866', 'Audio')
          box.stageIo = { modelId: model.id }
          objs.push(box)
        } else if (placing.typeId === 'amp-rack') {
          const rack = makeBox('Amp rack ' + (1 + st.project.objects.filter((o) => o.kind === 'box' && o.ampRack).length), { x, y, z: .36 },
            { x: .6, y: .65, z: .72 }, 'load', '#2d343f', 'Audio')
          rack.ampRack = { channels: 4 }
          objs.push(rack)
        } else objs.push(makeBox('Deck', { x, y, z: 0.5 }, { x: 2, y: 1, z: 1 }))
        break
      }
    }
    if (objs[0]?.kind === 'truss' && objs.length === 1) {
      const r = snapObject(st.project, objs[0], objs[0].pos, st.ui.snaps, st.ui.snaps.grid ? snap : 0)
      if (r.kind !== 'grid') { objs[0].pos = r.pos; st.set({ snapHint: { pos: r.at, label: SNAP_LABEL[r.kind] + ' · ' + r.label } }) }
    }
    st.addObjects(objs)
    if (objs[0]?.kind === 'box' && (objs[0].stageIo || objs[0].ampRack)) st.select([objs[0].id])
    if (!keep) st.set({ placing: undefined, status: `Placed ${objs[0]?.name}` })
    if (objs[0]?.kind === 'truss') { st.checkJoins(objs[0].id); if (!useStore.getState().joinPrompt) st.checkResize(objs[0].id) }
  }

  const placeRef = useRef(placeAt)
  placeRef.current = placeAt
  useEffect(() => {
    const canvas = gl.domElement
    const dragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes(PLACEMENT_MIME)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
    const drop = (event: DragEvent) => {
      const item = consumePlacement(event.dataTransfer)
      if (!item) return
      event.preventDefault()
      const bounds = canvas.getBoundingClientRect()
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(
        (event.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (event.clientY - bounds.top) / bounds.height * 2
      ), camera)
      const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      if (!point) {
        useStore.getState().setStatus('Use the top or 3D view to drop equipment onto the stage.')
        return
      }
      const store = useStore.getState()
      if ('objects' in item) {
        const origin = item.objects[0]?.pos
        if (!origin) return
        const snap = store.snap || 0.001
        const x = Math.round(point.x / snap) * snap - origin.x
        const y = Math.round(-point.z / snap) * snap - origin.y
        store.addObjects(item.objects.map((o) => ({ ...o, pos: { ...o.pos, x: o.pos.x + x, y: o.pos.y + y } })))
        store.set({ placing: undefined, status: 'Placed ' + item.objects[0].name })
      } else {
        const typeId = item.fixture ? store.addFixtureType(item.fixture) : item.placement.typeId
        placeRef.current(point, { ...item.placement, typeId }, false)
      }
    }
    canvas.addEventListener('dragover', dragOver)
    canvas.addEventListener('drop', drop)
    return () => { canvas.removeEventListener('dragover', dragOver); canvas.removeEventListener('drop', drop) }
  }, [gl, camera])

  const motion = usePreview((s) => s.motion)
  const showReadings = usePreview((s) => s.readings)
  const sweep = useMemo(() => {
    const model = project.objects.find((o) => o.id === motion?.objectId)
    return model && motion ? previewBounds(model, motion.start).union(previewBounds(model, motion.end)) : undefined
  }, [project.objects, motion])
  const lastMoved = useRef<string | undefined>(undefined)
  useFrame(() => {
    const current = usePreview.getState()
    const moving = current.motion
    if (lastMoved.current && lastMoved.current !== moving?.objectId) {
      const id = lastMoved.current
      const object = project.objects.find((o) => o.id === id)
      if (object) refs.current[id]?.position.set(object.pos.x, object.pos.y, object.pos.z)
    }
    if (moving) {
      const pos = between(moving.start, moving.end, current.fraction)
      refs.current[moving.objectId]?.position.set(pos.x, pos.y, pos.z)
    }
    lastMoved.current = moving?.objectId
  })
  const sweepCentre = sweep?.getCenter(new THREE.Vector3())
  const sweepSize = sweep?.getSize(new THREE.Vector3())
  return (
    <>
      <mesh visible={false} onPointerDown={place}>
        <planeGeometry args={[400, 400]} />
      </mesh>
      {primary && <DrawRunOverlay />}
      {whiteWireframe && <WhiteWireframe groups={refs} selection={selection} />}
      {!whiteWireframe && project.underlays.map((u) => <UnderlayMesh key={u.id} u={u} onMeasure={measureScan ? addMeasurePoint : undefined} />)}
      {(drawingCable || (!whiteWireframe && showCables)) && project.production?.routes?.map((route) => {
        if (route.points.length < 2 || excludedPaperwork?.has(route.from) || excludedPaperwork?.has(route.to) ||
          route.points.some((point) => excludedPaperwork?.has(point.objectId ?? ''))) return null
        const points = route.points.map((point) => {
          const v = routePoint(project, point)
          return [v.x, v.y, v.z + 0.015] as [number, number, number]
        })
        return <Line key={route.id} points={points} color={route.id === cableRoute ? '#f4b942' : '#45bcff'} lineWidth={2} raycast={() => {}} />
      })}
      {!whiteWireframe && <SplOverlay />}
      <SightOverlay />
      {sweepCentre && sweepSize && <mesh position={sweepCentre} raycast={() => {}}>
        <boxGeometry args={[sweepSize.x, sweepSize.y, sweepSize.z]} />
        <meshBasicMaterial color="#4eafe9" wireframe transparent opacity={.6} />
      </mesh>}
      {showReadings && project.preview?.readings?.map((reading) => <group position={[reading.pos.x, reading.pos.y, reading.pos.z]} key={reading.id}>
        <mesh raycast={() => {}}><sphereGeometry args={[.09, 8, 6]} /><meshBasicMaterial color="#55c5de" /></mesh>
        {showLabels && <Html distanceFactor={22} style={{ pointerEvents: 'none' }}><span className="label3d">{reading.name} · {reading.spl ?? '—'} dB · {reading.delayMs ?? '—'} ms</span></Html>}
      </group>)}
      {primary && <ShowDriver project={project} refs={refs} />}
      {primary && <AutoVizDriver project={project} profiles={profiles} />}
      <VenueInstances objects={instanced} lowered={build?.lowered} onPick={onPick} />
      <AudienceLayer project={project} settings={project.audience} />
      <ShowFx project={project} />
      {primary && <LuxOverlay project={project} />}
      <BeamReflections project={project} />
      {project.objects.map((o) => {
        if (excludedPaperwork?.has(o.id) || (o.kind === 'focus' && !showFocusPoints && !excludedPaperwork)) return null
        if (o.kind === 'fixture' && o.effectFixtureFor) return null
        if (isolated ? !isolated.has(o.id) : layerVis[o.layer] === false || !classVisible(project, o)) return null
        if (build?.hidden.has(o.id)) return null
        const sel = selection.includes(o.id)
        if (!sel && o.kind === 'box' && o.venueModel) return null
        let node: React.ReactNode = null
        let label: string | null = null
        switch (o.kind) {
          case 'truss': {
            const r = analysis.trusses[o.id]
            node = !whiteWireframe && heatmap && r ? <HeatTruss o={o} color={r.beam.ok && r.basis === 'none' ? '#8a93a0' : utilColor(r.beam.ok ? r.util : 2)} tier={tier} /> : <TrussMesh o={o} selected={sel} tier={tier} />
            if (heatmap && r) label = r.beam.ok ? ratingText(r) : 'UNSTABLE'
            break
          }
          case 'hoist': {
            node = <HoistMesh o={o} selected={sel} />
            const r = analysis.hoists[o.id]
            label = `${o.name}${r ? ` · ${r.loadKg.toFixed(0)} kg` : ''}`
            break
          }
          case 'fixture': {
            const type = profiles[o.typeId]
            const emitters = fixtureEmitters(type, o.mode)
            const spotCount = lit.get(o.id) ?? 0
            node = (
              o.follow ? <FollowFixture o={o} ft={type} selected={sel} tier={tier} beams={!whiteWireframe && showBeams} emitters={emitters} spotCount={spotCount} look={liveLooks.get(o.id)} />
                : <FixtureMesh o={o} ft={type} selected={sel} tier={tier} beams={!whiteWireframe && showBeams} emitters={emitters} spotCount={spotCount} focus={o.focusId ? focusMap[o.focusId] : undefined} look={liveLooks.get(o.id)} />
            )
            label = String(o.fid)
            break
          }
          case 'speaker':
            node = <SpeakerMesh o={o} selected={sel} user={userSpeakers} />
            label = o.name
            break
          case 'box':
            node = <BoxMesh o={o} selected={sel} />
            break
          case 'focus':
            node = <FocusMesh selected={sel} />
            label = o.name
            break
        }
        return (
          <group
            key={o.id}
            ref={(g) => {
              refs.current[o.id] = g
            }}
            position={[o.pos.x, o.pos.y, o.pos.z - (build?.lowered.get(o.id) ?? 0)]}
            rotation={eulerOf(o)}
            onPointerDown={(e) => onPick(e, o.id)}
            name={o.id}
            onPointerOver={HOVER_KINDS.has(o.kind) && !(o.kind === 'box' && o.role === 'deck') && primary ? (e) => { e.stopPropagation(); if (useStore.getState().hoverId !== o.id) useStore.getState().set({ hoverId: o.id }) } : undefined}
            onPointerOut={HOVER_KINDS.has(o.kind) && primary ? () => { if (useStore.getState().hoverId === o.id) useStore.getState().set({ hoverId: undefined }) } : undefined}
            onPointerMove={(e) => {
              const active = drag.current
              if (!active || active.id !== o.id) return
              e.stopPropagation()
              const pt = e.ray.intersectPlane(active.plane, new THREE.Vector3())
              if (!pt) return
              const delta = pt.sub(active.start)
              const sn = snap || .001
              const round = (v: number) => Math.round(v / sn) * sn
              active.object.position.set(round(active.origin.x + delta.x), round(active.origin.y - delta.z), round(active.origin.z + delta.y))
              if (active.ids.size > 1) syncRigPreview(active.ids, rigTransform(o, active.object.position, o.rot), o.id)
            }}
            onPointerUp={(e) => {
              const active = drag.current
              if (!active || active.id !== o.id) return
              e.stopPropagation()
              drag.current = null
              if (controls) controls.enabled = true
              ;(e.target as Element | null)?.releasePointerCapture(e.pointerId)
              if (!active.object.position.equals(active.origin)) commitTransform(active.object, active.id, true)
            }}
            onLostPointerCapture={() => {
              if (drag.current?.id !== o.id) return
              syncRigPreview(drag.current.ids)
              drag.current = null
              if (controls) controls.enabled = true
            }}
          >
            {node}
            {symbols2D && (o.kind === 'truss' || o.kind === 'fixture') && <PlanSymbol o={o} ft={o.kind === 'fixture' ? project.fixtureTypes[o.typeId] : undefined} color={sel ? '#ffffff' : o.kind === 'truss' ? '#e6b450' : '#6fb4f2'} />}
            {showTransform && single === o.id && <Html
              position={[o.kind === 'truss' && o.piece !== 'ring' && o.piece !== 'cube' ? o.length / 2 : 0, 0, 0]}
              zIndexRange={[25, 21]}>
              <div className="object-transform" role="group" aria-label="Selected object transform"
                onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}>
                <button type="button" className="btn small" aria-pressed={!directDrag && gizmo === 'translate'}
                  title="Drag an X, Y or Z arrow to move" onClick={() => setGizmo('translate')}>Move</button>
                <button type="button" className="btn small" aria-pressed={!directDrag && gizmo === 'rotate'}
                  title="Drag an X, Y or Z ring to turn in place" onClick={() => setGizmo('rotate')}>Rotate</button>
                <span className="transform-axes" aria-label="Local axes"><b>X</b><b>Y</b><b>Z</b></span>
              </div>
            </Html>}
            {checkMarks[o.id] && <Html position={[0, 0, o.kind === 'box' ? o.size.z / 2 + .15 : .45]} center
              className={'check-mark ' + checkMarks[o.id].level + (checkMarks[o.id].text ? ' has-details' : '')} zIndexRange={[20, 11]}>
              <span title={checkMarks[o.id].text}>{checkMarks[o.id].level === 'error' ? 'Error' : 'Warning'}</span>
            </Html>}
            {showLabels && label && project.objects.length < 600 && (
              <Html position={[0, 0, o.kind === 'hoist' ? 0.6 : o.kind === 'fixture' ? 0.15 : 0.3]} center className={`lbl lbl-${o.kind}${sel ? ' sel' : ''}`} zIndexRange={[10, 0]}>
                {label}
              </Html>
            )}
          </group>
        )
      })}
      {!placing && !drawingCable && crossings.map((crossing) => <Html key={crossing.first.id + ':' + crossing.second.id}
        position={crossing.crossing.point.clone().add(new THREE.Vector3(0, 0, .12))} center zIndexRange={[29, 26]}>
        <button className="btn small primary" title={crossing.first.name + " / " + crossing.second.name} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
          event.stopPropagation()
          useStore.getState().openCouplerFit(crossing.first.id, crossing.second.id)
        }}>{crossing.crossing.kind === 'fixed' ? 'Fit 90° coupler' : 'Fit swivel coupler'}</button>
      </Html>)}
      {primary && <SnapMarker />}
      {primary && <DeflectedShape analysis={analysis} />}
      <GuyLines />
      <LiveTrackers />
      {project.trussCouplers?.map((joint) => {
        const check = inspectCoupler(project, joint)
        if (!check.a || layerVis[check.first?.layer ?? ''] === false) return null
        const color = check.issues.length ? '#ef6b53' : '#7bcce8'
        return <group key={joint.id}>
          {check.b && <Line points={[check.a, check.b]} color={color} lineWidth={2} raycast={() => {}} />}
          {([ [check.a, check.u], [check.b, check.v] ] as const).map(([point, axis], index) => point && axis &&
            <mesh key={index} position={point} quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis)} raycast={() => {}}>
              <torusGeometry args={[.034, .009, 8, 18]} />
              <meshBasicMaterial color={color} />
            </mesh>)}

        </group>
      })}
      <LoadPathOverlay analysis={analysis} />
      {primary && <UnresolvedOverlay analysis={analysis} />}
      <Performers />
      <CameraFrustums />
      <SfxZones />
      <LiveLoads />
      <KineticArrays />
      {primary && <HoverCard />}
      {project.objects.map((o) => (o.kind === 'hoist' && !excludedPaperwork?.has(o.id) && !build?.hidden.has(o.id) ? <BridleLines key={'b' + o.id} o={o} /> : null))}
      {showTransform && !directDrag && target && (centrePivot > 0 ? <primitive object={pivot} /> : null)}
      {showTransform && !directDrag && target && createPortal(
        <TransformControls
          domElement={gl.domElement}
          object={centrePivot ? pivot : target}
          mode={gizmo}
          space="local"
          translationSnap={useStore.getState().ui.snaps.grid ? snap || null : null}
          rotationSnap={(selectedObject?.kind === 'truss' && trussAngleStep ? THREE.MathUtils.degToRad(trussAngleStep) : rotationSnap ? THREE.MathUtils.degToRad(rotationSnap) : null)}
          size={0.8}
          onMouseDown={() => {
            if (!selectedObject) return
            const ids = transformIds(selectedObject.id)
            if (ids.size < 2) return
            try { assertMovable(project, ids); liveRig.current = ids }
            catch { /* The commit reports the fixed support and restores the selected object. */ }
          }}
          onObjectChange={() => {
            if (centrePivot) {
              target.quaternion.copy(pivot.quaternion)
              target.position.copy(pivot.position).sub(pivotOffset.set(centrePivot, 0, 0).applyQuaternion(pivot.quaternion))
            }
            if (liveRig.current && selectedObject) {
              const pose = rigTransform(selectedObject, target.position, {
                x: THREE.MathUtils.radToDeg(target.rotation.x), y: THREE.MathUtils.radToDeg(target.rotation.y),
                z: THREE.MathUtils.radToDeg(target.rotation.z)
              })
              syncRigPreview(liveRig.current, pose, selectedObject.id)
            }
          }}
          onMouseUp={() => {
            commitTransform()
            liveRig.current = null
          }}
        />, scene
      )}
    </>
  )
}

function HeatTruss({ o, color, tier }: { o: TrussObj; color: string; tier: (typeof TIERS)['low'] }) {
  return (
    <group>
      <TrussMesh o={o} selected={false} tier={tier} />
      <mesh position={[o.length / 2, 0, 0]}>
        <boxGeometry args={[o.length, findTruss(o.typeId).depth * 1.05, findTruss(o.typeId).depth * 1.05]} />
        <meshBasicMaterial color={color} transparent opacity={0.45} depthWrite={false} />
      </mesh>
    </group>
  )
}

function countKind(objs: SceneObj[], k: SceneObj['kind']) {
  return objs.filter((o) => o.kind === k).length
}

/** Seat discs coloured by sightline result (one instanced mesh, so thousands of seats stay cheap). */
function SightOverlay() {
  const sight = useStore((s) => s.sightShade)
  const kills = useStore((s) => s.killShade)
  const shade = kills ?? sight
  const colourOf = (id: string) => kills ? STATUS_COLOURS[kills[id]] : SIGHT_COLOURS[sight![id]]
  const project = useStore((s) => s.project)
  const mesh = useRef<THREE.InstancedMesh>(null)
  const seats = useMemo(() => shade ? project.objects.filter((o) => o.kind === 'box' && shade[o.id]) as Extract<SceneObj, { kind: 'box' }>[] : [], [shade, project.objects])
  const geo = useMemo(() => { const g = new THREE.CylinderGeometry(0.5, 0.5, 0.02, 16); g.rotateX(Math.PI / 2); return g }, [])
  useLayoutEffect(() => {
    const m = mesh.current
    if (!m || !shade) return
    const mat = new THREE.Matrix4(), col = new THREE.Color()
    seats.forEach((o, i) => {
      const d = Math.max(0.3, Math.min(o.size.x, o.size.y) * 0.9)
      mat.makeScale(d, d, 1).setPosition(o.pos.x, o.pos.y, o.pos.z + o.size.z / 2 + 0.04)
      m.setMatrixAt(i, mat)
      m.setColorAt(i, col.set(colourOf(o.id)))
    })
    m.count = seats.length
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [seats, shade])
  if (!shade || !seats.length) return null
  return <instancedMesh key={seats.length} ref={mesh} args={[geo, undefined, seats.length]} raycast={() => {}}>
    <meshBasicMaterial toneMapped={false} />
  </instancedMesh>
}

function SightLegend() {
  const shade = useStore((s) => s.sightShade)
  const kills = useStore((s) => s.killShade)
  const set = useStore((s) => s.set)
  if (kills) {
    const n: Partial<Record<SeatStatus, number>> = {}
    for (const k of Object.values(kills)) n[k] = (n[k] ?? 0) + 1
    return <div style={{ position: 'absolute', right: 8, bottom: 8, background: 'rgba(20,23,28,.9)', border: '1px solid var(--line)', padding: '6px 8px', fontSize: 10.5, borderRadius: 3 }}>
      <div style={{ marginBottom: 3, color: 'var(--text-dim)' }}>Seat status</div>
      {(Object.keys(STATUS_LABEL) as SeatStatus[]).filter((k) => n[k]).map((k) => <div key={k}><span className="sight-dot" style={{ background: STATUS_COLOURS[k] }} />{STATUS_LABEL[k]} · {n[k]}</div>)}
      <button className="btn small" style={{ marginTop: 4 }} onClick={() => set({ killShade: undefined })}>Clear</button>
    </div>
  }
  if (!shade) return null
  const n = { clear: 0, poor: 0, partial: 0, blocked: 0 }
  for (const k of Object.values(shade)) n[k]++
  const label = { clear: 'Clear', poor: 'Poor angle', partial: 'Partly blocked', blocked: 'Blocked' }
  return <div style={{ position: 'absolute', right: 8, bottom: 8, background: 'rgba(20,23,28,.9)', border: '1px solid var(--line)', padding: '6px 8px', fontSize: 10.5, borderRadius: 3 }}>
    <div style={{ marginBottom: 3, color: 'var(--text-dim)' }}>Sightlines</div>
    {(Object.keys(n) as (keyof typeof n)[]).map((k) => <div key={k}><span className="sight-dot" style={{ background: SIGHT_COLOURS[k] }} />{label[k]} · {n[k]}</div>)}
    <button className="btn small" style={{ marginTop: 4 }} onClick={() => set({ sightShade: undefined })}>Clear</button>
  </div>
}
