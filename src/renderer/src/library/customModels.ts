import { Box3, Group, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import type { Vec3 } from '../lib/types'

export type ModelFormat = 'glb' | 'obj' | 'fbx' | 'dae' | '3ds' | 'stl'
export const MODEL_EXTENSIONS: ModelFormat[] = ['glb', 'obj', 'fbx', 'dae', '3ds', 'stl']
export interface FixtureModelNode {
  name: string
  matrix: number[]
  mesh?: string
  meshSize?: Vec3
  children: FixtureModelNode[]
}
export interface ModelAsset { id: string; name: string; format: ModelFormat; data: string; size: Vec3
  embedded?: { root: FixtureModelNode; meshes: Record<string, string> }
}
export function fixtureRenderModel(type?: { renderModel?: ModelAsset; embeddedModel?: ModelAsset }, builtIn?: boolean) {
  return builtIn ? undefined : type?.renderModel ?? type?.embeddedModel
}
export function base64(bytes: Uint8Array) {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)))
  return btoa(chunks.join(''))
}
function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const { fromBase64 } = Uint8Array as typeof Uint8Array & {
    fromBase64?: (text: string) => Uint8Array<ArrayBuffer>
  }
  if (fromBase64) return fromBase64(value)
  const raw = atob(value)
  // Mapping a string iterable with Uint8Array.from builds a large temporary array.
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
async function decodeFixtureModel(embedded: NonNullable<ModelAsset['embedded']>) {
  const meshes = new Map<string, Object3D>()
  // Parse one GLB at a time so their binary buffers and parser allocations do not overlap.
  for (const [name, value] of Object.entries(embedded.meshes)) {
    const bytes = decodeBase64(value)
    validateGlb(bytes)
    const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
    const yUp = new Group()
    yUp.rotation.x = Math.PI / 2
    yUp.add(scene)
    meshes.set(name, yUp)
  }
  const markers: Object3D[] = []
  const assemble = (node: FixtureModelNode): Group => {
    const group = new Group()
    group.name = node.name
    new Matrix4().fromArray(node.matrix).decompose(group.position, group.quaternion, group.scale)
    const mesh = node.mesh && meshes.get(node.mesh)
    if (mesh) {
      const instance = mesh.clone(true)
      if (node.meshSize) {
        const measured = new Box3().setFromObject(instance).getSize(new Vector3())
        const fit = (axis: 'x' | 'y' | 'z') => measured[axis] > 0 && node.meshSize![axis] > 0
          ? node.meshSize![axis] / measured[axis] : 1
        const scaled = new Group()
        scaled.scale.set(fit('x'), fit('y'), fit('z'))
        scaled.add(instance)
        group.add(scaled)
      } else group.add(instance)
    }
    if (node.name === 'OpenRigEmitter') {
      group.userData.openRigEmitterIndex = markers.length
      markers.push(group)
    }
    for (const child of node.children) group.add(assemble(child))
    return group
  }
  const model = assemble(embedded.root)
  model.updateMatrixWorld(true)
  const box = new Box3().setFromObject(model)
  if (box.isEmpty()) throw new Error('The fixture does not include renderable geometry.')
  const tilt = model.getObjectByName('Tilt')
  if (tilt && markers.length && !tilt.getObjectByName('BeamOrigin')) {
    const centre = new Vector3()
    for (const marker of markers) centre.add(marker.getWorldPosition(new Vector3()))
    const origin = new Group()
    origin.name = 'BeamOrigin'
    origin.position.copy(tilt.worldToLocal(centre.divideScalar(markers.length)))
    tilt.add(origin)
  }
  const dimensions = box.getSize(new Vector3())
  const pivot = new Group()
  pivot.add(model)
  return { model: pivot, size: { x: dimensions.x, y: dimensions.y, z: dimensions.z } }
}
export interface ModelPlacement { asset: ModelAsset; origin?: Vec3; attachments?: { name: string; offset: Vec3 }[] }

function validateGlb(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.length < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== data.length || view.getUint32(16, true) !== 0x4e4f534a) throw new Error('Select a valid GLB 2 model.')
  const length = view.getUint32(12, true)
  if (length > data.length - 20) throw new Error('The GLB JSON chunk is incomplete.')
  const json = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + length)))
  if ([...(json.buffers ?? []), ...(json.images ?? [])].some((entry) => entry.uri)) throw new Error('Export a self-contained GLB with embedded textures and buffers.')
}

async function decodeModel(format: ModelAsset['format'], data: Uint8Array) {
  const root = new Group()
  const buf = () => data.buffer instanceof ArrayBuffer && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
    ? data.buffer
    : data.slice().buffer
  let content: Object3D
  switch (format) {
    case 'obj': content = new OBJLoader().parse(new TextDecoder().decode(data)); break
    case 'fbx': content = new FBXLoader().parse(buf(), ''); break
    // Collada converts its own units and up axis to metres, Y up
    case 'dae': { const r = new ColladaLoader().parse(new TextDecoder().decode(data), ''); if (!r) throw new Error('That COLLADA file could not be read.'); content = r.scene; break }
    case '3ds': content = new TDSLoader().parse(buf(), ''); break
    case 'stl': content = new Mesh(new STLLoader().parse(buf()), new MeshStandardMaterial({ color: '#9aa0a8', roughness: 0.6 })); break
    default: validateGlb(data); content = (await new GLTFLoader().parseAsync(buf(), '')).scene
  }
  // GLB, OBJ, FBX and COLLADA are Y up; 3DS and STL are usually drawn Z up already
  if (format !== '3ds' && format !== 'stl') root.rotation.x = Math.PI / 2
  root.add(content)
  root.updateMatrixWorld(true)
  let bounds = new Box3().setFromObject(root)
  if (bounds.isEmpty()) throw new Error('The model does not contain renderable geometry.')
  // files drawn in centimetres or millimetres (common for FBX, 3DS and STL): bring them to metres
  const big = Math.max(...bounds.getSize(new Vector3()).toArray())
  if (format !== 'dae' && big > 150) {
    const k = format === 'stl' || big > 15000 ? 0.001 : 0.01
    root.scale.setScalar(k)
    root.updateMatrixWorld(true)
    bounds = new Box3().setFromObject(root)
  }
  const dimensions = bounds.getSize(new Vector3())
  if (![dimensions.x, dimensions.y, dimensions.z].every(Number.isFinite)) throw new Error('The model dimensions are invalid.')
  const pivot = new Group()
  const centre = bounds.getCenter(new Vector3())
  root.position.set(-centre.x, -centre.y, -centre.z)
  pivot.add(root)
  return { model: pivot, size: { x: Math.max(.001, dimensions.x), y: Math.max(.001, dimensions.y), z: Math.max(.001, dimensions.z) } }
}

const cache = new Map<string, Promise<Awaited<ReturnType<typeof decodeModel>>>>()
export function loadModel(asset: ModelAsset) {
  let entry = cache.get(asset.id)
  if (!entry) {
    entry = (async () => {
      if (asset.embedded) return decodeFixtureModel(asset.embedded)
      return decodeModel(asset.format, decodeBase64(asset.data))
    })()
    cache.set(asset.id, entry)
    if (cache.size > 24) cache.delete(cache.keys().next().value!)
  }
  return entry
}

export async function importModel(file: { name: string; data: Uint8Array }, id: string): Promise<ModelAsset> {
  if (file.data.length < 1 || file.data.length > 48_000_000) throw new Error('Choose a 3D model up to 48 MB.')
  const ext = file.name.split('.').at(-1)?.toLowerCase() as ModelFormat
  if (!MODEL_EXTENSIONS.includes(ext)) throw new Error('Choose a GLB, OBJ, FBX, COLLADA (.dae), 3DS or STL model.')
  const decoded = await decodeModel(ext, file.data)
  cache.set(id, Promise.resolve(decoded))
  if (cache.size > 24) cache.delete(cache.keys().next().value!)
  return { id, name: file.name.replace(/\.[^.]+$/, ''), format: ext, data: base64(file.data), size: decoded.size }
}
