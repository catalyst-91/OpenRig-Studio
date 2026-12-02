// VR and AR walk-throughs: the live 3D scene baked into a plain model (GLB for headsets, Android and
// Blender; USDZ for iPhone and iPad AR Quick Look) at full size or tabletop scale, and an immersive
// WebXR session standing at a seat, FOH or on stage when a headset is connected.
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'
import type { Project } from '../lib/types'
import { seatObjects } from '../engine/sightlines'

const PLAIN = (m: THREE.Material): m is THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial =>
  (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshBasicMaterial).isMeshBasicMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial

function plainMaterial(m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial, cache: Map<THREE.Material, THREE.MeshStandardMaterial>) {
  let out = cache.get(m)
  if (!out) {
    const std = m as THREE.MeshStandardMaterial
    const basic = !!(m as THREE.MeshBasicMaterial).isMeshBasicMaterial
    out = new THREE.MeshStandardMaterial({
      color: m.color.clone(), opacity: m.opacity, transparent: m.transparent && m.opacity < 0.99, side: m.side,
      metalness: std.isMeshStandardMaterial ? std.metalness : 0, roughness: std.isMeshStandardMaterial ? std.roughness : 0.8,
      emissive: (m as THREE.MeshStandardMaterial).emissive?.clone() ?? new THREE.Color(basic ? m.color : 0x000000),
      emissiveIntensity: basic ? 0.6 : (std.emissiveIntensity ?? 1)
    })
    out.name = m.name
    cache.set(m, out)
  }
  return out
}

/** Copies every visible, plainly-shaded mesh under `root` into a new Y-up scene in metres, scaled and set
 * on the floor at the origin. Beams, labels, lines, grids and shader effects are left out. */
export function bakeScene(root: THREE.Object3D, scale = 1): { scene: THREE.Scene; meshes: number; size: THREE.Vector3 } {
  root.updateMatrixWorld(true)
  const scene = new THREE.Scene()
  const group = new THREE.Group()
  const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>()
  let meshes = 0
  const add = (geo: THREE.BufferGeometry, matrix: THREE.Matrix4, mat: THREE.Material | THREE.Material[], name: string) => {
    const list = Array.isArray(mat) ? mat : [mat]
    if (!list.length || !list.every(PLAIN)) return
    if (list.every((m) => m.transparent && m.opacity < 0.05) || list.every((m) => !m.visible)) return
    if (!geo.getAttribute('position')) return
    const g = new THREE.BufferGeometry()
    for (const k of ['position', 'normal', 'uv'] as const) { const a = geo.getAttribute(k); if (a) g.setAttribute(k, (a as THREE.BufferAttribute).clone()) }
    if (geo.index) g.setIndex(geo.index.clone())
    for (const gr of geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex)
    g.applyMatrix4(matrix)
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    const out = new THREE.Mesh(g, Array.isArray(mat) ? list.map((m) => plainMaterial(m, mats)) : plainMaterial(list[0], mats))
    out.name = name
    group.add(out)
    meshes++
  }
  const im = new THREE.Matrix4(), wm = new THREE.Matrix4()
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) return
    if ((o as THREE.InstancedMesh).isInstancedMesh) {
      const inst = o as THREE.InstancedMesh
      for (let i = 0; i < inst.count; i++) { inst.getMatrixAt(i, im); add(inst.geometry, wm.multiplyMatrices(inst.matrixWorld, im), inst.material, inst.name) }
    } else add(mesh.geometry, mesh.matrixWorld, mesh.material, o.name || o.parent?.name || '')
  })
  const box = new THREE.Box3().setFromObject(group)
  const c = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3())
  group.position.set(-c.x * scale, box.isEmpty() ? 0 : -box.min.y * scale, -c.z * scale)
  group.scale.setScalar(scale)
  scene.add(group)
  scene.updateMatrixWorld(true)
  return { scene, meshes, size: box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3()).multiplyScalar(scale) }
}

export async function toGlb(scene: THREE.Scene) {
  const data = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true })
  return new Uint8Array(data as ArrayBuffer)
}

export async function toUsdz(scene: THREE.Scene) {
  const data: unknown = await new USDZExporter().parseAsync(scene, { quickLookCompatible: true, ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } } } as never)
  return data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer)
}

// ---------- standing points for VR ----------
export interface Viewpoint { id: string; name: string; at: { x: number; y: number }; look: { x: number; y: number }; z?: number }

/** Places to stand: front row, FOH, back of the house, on stage looking out, and each show camera. Stage frame (Z-up). */
export function viewpoints(p: Project): Viewpoint[] {
  const decks = p.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  const stage = decks.length ? { x: decks.reduce((a, d) => a + d.pos.x, 0) / decks.length, y: decks.reduce((a, d) => a + d.pos.y, 0) / decks.length } : { x: 0, y: 4 }
  const deckTop = decks.length ? Math.max(...decks.map((d) => (d.kind === 'box' ? d.pos.z + d.size.z / 2 : 0))) : 0
  const seats = seatObjects(p)
  const area = p.settings.audio?.audience
  const front = seats.length ? seats.reduce((a, s) => (s.pos.y > a.pos.y ? s : a)).pos : area ? { x: (area.x0 + area.x1) / 2, y: area.y1 } : { x: stage.x, y: stage.y - 10 }
  const back = seats.length ? seats.reduce((a, s) => (s.pos.y < a.pos.y ? s : a)).pos : area ? { x: (area.x0 + area.x1) / 2, y: area.y0 } : { x: stage.x, y: stage.y - 30 }
  const foh = p.objects.find((o) => o.kind === 'box' && /\bfoh\b|front of house|mix/i.test(o.name))
  const out: Viewpoint[] = [
    { id: 'front', name: 'Front row, centre', at: { x: front.x, y: front.y }, look: stage },
    ...(foh ? [{ id: 'foh', name: 'FOH position', at: { x: foh.pos.x, y: foh.pos.y + 0.5 }, look: stage, z: foh.kind === 'box' ? foh.pos.z + foh.size.z / 2 : 0 }] : []),
    { id: 'back', name: 'Back of the house', at: { x: back.x, y: back.y }, look: stage },
    { id: 'stage', name: 'Centre stage, looking out', at: stage, look: { x: front.x, y: front.y }, z: deckTop }
  ]
  for (const c of p.cameras ?? []) out.push({ id: 'cam-' + c.id, name: `Camera: ${c.name}`, at: { x: c.pos.x, y: c.pos.y }, look: { x: c.target.x, y: c.target.y }, z: Math.max(0, c.pos.z - 1.6) })
  return out
}

/** The reference-space offset that puts a standing viewer at `v` facing its look point (three world is Y-up, stage +Y is −Z). */
export function viewerTransform(v: Viewpoint) {
  const px = v.at.x, pz = -v.at.y, dx = v.look.x - v.at.x, dz = -(v.look.y - v.at.y)
  const yaw = Math.atan2(-dx, -dz)
  return { position: { x: px, y: v.z ?? 0, z: pz }, yaw, quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw) }
}

let session: XRSession | null = null
export const vrSupported = async () => { try { return !!(await navigator.xr?.isSessionSupported('immersive-vr')) } catch { return false } }

export async function enterVr(gl: THREE.WebGLRenderer, v: Viewpoint) {
  if (!navigator.xr) throw new Error('This computer has no WebXR runtime. Connect a headset with its PC link software (SteamVR or Meta Quest Link) running.')
  if (session) await session.end()
  const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] })
  gl.xr.enabled = true
  gl.xr.setReferenceSpaceType('local-floor')
  await gl.xr.setSession(s)
  delete (gl.xr as unknown as { __openrigBase?: XRReferenceSpace }).__openrigBase
  session = s
  s.addEventListener('end', () => { session = null; gl.xr.enabled = false })
  moveVr(gl, v)
}

export function moveVr(gl: THREE.WebGLRenderer, v: Viewpoint) {
  const base = gl.xr.getReferenceSpace()
  if (!session || !base) return
  const t = viewerTransform(v)
  const pose = new XRRigidTransform({ x: t.position.x, y: t.position.y, z: t.position.z, w: 1 }, { x: t.quat.x, y: t.quat.y, z: t.quat.z, w: t.quat.w })
  // offset spaces chain, so always offset the session's original floor space
  const root = (gl.xr as unknown as { __openrigBase?: XRReferenceSpace }).__openrigBase ?? base
  ;(gl.xr as unknown as { __openrigBase?: XRReferenceSpace }).__openrigBase = root
  gl.xr.setReferenceSpace(root.getOffsetReferenceSpace(pose.inverse))
}

export const exitVr = async () => { await session?.end() }
export const inVr = () => !!session
