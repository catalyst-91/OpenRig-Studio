// Outdoor sky, sun, rain and fog for the 3D view when the show is outdoors.
import { Sky } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import * as THREE from 'three'
import { sunAt, type Weather } from '../engine/weather'

const RAIN_BOX = 60, RAIN_H = 30

function Rain({ w }: { w: Weather }) {
  const N = Math.round(800 + w.rain * 9000)
  const seeds = useMemo(() => Float32Array.from({ length: N * 3 }, () => Math.random()), [N])
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3)); return g }, [N])
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: '#b9c7d6', transparent: true, opacity: 0.35 + w.rain * 0.3, depthWrite: false }), [w.rain])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, pos = geo.attributes.position as THREE.BufferAttribute
    const fall = 7 + w.rain * 3, a = (w.windFrom + 180) * Math.PI / 180 // blowing towards
    const wx = Math.sin(a) * w.windMs * 0.6, wy = Math.cos(a) * w.windMs * 0.6
    const len = 0.35 + w.rain * 0.3
    for (let i = 0; i < N; i++) {
      const x0 = (seeds[i * 3] - 0.5) * RAIN_BOX, y0 = (seeds[i * 3 + 1] - 0.5) * RAIN_BOX
      const z = RAIN_H - ((t * fall + seeds[i * 3 + 2] * RAIN_H) % RAIN_H)
      const drift = (RAIN_H - z) / fall
      const x = ((x0 + wx * drift + RAIN_BOX * 1.5) % RAIN_BOX) - RAIN_BOX / 2, y = ((y0 + wy * drift + RAIN_BOX * 1.5) % RAIN_BOX) - RAIN_BOX / 2
      pos.setXYZ(i * 2, x, y, z); pos.setXYZ(i * 2 + 1, x - wx / fall * len, y - wy / fall * len, z + len)
    }
    pos.needsUpdate = true
  })
  return <lineSegments geometry={geo} material={mat} raycast={() => {}} frustumCulled={false} />
}

/** Wind arrow at the stage edge: direction and strength. */
function WindArrow({ w }: { w: Weather }) {
  const a = (w.windFrom + 180) * Math.PI / 180
  const L = 1.5 + Math.min(6, w.windMs * 0.4)
  return <group position={[0, 0, 0.05]} rotation={[0, 0, -a]}>
    <mesh position={[0, -14, 0]} raycast={() => {}}><boxGeometry args={[0.15, L, 0.02]} /><meshBasicMaterial color="#7fc4ff" transparent opacity={0.8} /></mesh>
    <mesh position={[0, -14 + L / 2 + 0.3, 0]} rotation={[0, 0, 0]} raycast={() => {}}><coneGeometry args={[0.45, 0.8, 3]} /><meshBasicMaterial color="#7fc4ff" transparent opacity={0.8} /></mesh>
  </group>
}

export function WeatherSky({ w, roomHaze = 0 }: { w: Weather; roomHaze?: number }) {
  const s = sunAt(w.hour, w)
  const day = Math.max(0, Math.min(1, (s.elevationDeg + 6) / 18)) // civil twilight to full day
  const sun = new THREE.Vector3(s.x, s.y, s.z).multiplyScalar(100)
  const fogColour = new THREE.Color().lerpColors(new THREE.Color('#0b0f18'), new THREE.Color(w.cloud > 0.6 ? '#9aa3ad' : '#b9cde0'), day)
  const density = 0.002 + w.fog * 0.05 + w.rain * 0.006
  return <>
    {w.sky === 'image' && w.skyImage && <SkyImage data={w.skyImage} rotation={w.skyRotation ?? 0} />}
    {day > 0.02 && !(w.sky === 'image' && w.skyImage) && <Sky distance={4500} sunPosition={[sun.x, sun.z, -sun.y]} turbidity={2 + w.cloud * 18 + w.fog * 6} rayleigh={0.6 + (1 - w.cloud) * 1.6} mieCoefficient={0.004 + w.cloud * 0.02} mieDirectionalG={0.8} />}
    {!(w.sky === 'image' && w.skyImage) && <color attach="background" args={[fogColour.getStyle()]} />}
    <fogExp2 attach="fog" args={[fogColour.getStyle()]} density={density + roomHaze * .045} />
    <directionalLight position={[sun.x, sun.z, -sun.y]} intensity={day * (2.6 - w.cloud * 1.9)} color={s.elevationDeg < 10 ? '#ffc58a' : '#fff6e8'} />
    <hemisphereLight args={[w.cloud > 0.6 ? '#aab3bd' : '#9cc4ee', '#3b3a33', 0.05 + day * (0.6 + w.cloud * 0.5)]} />
  </>
}

/** Rain and the wind arrow live in the stage frame (Z up). */
export function WeatherParticles({ w }: { w: Weather }) {
  return <>{w.terrain?.on && <Terrain t={w.terrain} />}{w.rain > 0.02 && <Rain w={w} />}{w.windMs > 0.5 && <WindArrow w={w} />}</>
}

/** A panorama (equirectangular JPG/PNG, or HDR/EXR) as the sky and the scene's reflections. */
function SkyImage({ data, rotation }: { data: string; rotation: number }) {
  const { scene } = useThree()
  useEffect(() => {
    let tex: THREE.Texture | undefined, live = true
    const mime = data.slice(5, data.indexOf(';'))
    const done = (t: THREE.Texture) => {
      if (!live) { t.dispose(); return }
      t.mapping = THREE.EquirectangularReflectionMapping
      tex = t
      scene.background = t; scene.environment = t
      scene.backgroundRotation.set(0, rotation * Math.PI / 180, 0); scene.environmentRotation.set(0, rotation * Math.PI / 180, 0)
    }
    void (async () => {
      const buf = await (await fetch(data)).arrayBuffer()
      if (mime.includes('hdr') || mime.includes('exr')) {
        const loader = mime.includes('exr') ? new EXRLoader() : new HDRLoader()
        const parsed = loader.parse(buf) as { data: ArrayBufferView; width: number; height: number; type: THREE.TextureDataType; format?: THREE.PixelFormat }
        const t = new THREE.DataTexture(parsed.data as never, parsed.width, parsed.height, parsed.format ?? THREE.RGBAFormat, parsed.type)
        t.colorSpace = THREE.LinearSRGBColorSpace; t.flipY = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true
        done(t)
      } else {
        const img = new Image(); img.src = data; await img.decode()
        const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true
        done(t)
      }
    })().catch(() => {})
    return () => { live = false; if (scene.background === tex) scene.background = null; if (scene.environment === tex) scene.environment = null; tex?.dispose() }
  }, [data, rotation, scene])
  return null
}

const GROUND: Record<string, [string, string]> = { grass: ['#3d5a2a', '#6b6a3a'], sand: ['#b8a07a', '#d6c39b'], tarmac: ['#2c2e31', '#3a3c3f'], snow: ['#e6ebf0', '#c9d2dc'] }
/** Ground out to the horizon: flat around the site, rolling hills beyond. */
function Terrain({ t }: { t: NonNullable<Weather['terrain']> }) {
  const geo = useMemo(() => {
    const N = 160, S = t.size
    const g = new THREE.PlaneGeometry(S, S, N, N)
    const pos = g.attributes.position as THREE.BufferAttribute
    const col = new Float32Array(pos.count * 3)
    const [a, b] = GROUND[t.ground] ?? GROUND.grass
    const ca = new THREE.Color(a), cb = new THREE.Color(b), c = new THREE.Color()
    const hash = (x: number, y: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + t.seed * 74.7) * 43758.5453; return h - Math.floor(h) }
    const noise = (x: number, y: number) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(xi, yi), hash(xi + 1, yi), u), THREE.MathUtils.lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v)
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), r = Math.hypot(x, y)
      let h = 0
      for (let o = 0, f = 1 / 60, amp = 1; o < 4; o++, f *= 2, amp *= 0.5) h += (noise(x * f, y * f) - 0.3) * amp
      // flat working area, then easing up into the hills
      const k = THREE.MathUtils.smoothstep(r, t.flatRadius, t.flatRadius + 60)
      const z = Math.max(0, h) * t.relief * k - 0.02
      pos.setZ(i, z)
      c.copy(ca).lerp(cb, Math.min(1, noise(x / 9, y / 9) * 0.7 + (z / Math.max(1, t.relief)) * 0.6))
      col.set([c.r, c.g, c.b], i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }, [t.size, t.flatRadius, t.relief, t.ground, t.seed])
  useEffect(() => () => geo.dispose(), [geo])
  return <mesh geometry={geo} receiveShadow raycast={() => {}}><meshStandardMaterial vertexColors roughness={0.95} metalness={0} /></mesh>
}
