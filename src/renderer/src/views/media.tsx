import { artworkAspect, artworkMapping, imageFitSize } from '../engine/artworkMapping'
import { useStore } from '../lib/store'
import { ledCutoutGeometry } from './ledGeometry'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import type { BoxObj, Underlay, Vec3 } from '../lib/types'

// ---------- media sources (cached per key so several screens can share one feed) ----------
const cache = new Map<string, Promise<THREE.Texture | null>>()

async function fileUrl(path: string, mime: string) {
  const data: Uint8Array = await window.api.readFile(path)
  return URL.createObjectURL(new Blob([data.slice().buffer as ArrayBuffer], { type: mime }))
}

function videoTexture(v: HTMLVideoElement) {
  const t = new THREE.VideoTexture(v)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function mediaTexture(m: NonNullable<BoxObj['media']>): Promise<THREE.Texture | null> {
  const key = m.kind === 'image' && m.imageData ? m.imageData : `${m.kind}|${m.path ?? ''}|${m.deviceId ?? ''}|${m.sourceId ?? ''}`
  if (cache.has(key)) return cache.get(key)!
  const p = (async () => {
    try {
      if (m.kind === 'image' && (m.imageData || m.path)) {
        const ext = m.path?.split('.').pop()?.toLowerCase()
        const url = m.imageData ?? await fileUrl(m.path!, ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg')
        const t = await new THREE.TextureLoader().loadAsync(url)
        t.colorSpace = THREE.SRGBColorSpace
        return t
      }
      const v = document.createElement('video')
      v.muted = true
      v.loop = true
      v.playsInline = true
      if (m.kind === 'video' && m.path) {
        const ext = m.path.split('.').pop()?.toLowerCase()
        v.src = await fileUrl(m.path, ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4')
      } else if (m.kind === 'camera') {
        await window.api.askCamera()
        v.srcObject = await navigator.mediaDevices.getUserMedia({ video: m.deviceId ? { deviceId: { exact: m.deviceId }, width: 1920, height: 1080 } : true, audio: false })
      } else if (m.kind === 'window' && m.sourceId) {
        v.srcObject = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: m.sourceId, maxWidth: 1920, maxHeight: 1080 } } as unknown as MediaTrackConstraints
        })
      } else return null
      await v.play()
      return videoTexture(v)
    } catch (e) {
      console.warn('media failed', e)
      cache.delete(key)
      return null
    }
  })()
  cache.set(key, p)
  return p
}

export async function listCameras() {
  try {
    await window.api.askCamera()
    const tmp = await navigator.mediaDevices.getUserMedia({ video: true }).catch(() => null)
    tmp?.getTracks().forEach((t) => t.stop())
  } catch {
    /* permission denied */
  }
  const devs = await navigator.mediaDevices.enumerateDevices()
  return devs.filter((d) => d.kind === 'videoinput').map((d) => ({ id: d.deviceId, label: d.label || 'Camera' }))
}

/** Front face (−Y) of a screen box shows the media. */
export function ScreenFace({ o }: { o: BoxObj }) {
  const [tex, setTex] = useState<THREE.Texture | null>(null)
  const objects = useStore((state) => state.project.objects)
  const mapping = useMemo(() => artworkMapping(o, objects), [o, objects])
  const m = mapping.media
  const cabinetGeometry = useMemo(() => tex ? ledCutoutGeometry(o, true) : undefined, [o, tex])
  useEffect(() => {
    let live = true
    if (!m || m.kind === 'none') return setTex(null)
    setTex(null)
    mediaTexture(m).then((t) => live && setTex(t))
    return () => {
      live = false
    }
  }, [m?.kind, m?.path, m?.imageData, m?.deviceId, m?.sourceId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cabinetGeometry?.dispose(), [cabinetGeometry])
  if (!tex) return null
  const b = m?.brightness ?? 1
  return (
    <mesh position={[0, -o.size.y / 2 - 0.002, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={cabinetGeometry}>
      {!cabinetGeometry && <planeGeometry args={[o.size.x, o.size.z]} />}
      {(m?.kind === 'image' || m?.kind === 'video') ? <shaderMaterial side={THREE.DoubleSide} toneMapped={false}
        vertexShader={artworkVertex} fragmentShader={artworkFragment} uniforms={{
          artwork: { value: tex }, brightness: { value: b }, video: { value: m.kind === 'video' },
          surfaceSize: { value: new THREE.Vector2(o.size.x, o.size.z) },
          fitSize: { value: new THREE.Vector2(...imageFitSize(...mapping.size, artworkAspect(tex.image), mapping.fit)) },
          basisU: { value: new THREE.Vector2(...mapping.basisU) }, basisV: { value: new THREE.Vector2(...mapping.basisV) },
          centre: { value: new THREE.Vector2(...mapping.centre) }
        }} /> : <meshBasicMaterial map={tex} color={new THREE.Color(b, b, b)} toneMapped={false} side={THREE.DoubleSide} />}
    </mesh>
  )
}

const artworkVertex = `
varying vec2 faceUv;
void main() {
  faceUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const artworkFragment = `
uniform sampler2D artwork;
uniform bool video;
uniform float brightness;
uniform vec2 surfaceSize;
uniform vec2 fitSize;
uniform vec2 basisU;
uniform vec2 basisV;
uniform vec2 centre;
varying vec2 faceUv;
void main() {
  vec2 point = (faceUv - 0.5) * surfaceSize;
  vec2 sampleAt = (vec2(dot(basisU, point), dot(basisV, point)) + centre) / fitSize + 0.5;
  if (any(lessThan(sampleAt, vec2(0.0))) || any(greaterThan(sampleAt, vec2(1.0)))) discard;
  vec4 pixel = texture2D(artwork, sampleAt);
  if (pixel.a < 0.01) discard;
  gl_FragColor = vec4((video ? sRGBTransferEOTF(pixel).rgb : pixel.rgb) * brightness, 1.0);
  #include <colorspace_fragment>
}
`

// ---------- underlays ----------
export function UnderlayMesh({ u, onMeasure }: { u: Underlay; onMeasure?: (point: Vec3) => void }) {
  const tex = useMemo(() => {
    const picture = u.revision?.show && u.revision.image ? u.revision.image : u.image
    if (!picture) return null
    const t = new THREE.TextureLoader().load(picture)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [u.image, u.revision])
  const changes = useMemo(() => u.revision?.show ? ([['#e0564e', u.revision.removed], ['#37b36c', u.revision.added]] as const).filter(([, s]) => s.length).map(([color, s]) => {
    const g = new THREE.BufferGeometry(), pts: number[] = []
    for (let i = 0; i < s.length; i += 2) pts.push(s[i], s[i + 1], .004)
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return { color, g }
  }) : [], [u.revision])
  useEffect(() => () => changes.forEach((c) => c.g.dispose()), [changes])
  const lines = useMemo(() => {
    if (u.kind !== 'dxf' || !u.segments) return null
    const pts: number[] = []
    for (const l of u.layersOn ?? Object.keys(u.segments)) {
      const points = u.segments3D?.[l]
      if (points) {
        for (const coordinate of points) pts.push(coordinate)
        continue
      }
      const s = u.segments[l] ?? []
      for (let i = 0; i < s.length; i += 4) pts.push(s[i], s[i + 1], 0, s[i + 2], s[i + 3], 0)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [u.kind, u.segments, u.segments3D, u.layersOn])
  const cloud = useMemo(() => {
    if (!u.scanPoints?.length) return null
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(u.scanPoints, 3))
    return geometry
  }, [u.scanPoints])
  useEffect(() => () => cloud?.dispose(), [cloud])
  if (!u.visible) return null
  return (
    <group position={[u.offset.x, u.offset.y, u.z]} rotation={[0, 0, (u.rotation * Math.PI) / 180]}>
      {tex && u.kind !== 'dxf' && u.widthM && u.heightM && (
        <mesh>
          <planeGeometry args={[u.widthM, u.heightM]} />
          <meshBasicMaterial map={tex} transparent opacity={u.opacity} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {u.rigPoints?.map((point) => (
        <mesh key={point.id} position={[point.x, point.y, 0.01]} raycast={() => undefined}>
          <ringGeometry args={[0.065, 0.085, 16]} />
          <meshBasicMaterial color={point.selected ? '#6ecba3' : '#eda65d'} side={THREE.DoubleSide} depthTest={false} />
        </mesh>
      ))}
      {cloud && <points geometry={cloud} raycast={function (this: THREE.Points, raycaster, intersections) {
        if (!onMeasure) return
        const settings = raycaster.params.Points
        const threshold = settings.threshold
        settings.threshold = .05
        try { THREE.Points.prototype.raycast.call(this, raycaster, intersections) }
        finally { settings.threshold = threshold }
      }} onPointerDown={onMeasure ? (e) => {
        if (e.button !== 0 || e.index == null) return
        e.stopPropagation()
        const point = new THREE.Vector3().fromBufferAttribute(cloud.getAttribute('position'), e.index)
        e.object.localToWorld(point)
        onMeasure({ x: point.x, y: -point.z, z: point.y })
      } : undefined}>
        <pointsMaterial color={u.color} size={2} sizeAttenuation={false} transparent opacity={u.opacity} depthWrite={false} />
      </points>}
      {changes.map((c) => <lineSegments key={c.color} geometry={c.g}><lineBasicMaterial color={c.color} depthTest={false} /></lineSegments>)}
      {lines && (
        <lineSegments geometry={lines}>
          <lineBasicMaterial color={u.color} transparent opacity={u.opacity} />
        </lineSegments>
      )}
    </group>
  )
}
