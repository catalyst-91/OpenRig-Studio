// Geometry and materials for procedural furniture parts (stage objects library).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BoxObj } from '../lib/types'
import type { FurniturePart, PartFinish } from '../library/furniture'

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)
const basis = (cols: [THREE.Vector3, THREE.Vector3, THREE.Vector3]) => new THREE.Matrix4().makeBasis(...cols)

const roundedBox = (w: number, d: number, h: number) => {
  const r = Math.min(w, d, h) * 0.18
  if (r < 0.004) return new THREE.BoxGeometry(w, d, h)
  // rounded footprint extruded with a bevel = soft edges on every side
  const x = w / 2 - r, y = d / 2 - r
  const sh = new THREE.Shape()
  sh.moveTo(-x, -d / 2); sh.lineTo(x, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -y)
  sh.lineTo(w / 2, y); sh.quadraticCurveTo(w / 2, d / 2, x, d / 2); sh.lineTo(-x, d / 2)
  sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, y); sh.lineTo(-w / 2, -y); sh.quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2)
  const bev = Math.min(r, h * 0.3)
  const inner = new THREE.Shape(sh.getPoints(6).map((p) => new THREE.Vector2(p.x * (w / 2 - bev) / (w / 2), p.y * (d / 2 - bev) / (d / 2))))
  const g = new THREE.ExtrudeGeometry(inner, { depth: Math.max(0.001, h - 2 * bev), bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 6 })
  return g.translate(0, 0, -(h - 2 * bev) / 2)
}

/** One furniture part in object space (Z-up, metres). */
export function partGeometry(part: FurniturePart, size: { x: number; y: number; z: number }): THREE.BufferGeometry {
  const { x: w, y: d, z: h } = size
  const pw = w * part.size.x, pd = d * part.size.y, ph = h * part.size.z
  const top = 0.5 * (part.taper ?? 1)
  let g: THREE.BufferGeometry
  switch (part.shape) {
    case 'cyl': g = new THREE.CylinderGeometry(top, 0.5, 1, 24).rotateX(Math.PI / 2).scale(pw, pd, ph); break
    case 'cylx': g = new THREE.CylinderGeometry(top, 0.5, 1, 24).rotateZ(-Math.PI / 2).scale(pw, pd, ph); break
    case 'cyly': g = new THREE.CylinderGeometry(top, 0.5, 1, 24).scale(pw, pd, ph); break
    case 'cone': g = new THREE.ConeGeometry(0.5, 1, 24).rotateX(Math.PI / 2).scale(pw, pd, ph); break
    case 'sph': g = new THREE.SphereGeometry(0.5, 20, 14).scale(pw, pd, ph); break
    case 'hemi': g = new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0, -0.25).scale(pw, pd, ph * 2); break
    case 'capsule': { const r = 0.5, len = Math.max(0.01, ph / Math.max(pw, pd) - 1); g = new THREE.CapsuleGeometry(r, len, 6, 14).rotateX(Math.PI / 2).scale(pw, pd, ph / (len + 1)); break }
    case 'torus': { const tube = Math.min(0.45, Math.max(0.02, ph / Math.max(pw, pd, 1e-6))); g = new THREE.TorusGeometry(0.5 - tube / 2, tube / 2, 10, 32).scale(pw, pd, ph / tube); break }
    case 'rbox': g = roundedBox(pw, pd, ph); break
    case 'wedge': {
      // high at the front (−Y), sloping down towards the performer (+Y): a floor monitor profile
      const sh = new THREE.Shape([new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5), new THREE.Vector2(0.5, -0.15), new THREE.Vector2(-0.5, 0.5)])
      g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false })
      g.applyMatrix4(basis([Y, Z, X]))
      g.translate(-0.5, 0, 0)
      g.scale(pw, pd, ph)
      break
    }
    default: g = new THREE.BoxGeometry(pw, pd, ph)
  }
  if (part.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(part.rot.x * DEG, part.rot.y * DEG, part.rot.z * DEG, 'ZYX')))
  return g.translate(w * part.pos.x, d * part.pos.y, h * part.pos.z)
}
const DEG = Math.PI / 180

/** Merge furniture parts by material so a detailed object costs one draw call per colour/finish. */
export function mergedParts(o: Pick<BoxObj, 'furnitureParts' | 'size'>): { key: string; color?: string; finish?: PartFinish; geo: THREE.BufferGeometry }[] {
  const groups = new Map<string, { color?: string; finish?: PartFinish; geos: THREE.BufferGeometry[] }>()
  for (const part of o.furnitureParts ?? []) {
    const key = `${part.color ?? ''}|${part.finish ?? ''}`
    let gr = groups.get(key)
    if (!gr) groups.set(key, gr = { color: part.color, finish: part.finish, geos: [] })
    const g = partGeometry(part, o.size)
    const ni = g.index ? g.toNonIndexed() : g
    if (ni !== g) g.dispose()
    for (const k of Object.keys(ni.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') ni.deleteAttribute(k)
    if (!ni.attributes.normal) ni.computeVertexNormals()
    gr.geos.push(ni)
  }
  return [...groups.entries()].map(([key, gr]) => {
    const geo = gr.geos.length === 1 ? gr.geos[0] : mergeGeometries(gr.geos, false)!
    if (gr.geos.length > 1) gr.geos.forEach((g) => g.dispose())
    return { key, color: gr.color, finish: gr.finish, geo }
  })
}

/** Material for a part finish; matte falls back to the object's surface material. */
export function finishMaterial(finish: PartFinish | undefined, color: string, base: THREE.Material, realistic: boolean): THREE.Material {
  switch (finish) {
    case 'metal': return new THREE.MeshStandardMaterial({ color, roughness: realistic ? 0.28 : 0.4, metalness: 0.85 })
    case 'satin': return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.15 })
    case 'gloss': return new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 })
    case 'fabric': return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 })
    case 'glass': return new THREE.MeshStandardMaterial({ color, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35, depthWrite: false })
    case 'screen': return new THREE.MeshStandardMaterial({ color: '#0a0c10', emissive: color, emissiveIntensity: 0.7, roughness: 0.25 })
    case 'glow': return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.5, toneMapped: false })
  }
  return base
}

