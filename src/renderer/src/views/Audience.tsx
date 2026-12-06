import { beatVisualPulse } from '../lib/beatAudio'
import { useFrame } from '@react-three/fiber'
import { toWorld } from '../engine/rigChanges'
// A full house: a seated person in each filled chair and guests standing round cocktail tables, drawn
// as instanced meshes (one draw call per body part) with varied clothing, skin and hair.
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BoxObj, Project } from '../lib/types'

export interface AudienceSettings { on: boolean; fill: number; standing: boolean; seed?: number; roomCount?: number; animate?: boolean; roomWidth?: number; roomDepth?: number }

const TOPS = ['#1f2a44', '#3b3f46', '#6b1f2a', '#24443a', '#d8d6cf', '#2d5a8c', '#141518', '#7a5a3a', '#8b2f5e', '#5b6b7a', '#c9b27a', '#30343c']
const LEGS = ['#16181c', '#23262c', '#2a3446', '#3a3a3a', '#4b3b2a']
const SKIN = ['#f1c7a8', '#e0ad88', '#c99474', '#a8714f', '#7d4e33', '#5a3825']
const HAIR = ['#141110', '#2b1e16', '#4a3020', '#7a5230', '#b48a55', '#9a9a98', '#d6c49a']

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
  const g = new THREE.CapsuleGeometry(r, a.distanceTo(b), 3, 8)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()))
  const m = a.clone().add(b).multiplyScalar(0.5)
  return g.translate(m.x, m.y, m.z)
}
const clean = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => {
  const n = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k)
  return n
}), false)!

type Part = 'top' | 'legs' | 'skin' | 'hair' | 'shoes'
/** Body parts from the floor, facing −Y. Seated on a 460 mm seat, or standing. */
function bodyParts(seated: boolean): Record<Part, THREE.BufferGeometry> {
  const p: Record<Part, THREE.BufferGeometry[]> = { top: [], legs: [], skin: [], hair: [], shoes: [] }
  const hip = seated ? 0.52 : 0.92, shoulder = hip + 0.5, head = shoulder + 0.2
  for (const sx of [-1, 1]) {
    if (seated) {
      p.legs.push(tube(V(sx * 0.09, 0.04, hip - 0.02), V(sx * 0.1, -0.36, hip - 0.04), 0.068))
      p.legs.push(tube(V(sx * 0.1, -0.38, hip - 0.06), V(sx * 0.11, -0.4, 0.1), 0.05))
      p.shoes.push(new THREE.BoxGeometry(0.1, 0.25, 0.07).translate(sx * 0.11, -0.45, 0.035))
      p.top.push(tube(V(sx * 0.2, 0.06, shoulder - 0.04), V(sx * 0.22, -0.06, hip + 0.2), 0.048))
      p.top.push(tube(V(sx * 0.22, -0.06, hip + 0.2), V(sx * 0.15, -0.28, hip + 0.08), 0.042))
      p.skin.push(new THREE.SphereGeometry(0.045, 8, 6).translate(sx * 0.14, -0.33, hip + 0.07))
    } else {
      p.legs.push(tube(V(sx * 0.1, 0, hip - 0.02), V(sx * 0.1, 0, 0.1), 0.06))
      p.shoes.push(new THREE.BoxGeometry(0.1, 0.26, 0.07).translate(sx * 0.1, -0.05, 0.035))
      p.top.push(tube(V(sx * 0.21, 0, shoulder - 0.04), V(sx * 0.24, -0.02, hip + 0.06), 0.046))
      p.skin.push(new THREE.SphereGeometry(0.045, 8, 6).translate(sx * 0.24, -0.03, hip + 0.0))
    }
  }
  const torso = new THREE.LatheGeometry([[0.14, 0], [0.16, 0.12], [0.17, 0.3], [0.19, 0.46], [0.15, 0.53], [0.05, 0.56]].map(([r, z]) => new THREE.Vector2(r, z)), 14)
  torso.rotateX(Math.PI / 2).scale(1, 0.62, 1).translate(0, seated ? 0.06 : 0, hip - 0.06)
  p.top.push(torso)
  p.skin.push(new THREE.CylinderGeometry(0.048, 0.052, 0.09, 8).rotateX(Math.PI / 2).translate(0, seated ? 0.05 : 0, head - 0.12))
  p.skin.push(new THREE.SphereGeometry(0.102, 12, 10).scale(0.88, 1, 1.12).translate(0, seated ? 0.04 : 0, head))
  p.hair.push(new THREE.SphereGeometry(0.106, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(Math.PI / 2).rotateX(-0.25).scale(0.9, 1.02, 1.1).translate(0, seated ? 0.05 : 0.01, head + 0.02))
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, clean(v)])) as Record<Part, THREE.BufferGeometry>
}

let cache: { seated: Record<Part, THREE.BufferGeometry>; standing: Record<Part, THREE.BufferGeometry> } | undefined
const geometries = () => (cache ??= { seated: bodyParts(true), standing: bodyParts(false) })
const materials: Record<Part, THREE.MeshStandardMaterial> = {
  top: new THREE.MeshStandardMaterial({ roughness: 0.85 }), legs: new THREE.MeshStandardMaterial({ roughness: 0.8 }),
  skin: new THREE.MeshStandardMaterial({ roughness: 0.6 }), hair: new THREE.MeshStandardMaterial({ roughness: 0.75 }),
  shoes: new THREE.MeshStandardMaterial({ color: '#121212', roughness: 0.4 })
}

/** Stable pseudo-random number for an id. */
export function hash01(s: string, salt = 0) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return ((h >>> 0) % 100000) / 100000
}

export interface Person { x: number; y: number; z: number; rot: number; seated: boolean; id: string }
const isChair = (o: BoxObj) => o.venueModel?.kind === 'banquet-chair' || (!!o.furnitureParts && /chair|seat/i.test(o.name))

/** Who is in the room: a share of the chairs filled, and guests round each cocktail table. */
export function audiencePeople(p: Project, s: AudienceSettings): Person[] {
  if (!s.on) return []
  const out: Person[] = []
  const seed = s.seed ?? 0
  for (const o of p.objects) {
    if (o.kind !== 'box') continue
    if (isChair(o)) {
      if (hash01(o.id, seed) >= s.fill) continue
      out.push({ x: o.pos.x, y: o.pos.y, z: o.pos.z - o.size.z / 2, rot: o.rot.z, seated: true, id: o.id })
    } else if (s.standing && o.venueModel?.kind === 'cocktail-table') {
      const n = 2 + Math.floor(hash01(o.id, seed + 7) * 3)
      for (let i = 0; i < n; i++) {
        if (hash01(o.id + i, seed + 3) >= Math.max(0.35, s.fill)) continue
        const a = (i / n) * Math.PI * 2 + hash01(o.id, seed + 11) * 6.28, r = o.size.x / 2 + 0.38
        // facing the table: front is −Y, so a person facing direction θ turns θ + 90°
        out.push({ x: o.pos.x + Math.cos(a) * r, y: o.pos.y + Math.sin(a) * r, z: o.pos.z - o.size.z / 2, rot: (a + Math.PI) * 180 / Math.PI + 90, seated: false, id: o.id + ':' + i })
      }
    }
  }
  const drawing = p.underlays.find((u) => u.venueDrawing?.room?.outline.length)
  const outline = drawing?.venueDrawing?.room?.outline.map(toWorld(drawing))
  const width = Math.max(1, s.roomWidth ?? 12), depth = Math.max(1, s.roomDepth ?? 10)
  const bounds = outline?.length ? [
    Math.min(...outline.map((q) => q.x)), Math.max(...outline.map((q) => q.x)),
    Math.min(...outline.map((q) => q.y)), Math.max(...outline.map((q) => q.y)),
  ] : [-width / 2, width / 2, -depth, 0]
  const count = Math.max(0, Math.min(1000, Math.floor(s.roomCount ?? 0)))
  const obstacles = p.objects.filter((o): o is BoxObj => o.kind === 'box' &&
    (o.role === 'deck' || o.role === 'set') && o.pos.z - o.size.z / 2 < 1.4)
  const inside = (x: number, y: number) => {
    if (!outline) return true
    let result = false
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i], b = outline[j]
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result
    }
    return result
  }
  for (let i = 0, added = 0; i < count * 12 && added < count; i++) {
    const id = 'room-' + i
    const x = bounds[0] + hash01(id, seed + 5) * (bounds[1] - bounds[0])
    const y = bounds[2] + hash01(id, seed + 13) * (bounds[3] - bounds[2])
    if (!inside(x, y) || out.some((q) => Math.hypot(x - q.x, y - q.y) < .55) ||
        obstacles.some((o) => {
          const yaw = o.rot.z * Math.PI / 180, dx = x - o.pos.x, dy = y - o.pos.y
          return Math.abs(dx * Math.cos(yaw) + dy * Math.sin(yaw)) < o.size.x / 2 + .25 &&
            Math.abs(-dx * Math.sin(yaw) + dy * Math.cos(yaw)) < o.size.y / 2 + .25
        })) continue
    out.push({ id, x, y, z: 0, rot: 150 + hash01(id, seed + 21) * 60, seated: false })
    added++
  }
  return out
}

const dummy = new THREE.Object3D()
const colour = new THREE.Color()
function Crowd({ people, seated, animate }: { people: Person[]; seated: boolean; animate?: boolean }) {
  const parts = geometries()[seated ? 'seated' : 'standing']
  const group = useRef<THREE.Group>(null)
  const refs = useRef<Partial<Record<Part, THREE.InstancedMesh | null>>>({})
  const cap = Math.ceil(Math.max(1, people.length) / 256) * 256
  useEffect(() => {
    for (const part of Object.keys(parts) as Part[]) {
      const m = refs.current[part]
      if (!m) continue
      people.forEach((q, i) => {
        dummy.position.set(q.x, q.y, q.z)
        dummy.rotation.set(0, 0, q.rot * Math.PI / 180)
        const k = 0.94 + hash01(q.id, 5) * 0.12
        dummy.scale.set(k, k, k)
        dummy.updateMatrix()
        m.setMatrixAt(i, dummy.matrix)
        const pick = (list: string[], salt: number) => list[Math.floor(hash01(q.id, salt) * list.length)]
        if (part !== 'shoes') m.setColorAt(i, colour.set(part === 'top' ? pick(TOPS, 1) : part === 'legs' ? pick(LEGS, 2) : part === 'skin' ? pick(SKIN, 3) : pick(HAIR, 4)))
      })
      m.count = people.length
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
      m.computeBoundingSphere()
    }
  }, [people, parts, animate])
  const last = useRef(-1)
  const animated = useMemo(() => people.slice(0, 350).map((person) => ({
    person, phase: hash01(person.id, 19) * 8, scale: .94 + hash01(person.id, 5) * .12
  })), [people])
  useFrame(({ clock }) => {
    if (!animate) {
      if (group.current) group.current.position.z = 0
      return
    }
    const t = clock.elapsedTime
    const frame = Math.floor(t * 15)
    if (frame === last.current) return
    last.current = frame
    const beat = beatVisualPulse()
    if (group.current) group.current.position.z = beat * (seated ? .008 : .024)
    const meshes = Object.values(refs.current)
    animated.forEach(({ person, phase: offset, scale }, index) => {
      const phase = t * 1.8 + offset
      const sway = Math.sin(phase)
      dummy.position.set(person.x + (seated ? .012 : .043) * sway, person.y, person.z + beat * (seated ? .015 : .05))
      dummy.rotation.set(.016 * Math.cos(phase), .022 * sway, person.rot * Math.PI / 180 + .055 * sway)
      dummy.scale.setScalar(scale)
      dummy.updateMatrix()
      for (const mesh of meshes) mesh?.setMatrixAt(index, dummy.matrix)
    })
    for (const mesh of meshes) if (mesh) mesh.instanceMatrix.needsUpdate = true
  })
  if (!people.length) return null
  return <group ref={group}>{(Object.keys(parts) as Part[]).map((part) => <instancedMesh key={part + cap} ref={(m) => { refs.current[part] = m }}
    args={[parts[part], materials[part], cap]} castShadow receiveShadow frustumCulled={false} raycast={() => {}} />)}</group>
}

export function AudienceLayer({ project, settings }: { project: Project; settings?: AudienceSettings }) {
  const people = useMemo(() => settings ? audiencePeople(project, settings) : [], [project.objects, project.underlays, settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const seated = useMemo(() => people.filter((q) => q.seated), [people])
  const standing = useMemo(() => people.filter((q) => !q.seated), [people])
  if (!settings?.on) return null
  return <group><Crowd people={seated} seated animate={settings.animate} /><Crowd people={standing} seated={false} animate={settings.animate} /></group>
}
