import { Euler, Vector3 } from 'three'
import type { BoxObj, SceneObj } from '../lib/types'

export type ImageFit = 'contain' | 'cover' | 'stretch'

export const mediaSurface = (object: SceneObj): object is BoxObj =>
  object.kind === 'box' && (object.role === 'screen' || !!object.projection)

export const spansMedia = (o: BoxObj) => o.media?.kind === 'image' || o.media?.kind === 'video'

function physicalSurface(o: BoxObj) {
  const overhead = o.projection?.surface === 'top'
  const rotation = new Euler(o.rot.x * Math.PI / 180, o.rot.y * Math.PI / 180, o.rot.z * Math.PI / 180)
  const u = new Vector3(1, 0, 0).applyEuler(rotation)
  const v = (overhead ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1)).applyEuler(rotation)
  const centre = (overhead ? new Vector3(0, 0, o.size.z / 2) : new Vector3(0, -o.size.y / 2, 0)).applyEuler(rotation).add(o.pos)
  return { u, v, centre, width: o.size.x, height: overhead ? o.size.y : o.size.z }
}

/** Map a surface's centred coordinates in metres onto a single canvas in the source's plane. */
export function artworkMapping(object: BoxObj, objects: SceneObj[]) {
  const source = object.artworkSourceId
    ? objects.find((candidate): candidate is BoxObj => candidate.id === object.artworkSourceId && mediaSurface(candidate) &&
      !candidate.artworkSourceId && spansMedia(candidate)) ?? object
    : object
  const base = physicalSurface(source)
  const surface = source === object ? base : physicalSurface(object)
  const followers = spansMedia(source) ? objects.filter((candidate): candidate is BoxObj =>
    mediaSurface(candidate) && candidate.artworkSourceId === source.id && candidate.id !== source.id) : []
  let minU = -base.width / 2, maxU = base.width / 2, minV = -base.height / 2, maxV = base.height / 2
  for (const member of followers) {
    const face = member === object ? surface : physicalSurface(member)
    const position = face.centre.clone().sub(base.centre)
    const x = position.dot(base.u), y = position.dot(base.v)
    const halfU = (Math.abs(face.u.dot(base.u)) * face.width + Math.abs(face.v.dot(base.u)) * face.height) / 2
    const halfV = (Math.abs(face.u.dot(base.v)) * face.width + Math.abs(face.v.dot(base.v)) * face.height) / 2
    minU = Math.min(minU, x - halfU); maxU = Math.max(maxU, x + halfU)
    minV = Math.min(minV, y - halfV); maxV = Math.max(maxV, y + halfV)
  }
  const position = surface.centre.clone().sub(base.centre)
  return {
    media: source.media,
    fit: source.imageFit ?? 'contain' as ImageFit,
    size: [Math.max(.001, maxU - minU), Math.max(.001, maxV - minV)] as const,
    basisU: [surface.u.dot(base.u), surface.v.dot(base.u)] as const,
    basisV: [surface.u.dot(base.v), surface.v.dot(base.v)] as const,
    centre: [position.dot(base.u) - (minU + maxU) / 2, position.dot(base.v) - (minV + maxV) / 2] as const
  }
}

export function imageFitSize(width: number, height: number, aspect: number, fit: ImageFit) {
  if (fit === 'stretch' || !Number.isFinite(aspect) || aspect <= 0) return [width, height] as const
  return (fit === 'contain' ? width / height > aspect : width / height < aspect)
    ? [height * aspect, height] as const : [width, width / aspect] as const
}

export function artworkAspect(image: unknown) {
  const size = image as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | null | undefined
  return (size?.videoWidth || size?.width || 0) / (size?.videoHeight || size?.height || 0)
}
