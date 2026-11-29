import { Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import type { Vec3 } from '../lib/types'

export interface ModelAsset { id: string; name: string; format: 'glb' | 'obj'; data: string; size: Vec3 }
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
  const content = format === 'obj' ? new OBJLoader().parse(new TextDecoder().decode(data))
    : (validateGlb(data), (await new GLTFLoader().parseAsync(data.slice().buffer as ArrayBuffer, '')).scene)
  root.rotation.x = Math.PI / 2
  root.add(content)
  root.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(root)
  if (bounds.isEmpty()) throw new Error('The model does not contain renderable geometry.')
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
  if (file.data.length < 1 || file.data.length > 24_000_000) throw new Error('Choose a GLB or OBJ up to 24 MB.')
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  if (ext !== 'glb' && ext !== 'obj') throw new Error('Choose a GLB or OBJ model.')
  const decoded = await decodeModel(ext, file.data)
  const chunks: string[] = []
  for (let i = 0; i < file.data.length; i += 8192) chunks.push(String.fromCharCode(...file.data.subarray(i, i + 8192)))
  cache.set(id, Promise.resolve(decoded))
  if (cache.size > 24) cache.delete(cache.keys().next().value!)
  return { id, name: file.name.replace(/\.[^.]+$/, ''), format: ext, data: btoa(chunks.join('')), size: decoded.size }
}
