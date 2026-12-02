// Realistic event furniture and people built from code: banquet chairs, clothed round and trestle
// tables, stretch-covered cocktail tables, a lectern with gooseneck mic and a standing presenter.
// Each model is a few merged geometries, one per material, so thousands can be drawn instanced.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { VenueModel } from '../lib/types'

export type ModelPart = 'frame' | 'fabric' | 'cloth' | 'wood' | 'trim' | 'skin' | 'hair' | 'suit' | 'shirt' | 'shoes' | 'metal' | 'dark'
export interface ModelPiece { part: ModelPart; geo: THREE.BufferGeometry }

/** Natural size of each model, m (x across, y depth, z height). Tables take their size from the drawing. */
export const MODEL_SIZE: Record<VenueModel['kind'], { x: number; y: number; z: number }> = {
  'banquet-chair': { x: 0.44, y: 0.5, z: 0.93 },
  'round-table': { x: 1.8, y: 1.8, z: 0.76 },
  'trestle-table': { x: 1.8, y: 0.75, z: 0.74 },
  'cocktail-table': { x: 0.7, y: 0.7, z: 1.1 },
  lectern: { x: 0.62, y: 0.5, z: 1.16 },
  presenter: { x: 0.52, y: 0.3, z: 1.76 }
}

const box = (w: number, d: number, h: number, x: number, y: number, z: number, rx = 0) => {
  const g = new THREE.BoxGeometry(w, d, h)
  if (rx) g.rotateX(rx)
  return g.translate(x, y, z)
}
const rounded = (w: number, d: number, h: number, r: number, x: number, y: number, z: number, rx = 0) => {
  // a soft cushion: an extruded rounded rectangle with bevelled edges
  const s = new THREE.Shape(), hw = w / 2 - r, hd = d / 2 - r
  s.moveTo(-hw, -d / 2); s.lineTo(hw, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -hd)
  s.lineTo(w / 2, hd); s.quadraticCurveTo(w / 2, d / 2, hw, d / 2); s.lineTo(-hw, d / 2)
  s.quadraticCurveTo(-w / 2, d / 2, -w / 2, hd); s.lineTo(-w / 2, -hd); s.quadraticCurveTo(-w / 2, -d / 2, -hw, -d / 2)
  const bev = Math.min(r, h / 2.2)
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 3, curveSegments: 4 })
  g.translate(0, 0, -(h - 2 * bev) / 2)
  if (rx) g.rotateX(rx)
  return g.translate(x, y, z)
}
const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8) => {
  const len = a.distanceTo(b)
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  g.applyQuaternion(q)
  const m = a.clone().add(b).multiplyScalar(0.5)
  return g.translate(m.x, m.y, m.z)
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const lathe = (profile: [number, number][], seg = 40, wobble?: (a: number, h: number) => number) => {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg)
  g.rotateX(Math.PI / 2) // lathe axis Y → Z up
  if (wobble) {
    const p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, y)
      if (r < 1e-4) continue
      const k = 1 + wobble(Math.atan2(y, x), z) / r
      p.setXYZ(i, x * k, y * k, z)
    }
    g.computeVertexNormals()
  }
  return g
}
const merge = (list: THREE.BufferGeometry[]) => {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g))
  flat.forEach((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)) })
  const m = mergeGeometries(flat, false)!
  list.forEach((g) => g.dispose())
  return m
}

/** Model geometry centred on the object's centre (z from −height/2), facing −Y (the audience side). */
export function venueModelPieces(model: VenueModel, size: { x: number; y: number; z: number }): ModelPiece[] {
  const hz = size.z / 2
  const out: Partial<Record<ModelPart, THREE.BufferGeometry[]>> = {}
  const add = (part: ModelPart, g: THREE.BufferGeometry) => { (out[part] ??= []).push(g.translate(0, 0, -hz)) }
  switch (model.kind) {
    case 'banquet-chair': {
      // padded seat and back on a tubular frame; the sitter faces −Y
      const seatH = 0.46, w = 0.42
      add('fabric', rounded(w, 0.42, 0.065, 0.03, 0, -0.02, seatH))
      add('fabric', rounded(w - 0.02, 0.05, 0.4, 0.022, 0, 0.215, seatH + 0.27, -0.12))
      const r = 0.0105, fx = w / 2 - 0.015
      for (const sx of [-1, 1]) {
        add('frame', tube(V(sx * fx, -0.2, 0), V(sx * fx, -0.2, seatH - 0.03), r))
        add('frame', tube(V(sx * fx, 0.19, 0), V(sx * fx, 0.2, seatH - 0.03), r))
        add('frame', tube(V(sx * fx, 0.2, seatH - 0.03), V(sx * fx, 0.25, seatH + 0.46), r))
        add('frame', tube(V(sx * fx, -0.2, 0.17), V(sx * fx, 0.19, 0.17), r * 0.8))
        add('frame', new THREE.CylinderGeometry(0.014, 0.014, 0.012, 8).rotateX(Math.PI / 2).translate(sx * fx, -0.2, 0.006))
        add('frame', new THREE.CylinderGeometry(0.014, 0.014, 0.012, 8).rotateX(Math.PI / 2).translate(sx * fx, 0.19, 0.006))
      }
      add('frame', tube(V(-fx, 0.25, seatH + 0.46), V(fx, 0.25, seatH + 0.46), r))
      add('frame', tube(V(-fx, -0.2, seatH - 0.03), V(fx, -0.2, seatH - 0.03), r * 0.9))
      break
    }
    case 'round-table': {
      // a floor-length cloth over a round or oval top: soft folds below the table edge
      const rx = size.x / 2, ry = size.y / 2, top = size.z
      const g = lathe([[0, top + 0.004], [rx - 0.03, top + 0.004], [rx, top - 0.01], [rx + 0.012, top - 0.08], [rx + 0.03, top * 0.55], [rx + 0.06, 0.012], [rx + 0.06, 0]], 64,
        (a, h) => h < top - 0.06 ? Math.sin(a * 22) * 0.012 * (1 - h / top) : 0)
      if (Math.abs(rx - ry) > 0.01) g.scale(1, ry / rx, 1)
      add('cloth', g)
      if (model.setting !== false) {
        // centrepiece and a glass at each place
        add('trim', new THREE.CylinderGeometry(0.07, 0.09, 0.12, 16).rotateX(Math.PI / 2).translate(0, 0, top + 0.064))
        const n = Math.max(4, Math.round((2 * Math.PI * rx) / 0.6))
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2, px = Math.cos(a) * (rx - 0.2), py = Math.sin(a) * (ry - 0.2)
          add('shirt', new THREE.CylinderGeometry(0.13, 0.13, 0.008, 18).rotateX(Math.PI / 2).translate(px, py, top + 0.008))
          add('metal', new THREE.CylinderGeometry(0.03, 0.022, 0.09, 10).rotateX(Math.PI / 2).translate(Math.cos(a + 0.2) * (rx - 0.12), Math.sin(a + 0.2) * (ry - 0.12), top + 0.05))
        }
      }
      break
    }
    case 'trestle-table': {
      // a clothed trestle: top with the cloth falling to the floor on all sides, folds at the corners
      const w = size.x, d = size.y, top = size.z
      add('cloth', rounded(w + 0.02, d + 0.02, 0.03, 0.012, 0, 0, top - 0.012))
      for (const [sx, sy, len, rot] of [[0, -1, w, 0], [0, 1, w, 0], [-1, 0, d, Math.PI / 2], [1, 0, d, Math.PI / 2]] as const) {
        const skirt = new THREE.PlaneGeometry(len + 0.02, top - 0.02, Math.max(2, Math.round(len * 10)), 1)
        const p = skirt.attributes.position as THREE.BufferAttribute
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setXYZ(i, x, -Math.abs(Math.sin(x * 9)) * 0.008 * (0.5 - y / top), y) }
        skirt.computeVertexNormals()
        skirt.rotateZ(rot).translate(sx * (w / 2 + 0.012), sy * (d / 2 + 0.012), (top - 0.02) / 2)
        add('cloth', skirt)
      }
      break
    }
    case 'cocktail-table': {
      // a high bar table in a fitted stretch cover: wide top, narrow waist, flared foot
      const r = size.x / 2, top = size.z
      add('cloth', lathe([[0, top], [r - 0.02, top], [r, top - 0.03], [r * 0.82, top - 0.12], [r * 0.3, top * 0.55], [r * 0.34, top * 0.25], [r * 0.75, 0.02], [r * 0.75, 0]], 48))
      break
    }
    case 'lectern': {
      // tapered timber body, raked reading desk, branded front panel and gooseneck microphone (front = −Y)
      const w = size.x, d = size.y, h = size.z
      const body = new THREE.BoxGeometry(w, d * 0.82, h - 0.12, 1, 1, 1)
      const p = body.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setX(i, p.getX(i) * 0.82)
      body.computeVertexNormals()
      add('wood', body.translate(0, 0.02, (h - 0.12) / 2))
      add('wood', box(w + 0.04, d, 0.04, 0, 0, h - 0.07, -0.26))
      add('dark', box(w * 0.86, d * 0.9, 0.012, 0, 0.01, h - 0.045, -0.26))
      add('trim', box(w * 0.66, 0.006, 0.34, 0, -d * 0.41 - 0.004, h * 0.62))
      add('wood', box(w * 0.92, d * 0.9, 0.04, 0, 0.02, 0.02))
      const base = V(w * 0.3, -d * 0.18, h - 0.04)
      const pts = [base, V(w * 0.3, -d * 0.24, h + 0.12), V(w * 0.22, -d * 0.36, h + 0.24), V(w * 0.12, -d * 0.42, h + 0.28)]
      const curve = new THREE.CatmullRomCurve3(pts)
      out.metal ??= []
      out.metal.push(new THREE.TubeGeometry(curve, 16, 0.005, 6, false).translate(0, 0, -hz))
      add('dark', new THREE.CylinderGeometry(0.012, 0.009, 0.06, 10).rotateX(Math.PI / 2).rotateY(0.9).translate(w * 0.1, -d * 0.44, h + 0.285))
      break
    }
    case 'presenter': {
      // a standing presenter in a dark suit, facing −Y: legs, jacket, shirt collar, arms, hands, head and hair
      const s = size.z / 1.76
      const S = (g: THREE.BufferGeometry) => g.scale(s, s, s)
      for (const sx of [-1, 1]) {
        add('shoes', S(rounded(0.1, 0.27, 0.07, 0.03, sx * 0.1, -0.04, 0.035)))
        add('suit', S(new THREE.CapsuleGeometry(0.062, 0.78, 4, 12).rotateX(Math.PI / 2).translate(sx * 0.1, 0, 0.48)))
        // arms bent slightly forward, hands at the lectern edge height
        add('suit', S(tube(V(sx * 0.21, 0.01, 1.42), V(sx * 0.24, -0.04, 1.14), 0.05, 12)))
        add('suit', S(tube(V(sx * 0.24, -0.04, 1.14), V(sx * 0.2, -0.26, 1.06), 0.044, 12)))
        add('skin', S(new THREE.SphereGeometry(0.045, 12, 10).scale(0.8, 1.2, 0.6).translate(sx * 0.19, -0.31, 1.05)))
        add('suit', S(new THREE.SphereGeometry(0.052, 12, 10).translate(sx * 0.21, 0.01, 1.42)))
        add('suit', S(new THREE.SphereGeometry(0.046, 12, 10).translate(sx * 0.24, -0.04, 1.14)))
      }
      add('suit', S(lathe([[0.15, 0.9], [0.17, 1.02], [0.18, 1.2], [0.2, 1.38], [0.17, 1.46], [0.06, 1.5]], 24).scale(1, 0.62, 1)))
      add('shirt', S(box(0.1, 0.02, 0.2, 0, -0.105, 1.36)))
      add('dark', S(box(0.04, 0.01, 0.17, 0, -0.112, 1.33)))
      add('skin', S(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12).rotateX(Math.PI / 2).translate(0, 0, 1.53)))
      add('skin', S(new THREE.SphereGeometry(0.105, 20, 16).scale(0.88, 1, 1.12).translate(0, -0.005, 1.66)))
      add('hair', S(new THREE.SphereGeometry(0.108, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(Math.PI / 2).rotateX(-0.25).scale(0.9, 1.02, 1.1).translate(0, 0.01, 1.68)))
      break
    }
  }
  return (Object.entries(out) as [ModelPart, THREE.BufferGeometry[]][]).map(([part, list]) => ({ part, geo: merge(list) }))
}

const matCache = new Map<string, THREE.Material>()
/** Material for one part. `fabric` takes the object's colour, `cloth` the table linen colour. */
export function partMaterial(part: ModelPart, model: VenueModel, colour: string): THREE.Material {
  const frame = model.frame ?? 'chrome'
  const key = `${part}|${part === 'fabric' ? colour : part === 'cloth' ? model.cloth ?? '#f3f1ec' : part === 'frame' ? frame : ''}`
  const hit = matCache.get(key)
  if (hit) return hit
  const std = (color: string, roughness: number, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })
  const m = part === 'frame' ? (frame === 'gold' ? std('#c9a24e', 0.3, 0.9) : frame === 'black' ? std('#1b1c1f', 0.45, 0.6) : std('#d4d7dc', 0.22, 0.95))
    : part === 'fabric' ? std(colour, 0.92)
    : part === 'cloth' ? std(model.cloth ?? '#f3f1ec', 0.88, 0, { side: THREE.DoubleSide })
    : part === 'wood' ? std('#5b3b22', 0.55)
    : part === 'trim' ? std('#b9a27a', 0.5, 0.2)
    : part === 'skin' ? std('#c99474', 0.65)
    : part === 'hair' ? std('#2b1e16', 0.8)
    : part === 'suit' ? std('#1f2532', 0.8)
    : part === 'shirt' ? std('#eceef0', 0.7)
    : part === 'shoes' ? std('#121212', 0.4)
    : part === 'metal' ? std('#cfd3d8', 0.15, 0.6, { transparent: true, opacity: 0.85 })
    : std('#18191c', 0.5)
  matCache.set(key, m)
  return m
}

const pieceCache = new Map<string, ModelPiece[]>()
export const modelKey = (model: VenueModel, size: { x: number; y: number; z: number }) =>
  `${model.kind}|${size.x.toFixed(2)}|${size.y.toFixed(2)}|${size.z.toFixed(2)}|${model.setting === false ? 0 : 1}`
/** Shared, cached pieces for a model at a size (never dispose these). */
export function cachedPieces(model: VenueModel, size: { x: number; y: number; z: number }) {
  const key = modelKey(model, size)
  let p = pieceCache.get(key)
  if (!p) { p = venueModelPieces(model, size); pieceCache.set(key, p) }
  return p
}
