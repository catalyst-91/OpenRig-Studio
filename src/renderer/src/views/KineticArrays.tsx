// Kinetic arrays in 3D: winch bodies, cables and lit shapes moving to the formations on the show clock.
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { kineticState, winches, type KineticArray, type KineticShape } from '../engine/kinetics'
import { showTime } from '../lib/showPlayback'
import { useStore } from '../lib/store'

function starGeometry(r: number) {
  const s = new THREE.Shape()
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? r * 0.45 : r; i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr) }
  const g = new THREE.ExtrudeGeometry(s, { depth: r * 0.15, bevelEnabled: false })
  g.translate(0, 0, -r * 0.075)
  return g
}

/** Geometry for one element, its top at z = 0, in the stage frame (Z up, facing the audience at −Y). */
export function shapeGeometry(shape: KineticShape, size: number): THREE.BufferGeometry {
  const r = size / 2, tube = Math.max(0.01, size * 0.04)
  const upright = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2) // XY-plane shapes stood up to face the audience
  let g: THREE.BufferGeometry
  switch (shape) {
    case 'ball': g = new THREE.SphereGeometry(r, 20, 14); break
    case 'cylinder': g = new THREE.CylinderGeometry(size * 0.12, size * 0.12, size, 16).rotateX(Math.PI / 2); break
    case 'bar': g = new THREE.CylinderGeometry(0.03, 0.03, size, 12).rotateZ(Math.PI / 2); break
    case 'square': g = new THREE.BoxGeometry(size, 0.03, size); break
    case 'square-frame': g = upright(new THREE.TorusGeometry(r * Math.SQRT2, tube, 6, 4).rotateZ(Math.PI / 4)); break
    case 'ring': g = upright(new THREE.TorusGeometry(r, tube, 8, 40)); break
    case 'triangle': g = upright(new THREE.TorusGeometry(r, tube, 6, 3).rotateZ(Math.PI / 2)); break
    case 'disc': g = new THREE.CylinderGeometry(r, r, 0.03, 32); break
    case 'hexagon': g = new THREE.CylinderGeometry(r, r, 0.03, 6).rotateY(Math.PI / 6); break
    case 'cube': g = new THREE.BoxGeometry(size, size, size); break
    case 'pyramid': g = new THREE.ConeGeometry(r, size, 4).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4); break // point down
    case 'diamond': g = new THREE.OctahedronGeometry(r); break
    case 'teardrop': { const pts: THREE.Vector2[] = []; for (let i = 0; i <= 16; i++) { const u = i / 16; pts.push(new THREE.Vector2(r * Math.sin(Math.PI * u) * Math.pow(u, 0.6), -size * u)) } g = new THREE.LatheGeometry(pts, 20).rotateX(Math.PI / 2); g.translate(0, 0, size / 2); break }
    case 'star': g = upright(starGeometry(r)); break
  }
  g.computeBoundingBox()
  g.translate(0, 0, -g.boundingBox!.max.z) // hang from the top
  return g
}

function Array1({ a }: { a: KineticArray }) {
  const ws = useMemo(() => winches(a), [a])
  const geo = useMemo(() => shapeGeometry(a.shape, a.sizeM), [a.shape, a.sizeM])
  const els = useRef<(THREE.Mesh | null)[]>([])
  const cables = useRef<(THREE.Mesh | null)[]>([])
  const last = useRef(-1)
  const mats = useMemo(() => ws.map(() => new THREE.MeshStandardMaterial({ color: '#202020', emissive: '#ffffff', emissiveIntensity: 1.2, roughness: 0.5 })), [ws])
  useFrame(() => {
    const now = performance.now()
    if (now - last.current < 33) return
    last.current = now
    const st = kineticState(a, showTime(), ws)
    st.forEach((s, i) => {
      const m = els.current[i], c = cables.current[i]
      if (m) m.position.z = -s.drop
      if (c) { c.scale.z = Math.max(0.001, s.drop); c.position.z = -s.drop / 2 }
      mats[i].emissive.set(s.colour)
    })
  })
  return <group>{ws.map((w, i) => <group key={i} position={[w.pos.x, w.pos.y, w.pos.z]} rotation={[0, 0, (a.rotZ * Math.PI) / 180]}>
    <mesh position={[0, 0, 0.08]}><boxGeometry args={[0.18, 0.14, 0.16]} /><meshStandardMaterial color="#2a2d33" /></mesh>
    <mesh ref={(m) => { cables.current[i] = m }}><boxGeometry args={[0.006, 0.006, 1]} /><meshBasicMaterial color="#9aa3ad" /></mesh>
    <mesh ref={(m) => { els.current[i] = m }} geometry={geo} material={mats[i]} name={`kin:${a.id}:${i}`}
      onPointerOver={(e) => { e.stopPropagation(); useStore.getState().set({ hoverId: `kin:${a.id}:${i}` }) }}
      onPointerOut={() => { if (useStore.getState().hoverId === `kin:${a.id}:${i}`) useStore.getState().set({ hoverId: undefined }) }} />
  </group>)}</group>
}

export function KineticArrays() {
  const arrays = useStore((s) => s.project.kinetics) ?? []
  return <>{arrays.map((a) => <Array1 key={a.id} a={a} />)}</>
}
