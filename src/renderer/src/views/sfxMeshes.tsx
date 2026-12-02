// Previz for special effects: laser beams and fans, cold-spark fountains and CO2 jets,
// animated while the effect is switched on. Drawn additively so they read against haze and dark rooms.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { BoxObj } from '../lib/types'
import { SFX_DEFAULTS, type SfxSettings } from '../engine/sfx'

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
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); return g }, [n])
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: s.colour ?? '#19ff4a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), [s.colour])
  const sheet = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * (s.speed ?? 1)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const spread = (s.spread ?? 60) * Math.PI / 180, tilt = (s.tilt ?? 10) * Math.PI / 180, L = s.reach ?? 30
    const top = o.size.z / 2
    for (let i = 0; i < n; i++) {
      let pan: number, tl = tilt
      if (s.pattern === 'tunnel') { const a = (i / n) * Math.PI * 2 + t; pan = Math.cos(a) * spread / 4; tl = tilt + Math.sin(a) * spread / 4 }
      else if (s.pattern === 'beam') { pan = Math.sin(t * 0.7 + i) * spread / 2; tl = tilt + Math.cos(t * 0.5 + i * 1.7) * 0.1 }
      else if (s.pattern === 'sheet') { pan = (i / Math.max(1, n - 1) - 0.5) * spread; tl = tilt }
      else { pan = (i / Math.max(1, n - 1) - 0.5) * spread + Math.sin(t) * spread * 0.15; tl = tilt + Math.sin(t * 0.8) * 0.08 }
      // beams leave the aperture towards the audience (−Y), tilted up by `tilt`
      const dx = Math.sin(pan) * Math.cos(tl), dy = -Math.cos(pan) * Math.cos(tl), dz = Math.sin(tl)
      pos.setXYZ(i * 2, 0, -o.size.y / 2, top * 0.2)
      pos.setXYZ(i * 2 + 1, dx * L, -o.size.y / 2 + dy * L, top * 0.2 + dz * L)
    }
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
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const pos = geo.attributes.position as THREE.BufferAttribute
    const top = o.size.z / 2, tilt = (s.tilt ?? 0) * Math.PI / 180
    const burst = kind === 'co2' ? (s.burst ?? 2) : 0
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 3], b = seeds[i * 3 + 1], c = seeds[i * 3 + 2]
      const life = kind === 'spark' ? 1.1 + a * 0.6 : 1.4 + a * 0.8
      let age = ((t + c * life * 4) % life) / life // 0..1
      if (burst) { const cyc = (t % (burst + 1.5)); if (cyc > burst) age = Math.min(1, age + (cyc - burst) * 2) }
      let x: number, y: number, z: number
      if (kind === 'spark') {
        const v = Math.sqrt(2 * 9.81 * H) * (0.85 + b * 0.25), ang = (b - 0.5) * 0.22, rot = c * Math.PI * 2
        const tt = age * life * 1.3
        const vz = v * Math.cos(ang), vh = v * Math.sin(ang)
        x = Math.cos(rot) * vh * tt; y = Math.sin(rot) * vh * tt; z = Math.max(-top, vz * tt - 4.9 * tt * tt)
      } else {
        const rise = H * Math.min(1, age * 1.6), spread = 0.15 + age * age * H * 0.25, rot = c * Math.PI * 2, r = spread * Math.sqrt(b)
        x = Math.cos(rot) * r; y = Math.sin(rot) * r; z = rise
      }
      // tilt the jet towards the audience (−Y)
      const yt = y * Math.cos(tilt) - z * Math.sin(tilt), zt = y * Math.sin(tilt) + z * Math.cos(tilt)
      pos.setXYZ(i, x, yt, top + zt)
    }
    pos.needsUpdate = true
  })
  return <points geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
}

export function SfxMesh({ o }: { o: BoxObj }) {
  if (!o.sfx?.on) return null
  const s = { ...SFX_DEFAULTS[o.sfx.kind], ...o.sfx }
  if (s.kind === 'laser') return <Lasers o={o} s={s} />
  return <Plume o={o} s={s} kind={s.kind} />
}
