// Volumetric-looking beam cone with gobo / iris / shutter mask, haze and fall-off.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { FixtureObj } from '../lib/types'
import { drawMask, hasMask, maskKey } from '../library/gobos'

const cache = new Map<string, THREE.CanvasTexture>()
/** Shared mask texture for a fixture's gobo/iris/shutter/focus settings (null when the beam is open). */
export function maskTexture(o: Pick<FixtureObj, 'gobo' | 'iris' | 'shutters' | 'sharpness'>): THREE.CanvasTexture | null {
  if (!hasMask(o) || typeof document === 'undefined') return null
  const key = maskKey(o)
  let t = cache.get(key)
  if (!t) {
    const canvas = document.createElement('canvas')
    drawMask(canvas, o)
    t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.NoColorSpace
    t.center.set(0.5, 0.5)
    if (cache.size > 96) { const first = cache.keys().next().value!; cache.get(first)?.dispose(); cache.delete(first) }
    cache.set(key, t)
  }
  return t
}

const vert = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
// Ray-march through the cone volume from the entry point, so gobo / shutter patterns show inside the beam.
const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uHeight;
  uniform float uRadius;
  uniform float uSpin;
  uniform float uHasMask;
  uniform sampler2D uMask;
  uniform vec3 uCam;
  varying vec3 vPos;
  const int STEPS = 14;
  void main() {
    vec3 dir = normalize(vPos - uCam);
    float t0 = clamp((uHeight * 0.5 - vPos.y) / uHeight, 0.0, 1.0);
    float span = 2.2 * max(uRadius * t0, uRadius * 0.08);
    float stp = span / float(STEPS);
    float c = cos(uSpin), s = sin(uSpin);
    float acc = 0.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 q = vPos + dir * (float(i) + 0.5) * stp;
      float t = (uHeight * 0.5 - q.y) / uHeight;
      if (t <= 0.0 || t > 1.0) continue;
      vec2 d = q.xz / (uRadius * t);
      if (dot(d, d) > 1.0) continue;
      d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
      float m = uHasMask > 0.5 ? texture2D(uMask, d * 0.5 + 0.5).r : 1.0;
      acc += m * pow(1.0 - t, 0.9) * smoothstep(0.0, 0.03, t);
    }
    float a = uOpacity * acc / float(STEPS) * 2.4;
    gl_FragColor = vec4(uColor, min(a, 1.0));
  }
`

export function BeamCone({ radius, length, color, opacity, mask, spin = 0, segments }: {
  radius: number; length: number; color: string; opacity: number; mask: THREE.Texture | null; spin?: number; segments: number
}) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color() }, uOpacity: { value: 0 }, uHeight: { value: 1 }, uRadius: { value: 1 },
      uSpin: { value: 0 }, uHasMask: { value: 0 }, uMask: { value: null }, uCam: { value: new THREE.Vector3() }
    }
  }), [])
  useEffect(() => () => mat.dispose(), [mat])
  const u = mat.uniforms
  u.uColor.value.set(color)
  u.uOpacity.value = opacity
  u.uHeight.value = length
  u.uRadius.value = radius
  u.uHasMask.value = mask ? 1 : 0
  u.uMask.value = mask
  const spinRef = useRef(0)
  const mesh = useRef<THREE.Mesh>(null)
  useFrame(({ camera }, dt) => {
    if (mesh.current) u.uCam.value.copy(mesh.current.worldToLocal(camera.position.clone()))
    if (!spin) return
    spinRef.current += (spin * Math.PI / 180) * dt
    u.uSpin.value = spinRef.current
  })
  return (
    <mesh ref={mesh} rotation={[Math.PI / 2, 0, 0]} material={mat} raycast={() => {}}>
      <coneGeometry args={[radius, length, segments, 1, true]} />
    </mesh>
  )
}

/** Pan/tilt offsets (degrees) for a movement effect at time t (s). */
export function fxOffset(fx: FixtureObj['fx'], t: number, index: number): [number, number] {
  if (!fx || fx.kind === 'none' || !fx.size) return [0, 0]
  const w = t * fx.speed * Math.PI * 2 + ((fx.offset ?? 0) * index * Math.PI) / 180
  switch (fx.kind) {
    case 'circle': return [fx.size * Math.cos(w), fx.size * Math.sin(w)]
    case 'sweep': return [fx.size * Math.sin(w), 0]
    case 'tilt': return [0, fx.size * Math.sin(w)]
    case 'fan': return [fx.size * Math.sin(w) * (index % 2 ? 1 : -1), 0]
    case 'ballyhoo': return [fx.size * Math.sin(w), fx.size * 0.6 * Math.sin(2 * w + 1)]
  }
  return [0, 0]
}
