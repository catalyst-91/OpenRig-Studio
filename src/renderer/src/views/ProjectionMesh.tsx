import { useEffect, useMemo, useState } from 'react'
import { DoubleSide, Vector2, type BufferGeometry, type Texture } from 'three'
import { projectionPlan, projectionSurface, type ProjectionPlan } from '../engine/projection'
import type { BoxObj } from '../lib/types'
import { useStore } from '../lib/store'
import { mediaTexture } from './media'

type Surface = ReturnType<typeof projectionSurface>

export function ProjectionMesh({ screen, geometry }: { screen: BoxObj; geometry?: BufferGeometry[] }) {
  const showBeams = useStore((s) => s.showBeams)
  const config = screen.projection!
  const surface = projectionSurface(screen.size, config)
  const { overhead, face, lens, offsetX, offsetV } = surface
  const plan = useMemo(() => projectionPlan(surface.width, surface.height, config), [surface.width, surface.height, config])
  const segments = useMemo(() => {
    if (!plan) return new Float32Array()
    return new Float32Array(plan.tiles.flatMap(({ x, z }) =>
      [-1, 1].flatMap((dx) => [-1, 1].flatMap((dz) => [
        x + offsetX, lens, z + offsetV,
        x + offsetX + dx * plan.tileW / 2, face, z + offsetV + dz * plan.tileH / 2
      ]))
    ))
  }, [plan, face, lens, offsetX, offsetV])
  if (!plan) return null
  return <>
    <group rotation={[-(overhead ? Math.PI / 2 : 0), 0, 0]}>
      {plan.tiles.map(({ x, z }, i) => <mesh key={i} position={[x + offsetX, lens + Math.sign(lens - face) * 0.2, z + offsetV]}>
        <boxGeometry args={[0.48, 0.4, 0.22]} />
        <meshStandardMaterial color={plan.fits ? '#4b6178' : '#9e472b'} />
      </mesh>)}
      {showBeams && <lineSegments raycast={() => {}}>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[segments, 3]} /></bufferGeometry>
        <lineBasicMaterial color={plan.fits ? '#8dccff' : '#ff9d62'} transparent opacity={0.45} />
      </lineSegments>}
    </group>
    {config.surface && <ProjectedSurface object={screen} geometry={geometry} surface={surface} plan={plan} />}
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
uniform bool video;
uniform float brightness;
varying vec3 localPosition;
varying vec3 localNormal;
void main() {
  vec3 p = overhead ? vec3(localPosition.x, -localPosition.z, localPosition.y) : localPosition;
  vec3 n = overhead ? vec3(localNormal.x, -localNormal.z, localNormal.y) : localNormal;
  vec2 point = p.xz - offset;
  vec2 tile = clamp(floor(point / pitch + gridCentre + 0.5), vec2(0.0), gridCentre * 2.0);
  vec2 centre = (tile - gridCentre) * pitch;
  float depth = p.y - lensDepth;
  if (depth <= 0.001 || dot(n, vec3(centre.x - point.x, -depth, centre.y - point.y)) <= 0.0) discard;
  vec2 reference = centre + (point - centre) * (faceDepth - lensDepth) / depth;
  vec2 inTile = (reference - centre) / tileSize;
  if (any(greaterThan(abs(inTile), vec2(0.5)))) discard;
  vec2 uv = reference / canvasSize + 0.5;
  vec2 grid = abs(fract(uv * 10.0 + 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.008, 0.025, min(grid.x, grid.y));
  vec4 color = vec4(mix(vec3(0.025, 0.10, 0.19), vec3(0.22, 0.64, 1.0), line), 1.0);
  if (hasArtwork) {
    color = texture2D(artwork, uv);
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
  const media = object.media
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
  const uniforms = {
    pitch: { value: new Vector2(plan.pitchX, plan.pitchY) },
    tileSize: { value: new Vector2(plan.tileW, plan.tileH) },
    canvasSize: { value: new Vector2(plan.coverageW, plan.coverageH) },
    gridCentre: { value: new Vector2((plan.columns - 1) / 2, (plan.rows - 1) / 2) },
    offset: { value: new Vector2(surface.offsetX, surface.offsetV) },
    lensDepth: { value: surface.lens }, faceDepth: { value: surface.face },
    overhead: { value: surface.overhead }, artwork: { value: texture },
    hasArtwork: { value: !!texture }, video: { value: kind === 'video' },
    brightness: { value: media?.brightness ?? 1 }
  }
  return <>{(geometry ?? [undefined]).map((g, i) =>
    <mesh key={i} geometry={g} raycast={() => {}} renderOrder={1}>
      {!g && <boxGeometry args={[object.size.x, object.size.y, object.size.z]} />}
      <shaderMaterial vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms} side={DoubleSide}
        transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </mesh>
  )}</>
}
