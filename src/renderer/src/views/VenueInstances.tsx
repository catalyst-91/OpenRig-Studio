// Thousands of chairs and tables drawn as instanced meshes: one draw call per model part, with
// picking mapped back to the object. A selected piece is drawn on its own so it can be moved.
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import type { BoxObj } from '../lib/types'
import { cachedPieces, modelKey, partMaterial } from './venueModels'

interface Group { key: string; objs: BoxObj[] }
const dummy = new THREE.Object3D()

function InstancedPart({ geo, material, objs, lowered, onPick }: { geo: THREE.BufferGeometry; material: THREE.Material; objs: BoxObj[]; lowered?: Map<string, number>; onPick: (e: ThreeEvent<PointerEvent>, id: string) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const m = ref.current
    if (!m) return
    objs.forEach((o, i) => {
      dummy.position.set(o.pos.x, o.pos.y, o.pos.z - (lowered?.get(o.id) ?? 0))
      dummy.rotation.set((o.rot.x * Math.PI) / 180, (o.rot.y * Math.PI) / 180, (o.rot.z * Math.PI) / 180, 'XYZ')
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.count = objs.length
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [objs, lowered])
  return <instancedMesh ref={ref} args={[geo, material, Math.ceil(Math.max(1, objs.length) / 256) * 256]} castShadow receiveShadow frustumCulled={false}
    onPointerDown={(e) => { const id = e.instanceId != null ? objs[e.instanceId]?.id : undefined; if (id) onPick(e, id) }} />
}

/** All unselected venue models, grouped by model, size and colours. */
export function VenueInstances({ objects, lowered, onPick }: { objects: BoxObj[]; lowered?: Map<string, number>; onPick: (e: ThreeEvent<PointerEvent>, id: string) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, Group>()
    for (const o of objects) {
      if (!o.venueModel) continue
      const key = modelKey(o.venueModel, o.size) + '|' + o.color + '|' + (o.venueModel.cloth ?? '') + '|' + (o.venueModel.frame ?? '')
      const g = map.get(key)
      if (g) g.objs.push(o); else map.set(key, { key, objs: [o] })
    }
    return [...map.values()]
  }, [objects])
  return <>{groups.map((g) => {
    const first = g.objs[0], model = first.venueModel!
    // a new mesh when the count grows past the buffer, so the instance buffer always fits
    return cachedPieces(model, first.size).map((p) => <InstancedPart key={g.key + p.part + '|' + Math.ceil(g.objs.length / 256)} geo={p.geo} material={partMaterial(p.part, model, first.color)} objs={g.objs} lowered={lowered} onPick={onPick} />)
  })}</>
}

/** One venue model drawn normally (selected, or in a thumbnail). */
export function VenueModelMesh({ o, selected, selColor }: { o: BoxObj; selected: boolean; selColor: string }) {
  const sel = useMemo(() => new THREE.MeshStandardMaterial({ color: selColor, roughness: 0.6, transparent: true, opacity: 0.85 }), [selColor])
  const pieces = cachedPieces(o.venueModel!, o.size)
  return <group>{pieces.map((p) => <mesh key={p.part} geometry={p.geo} material={selected ? sel : partMaterial(p.part, o.venueModel!, o.color)} castShadow receiveShadow />)}</group>
}
