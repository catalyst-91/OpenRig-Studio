import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber'
import { create } from 'zustand'
import type { Vec3 } from '../lib/types'
import { Environment, Lightformer, Grid, Html, OrbitControls, OrthographicCamera, PerspectiveCamera, PerformanceMonitor, TransformControls } from '@react-three/drei'
import * as THREE from 'three'
import { useStore, makeTruss, makeHoist, makeFixture, makeArray, makeBox, makeFocus } from '../lib/store'
import type { SceneObj, TrussObj, FocusObj } from '../lib/types'
import { TIERS, stepTier } from '../engine/perf'
import { BoxMesh, BridleLines, FixtureMesh, FocusMesh, HoistMesh, SpeakerMesh, TrussMesh, eulerOf } from './meshes'
import { findSpeaker, findTruss } from '../library/builtin'
import { stationOnTruss, rotZ, trussEnds, type Analysis } from '../engine/analysis'
import { useDmx, lookFromDmx } from '../lib/dmx'
import { UnderlayMesh } from './media'
import { TEX } from './setMeshes'
import { nearestTruss } from '../engine/hang'
import { isBeam } from '../engine/joints'
import { SplOverlay, SplLegend } from '../panels/AudioTools'

let glRef: THREE.WebGLRenderer | null = null
let sceneRef: THREE.Scene | null = null
let camRef: THREE.Camera | null = null
export function captureViewport(): string | null {
  if (!glRef || !sceneRef || !camRef) return null
  glRef.render(sceneRef, camRef)
  return glRef.domElement.toDataURL('image/png')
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

export function Viewport3D({ analysis, paused = false }: { analysis: Analysis; paused?: boolean }) {
  const tierName = useStore((s) => s.tier)
  const tierAuto = useStore((s) => s.tierAuto)
  const set = useStore((s) => s.set)
  const tier = TIERS[tierName]
  const camView = useStore((s) => s.camView)
  const renderMode = useStore((s) => s.renderMode)
  const [fps, setFps] = useState(0)

  return (
    <div className="viewport">
      <Canvas
        key={`${tier.antialias}`}
        frameloop={paused ? 'never' : 'always'}
        shadows={tier.shadows && (renderMode === 'render' || renderMode === 'real') ? 'percentage' : false}
        dpr={tier.dpr}
        gl={{ antialias: tier.antialias, preserveDrawingBuffer: true, toneMapping: renderMode === 'render' || renderMode === 'real' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping }}
        onPointerMissed={(e) => e.button === 0 && !useStore.getState().placing && !useStore.getState().measure && set({ selection: [] })}
      >
        <Capture />
        <PerformanceMonitor
          flipflops={3}
          onChange={({ fps: f }) => setFps(Math.round(f))}
          onDecline={() => tierAuto && set({ tier: stepTier(useStore.getState().tier, -1), status: 'Auto-optimise: lowered render quality to keep the view smooth' })}
          onIncline={() => {
            const m = useStore.getState().machine
            const cur = useStore.getState().tier
            if (tierAuto && m && ['low', 'medium', 'high', 'ultra'].indexOf(cur) < ['low', 'medium', 'high', 'ultra'].indexOf(m.tier)) set({ tier: stepTier(cur, 1) })
          }}
        />
        <Atmosphere mode={renderMode} />
        <Cameras view={camView} />
        <Framer />
        <Lights />
        {renderMode !== 'real' && (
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
          <group rotation={[-Math.PI / 2, 0, 0]}>
            <Scene analysis={analysis} />
            <MeasureLayer />
          </group>
        </Suspense>
      </Canvas>
      <SplLegend />
      <div className="viewport-hud">
        <span>{tierName.toUpperCase()}{tierAuto ? ' · auto' : ''}</span>
        <span>{fps ? `${fps} fps` : ''}</span>
      </div>
    </div>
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
    if (!list.length) return
    const box = new THREE.Box3()
    const w = (p: Vec3) => box.expandByPoint(new THREE.Vector3(p.x, p.z, -p.y)) // stage → world
    for (const o of list) {
      w(o.pos)
      if (o.kind === 'truss') trussEnds(o).forEach(w)
      if (o.kind === 'box') { w({ x: o.pos.x - o.size.x / 2, y: o.pos.y - o.size.y / 2, z: o.pos.z - o.size.z / 2 }); w({ x: o.pos.x + o.size.x / 2, y: o.pos.y + o.size.y / 2, z: o.pos.z + o.size.z / 2 }) }
    }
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
  }, [req]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

// ---------- measure (M) ----------
export const useMeasure = create<{ pts: Vec3[] }>(() => ({ pts: [] }))
export function addMeasurePoint(p: Vec3) {
  const r = (v: number) => Math.round(v * 1000) / 1000
  const q = { x: r(p.x), y: r(p.y), z: r(p.z) }
  useMeasure.setState((s) => ({ pts: s.pts.length >= 2 ? [q] : [...s.pts, q] }))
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

function Cameras({ view }: { view: 'persp' | 'top' | 'front' | 'side' }) {
  if (view === 'persp')
    return (
      <>
        <PerspectiveCamera makeDefault position={[18, 14, 24]} fov={45} near={0.05} far={600} />
        <OrbitControls makeDefault target={[0, 3, 0]} enableDamping={false} />
      </>
    )
  const pos: [number, number, number] = view === 'top' ? [0, 80, 0.0001] : view === 'front' ? [0, 4, 80] : [80, 4, 0]
  return (
    <>
      <OrthographicCamera makeDefault position={pos} zoom={28} near={0.1} far={500} />
      <OrbitControls makeDefault enableRotate={false} target={view === 'top' ? [0, 0, 0] : [0, 4, 0]} />
    </>
  )
}

function Atmosphere({ mode }: { mode: string }) {
  const haze = useStore((s) => s.haze)
  if (mode === 'real') return <><color attach="background" args={['#0a0b0e']} /><fogExp2 attach="fog" args={['#0d0f13', 0.004 + haze * 0.028]} /></>
  if (mode === 'render') return <><color attach="background" args={['#07080a']} /><fog attach="fog" args={['#07080a', 30 - haze * 20, 110 - haze * 70]} /></>
  return <color attach="background" args={['#1b1e23']} />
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

function Scene({ analysis }: { analysis: Analysis }) {
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const select = useStore((s) => s.select)
  const placing = useStore((s) => s.placing)
  const gizmo = useStore((s) => s.gizmo)
  const snap = useStore((s) => s.snap)
  const tier = TIERS[useStore((s) => s.tier)]
  const showLabels = useStore((s) => s.showLabels)
  const showBeams = useStore((s) => s.showBeams)
  const heatmap = useStore((s) => s.heatmap)
  const mode = useStore((s) => s.renderMode)
  const userSpeakers = useStore((s) => s.library.userSpeakers)
  const live = useDmx((s) => s.live)
  useDmx((s) => (s.live ? s.frame : 0)) // re-render on new DMX frames while live
  const refs = useRef<Record<string, THREE.Group | null>>({})
  const [target, setTarget] = useState<THREE.Group | null>(null)
  const layerVis = useMemo(() => Object.fromEntries(project.layers.map((l) => [l.name, l.visible])), [project.layers])
  const focusMap = useMemo(() => Object.fromEntries(project.objects.filter((o): o is FocusObj => o.kind === 'focus').map((f) => [f.id, f])), [project.objects])

  const lit = useMemo(() => {
    // pick the brightest fixtures to receive real light sources (budget from tier)
    if (mode !== 'render' && mode !== 'real') return new Set<string>()
    const fx = project.objects.filter((o) => o.kind === 'fixture' && o.intensity > 0.05) as Extract<SceneObj, { kind: 'fixture' }>[]
    return new Set(fx.sort((a, b) => b.intensity - a.intensity).slice(0, tier.maxSpotLights).map((f) => f.id))
  }, [project.objects, mode, tier.maxSpotLights])

  const single = selection.length === 1 ? selection[0] : null
  useEffect(() => {
    setTarget(single ? refs.current[single] ?? null : null)
  }, [single, project.objects])

  const onPick = (e: ThreeEvent<PointerEvent>, id: string) => {
    if (placing) return
    e.stopPropagation()
    if (useStore.getState().measure) {
      if (e.button === 0) addMeasurePoint({ x: e.point.x, y: -e.point.z, z: e.point.y })
      return
    }
    select([id], e.shiftKey || e.metaKey || e.ctrlKey)
  }

  const commitTransform = () => {
    if (!target || !single) return
    const o = project.objects.find((x) => x.id === single)
    if (!o || o.locked) return
    const r = (v: number) => Math.round(v * 1000) / 1000
    let pos = { x: r(target.position.x), y: r(target.position.y), z: r(target.position.z) }
    if (useStore.getState().autoHang && gizmo === 'translate' && (o.kind === 'fixture' || (o.kind === 'box' && o.role === 'load'))) {
      const n = nearestTruss(project, { ...o, pos } as SceneObj, 0.6)
      if (n) {
        pos = n.pos
        target.position.set(pos.x, pos.y, pos.z)
        useStore.getState().setStatus(`Hooked ${o.name} onto ${n.t.name} at ${Math.round(n.station * 1000)} mm`)
      }
    }
    useStore.getState().updateObj(single, {
      pos,
      rot: { x: r((target.rotation.x * 180) / Math.PI), y: r((target.rotation.y * 180) / Math.PI), z: r((target.rotation.z * 180) / Math.PI) }
    } as Partial<SceneObj>)
    if (o.kind === 'truss' && o.piece !== 'cube') useStore.getState().checkJoins(single)
  }

  const place = (e: ThreeEvent<PointerEvent>) => {
    if (useStore.getState().measure && !placing && e.button === 0) {
      e.stopPropagation()
      const sn = snap || 0.001
      addMeasurePoint({ x: Math.round(e.point.x / sn) * sn, y: Math.round(-e.point.z / sn) * sn, z: 0 })
      return
    }
    if (!placing || e.button !== 0) return
    e.stopPropagation()
    const st = useStore.getState()
    const pt = e.point.clone()
    // e.point is world (Y-up); convert to stage (Z-up)
    const x = Math.round(pt.x / snap) * snap
    const y = Math.round(-pt.z / snap) * snap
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
        if (nt) {
          const d = rotZ({ x: nt.s, y: 0, z: 0 }, nt.t.rot.z)
          const tt = findTruss(nt.t.typeId)
          pos = { x: nt.t.pos.x + d.x, y: nt.t.pos.y + d.y, z: nt.t.pos.z - tt.depth / 2 }
        }
        const f = makeFixture(st.project, placing.typeId, pos, { position: nt?.t.name })
        if (!nt) f.rot = { x: 180, y: 0, z: 0 } // standing on the floor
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
          ? makeArray(t.id, { x, y, z: 10 }, 10, b?.weightKg ?? 50, `${name} array`)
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
      case 'box':
        objs.push(makeBox('Deck', { x, y, z: 0.5 }, { x: 2, y: 1, z: 1 }))
        break
    }
    st.addObjects(objs)
    if (!e.shiftKey) st.set({ placing: undefined, status: `Placed ${objs[0]?.name}` })
    if (objs[0]?.kind === 'truss') st.checkJoins(objs[0].id)
  }

  return (
    <>
      <mesh visible={false} onPointerDown={place}>
        <planeGeometry args={[400, 400]} />
      </mesh>
      {project.underlays.map((u) => <UnderlayMesh key={u.id} u={u} />)}
      <SplOverlay />
      {project.objects.map((o) => {
        if (layerVis[o.layer] === false) return null
        const sel = selection.includes(o.id)
        let node: React.ReactNode = null
        let label: string | null = null
        switch (o.kind) {
          case 'truss': {
            const r = analysis.trusses[o.id]
            node = heatmap && r ? <HeatTruss o={o} color={utilColor(r.beam.ok ? r.util : 2)} tier={tier} /> : <TrussMesh o={o} selected={sel} tier={tier} />
            if (heatmap && r) label = r.beam.ok ? `${Math.round(r.util * 100)}%` : 'UNSTABLE'
            break
          }
          case 'hoist': {
            node = <HoistMesh o={o} selected={sel} />
            const r = analysis.hoists[o.id]
            label = `${o.name}${r ? ` · ${r.loadKg.toFixed(0)} kg` : ''}`
            break
          }
          case 'fixture':
            node = (
              <FixtureMesh o={o} ft={project.fixtureTypes[o.typeId]} selected={sel} tier={tier} beams={showBeams} realLight={lit.has(o.id)} focus={o.focusId ? focusMap[o.focusId] : undefined} look={live ? lookFromDmx(o, project.fixtureTypes[o.typeId]) : null} />
            )
            label = String(o.fid)
            break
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
            position={[o.pos.x, o.pos.y, o.pos.z]}
            rotation={eulerOf(o)}
            onPointerDown={(e) => onPick(e, o.id)}
          >
            {node}
            {showLabels && label && project.objects.length < 600 && (
              <Html position={[0, 0, o.kind === 'hoist' ? 0.6 : o.kind === 'fixture' ? 0.15 : 0.3]} center className={`lbl lbl-${o.kind}${sel ? ' sel' : ''}`} zIndexRange={[10, 0]}>
                {label}
              </Html>
            )}
          </group>
        )
      })}
      {project.objects.map((o) => (o.kind === 'hoist' ? <BridleLines key={'b' + o.id} o={o} /> : null))}
      {target && single && !project.objects.find((o) => o.id === single)?.locked && (
        <TransformControls
          object={target}
          mode={gizmo}
          translationSnap={snap || null}
          rotationSnap={gizmo === 'rotate' ? Math.PI / 36 : null}
          size={0.8}
          onMouseUp={commitTransform}
        />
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
