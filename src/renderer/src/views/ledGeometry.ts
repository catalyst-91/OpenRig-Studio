import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ledArcPoint, ledBend, ledGrid } from '../engine/led'
import type { BoxObj } from '../lib/types'

/** One mesh for the remaining cabinets. Media UVs stay aligned to the complete canvas. */
export function ledCutoutGeometry(o: BoxObj, face = false) {
  if (!o.led?.hidden?.length && !o.led?.bendDeg) return undefined
  const { cols, rows } = ledGrid(o)
  const bend = ledBend(o, cols)
  if (!bend && !o.led?.hidden?.length) return undefined
  const width = o.size.x / cols, height = o.size.z / rows
  const hidden = new Set(o.led?.hidden)
  const parts: THREE.BufferGeometry[] = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (hidden.has(row * cols + col)) continue
    const part = face ? new THREE.PlaneGeometry(width, height, bend ? 8 : 1) : new THREE.BoxGeometry(width, o.size.y, height, bend ? 8 : 1)
    const x = (col + .5) * width - o.size.x / 2
    const z = o.size.z / 2 - (row + .5) * height
    if (face) {
      const uv = part.getAttribute('uv')
      for (let corner = 0; corner < uv.count; corner++) {
        uv.setXY(corner, (col + uv.getX(corner)) / cols, (rows - 1 - row + uv.getY(corner)) / rows)
      }
      part.translate(x, z, 0)
    } else part.translate(x, 0, z)
    if (bend) {
      const positions = part.getAttribute('position')
      for (let i = 0; i < positions.count; i++) {
        const depth = face ? -o.size.y / 2 - .002 : positions.getY(i)
        const [along, offset] = ledArcPoint(positions.getX(i), depth, o.size.x, bend * cols)
        positions.setX(i, along)
        if (face) positions.setZ(i, -offset - o.size.y / 2 - .002)
        else positions.setY(i, offset)
      }
      part.computeVertexNormals()
    }
    parts.push(part)
  }
  const geometry = parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry()
  parts.forEach((part) => part.dispose())
  return geometry ?? undefined
}
