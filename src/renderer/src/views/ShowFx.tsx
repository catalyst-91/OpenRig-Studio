// Timeline-driven sky effects: firework shells (launch trail, burst, falling stars with trails and a
// flash that lights the scene) and drone swarms flying between formations. Positions are in the
// stage frame (Z up, metres). Both follow the show clock so playback, scrubbing and renders match.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Project } from '../lib/types'
import { dronePositions, type FireworkEvent } from '../engine/showTimeline'
import { showTime, useShowPlay } from '../lib/showPlayback'

const STARS = 160, TRAIL = 5, MAX_SHELLS = 24
const glow = (() => {
  let tex: THREE.Texture | null = null
  return () => {
    if (tex) return tex
    const c = document.createElement('canvas'); c.width = c.height = 64
    const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r; g.fillRect(0, 0, 64, 64)
    return (tex = new THREE.CanvasTexture(c))
  }
})()

// deterministic random so a frame always looks the same (scrubbing, renders)
const rnd = (a: number) => { const x = Math.sin(a * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

/** Rise time (s) of a shell to its burst height. */
export const riseTime = (height: number) => Math.max(0.6, Math.sqrt(height) * 0.28)
const LIFE: Record<string, number> = { peony: 2.2, chrysanthemum: 2.8, willow: 4.5, ring: 2, palm: 3, strobe: 3, comet: 2.6, crossette: 2.6 }

interface Shell { ev: FireworkEvent; n: number; t0: number; x: number; y: number }

function shellsAt(list: FireworkEvent[], t: number): Shell[] {
  const out: Shell[] = []
  for (const ev of list) {
    const rise = riseTime(ev.height), life = LIFE[ev.kind] ?? 2.5
    for (let n = 0; n < Math.max(1, ev.count); n++) {
      // a salvo fires left to right, 0.15 s apart
      const t0 = ev.t + n * 0.15
      if (t < t0 || t > t0 + rise + life) continue
      const off = ev.count > 1 ? (n / (ev.count - 1) - 0.5) * ev.spread : 0
      out.push({ ev, n, t0, x: ev.pos.x + off, y: ev.pos.y })
      if (out.length >= MAX_SHELLS) return out
    }
  }
  return out
}

function Fireworks({ project }: { project: Project }) {
  const total = MAX_SHELLS * STARS * TRAIL
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(total * 3), 3))
    g.setDrawRange(0, 0)
    return g
  }, [total])
  const mat = useMemo(() => new THREE.PointsMaterial({ map: glow(), size: 1.6, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }), [])
  const flash = useRef<THREE.PointLight>(null)
  const c1 = new THREE.Color(), c2 = new THREE.Color(), tmp = new THREE.Color()
  useFrame(() => {
    const show = project.show, ps = useShowPlay.getState()
    const pos = geo.attributes.position as THREE.BufferAttribute, col = geo.attributes.color as THREE.BufferAttribute
    if (!show?.fireworks.length || !(ps.active || ps.rendering)) { geo.setDrawRange(0, 0); if (flash.current) flash.current.intensity = 0; return }
    const t = showTime()
    let k = 0, flashI = 0
    const fx = new THREE.Vector3()
    for (const sh of shellsAt(show.fireworks, t)) {
      const { ev } = sh, rise = riseTime(ev.height), a = t - sh.t0, H = ev.height, seed = sh.t0 * 13 + sh.n
      c1.set(ev.colour); c2.set(ev.colour2 ?? ev.colour)
      if (a < rise) {
        // launch: a dim gold tail climbing and slowing
        const u = a / rise, z = H * (1 - (1 - u) * (1 - u))
        for (let j = 0; j < TRAIL * 3 && k < total; j++) {
          const zz = Math.max(0, z - j * 0.9)
          pos.setXYZ(k, sh.x + Math.sin(seed + zz) * 0.15, sh.y, zz)
          tmp.set('#ffb85c').multiplyScalar(0.7 * (1 - j / (TRAIL * 3)))
          col.setXYZ(k++, tmp.r, tmp.g, tmp.b)
        }
        continue
      }
      const b = a - rise, life = LIFE[ev.kind] ?? 2.5
      const R = Math.max(8, ev.caliberMm * 0.12 + H * 0.12) // burst radius, m
      if (b < 0.25) { flashI = Math.max(flashI, (1 - b / 0.25) * R * 60); fx.set(sh.x, sh.y, H) }
      const stars = ev.kind === 'comet' ? 1 : ev.kind === 'palm' ? 8 : ev.kind === 'ring' ? 60 : STARS
      for (let s = 0; s < stars; s++) {
        // direction: sphere, ring (tilted circle) or palm (few heavy fronds)
        let dx: number, dy: number, dz: number
        if (ev.kind === 'ring') { const q = (s / stars) * Math.PI * 2, tilt = rnd(seed) * 1.2; dx = Math.cos(q); dy = Math.sin(q) * Math.cos(tilt); dz = Math.sin(q) * Math.sin(tilt) }
        else if (ev.kind === 'comet') { dx = 0; dy = 0; dz = 1 }
        else { const zc = 1 - 2 * (s + 0.5) / stars, r = Math.sqrt(1 - zc * zc), q = s * 2.39996 + seed; dx = Math.cos(q) * r; dy = Math.sin(q) * r; dz = zc }
        const heavy = ev.kind === 'willow' || ev.kind === 'palm'
        const drag = heavy ? 1.6 : 2.4, g = heavy ? 4 : 6
        const v = R * drag * (0.9 + 0.2 * rnd(seed + s))
        const colourAt = ev.kind === 'chrysanthemum' || ev.kind === 'willow' ? '#ffcf7a' : undefined
        for (let j = 0; j < TRAIL && k < total; j++) {
          const tt = b - j * (heavy ? 0.12 : 0.05)
          if (tt < 0) break
          const spread = (v / drag) * (1 - Math.exp(-drag * tt))
          let x = sh.x + dx * spread, y = sh.y + dy * spread, z = H + dz * spread - 0.5 * g * tt * tt
          // crossette: each star splits in four at half life
          if (ev.kind === 'crossette' && tt > life * 0.45) { const q = (j + s) % 4 * Math.PI / 2, d2 = (tt - life * 0.45) * 6; x += Math.cos(q) * d2; z += Math.sin(q) * d2 }
          const age = tt / life
          let bright = Math.max(0, 1 - age * age) * (1 - j / TRAIL)
          if (ev.kind === 'strobe' && age > 0.3) bright *= rnd(Math.floor(t * 20) + s) > 0.5 ? 1.6 : 0
          if (age > 1) bright = 0
          if (colourAt) tmp.set(colourAt); else tmp.copy(c1).lerp(c2, Math.min(1, age * 1.4))
          tmp.multiplyScalar(bright * (j === 0 ? 1.4 : 1))
          pos.setXYZ(k, x, y, Math.max(0, z))
          col.setXYZ(k++, tmp.r, tmp.g, tmp.b)
        }
      }
    }
    geo.setDrawRange(0, k)
    pos.needsUpdate = true; col.needsUpdate = true
    if (flash.current) { flash.current.intensity = flashI; flash.current.position.copy(fx) }
  })
  return <group>
    <points geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
    <pointLight ref={flash} color="#ffe2b0" distance={400} decay={1.4} intensity={0} />
  </group>
}

/** Sample a word into points (x across, z up, about 1 unit wide). */
const textCache = new Map<string, { x: number; z: number }[]>()
function textPoints(text: string, n: number) {
  const key = text + ':' + n
  const hit = textCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas'), H = 64
  const ctx = c.getContext('2d')!
  ctx.font = `bold ${H}px system-ui, sans-serif`
  const W = Math.ceil(ctx.measureText(text).width) + 8
  c.width = W; c.height = H + 16
  ctx.font = `bold ${H}px system-ui, sans-serif`
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'
  ctx.fillText(text, 4, c.height / 2)
  const data = ctx.getImageData(0, 0, c.width, c.height).data
  const inside: { x: number; z: number }[] = []
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (data[(y * c.width + x) * 4 + 3] > 128) inside.push({ x: x / W - 0.5, z: (c.height / 2 - y) / W })
  // spread n drones evenly over the lit pixels
  const out = Array.from({ length: n }, (_, i) => inside[Math.floor((i / n) * inside.length)] ?? { x: 0, z: 0 })
  textCache.set(key, out)
  return out
}

function Drones({ project }: { project: Project }) {
  const d = project.show?.drones
  const count = Math.min(5000, d?.count ?? 0)
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geom = useMemo(() => new THREE.SphereGeometry(0.35, 8, 6), [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), [])
  const halo = useMemo(() => new THREE.PointsMaterial({ map: glow(), size: 7, sizeAttenuation: false, transparent: true, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }), [])
  const hgeo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); return g }, [count])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useEffect(() => () => { hgeo.dispose() }, [hgeo])
  useFrame(() => {
    const m = mesh.current, show = project.show, ps = useShowPlay.getState()
    if (!m || !show?.drones) return
    const st = ps.active || ps.rendering ? dronePositions(show.drones, showTime(), textPoints) : undefined
    m.visible = !!st
    hgeo.setDrawRange(0, st ? count : 0)
    if (!st) return
    const c = new THREE.Color(), hp = hgeo.attributes.position as THREE.BufferAttribute, hc = hgeo.attributes.color as THREE.BufferAttribute
    for (let i = 0; i < count; i++) {
      const p = st.pos[i]
      dummy.position.set(p.x, p.y, p.z); dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
      c.set(st.colour[i]).multiplyScalar(0.25 + 0.75 * st.lit)
      m.setColorAt(i, c)
      hp.setXYZ(i, p.x, p.y, p.z); hc.setXYZ(i, c.r, c.g, c.b)
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    hp.needsUpdate = true; hc.needsUpdate = true
  })
  if (!count) return null
  return <group>
    <instancedMesh key={count} ref={mesh} args={[geom, mat, count]} raycast={() => {}} frustumCulled={false} visible={false} />
    <points geometry={hgeo} material={halo} raycast={() => {}} frustumCulled={false} />
  </group>
}

export function ShowFx({ project }: { project: Project }) {
  if (!project.show) return null
  return <>
    {project.show.fireworks.length > 0 && <Fireworks project={project} />}
    {project.show.drones && project.show.drones.formations.length > 0 && <Drones project={project} />}
  </>
}
