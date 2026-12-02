import { Box3, Group, Vector3 } from 'three'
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
export interface ModelAsset { id: string; name: string; format: ModelFormat; data: string; size: Vec3 }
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
  const buf = () => data.slice().buffer as ArrayBuffer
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
      const raw = atob(asset.data)
      return decodeModel(asset.format, Uint8Array.from(raw, (c) => c.charCodeAt(0)))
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
  const chunks: string[] = []
  for (let i = 0; i < file.data.length; i += 8192) chunks.push(String.fromCharCode(...file.data.subarray(i, i + 8192)))
  cache.set(id, Promise.resolve(decoded))
  if (cache.size > 24) cache.delete(cache.keys().next().value!)
  return { id, name: file.name.replace(/\.[^.]+$/, ''), format: ext, data: btoa(chunks.join('')), size: decoded.size }
}
