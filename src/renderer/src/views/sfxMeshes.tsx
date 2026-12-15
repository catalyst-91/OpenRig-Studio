// Previz for special effects: laser beams and fans, cold-spark fountains, CO2 jets, flame
// columns, low fog rolling across the floor and confetti bursts,
// animated while the effect is switched on. Drawn additively so they read against haze and dark rooms.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { BoxObj } from '../lib/types'
import { effectLevel, SFX_DEFAULTS, type SfxSettings } from '../engine/sfx'
import { mirrorsOf, traceBeam } from '../engine/reflect'
import { useStore } from '../lib/store'
import { effectFixture } from '../engine/effectPatch'
import { liveEffectOn } from '../lib/effectDmx'
import { useDmx } from '../lib/dmx'
import { useAutoViz } from '../lib/autoViz'
import { fxClock, useShowFrame } from '../lib/showPlayback'

const glowTexture = (() => {
  let tex: THREE.Texture | null = null
  return () => {
    if (tex) return tex
    const c = document.createElement('canvas'); c.width = c.height = 64
    const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r; g.fillRect(0, 0, 64, 64)
    tex = new THREE.CanvasTexture(c)
    return tex
  }
})()

function Lasers({ o, s }: { o: BoxObj; s: SfxSettings }) {
  const n = Math.max(1, Math.min(48, s.count ?? 12))
  const BOUNCES = 8
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * (BOUNCES + 1)), 3)); return g }, [n])
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: s.colour ?? '#19ff4a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), [s.colour])
  const sheet = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const t = fxClock(clock.elapsedTime) * (s.speed ?? 1)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const spread = (s.spread ?? 60) * Math.PI / 180, tilt = (s.tilt ?? 10) * Math.PI / 180, L = s.reach ?? 30
    const top = o.size.z / 2
    const mirrors = mirrorsOf(useStore.getState().project, useShowFrame.getState().state?.poses)
    const world = new THREE.Matrix4().compose(new THREE.Vector3(o.pos.x, o.pos.y, o.pos.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rot.x * Math.PI / 180, o.rot.y * Math.PI / 180, o.rot.z * Math.PI / 180, 'XYZ')), new THREE.Vector3(1, 1, 1))
    const inv = world.clone().invert()
    let k = 0
    for (let i = 0; i < n; i++) {
      let pan: number, tl = tilt
      if (s.pattern === 'tunnel') { const a = (i / n) * Math.PI * 2 + t; pan = Math.cos(a) * spread / 4; tl = tilt + Math.sin(a) * spread / 4 }
      else if (s.pattern === 'beam') { pan = Math.sin(t * 0.7 + i) * spread / 2; tl = tilt + Math.cos(t * 0.5 + i * 1.7) * 0.1 }
      else if (s.pattern === 'sheet') { pan = (i / Math.max(1, n - 1) - 0.5) * spread; tl = tilt }
      else { pan = (i / Math.max(1, n - 1) - 0.5) * spread + Math.sin(t) * spread * 0.15; tl = tilt + Math.sin(t * 0.8) * 0.08 }
      // beams leave the aperture towards the audience (−Y), tilted up by `tilt`
      const dx = Math.sin(pan) * Math.cos(tl), dy = -Math.cos(pan) * Math.cos(tl), dz = Math.sin(tl)
      if (!mirrors.length) {
        pos.setXYZ(k++, 0, -o.size.y / 2, top * 0.2)
        pos.setXYZ(k++, dx * L, -o.size.y / 2 + dy * L, top * 0.2 + dz * L)
        continue
      }
      // bounce off mirrors (up to 8 times), traced in the stage frame then brought back to the unit's frame
      const start = new THREE.Vector3(0, -o.size.y / 2, top * 0.2).applyMatrix4(world)
      const path = traceBeam(start, new THREE.Vector3(dx, dy, dz).transformDirection(world), mirrors, L, BOUNCES)
      const loc = path.map((q) => q.applyMatrix4(inv))
      for (let j = 0; j < loc.length - 1; j++) { pos.setXYZ(k++, loc[j].x, loc[j].y, loc[j].z); pos.setXYZ(k++, loc[j + 1].x, loc[j + 1].y, loc[j + 1].z) }
    }
    geo.setDrawRange(0, k)
    pos.needsUpdate = true
    if (sheet.current) { (sheet.current.material as THREE.MeshBasicMaterial).opacity = 0.05 + 0.04 * Math.sin(t * 3) }
  })
  return <group>
    <lineSegments geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
    {s.pattern === 'sheet' && <mesh ref={sheet} raycast={() => {}} position={[0, -(s.reach ?? 30) / 2, Math.sin((s.tilt ?? 10) * Math.PI / 180) * (s.reach ?? 30) / 2]} rotation={[(s.tilt ?? 10) * Math.PI / 180, 0, 0]}>
      <planeGeometry args={[2 * (s.reach ?? 30) * Math.tan((s.spread ?? 60) * Math.PI / 360), s.reach ?? 30]} />
      <meshBasicMaterial color={s.colour ?? '#19ff4a'} transparent opacity={0.06} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>}
  </group>
}

/** Particles thrown up from the unit: sparks (gold points falling back) or CO2 (white plume). */
function Plume({ o, s, kind }: { o: BoxObj; s: SfxSettings; kind: 'spark' | 'co2' }) {
  const N = kind === 'spark' ? 900 : 500
  const H = s.height ?? (kind === 'spark' ? 3 : 6)
  const seeds = useMemo(() => Float32Array.from({ length: N * 3 }, () => Math.random()), [N])
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); return g }, [N])
  const mat = useMemo(() => new THREE.PointsMaterial({ map: glowTexture(), color: kind === 'spark' ? (s.colour ?? '#ffcf6a') : (s.colour ?? '#eef3f8'), size: kind === 'spark' ? 0.07 : 0.9,
    transparent: true, opacity: kind === 'spark' ? 1 : 0.32, blending: kind === 'spark' ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, sizeAttenuation: true }), [kind, s.colour])
  const elapsed = useRef(0)
  useEffect(() => () => geo.dispose(), [geo])
  useEffect(() => () => mat.dispose(), [mat])
  useFrame(({ clock }, dt) => {
    elapsed.current += Math.min(.25, dt)
    const t = kind === 'co2' ? elapsed.current : fxClock(clock.elapsedTime)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const tilt = (s.tilt ?? 0) * Math.PI / 180
    const co2rgb = o.effectId === 'co2rgb'
    const top = co2rgb ? o.size.z / 2 - .10 : o.size.z / 2
    const outlet = co2rgb ? .10 : 0
    const burst = kind === 'co2' ? (s.burst ?? 2) : 0
    if (kind === 'co2') mat.opacity = .32 * effectLevel(s) * Math.max(0, Math.min(1, (burst + 2.2 - t) / 1.4))
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 3], b = seeds[i * 3 + 1], c = seeds[i * 3 + 2]
      const life = kind === 'spark' ? 1.1 + a * 0.6 : 1.4 + a * 0.8
      const age = ((t + c * life * 4) % life) / life
      if (kind === 'co2' && (t - age * life < 0 || t - age * life >= burst)) {
        pos.setXYZ(i, 0, 0, -1000)
        continue
      }
      let x: number, y: number, z: number
      if (kind === 'spark') {
        const v = Math.sqrt(2 * 9.81 * H) * (0.85 + b * 0.25), ang = (b - 0.5) * 0.22, rot = c * Math.PI * 2
        const tt = age * life * 1.3
        const vz = v * Math.cos(ang), vh = v * Math.sin(ang)
        x = Math.cos(rot) * vh * tt; y = Math.sin(rot) * vh * tt; z = Math.max(-top, vz * tt - 4.9 * tt * tt)
      } else {
        const rise = H * Math.min(1, age * 1.6)
        const spread = co2rgb ? .025 + age * age * H * .14 : .15 + age * age * H * .25
        const rot = c * Math.PI * 2, r = spread * Math.sqrt(b)
        x = Math.cos(rot) * r; y = Math.sin(rot) * r; z = rise
      }
      // tilt the jet towards the audience (−Y)
      const yt = y * Math.cos(tilt) - z * Math.sin(tilt), zt = y * Math.sin(tilt) + z * Math.cos(tilt)
      pos.setXYZ(i, x, yt - outlet * Math.sin(tilt), top + zt + outlet * Math.cos(tilt))
    }
    pos.needsUpdate = true
  })
  return <points geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
}

/** Flame column: a fast-rising, flickering fireball that burns for the burst length then rests. */
function Flame({ o, s }: { o: BoxObj; s: SfxSettings }) {
  const N = 700, H = s.height ?? 5
  const seeds = useMemo(() => Float32Array.from({ length: N * 3 }, () => Math.random()), [])
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    return g
  }, [])
  const mat = useMemo(() => new THREE.PointsMaterial({ map: glowTexture(), size: 0.9, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), [])
  const light = useRef<THREE.PointLight>(null)
  const base = useMemo(() => new THREE.Color(s.colour ?? '#ff8a1f'), [s.colour])
  useFrame(({ clock }) => {
    const t = fxClock(clock.elapsedTime), burst = s.burst ?? 1, cyc = t % (burst + 1.2), on = cyc < burst
    const pos = geo.attributes.position as THREE.BufferAttribute, col = geo.attributes.color as THREE.BufferAttribute
    const top = o.size.z / 2, tilt = (s.tilt ?? 0) * Math.PI / 180
    const tmp = new THREE.Color()
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 3], b = seeds[i * 3 + 1], c = seeds[i * 3 + 2]
      const life = 0.45 + a * 0.35, age = ((t + c * 3) % life) / life
      // particles born after the valve shut are hidden; the last ones finish rising
      const born = cyc - age * life
      const alive = born >= 0 && born < burst
      const z = alive ? H * Math.pow(age, 0.7) : -100
      const r = (0.08 + age * H * 0.12) * Math.sqrt(b), rot = b * 40 + t * 3
      const x = Math.cos(rot) * r, y = Math.sin(rot) * r
      const yt = y * Math.cos(tilt) - z * Math.sin(tilt), zt = y * Math.sin(tilt) + z * Math.cos(tilt)
      pos.setXYZ(i, x, yt, top + zt)
      tmp.copy(base).lerp(new THREE.Color('#fff2b0'), Math.max(0, 0.6 - age)).multiplyScalar(Math.max(0, 1 - age * 0.9))
      col.setXYZ(i, tmp.r, tmp.g, tmp.b)
    }
    pos.needsUpdate = true; col.needsUpdate = true
    mat.size = 0.5 + H * 0.12
    if (light.current) { light.current.intensity = on ? 40 * H * (0.85 + 0.3 * Math.random()) : 0; light.current.position.set(0, 0, top + H * 0.4) }
  })
  return <group><points geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} /><pointLight ref={light} color={s.colour ?? '#ff8a1f'} distance={H * 6} decay={2} /></group>
}

/** Directional spray for haze, fog and floor-hugging fog. */
function FogCloud({ o, s }: { o: BoxObj; s: SfxSettings }) {
  const N = 160, R = s.reach2 ?? 6, H = s.height ?? .4
  const low = s.kind === 'low-fog', haze = s.kind === 'haze'
  const elapsed = useRef(0)
  const spread = (s.spread ?? 65) * Math.PI / 180
  const tilt = (s.tilt ?? 0) * Math.PI / 180
  const seeds = useMemo(() => Float32Array.from({ length: N * 3 }, () => Math.random()), [])
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); return g }, [])
  const mat = useMemo(() => new THREE.PointsMaterial({ map: glowTexture(), color: s.colour ?? '#dfe6ee', size: 2.2, transparent: true, opacity: 0.22, depthWrite: false, sizeAttenuation: true }), [s.colour])
  useEffect(() => () => geo.dispose(), [geo])
  useEffect(() => () => mat.dispose(), [mat])
  useFrame((_, dt) => {
    elapsed.current += Math.min(.25, dt)
    const t = elapsed.current, pos = geo.attributes.position as THREE.BufferAttribute
    const originZ = low ? -o.size.z / 2 : 0
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 3], b = seeds[i * 3 + 1], c = seeds[i * 3 + 2]
      const life = 6 + a * 4, age = ((t + c * life) % life) / life
      if (t < age * life) { pos.setXYZ(i, 0, 0, -1000); continue }
      const ang = (b - .5) * spread
      const d = R * (1 - (1 - age) ** 2) * (.6 + .4 * a)
      const y = -Math.cos(ang) * d
      const loft = low ? H * .5 * Math.sin(age * Math.PI) : H * a * Math.sin(age * Math.PI)
      pos.setXYZ(i, Math.sin(ang) * d, -o.size.y / 2 + y * Math.cos(tilt), originZ - y * Math.sin(tilt) + loft)
    }
    pos.needsUpdate = true
    mat.size = (low ? 1.2 : .65) + R * .18
    mat.opacity = (haze ? .08 : .22) * effectLevel(s)
  })
  return <points geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
}

/** Confetti: a burst of tumbling paper that drifts down and settles. */
function Confetti({ o, s }: { o: BoxObj; s: SfxSettings }) {
  const N = 1200, H = s.height ?? 12
  const mesh = useRef<THREE.InstancedMesh>(null)
  const seeds = useMemo(() => Float32Array.from({ length: N * 4 }, () => Math.random()), [])
  const geom = useMemo(() => new THREE.PlaneGeometry(0.04, 0.025), [])
  const matr = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), [])
  const colours = useMemo(() => [new THREE.Color(s.colour ?? '#ff3b6b'), new THREE.Color(s.colour2 ?? '#ffd34d'), new THREE.Color('#ffffff'), new THREE.Color('#3ad1ff')], [s.colour, s.colour2])
  useEffect(() => { const m = mesh.current; if (!m) return; for (let i = 0; i < N; i++) m.setColorAt(i, colours[i % 4]); if (m.instanceColor) m.instanceColor.needsUpdate = true }, [colours])
  useFrame(({ clock }) => {
    const m = mesh.current
    if (!m) return
    const t = fxClock(clock.elapsedTime), cycle = 9, age = t % cycle, top = o.size.z / 2, tilt = (s.tilt ?? 0) * Math.PI / 180
    const dummy = new THREE.Object3D(), v0 = Math.sqrt(2 * 9.81 * H)
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 4], b = seeds[i * 4 + 1], c = seeds[i * 4 + 2], d = seeds[i * 4 + 3]
      const ang = (a - 0.5) * 0.5, rot = b * Math.PI * 2, v = v0 * (0.75 + c * 0.35)
      // ballistic rise (with air drag) to the top, then a slow flutter down at ~0.6 m/s
      const tUp = v / 9.81 * 0.7, peak = H * (0.75 + c * 0.35)
      let z: number, h: number
      if (age < tUp) { const k = age / tUp; z = peak * (1 - (1 - k) * (1 - k)); h = z * Math.tan(ang) }
      else { z = Math.max(-top, peak - (age - tUp) * (0.5 + d * 0.3)); h = peak * Math.tan(ang) + (age - tUp) * 0.15 * Math.sin(d * 9) }
      const x = Math.cos(rot) * h + Math.sin(age * 2 + i) * 0.15 * (age > tUp ? 1 : 0), y = Math.sin(rot) * h
      const yt = y * Math.cos(tilt) - z * Math.sin(tilt), zt = y * Math.sin(tilt) + z * Math.cos(tilt)
      dummy.position.set(x, yt, top + zt)
      dummy.rotation.set(age * (3 + a * 6), age * (2 + b * 5), d * 6)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[geom, matr, N]} raycast={() => {}} frustumCulled={false} />
}

export function Co2RgbMesh({ o, selected, selectionColor }: { o: BoxObj; selected: boolean; selectionColor: string }) {
  const base = selected ? selectionColor : '#23262a'
  const tilt = (o.sfx?.tilt ?? 0) * Math.PI / 180
  return <>
    <mesh position={[0, 0, -.14]} castShadow receiveShadow>
      <boxGeometry args={[.286, .272, .096]} />
      <meshStandardMaterial color={base} metalness={.55} roughness={.46} />
    </mesh>
    {[-1, 1].map((side) => <group key={side}>
      <mesh position={[side * .122, 0, -.037]} castShadow>
        <boxGeometry args={[.014, .142, .14]} />
        <meshStandardMaterial color={base} metalness={.55} roughness={.46} />
      </mesh>
      <mesh position={[side * .134, 0, .014]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[.021, .021, .016, 20]} />
        <meshStandardMaterial color="#101115" roughness={.72} />
      </mesh>
      {[-.106, .106].map((y) => <mesh key={y} position={[side * .113, y, -.198]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[.019, .017, .024, 16]} />
        <meshStandardMaterial color="#101115" roughness={.9} />
      </mesh>)}
    </group>)}
    <mesh position={[.063, -.137, -.137]}>
      <boxGeometry args={[.064, .005, .027]} />
      <meshStandardMaterial color="#25090b" emissive="#6a1418" emissiveIntensity={.28} />
    </mesh>
    <group position={[0, 0, o.size.z / 2 - .10]} rotation={[tilt, 0, 0]}>
      <mesh position={[0, 0, .01]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[.097, .103, .126, 32]} />
        <meshStandardMaterial color={base} metalness={.48} roughness={.43} />
      </mesh>
      <mesh position={[0, 0, .086]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[.038, .041, .028, 24]} />
        <meshStandardMaterial color="#5d6468" metalness={.72} roughness={.3} />
      </mesh>
      <mesh position={[0, 0, .1001]}>
        <circleGeometry args={[.029, 24]} />
        <meshStandardMaterial color="#090a0b" roughness={.95} />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => {
        const angle = i * Math.PI / 6
        return <mesh key={i} position={[.072 * Math.cos(angle), .072 * Math.sin(angle), .074]}>
          <circleGeometry args={[.011, 12]} />
          <meshStandardMaterial color="#b8c1c4" metalness={.23} roughness={.24} />
        </mesh>
      })}
      <SfxMesh o={o} outletLights />
    </group>
    <SfxMesh o={o} />
  </>
}

export function SfxMesh({ o, outletLights = false }: { o: BoxObj; outletLights?: boolean }) {
  // a unit with timeline triggers fires on its cues; otherwise its manual switch decides
  const driven = useShowFrame((st) => !!st.state?.sfxDriven.has(o.id))
  const fired = useShowFrame((st) => !!st.state?.sfxOn.has(o.id))
  const automatic = useAutoViz((st) => st.effects.get(o.id))
  const patch = useStore((st) => o.sfx?.triggerChannel ? effectFixture(st.project, o.id) : undefined)
  const type = useStore((st) => patch && st.project.fixtureTypes[patch.typeId])
  const dmx = useDmx((st) => liveEffectOn(o, patch, type, st.live))
  if (!o.sfx || !(dmx ?? (driven ? fired : automatic ?? o.sfx.on))) return null
  const s = { ...SFX_DEFAULTS[o.sfx.kind], ...o.sfx }
  if (outletLights) return <>{Array.from({ length: 12 }, (_, i) => {
    const angle = i * Math.PI / 6
    return <mesh key={i} position={[.072 * Math.cos(angle), .072 * Math.sin(angle), .0745]} raycast={() => {}}>
      <circleGeometry args={[.009, 12]} />
      <meshBasicMaterial color={s.colour ?? '#eef3f8'} toneMapped={false} />
    </mesh>
  })}</>
  if (s.kind === 'laser') return <Lasers o={o} s={s} />
  if (s.kind === 'flame') return <Flame o={o} s={s} />
  if (s.kind === 'fog' || s.kind === 'low-fog' || s.kind === 'haze') return <FogCloud o={o} s={s} />
  if (s.kind === 'confetti') return <Confetti o={o} s={s} />
  return <Plume o={o} s={s} kind={s.kind} />
}
