// Outdoor sky, sun, rain and fog for the 3D view when the show is outdoors.
import { Sky } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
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

export function WeatherSky({ w }: { w: Weather }) {
  const s = sunAt(w.hour)
  const day = Math.max(0, Math.min(1, (s.elevationDeg + 6) / 18)) // civil twilight to full day
  const sun = new THREE.Vector3(s.x, s.y, s.z).multiplyScalar(100)
  const fogColour = new THREE.Color().lerpColors(new THREE.Color('#0b0f18'), new THREE.Color(w.cloud > 0.6 ? '#9aa3ad' : '#b9cde0'), day)
  const density = 0.002 + w.fog * 0.05 + w.rain * 0.006
  return <>
    {day > 0.02 && <Sky distance={4500} sunPosition={[sun.x, sun.z, -sun.y]} turbidity={2 + w.cloud * 18 + w.fog * 6} rayleigh={0.6 + (1 - w.cloud) * 1.6} mieCoefficient={0.004 + w.cloud * 0.02} mieDirectionalG={0.8} />}
    <color attach="background" args={[fogColour.getStyle()]} />
    <fogExp2 attach="fog" args={[fogColour.getStyle(), density]} />
    <directionalLight position={[sun.x, sun.z, -sun.y]} intensity={day * (2.6 - w.cloud * 1.9)} color={s.elevationDeg < 10 ? '#ffc58a' : '#fff6e8'} />
    <hemisphereLight args={[w.cloud > 0.6 ? '#aab3bd' : '#9cc4ee', '#3b3a33', 0.05 + day * (0.6 + w.cloud * 0.5)]} />
  </>
}

/** Rain and the wind arrow live in the stage frame (Z up). */
export function WeatherParticles({ w }: { w: Weather }) {
  return <>{w.rain > 0.02 && <Rain w={w} />}{w.windMs > 0.5 && <WindArrow w={w} />}</>
}
