// Hollow stage decks: the top frame, the legs (square steel or scaffold tube with rosettes),
// bracing and pleated skirts, merged into three geometries (top, metal, skirt) per deck.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { deckEdges, deckLegs, deckSystemOf, skirtedEdges, TOP_THICKNESS } from '../engine/deckSystem'
import type { BoxObj } from '../lib/types'

const UP = new THREE.Vector3(0, 1, 0)
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8) {
  const dir = b.clone().sub(a), len = dir.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()))
  const m = a.clone().add(b).multiplyScalar(0.5)
  g.translate(m.x, m.y, m.z)
  return g
}
const boxAt = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, z); return g }
const merge = (parts: THREE.BufferGeometry[], tag: string) => {
  if (!parts.length) return null
  const g = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p)) ?? new THREE.BufferGeometry()
  parts.forEach((p) => p.dispose())
  g.userData.part = tag
  return g
}

export function deckGeometry(o: BoxObj): THREE.BufferGeometry[] {
  const sys = deckSystemOf(o)
  const { x: w, y: d, z: h } = o.size
  const layher = sys.kind === 'layher'
  const t = Math.min(h * 0.6, layher ? TOP_THICKNESS.layher : TOP_THICKNESS.generic)
  const floor = -h / 2, under = h / 2 - t
  // top
  let top: THREE.BufferGeometry
  if (o.shape === 'outline' && o.outline && o.outline.length > 2) {
    top = new THREE.ExtrudeGeometry(new THREE.Shape(o.outline.map((q) => new THREE.Vector2(q.x * w, q.y * d))), { depth: t, bevelEnabled: false })
    top.translate(0, 0, under)
  } else top = boxAt(0, 0, h / 2 - t / 2, w, d, t)
  top.userData.part = 'top'
  // legs, rosettes, base plates
  const metal: THREE.BufferGeometry[] = []
  const legs = deckLegs(o)
  const legH = under - floor
  for (const l of legs) {
    if (layher) {
      metal.push(tube(new THREE.Vector3(l.x, l.y, floor + 0.04), new THREE.Vector3(l.x, l.y, under), 0.0242))
      metal.push(boxAt(l.x, l.y, floor + 0.005, 0.15, 0.15, 0.01)) // base plate
      metal.push(tube(new THREE.Vector3(l.x, l.y, floor + 0.01), new THREE.Vector3(l.x, l.y, floor + 0.04), 0.016)) // jack
      for (let z = floor + 0.25; z < under - 0.05; z += 0.5) { const r = new THREE.CylinderGeometry(0.06, 0.06, 0.009, 10); r.rotateX(Math.PI / 2); r.translate(l.x, l.y, z); metal.push(r) }
    } else {
      metal.push(boxAt(l.x, l.y, (floor + under) / 2, 0.05, 0.05, legH))
      metal.push(boxAt(l.x, l.y, floor + 0.004, 0.1, 0.1, 0.008))
    }
  }
  // bracing: scaffold ledgers between neighbouring legs, diagonals on the perimeter
  const neighbours: [typeof legs[number], typeof legs[number]][] = []
  for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
    const a = legs[i], b = legs[j]
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y)
    if ((dx < 0.02 && dy > 0.1 && dy <= sys.moduleY * 1.05 + 0.15) || (dy < 0.02 && dx > 0.1 && dx <= sys.moduleX * 1.05 + 0.15)) neighbours.push([a, b])
  }
  const onEdge = (q: { x: number; y: number }) => Math.abs(Math.abs(q.x) - (w / 2 - 0.06)) < 0.03 || Math.abs(Math.abs(q.y) - (d / 2 - 0.06)) < 0.03
  if (layher) {
    const levels: number[] = []
    for (let z = floor + 0.25; z < under - 0.2; z += 0.5) levels.push(z)
    if (!levels.length && legH > 0.3) levels.push(floor + legH / 2)
    neighbours.forEach(([a, b], k) => {
      for (const z of levels) metal.push(tube(new THREE.Vector3(a.x, a.y, z), new THREE.Vector3(b.x, b.y, z), 0.0242))
      if (onEdge(a) && onEdge(b) && levels.length && k % 2 === 0) {
        const z0 = levels[0], z1 = levels.length > 1 ? levels[levels.length - 1] : under - 0.05
        if (z1 - z0 > 0.25) metal.push(tube(new THREE.Vector3(a.x, a.y, z0), new THREE.Vector3(b.x, b.y, z1), 0.0242))
      }
    })
  } else if (legH > 0.6) {
    for (const [a, b] of neighbours) if (onEdge(a) && onEdge(b)) {
      metal.push(tube(new THREE.Vector3(a.x, a.y, floor + 0.15), new THREE.Vector3(b.x, b.y, under - 0.05), 0.012, 6))
      metal.push(tube(new THREE.Vector3(b.x, b.y, floor + 0.15), new THREE.Vector3(a.x, a.y, under - 0.05), 0.012, 6))
    }
  }
  // skirts: pleated velour hung from the deck edge
  const skirt: THREE.BufferGeometry[] = []
  const edges = deckEdges(o)
  const ccw = edges.reduce((sum, e) => sum + e.a.x * e.b.y - e.b.x * e.a.y, 0) > 0
  for (const edge of skirtedEdges(o)) {
    const e = ccw ? edge : { ...edge, a: edge.b, b: edge.a } // pleats push out on the right of a → b
    const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)
    if (L < 0.05) continue
    const segs = Math.max(8, Math.round(L * 10)), folds = Math.max(2, Math.round(L / 0.25))
    const g = new THREE.PlaneGeometry(L, h - 0.01, segs, 1)
    g.rotateX(Math.PI / 2)
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, -0.03 - Math.abs(Math.sin((pos.getX(i) / L + 0.5) * folds * Math.PI)) * 0.03)
    // the plane faces −Y; turn it to face out along the edge's outward side
    const ang = Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x)
    g.rotateZ(ang)
    g.translate((e.a.x + e.b.x) / 2, (e.a.y + e.b.y) / 2, -0.005)
    g.computeVertexNormals()
    skirt.push(g)
  }
  return [top, merge(metal, 'metal'), merge(skirt, 'skirt')].filter((g): g is THREE.BufferGeometry => !!g)
}
