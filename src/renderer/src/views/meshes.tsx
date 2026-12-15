import { fixtureRenderModel } from '../library/customModels'
import { useFixturePreview } from '../lib/fixturePreview'
import { isSurfBar, type FixtureEmitter } from '../library/fixtureEmitters'
import { PatchEquipmentMesh } from './PatchEquipmentMesh'
import { useAutoViz } from '../lib/autoViz'
import { useRoomHaze } from '../lib/roomHaze'
import { triangularCornerLines } from '../engine/joints'
import { VenueModelMesh } from './VenueInstances'
import { CustomModel, type CustomFixtureTilt } from './CustomModel'
import { ledCutoutGeometry } from './ledGeometry'
import { sectionChords } from '../engine/trussChords'
import { SCREEN_ATTACHMENTS } from '../engine/projectionMount'
import { SetPieceMesh } from './setMeshes'
import { useStore } from '../lib/store'
import { useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { BeamCone, fxOffset, maskTexture } from './Beam'
import { surfaceBelow } from '../engine/conflicts'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BoxObj, FixtureObj, FixtureType, FocusObj, HoistObj, SceneObj, SpeakerArrayObj, SpeakerType, TrussObj, Vec3 } from '../lib/types'
import { findHoist, findTruss } from '../library/builtin'
import { arrayGeometry } from '../engine/analysis'
import type { TierSettings } from '../engine/perf'
import { rad } from '../engine/rigmath'
import type { LiveLook } from '../lib/dmx'
import { ProjectionMesh } from './ProjectionMesh'
import { ScreenFace } from './media'
import { Co2RgbMesh, SfxMesh } from './sfxMeshes'
import { fxClock, useShowFrame } from '../lib/showPlayback'

const D2R = Math.PI / 180
const SEL = '#f0a020'

// ---------- shared materials ----------
const mats = {
  alu: new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 0.75, roughness: 0.35 }),
  tie: new THREE.MeshStandardMaterial({ color: '#111214', roughness: 0.8 }),
  black: new THREE.MeshStandardMaterial({ color: '#1d1f23', metalness: 0.3, roughness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2e33', metalness: 0.2, roughness: 0.7 }),
  chain: new THREE.MeshStandardMaterial({ color: '#8d8f93', metalness: 0.8, roughness: 0.4 }),
  hoist: new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.4, roughness: 0.5 }),
  sel: new THREE.MeshStandardMaterial({ color: SEL, emissive: SEL, emissiveIntensity: 0.35 }),
  lens: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1 })
}

function cyl(a: THREE.Vector3, b: THREE.Vector3, r: number, seg: number) {
  const len = a.distanceTo(b)
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true)
  g.translate(0, len / 2, 0)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  g.applyQuaternion(q)
  g.translate(a.x, a.y, a.z)
  return g
}

const trussCache = new Map<string, THREE.BufferGeometry>()
export function trussGeometry(typeId: string, L: number, detail: TierSettings['trussDetail'], seg: number) {
  const key = `${typeId}|${L.toFixed(3)}|${detail}|${seg}`
  const hit = trussCache.get(key)
  if (hit) return hit
  const t = findTruss(typeId)
  const s = t.chordSpacing / 2
  let g: THREE.BufferGeometry
  if (detail === 'box' && t.shape !== 'tri' && t.shape !== 'pole') {
    g = new THREE.BoxGeometry(L, t.width ?? t.depth, t.depth)
    g.translate(L / 2, 0, 0)
  } else {
    const parts: THREE.BufferGeometry[] = []
    const all = sectionChords(t)
    const chords = all.filter((c) => c.id !== 'bottom-centre').map(({ y, z }) => [y, z])
    for (const { y, z } of all) parts.push(cyl(new THREE.Vector3(0, y, z), new THREE.Vector3(L, y, z), t.chordD / 2, seg))
    if (detail === 'full' && t.shape !== 'pole') {
      const bay = Math.max(t.chordSpacing, 0.25)
      const n = Math.max(1, Math.round(L / bay))
      const step = L / n
      if (t.fifthChord) for (let i = 0; i <= n; i++) {
        const x = i * step
        parts.push(cyl(new THREE.Vector3(x, -s, -s), new THREE.Vector3(x, s, -s), t.braceD / 2, Math.max(4, seg - 4)))
      }
      for (let f = 0; f < chords.length; f++) {
        const [y1, z1] = chords[f]
        const [y2, z2] = chords[(f + 1) % chords.length]
        if (t.shape === 'ladder' && f === 1) break
        for (let i = 0; i < n; i++) {
          const x0 = i * step, x1 = (i + 1) * step
          const flip = (i + f) % 2 === 0
          parts.push(cyl(new THREE.Vector3(x0, flip ? y1 : y2, flip ? z1 : z2), new THREE.Vector3(x1, flip ? y2 : y1, flip ? z2 : z1), t.braceD / 2, Math.max(4, seg - 4)))
        }
      }
    }
    g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!
    parts.forEach((p) => p.dispose())
  }
  trussCache.set(key, g)
  return g
}

export function eulerOf(o: { rot: Vec3 }) {
  return new THREE.Euler(o.rot.x * D2R, o.rot.y * D2R, o.rot.z * D2R, 'XYZ')
}

// ---------- truss ----------
const cubeCache = new Map<string, THREE.BufferGeometry>()
/** Corner cube / junction block: chords on all 12 edges plus solid corner plates. */
export function cubeGeometry(typeId: string, seg: number) {
  const key = `${typeId}|${seg}`
  const hit = cubeCache.get(key)
  if (hit) return hit
  const t = findTruss(typeId)
  const h = t.chordSpacing / 2
  const L = t.depth
  const parts: THREE.BufferGeometry[] = []
  const xs = [L / 2 - h, L / 2 + h]
  const c = [-h, h]
  for (const y of c) for (const z of c) parts.push(cyl(new THREE.Vector3(xs[0], y, z), new THREE.Vector3(xs[1], y, z), t.chordD / 2, seg))
  for (const x of xs) for (const z of c) parts.push(cyl(new THREE.Vector3(x, -h, z), new THREE.Vector3(x, h, z), t.chordD / 2, seg))
  for (const x of xs) for (const y of c) parts.push(cyl(new THREE.Vector3(x, y, -h), new THREE.Vector3(x, y, h), t.chordD / 2, seg))
  for (const x of xs) for (const y of c) for (const z of c) {
    const b = new THREE.BoxGeometry(t.chordD * 1.3, t.chordD * 1.3, t.chordD * 1.3)
    b.translate(x, y, z)
    parts.push(b)
  }
  for (const x of xs) parts.push(cyl(new THREE.Vector3(x, -h, -h), new THREE.Vector3(x, h, h), t.braceD / 2, seg))
  for (const z of c) parts.push(cyl(new THREE.Vector3(xs[0], -h, z), new THREE.Vector3(xs[1], h, z), t.braceD / 2, seg))
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!
  parts.forEach((p) => p.dispose())
  cubeCache.set(key, g)
  return g
}

export function ringTrussGeometry(typeId: string, diameter: number, detail: TierSettings['trussDetail'], segments: number) {
  const section = findTruss(typeId)
  const radius = diameter / 2
  const bays = Math.max(12, Math.min(128, Math.ceil(Math.PI * diameter / 0.4)))
  const profiles = sectionChords(section, true)
  const chords = profiles.filter((c) => c.id !== 'bottom-centre').map(({ y, z }) => [y, z])
  const parts: THREE.BufferGeometry[] = profiles.map(({ y, z }) => new THREE.TorusGeometry(radius + y, section.chordD / 2, Math.max(4, segments), bays * 2).translate(0, 0, z))
  if (detail === 'full') {
    function point(index: number, [offset, z]: number[]) {
      const angle = index / bays * Math.PI * 2
      return new THREE.Vector3((radius + offset) * Math.cos(angle), (radius + offset) * Math.sin(angle), z)
    }
    for (let i = 0; i < bays; i++) {
      for (let side = 0; side < chords.length; side++) {
        const from = point(i, chords[side])
        const to = point(i + 1, chords[(side + 1) % chords.length])
        const direction = to.clone().sub(from)
        const brace = new THREE.CylinderGeometry(section.braceD / 2, section.braceD / 2, direction.length(), Math.max(4, segments))
        brace.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()))
        brace.translate(...from.lerp(to, 0.5).toArray())
        parts.push(brace)
      }
    }
  }
  const combined = mergeGeometries(parts)!
  parts.forEach((part) => part.dispose())
  return combined
}

function triangularCornerGeometry(o: TrussObj, segments: number) {
  const type = findTruss(o.typeId)
  const lines = triangularCornerLines(o)
  const tube = (from: Vec3, to: Vec3, radius: number) => cyl(
    new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(to.x, to.y, to.z), radius, segments)
  const parts: THREE.BufferGeometry[] = lines.flatMap((line, index) => line.slice(1).map((to, i) =>
    tube(line[i], to, (index < 3 ? type.chordD : type.braceD) / 2)))
  for (let i = 0; i < Math.min(3, lines.length); i++) {
    const [from, bend, to] = lines[i]
    const oppositeBend = lines[(i + 1) % 3][1]
    parts.push(tube(from, oppositeBend, type.braceD / 2), tube(bend, lines[(i + 1) % 3][2], type.braceD / 2))
    for (const point of [from, to]) {
      const origin = new THREE.Vector3(point.x, point.y, point.z)
      const inside = new THREE.Vector3(bend.x, bend.y, bend.z).sub(origin)
      if (inside.lengthSq() < 1e-8) continue
      const seam = origin.clone().add(inside.setLength(type.chordD * .42))
      parts.push(tube(origin, seam, type.chordD * .56))
    }
  }
  const expanded = parts.map((part) => part.toNonIndexed())
  const geometry = expanded.length ? mergeGeometries(expanded)! : new THREE.BufferGeometry()
  for (const part of [...parts, ...expanded]) part.dispose()
  return geometry
}

export function TrussMesh({ o, selected, tier }: { o: TrussObj; selected: boolean; tier: TierSettings }) {
  const geo = useMemo(
    () => (o.triCorner ? triangularCornerGeometry(o, tier.segments) : o.piece === 'ring' ? ringTrussGeometry(o.typeId, o.ringDiameter ?? 4, tier.trussDetail, tier.segments) : o.piece === 'cube' ? cubeGeometry(o.typeId, tier.segments) : trussGeometry(o.typeId, o.length, tier.trussDetail, tier.segments)),
    [o.triCorner, o.piece, o.typeId, o.length, o.ringDiameter, tier.trussDetail, tier.segments]
  )
  const plate = o.basePlate
  return <group>
    <mesh geometry={geo} material={selected ? mats.sel : mats.alu} castShadow receiveShadow />
    {plate && <mesh position={[-plate.thickness / 2, 0, 0]} material={mats.dark} castShadow receiveShadow>
      <boxGeometry args={[plate.thickness, plate.width, plate.depth]} />
    </mesh>}
  </group>
}

// ---------- hoist ----------
export function HoistMesh({ o, selected }: { o: HoistObj; selected: boolean }) {
  const ht = findHoist(o.typeId)
  if (o.suspension === 'ground') {
    const h = Math.max(0.5, o.pos.z)
    return (
      <group>
        <mesh position={[0, 0, -h / 2]} material={selected ? mats.sel : mats.alu}>
          <boxGeometry args={[0.39, 0.39, h]} />
        </mesh>
        <mesh position={[0, 0, -h + 0.01]} material={mats.black}>
          <boxGeometry args={[1.2, 1.2, 0.02]} />
        </mesh>
        <mesh position={[0, 0, 0.15]} material={mats.dark}>
          <boxGeometry args={[0.5, 0.5, 0.3]} />
        </mesh>
      </group>
    )
  }
  const top = (o.hookHeight ?? o.pos.z + 2) - o.pos.z
  const isDead = ht.id === 'deadhang'
  return (
    <group>
      <mesh position={[0, 0, top / 2]} rotation={[Math.PI / 2, 0, 0]} material={mats.chain}>
        <cylinderGeometry args={[0.012, 0.012, Math.max(0.01, top), 6]} />
      </mesh>
      {!isDead && (
        <mesh position={[0, 0, Math.min(top, 0.9) - 0.25]} material={selected ? mats.sel : mats.hoist} castShadow>
          <boxGeometry args={[0.28, 0.32, 0.42]} />
        </mesh>
      )}
      <mesh position={[0, 0, 0.03]} material={selected ? mats.sel : mats.chain}>
        <torusGeometry args={[0.03, 0.008, 6, 12]} />
      </mesh>
    </group>
  )
}

export function BridleLines({ o }: { o: HoistObj }) {
  const geo = useMemo(() => {
    if (o.suspension !== 'bridle2' || !o.legs.length) return null
    const apex = new THREE.Vector3(o.pos.x, o.pos.y, o.apexZ ?? o.hookHeight ?? o.pos.z + 1)
    const pts: THREE.Vector3[] = []
    o.legs.forEach((l) => pts.push(apex, new THREE.Vector3(l.anchor.x, l.anchor.y, l.anchor.z)))
    pts.push(apex, new THREE.Vector3(o.pos.x, o.pos.y, o.hookHeight ?? apex.z))
    return new THREE.BufferGeometry().setFromPoints(pts)
  }, [o])
  if (!geo) return null
  return (
    <lineSegments geometry={geo}>
      <lineBasicMaterial color="#d9a441" />
    </lineSegments>
  )
}

// ---------- fixture ----------
export function aimFromFocus(f: FixtureObj, target: Vec3) {
  const m = new THREE.Matrix4().makeRotationFromEuler(eulerOf(f)).invert()
  const d = new THREE.Vector3(target.x - f.pos.x, target.y - f.pos.y, target.z - f.pos.z).applyMatrix4(m).normalize()
  const tilt = Math.acos(Math.max(-1, Math.min(1, -d.z))) / D2R
  const pan = Math.atan2(-d.x, d.y) / D2R
  return { pan, tilt }
}

/** Cable ties binding a clampless unit (pixel tube) to the chord above it. */
function ZipTies({ o, width }: { o: FixtureObj; width: number }) {
  const n = Math.max(1, Math.min(12, o.trussMount?.ties ?? 2))
  const span = Math.max(0.1, width * 0.8)
  return <group>
    {Array.from({ length: n }, (_, i) => <mesh key={i} position={[n === 1 ? 0 : -span / 2 + (span * i) / (n - 1), 0, 0.01]} rotation={[0, Math.PI / 2, 0]} material={mats.tie}>
      <torusGeometry args={[0.045, 0.004, 4, 14]} />
    </mesh>)}
  </group>
}

const viewportDeckCache = new WeakMap<SceneObj[], BoxObj[]>()
function viewportDecks(objects: SceneObj[]) {
  const cached = viewportDeckCache.get(objects)
  if (cached) return cached
  const decks = objects.filter((object): object is BoxObj => object.kind === 'box' && object.role === 'deck')
  viewportDeckCache.set(objects, decks)
  return decks
}

export function FixtureMesh({ o: base, ft, selected, tier, beams, emitters, spotCount, focus, look }: {
  o: FixtureObj; ft?: FixtureType; selected: boolean; tier: TierSettings; beams: boolean; emitters: FixtureEmitter[]; spotCount: number; focus?: FocusObj; look?: LiveLook | null
}) {
  const preview = useFixturePreview((state) => state.active?.id === base.id ? state.active : undefined)
  const pauseImportedModels = useStore((s) => s.pauseImportedModels)
  const renderModel = fixtureRenderModel(ft, base.useBuiltInGeometry || pauseImportedModels)
  const cue = useShowFrame((s) => s.looks?.get(base.id))
  const automatic = useAutoViz((s) => s.looks.get(base.id))
  look = look ?? cue ?? automatic
  const o = look ? { ...base, intensity: look.intensity, beamColor: look.color, pan: look.pan, tilt: look.tilt, zoom: look.zoom ?? base.zoom, ...(cue && look === cue ? { gobo: cue.gobo } : {}) } : base
  const surf = isSurfBar(ft)
  const w = surf ? 1.08 : ft?.dims.w ?? 0.35
  const d = surf ? .13 : ft?.dims.d ?? 0.3
  const h = surf ? .315 : ft?.dims.h ?? 0.45
  const cls = surf ? 'bar' : ft?.cls ?? 'other'
  const multi = emitters.length > 1
  const body = selected ? mats.sel : mats.black
  let { pan, tilt } = o
  if (focus && (!look || look === automatic)) {
    const aimed = aimFromFocus(base, focus.pos)
    pan = aimed.pan + (pan - base.pan)
    tilt = aimed.tilt + (tilt - base.tilt)
  }
  const moving = cls === 'moving'
  const baseH = moving ? h * 0.22 : 0.02
  const headR = moving ? Math.min(w, d) * 0.38 : Math.min(w, d) * 0.45
  const headZ = moving ? -h + headR * 1.05 : -h * 0.55
  // beam geometry
  // throw ends where the beam meets the deck or floor below (tilt 0 = straight down)
  const floorZ = useStore((s) => surfaceBelow(s.project, { x: base.pos.x, y: base.pos.y, z: base.pos.z - 0.3 }, viewportDecks(s.project.objects)))
  const down = Math.cos(Math.min(85, Math.abs(tilt)) * D2R)
  const throwLen = Math.min(25, Math.max(1, (o.pos.z - floorZ - h * 0.6) / Math.max(0.15, down)))
  const zoom = surf ? Math.min(40, Math.max(3, o.zoom)) : o.zoom
  const lensZ = cls === 'profile' ? -d / 2 - .002 : cls === 'bar' ? -.061 : -headR * .98
  const color = new THREE.Color(o.beamColor)
  const mode = useStore((s) => s.renderMode)
  const baseHaze = useStore((s) => s.haze)
  const roomHaze = useRoomHaze((s) => s.density)
  const haze = Math.min(1, baseHaze + roomHaze)
  const mask = maskTexture(o)
  const panRef = useRef<THREE.Group>(null)
  const tiltRef = useRef<THREE.Group>(null)
  const [customTilt, setCustomTilt] = useState<CustomFixtureTilt>()
  const customTiltRotation = useMemo(() => new THREE.Quaternion(), [])
  const tiltAxis = useMemo(() => new THREE.Vector3(1, 0, 0), [])
  const panAxis = useMemo(() => new THREE.Vector3(0, 0, 1), [])
  const pixelTint = useMemo(() => new THREE.Color(), [])
  const customScale = customTilt?.scale ?? 1
  const modelZ = renderModel?.embedded ? 0 : -h / 2
  const panPivot = customTilt?.pan?.pivot
  const customPivot = customTilt?.pivot
  const anchor = customTilt?.beamOffset
  useFrame(({ clock }) => {
    if (!panRef.current || !tiltRef.current) return
    const [dp, dt] = look ? [0, 0] : fxOffset(o.fx, fxClock(clock.elapsedTime), o.unit ?? o.fid)
    const panAngle = (pan + (preview ? 0 : dp)) * D2R
    panRef.current.rotation.z = panAngle
    const panJoint = customTilt?.pan
    if (panJoint) panJoint.joint.quaternion.copy(panJoint.rest)
      .multiply(customTiltRotation.setFromAxisAngle(panAxis, panAngle))
    const tiltAngle = preview?.sweep ? Math.sin(clock.elapsedTime * 1.6) * Math.PI / 3 : (tilt + (preview ? 0 : dt)) * D2R
    tiltRef.current.rotation.x = tiltAngle
    if (customTilt) customTilt.joint.quaternion.copy(customTilt.rest)
      .multiply(customTiltRotation.setFromAxisAngle(tiltAxis, tiltAngle))
    customTilt?.pixels.forEach((materials, index) => {
      const pixel = look?.pixels?.[index]
      pixelTint.set(pixel?.color ?? o.beamColor)
      for (const material of materials) {
        material.emissive.copy(pixelTint)
        material.emissiveIntensity = outputFor(index) * 1.6
      }
    })
  })
  const lit = mode === 'render' || mode === 'real'
  // haze makes the beam visible; without atmosphere a lit render shows little more than the source
  const previewIntensity = preview ? 1 : o.intensity
  const beamOpacity = (lit ? 0.05 + haze * 0.45 : 0.16) * previewIntensity * (mask ? 1.4 : 1)
  const outputFor = (index: number) => preview?.pixel !== undefined
    ? Number(preview.pixel === index) : preview?.sweep ? .75 : look?.pixels?.[index]?.intensity ?? o.intensity
  const spots = emitters.flatMap((emitter, index) =>
    !emitter.glowOnly && outputFor(index) > .01 ? [index] : [])
  const litSpots = new Set(Array.from({ length: Math.min(spotCount, spots.length) }, (_, i) =>
    spots[Math.floor(i * spots.length / spotCount)]))
  return (
    <group>
      {o.clampType && !o.floorMounted && o.trussMount?.fixing !== 'zip-ties' && o.trussMount?.fixing !== 'magnet' && <group>
        <mesh position={[0, 0, .027]} rotation={[0, Math.PI / 2, 0]} material={mats.alu}>
          <torusGeometry args={[.026, .009, 8, 18, o.clampType === 'hook' ? Math.PI * 1.45 : Math.PI * 2]} />
        </mesh>
        {o.clampType === 'trigger' && <mesh position={[0, .039, .025]} material={mats.dark}><boxGeometry args={[.038, .022, .023]} /></mesh>}
      </group>}
      {renderModel && <group position={[0, 0, modelZ]}>
        <CustomModel o={{ model: { asset: renderModel }, size: { x: w, y: d, z: h }, color: '#282a30' }} selected={selected} onFixtureTilt={setCustomTilt} />
      </group>}
      {/* Clamp and beam pivot remain at the original mounting point. */}
      {o.trussMount?.fixing === 'zip-ties' ? <ZipTies o={o} width={w} /> : moving ? (
        <mesh position={[0, 0, -baseH / 2]} material={body} castShadow>
          <boxGeometry args={[w * 0.9, d, baseH]} />
        </mesh>
      ) : (
        <mesh position={[0, 0, -0.04]} material={mats.dark}>
          <boxGeometry args={[0.06, 0.06, 0.08]} />
        </mesh>
      )}
      <group ref={panRef} rotation={[0, 0, pan * D2R]} position={panPivot ? [panPivot.x * customScale, panPivot.y * customScale, panPivot.z * customScale + modelZ] : [0, 0, -baseH]}>
        {/* yoke */}
        {!renderModel && <>
        {cls !== 'bar' && cls !== 'blinder' && cls !== 'strobe' && (
          <>
            <mesh position={[-(headR + 0.03), 0, (headZ + baseH) / 2]} material={body}>
              <boxGeometry args={[0.03, 0.08, Math.abs(headZ + baseH) + 0.04]} />
            </mesh>
            <mesh position={[headR + 0.03, 0, (headZ + baseH) / 2]} material={body}>
              <boxGeometry args={[0.03, 0.08, Math.abs(headZ + baseH) + 0.04]} />
            </mesh>
            <mesh position={[0, 0, -0.02]} material={body}>
              <boxGeometry args={[headR * 2 + 0.09, 0.08, 0.03]} />
            </mesh>
          </>
        )}
        </>}
        <group ref={tiltRef} position={customPivot
          ? [(customPivot.x - (panPivot?.x ?? 0)) * customScale, (customPivot.y - (panPivot?.y ?? 0)) * customScale,
            panPivot ? (customPivot.z - panPivot.z) * customScale : customPivot.z * customScale + modelZ + baseH]
          : [0, 0, headZ + baseH]} rotation={[tilt * D2R, 0, 0]}>
          {!renderModel && <>
          {cls === 'bar' || cls === 'blinder' || cls === 'strobe' ? (
            <mesh material={body} castShadow>
              <boxGeometry args={[w, cls === 'bar' ? d : 0.15, cls === 'bar' ? 0.12 : h * 0.8]} />
            </mesh>
          ) : cls === 'profile' ? (
            <mesh rotation={[Math.PI / 2, 0, 0]} material={body} castShadow>
              <cylinderGeometry args={[headR * 0.7, headR * 0.9, d, tier.segments * 2]} />
            </mesh>
          ) : moving ? (
            <mesh material={body} castShadow>
              <sphereGeometry args={[headR, tier.segments * 2, tier.segments]} />
            </mesh>
          ) : (
            <mesh rotation={[Math.PI / 2, 0, 0]} material={body} castShadow>
              <cylinderGeometry args={[headR, headR * 0.85, Math.max(d, 0.18), tier.segments * 2]} />
            </mesh>
          )}
          </>}
          {emitters.map((emitter, index) => {
            const { x, y, z } = emitter.offset
            const pixel = look?.pixels?.[index]
            const output = outputFor(index)
            const pigment = pixel?.color ?? o.beamColor
            const direction = emitter.direction
            const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler((pixel?.tilt ?? 0) * D2R, 0, (pixel?.pan ?? 0) * D2R))
            if (direction) rotation.multiply(new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 0, -1), new THREE.Vector3(direction.x, direction.y, direction.z)
            ))
            const angle = pixel?.zoom ?? zoom
            const radius = Math.tan(Math.max(1, angle) * D2R / 2) * throwLen
            return <group key={index} name={multi ? 'Fixture emitter ' + (index + 1) : undefined}
              position={anchor ? [(x + anchor.x) * customScale, (y + anchor.y) * customScale, (z + anchor.z) * customScale] : [x, y, z + (multi ? lensZ : 0)]} quaternion={rotation}>
              {(!renderModel || multi) && !customTilt?.pixels.has(index) && <mesh position={[0, 0, multi || anchor ? 0 : lensZ]}>
                <circleGeometry args={[emitter.radius ?? headR * (multi ? .4 : .7), tier.segments * 2]} />
                <meshBasicMaterial color={pixel || preview ? new THREE.Color(pigment).multiplyScalar(output) : color.clone().multiplyScalar(.3 + o.intensity * .7)} side={THREE.DoubleSide} />
              </mesh>}
              {!emitter.glowOnly && beams && output > .01 && tier.beamCones && <group position={[0, 0, -throwLen / 2 + (multi || anchor ? 0 : -headR)]}>
                <BeamCone radius={radius} length={throwLen} color={pigment} opacity={beamOpacity * output / Math.max(previewIntensity, .01) / Math.sqrt(emitters.length)}
                  mask={mask} spin={o.goboSpin} segments={tier.segments * (multi ? 2 : 3)} />
              </group>}
              {litSpots.has(index) && <BeamLight color={pigment} intensity={output / litSpots.size}
                angle={angle} shadows={tier.shadows && (!multi || index === 0)} map={mask} sharp={o.sharpness ?? 1} />}
            </group>
          })}
        </group>
      </group>
    </group>
  )
}

function BeamLight({ color, intensity, angle, shadows, map, sharp = 1 }: { color: string; intensity: number; angle: number; shadows: boolean; map?: THREE.Texture | null; sharp?: number }) {
  const target = useMemo(() => {
    const t = new THREE.Object3D()
    t.position.set(0, 0, -10)
    return t
  }, [])
  return (
    <>
      <primitive object={target} />
      <spotLight color={color} intensity={intensity * 400} distance={40} decay={1.6} angle={Math.min(1.2, (angle / 2) * D2R)} penumbra={map ? 0.05 + (1 - sharp) * 0.4 : 0.4} target={target} castShadow={shadows || !!map} map={map ?? null} />
    </>
  )
}

// ---------- speaker array ----------
export function SpeakerMesh({ o, selected, user }: { o: SpeakerArrayObj; selected: boolean; user: SpeakerType[] }) {
  const g = useMemo(() => arrayGeometry(o, user), [o, user])
  const cab = selected ? mats.sel : mats.dark
  const bh = g.bumper?.dims.h ?? 0.1
  const flip = o.stack ? -1 : 1
  return (
    <group scale={[1, 1, flip]}>
      {!o.stack && (
        <mesh position={[0, 0, -bh / 2]} material={mats.black}>
          <boxGeometry args={[g.bumper?.dims.w ?? g.type.dims.w, g.bumper?.dims.d ?? g.type.dims.d, bh]} />
        </mesh>
      )}
      {g.els.map((e, i) => (
        <group key={i} position={[e.top.x, e.top.y, e.top.z]} rotation={[rad(e.angle), 0, 0]}>
          <mesh position={[0, g.type.dims.d / 2, -g.type.dims.h / 2]} material={cab} castShadow>
            <boxGeometry args={[g.type.dims.w, g.type.dims.d * 0.98, g.type.dims.h * 0.985]} />
          </mesh>
          <mesh position={[0, -0.002, -g.type.dims.h / 2]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[g.type.dims.w * 0.96, g.type.dims.h * 0.9]} />
            <meshStandardMaterial color="#111214" roughness={0.95} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** insertion and attachment points of a selected symbol */
function SymbolMarkers({ o }: { o: BoxObj }) {
  return <>{[{ name: '', pos: o.symbol!.insertion }, ...o.symbol!.points].map((p, i) => <mesh key={i} position={[p.pos.x * o.size.x, p.pos.y * o.size.y, p.pos.z * o.size.z]} raycast={() => {}}>
    <sphereGeometry args={[.05, 10, 6]} /><meshBasicMaterial color={i ? '#49d5ee' : '#f1aa32'} depthTest={false} /></mesh>)}</>
}

export function BoxMesh({ o, selected }: { o: BoxObj; selected: boolean }) {
  const cabinetGeometry = useMemo(() => ledCutoutGeometry(o), [o])
  const realistic = useStore((s) => s.renderMode === 'real')
  const pauseImportedModels = useStore((s) => s.pauseImportedModels)
  if (o.patchEquipment) return <PatchEquipmentMesh object={o} selected={selected} />
  if (o.model && !pauseImportedModels) return <CustomModel o={o} selected={selected} />
  if (o.symbol && selected) return <><SetPieceMesh o={o} selected={selected} realistic={realistic} selColor={SEL} /><SymbolMarkers o={o} /></>
  if (o.venueModel && !pauseImportedModels) return <VenueModelMesh o={o} selected={selected} selColor={SEL} />
  if (o.effectId === 'co2rgb') return <Co2RgbMesh o={o} selected={selected} selectionColor={SEL} />
  if (o.role !== 'screen') {
    const mat = o.material ?? (realistic && o.role === 'deck' ? 'marley-black' : undefined)
    return <>{o.sfx && <SfxMesh o={o} />}<SetPieceMesh o={{ ...o, material: mat }} selected={selected} realistic={realistic} selColor={SEL} /></>
  }
  return (
    <group>
      <mesh castShadow receiveShadow geometry={cabinetGeometry}>
        {!cabinetGeometry && <boxGeometry args={[o.size.x, o.size.y, o.size.z]} />}
        <meshStandardMaterial color={selected ? SEL : o.projection ? '#d9e2eb' : '#0b0c0e'} roughness={o.projection ? 0.85 : 0.4} />
      </mesh>
      {o.projection?.screenMount && !o.projection.surface && <ProjectionScreenMount screen={o} />}
      {!o.projection?.surface && !o.projection?.calibration && !o.projection?.alignment && <ScreenFace o={o} />}
      {o.projection && <ProjectionMesh screen={o} />}
    </group>
  )
}

function ProjectionScreenMount({ screen }: { screen: BoxObj }) {
  const mount = screen.projection!.screenMount!
  const { x, y, z } = screen.size
  const kind = SCREEN_ATTACHMENTS[mount.attachment].kind
  const count = Math.max(1, Math.min(20, mount.count))
  const casing = mount.kind === 'motorised'
  return <group>
    <mesh position={[0, 0, z / 2 + (casing ? .083 : .035)]} material={mats.dark}>
      <boxGeometry args={[x + (casing ? .12 : .09), Math.max(y, casing ? .18 : .07), casing ? .16 : .07]} />
    </mesh>
    {Array.from({ length: count }, (_, i) => {
      const X = count === 1 ? 0 : x * (.8 * i / (count - 1) - .4)
      const leg = Math.max(.06, screen.pos.z - z / 2)
      return <mesh key={i} position={[X, kind === 'wall' ? y / 2 : 0, kind === 'ground' ? -z / 2 - leg / 2 : z / 2 + (casing ? .19 : .09)]} material={mats.alu}>
        <boxGeometry args={[.055, kind === 'ground' ? .12 : .07, kind === 'ground' ? leg : .075]} />
      </mesh>
    })}
  </group>
}

export function FocusMesh({ selected }: { selected: boolean }) {
  return (
    <group>
      <mesh>
        <octahedronGeometry args={[0.12]} />
        <meshBasicMaterial color={selected ? SEL : '#e05050'} wireframe />
      </mesh>
      <mesh position={[0, 0, -0.85]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.004, 0.004, 1.7, 4]} />
        <meshBasicMaterial color="#e05050" />
      </mesh>
    </group>
  )
}
