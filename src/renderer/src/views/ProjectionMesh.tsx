import { artworkAspect, artworkMapping, imageFitSize } from '../engine/artworkMapping'
import { useEffect, useMemo, useState } from 'react'
import { CanvasTexture, DataTexture, DoubleSide, FloatType, RGBAFormat, SRGBColorSpace, Vector2, type BufferGeometry, type Texture } from 'three'
import { projectionPlan, projectionSurface, projectorAlignment, type ProjectionPlan } from '../engine/projection'
import type { BoxObj } from '../lib/types'
import { useStore } from '../lib/store'
import { calibrationAtlas } from './calibrationPattern'
import { mediaTexture } from './media'

type Surface = ReturnType<typeof projectionSurface>

export function ProjectionMesh({ screen, geometry }: { screen: BoxObj; geometry?: BufferGeometry[] }) {
  const showBeams = useStore((s) => s.showBeams)
  const objects = useStore((s) => s.project.objects)
  const installed = useMemo(() => new Set(objects.flatMap((o) => o.kind === 'box' && o.projectorSource?.id === screen.id ? [o.projectorSource.index] : [])), [objects, screen.id])
  const config = screen.projection!
  const surface = projectionSurface(screen.size, config)
  const { overhead, face, lens, offsetX, offsetV } = surface
  const plan = useMemo(() => projectionPlan(surface.width, surface.height, config), [surface.width, surface.height, config])
  const segments = useMemo(() => {
    if (!plan) return new Float32Array()
    return new Float32Array(plan.tiles.flatMap(({ x, z }, i) => {
      const a = projectorAlignment(config, i)
      return [-1, 1].flatMap((dx) => [-1, 1].flatMap((dz) => [
        x + offsetX, lens, z + offsetV,
        x + offsetX + a.x + dx * plan.tileW / 2, face, z + offsetV + a.v + dz * plan.tileH / 2
      ]))
    }))
  }, [plan, face, lens, offsetX, offsetV, config])
  if (!plan) return null
  return <>
    <group rotation={[-(overhead ? Math.PI / 2 : 0), 0, 0]}>
      {plan.tiles.map(({ x, z }, i) => installed.has(i) ? null : <mesh key={i} position={[x + offsetX, lens + Math.sign(lens - face) * 0.2, z + offsetV]}>
        <boxGeometry args={[0.48, 0.4, 0.22]} />
        <meshStandardMaterial color={plan.fits ? '#4b6178' : '#9e472b'} />
      </mesh>)}
      {showBeams && <lineSegments raycast={() => {}}>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[segments, 3]} /></bufferGeometry>
        <lineBasicMaterial color={plan.fits ? '#8dccff' : '#ff9d62'} transparent opacity={0.45} />
      </lineSegments>}
    </group>
    {(config.surface || config.calibration || config.alignment) && <ProjectedSurface object={screen} geometry={geometry} surface={surface} plan={plan} />}
  </>
}

const vertex = `
varying vec3 localPosition;
varying vec3 localNormal;
void main() {
  localPosition = position;
  localNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragment = `
uniform vec2 pitch;
uniform vec2 tileSize;
uniform vec2 canvasSize;
uniform vec2 gridCentre;
uniform vec2 offset;
uniform float lensDepth;
uniform float faceDepth;
uniform bool overhead;
uniform sampler2D artwork;
uniform bool hasArtwork;
uniform vec2 fitSize;
uniform vec2 basisU;
uniform vec2 basisV;
uniform vec2 artCentre;
uniform bool video;
uniform float brightness;
uniform sampler2D layoutData;
uniform bool calibration;
uniform sampler2D pattern;
varying vec3 localPosition;
varying vec3 localNormal;
void main() {
  vec3 p = overhead ? vec3(localPosition.x, -localPosition.z, localPosition.y) : localPosition;
  vec3 n = overhead ? vec3(localNormal.x, -localNormal.z, localNormal.y) : localNormal;
  vec2 point = p.xz - offset;
  vec2 tile = clamp(floor(point / pitch + gridCentre + 0.5), vec2(0.0), gridCentre * 2.0);
  vec2 centre = (tile - gridCentre) * pitch;
  float depth = p.y - lensDepth;
  float direction = sign(faceDepth - lensDepth);
  if (depth * direction <= 0.001 || dot(n, vec3(centre.x - point.x, -depth, centre.y - point.y)) <= 0.0) discard;
  vec2 reference = centre + (point - centre) * (faceDepth - lensDepth) / depth;
  vec2 counts = gridCentre * 2.0 + 1.0;
  float index = (counts.y - 1.0 - tile.y) * counts.x + tile.x;
  reference -= texture2D(layoutData, vec2((index * 2.0 + 0.5) / 288.0, 0.5)).xy;
  vec2 inTile = (reference - centre) / tileSize + 0.5;
  vec4 mask = texture2D(layoutData, vec2((index * 2.0 + 1.5) / 288.0, 0.5));
  if (inTile.x < mask.x || inTile.x > 1.0 - mask.y || inTile.y < mask.w || inTile.y > 1.0 - mask.z) discard;
  vec2 uv = reference / canvasSize + 0.5;
  vec2 grid = abs(fract(uv * 10.0 + 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.008, 0.025, min(grid.x, grid.y));
  vec4 color = vec4(mix(vec3(0.025, 0.10, 0.19), vec3(0.22, 0.64, 1.0), line), 1.0);
  if (calibration) {
    color = texture2D(pattern, (tile + inTile) / counts);
  } else if (hasArtwork) {
    vec2 sampleAt = uv;
    if (!video) {
      vec2 facePoint = reference + offset;
      sampleAt = (vec2(dot(basisU, facePoint), dot(basisV, facePoint)) + artCentre) / fitSize + 0.5;
      if (any(lessThan(sampleAt, vec2(0.0))) || any(greaterThan(sampleAt, vec2(1.0)))) discard;
    }
    color = texture2D(artwork, sampleAt);
    if (video) color = sRGBTransferEOTF(color);
  }
  gl_FragColor = vec4(color.rgb * brightness, color.a * 0.92);
  #include <colorspace_fragment>
}
`

function ProjectedSurface({ object, geometry, surface, plan }: {
  object: BoxObj; geometry?: BufferGeometry[]; surface: Surface; plan: ProjectionPlan
}) {
  const [texture, setTexture] = useState<Texture | null>(null)
  const objects = useStore((state) => state.project.objects)
  const mapping = useMemo(() => artworkMapping(object, objects), [object, objects])
  const media = mapping.media
  const kind = media?.kind
  const path = media?.path
  const imageData = media?.imageData
  useEffect(() => {
    let live = true
    setTexture(null)
    if ((kind === 'image' && (path || imageData)) || (kind === 'video' && path)) {
      void mediaTexture({ kind, path, imageData, brightness: 1 }).then((t) => { if (live) setTexture(t) })
    }
    return () => { live = false }
  }, [kind, path, imageData])
  const config = object.projection!
  const pattern = useMemo(() => {
    if (!config.calibration) return null
    const texture = new CanvasTexture(calibrationAtlas(plan.columns, plan.rows, config.calibrationPattern, config.overlapX / 100, config.overlapY / 100))
    texture.colorSpace = SRGBColorSpace
    return texture
  }, [config.calibration, config.calibrationPattern, config.overlapX, config.overlapY, plan.columns, plan.rows])
  useEffect(() => () => pattern?.dispose(), [pattern])
  const alignment = config.alignment
  const layout = useMemo(() => {
    const data = new Float32Array(288 * 4)
    for (let i = 0; i < 144; i++) {
      const a = projectorAlignment({ alignment }, i)
      data.set([a.x, a.v, 0, 0, a.left, a.right, a.top, a.bottom], i * 8)
    }
    const texture = new DataTexture(data, 288, 1, RGBAFormat, FloatType)
    texture.needsUpdate = true
    return texture
  }, [alignment])
  useEffect(() => () => layout.dispose(), [layout])
  const uniforms = {
    pitch: { value: new Vector2(plan.pitchX, plan.pitchY) },
    tileSize: { value: new Vector2(plan.tileW, plan.tileH) },
    canvasSize: { value: new Vector2(plan.coverageW, plan.coverageH) },
    gridCentre: { value: new Vector2((plan.columns - 1) / 2, (plan.rows - 1) / 2) },
    offset: { value: new Vector2(surface.offsetX, surface.offsetV) },
    lensDepth: { value: surface.lens }, faceDepth: { value: surface.face },
    overhead: { value: surface.overhead }, artwork: { value: texture },
    fitSize: { value: new Vector2(...imageFitSize(...mapping.size, artworkAspect(texture?.image), mapping.fit)) },
    basisU: { value: new Vector2(...mapping.basisU) }, basisV: { value: new Vector2(...mapping.basisV) },
    artCentre: { value: new Vector2(...mapping.centre) },
    hasArtwork: { value: !!texture }, video: { value: kind === 'video' },
    brightness: { value: media?.brightness ?? 1 },
    calibration: { value: !!pattern }, pattern: { value: pattern },
    layoutData: { value: layout }
  }
  return <>{(geometry ?? [undefined]).map((g, i) =>
    <mesh key={i} geometry={g} raycast={() => {}} renderOrder={1}>
      {!g && <boxGeometry args={[object.size.x, object.size.y, object.size.z]} />}
      <shaderMaterial vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms} side={DoubleSide}
        transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </mesh>
  )}</>
}
