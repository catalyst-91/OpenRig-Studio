// Rendered 3D thumbnails for the stage library: one shared offscreen renderer, cached data URLs.
import * as THREE from 'three'
import type { Vec3 } from '../lib/types'
import type { FurniturePart } from '../library/furniture'
import { finishMaterial, mergedParts } from './partGeometry'

let renderer: THREE.WebGLRenderer | null | undefined
let scene: THREE.Scene, camera: THREE.OrthographicCamera, root: THREE.Group
const cache = new Map<string, string>()
const queue: { key: string; run: () => void }[] = []
let pumping = false

function setup(): boolean {
  if (renderer !== undefined) return !!renderer
  try {
    const canvas = document.createElement('canvas')
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' })
    renderer.setSize(128, 128, false)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight('#dfe7f2', '#2a2622', 1.6))
    const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(-3, -4, 6); scene.add(key)
    const rim = new THREE.DirectionalLight('#9fb8ff', 0.9); rim.position.set(4, 3, 2); scene.add(rim)
    root = new THREE.Group(); scene.add(root)
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100)
    camera.up.set(0, 0, 1)
  } catch { renderer = null }
  return !!renderer
}

function render(parts: FurniturePart[], size: Vec3, color: string): string {
  const groups = mergedParts({ furnitureParts: parts, size })
  const base = new THREE.MeshStandardMaterial({ color, roughness: 0.75 })
  const mats: THREE.Material[] = []
  for (const g of groups) {
    const col = g.color ?? color
    const m = g.finish && g.finish !== 'matte' ? finishMaterial(g.finish, col, base, true) : new THREE.MeshStandardMaterial({ color: col, roughness: 0.75 })
    mats.push(m)
    root.add(new THREE.Mesh(g.geo, m))
  }
  // fit an isometric-ish camera (front-left, above; audience side is −Y) to the bounding sphere
  const box = new THREE.Box3().setFromObject(root)
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const r = Math.max(0.05, sphere.radius)
  const dir = new THREE.Vector3(-0.75, -1, 0.85).normalize()
  camera.position.copy(sphere.center).addScaledVector(dir, r * 4)
  camera.lookAt(sphere.center)
  camera.left = camera.bottom = -r * 1.02; camera.right = camera.top = r * 1.02
  camera.near = r * 0.5; camera.far = r * 8
  camera.updateProjectionMatrix()
  renderer!.render(scene, camera)
  const url = renderer!.domElement.toDataURL('image/png')
  for (const c of [...root.children]) { root.remove(c); (c as THREE.Mesh).geometry.dispose() }
  for (const m of mats) if (m !== base) m.dispose()
  base.dispose()
  return url
}

function pump() {
  if (pumping) return
  pumping = true
  const step = (deadline?: IdleDeadline) => {
    const until = performance.now() + 12
    while (queue.length && (deadline ? deadline.timeRemaining() > 2 : performance.now() < until)) queue.shift()!.run()
    if (queue.length) schedule(step)
    else pumping = false
  }
  schedule(step)
}
const schedule = (fn: (d?: IdleDeadline) => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 120 }) : setTimeout(() => fn(), 16))

/** Get a cached 3D thumbnail, or queue it and call back when ready. Returns null when WebGL is unavailable. */
export function thumbnail(key: string, parts: FurniturePart[], size: Vec3, color: string, done: (url: string) => void): string | null {
  const hit = cache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined' || !setup()) return null
  if (!queue.some((q) => q.key === key)) queue.push({ key, run: () => {
    if (!cache.has(key)) { try { cache.set(key, render(parts, size, color)) } catch { cache.set(key, '') } }
    const u = cache.get(key); if (u) done(u)
  } })
  else { const prev = queue.find((q) => q.key === key)!; const run = prev.run; prev.run = () => { run(); const u = cache.get(key); if (u) done(u) } }
  pump()
  return ''
}
