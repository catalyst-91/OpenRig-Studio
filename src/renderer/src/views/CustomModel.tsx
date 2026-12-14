import { useEffect, useState } from 'react'
import { Mesh, MeshStandardMaterial, Quaternion, Vector3, type Object3D } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadModel } from '../library/customModels'
import type { BoxObj } from '../lib/types'

export interface CustomFixtureTilt {
  joint: Object3D
  rest: Quaternion
  pivot: Vector3
  beamOffset?: Vector3
  pan?: { joint: Object3D; rest: Quaternion; pivot: Vector3 }
  scale: number
  pixels: Map<number, MeshStandardMaterial[]>
}

export function CustomModel({ o, selected, onFixtureTilt }: {
  o: Pick<BoxObj, 'model' | 'size' | 'color'>
  selected: boolean
  onFixtureTilt?: (rig: CustomFixtureTilt | undefined) => void
}) {
  const config = o.model!
  const [model, setModel] = useState<Object3D>()
  const [articulated, setArticulated] = useState(false)
  useEffect(() => {
    let live = true
    const ownedMaterials: MeshStandardMaterial[] = []
    setModel(undefined)
    setArticulated(false)
    void loadModel(config.asset).then((result) => {
      if (!live) return
      const instance = clone(result.model)
      const joint = onFixtureTilt && instance.getObjectByName('Tilt')
      if (joint) {
        instance.updateMatrixWorld(true)
        const pivot = instance.worldToLocal(joint.getWorldPosition(new Vector3()))
        const marker = joint.getObjectByName('BeamOrigin')
        const beamOffset = marker && instance.worldToLocal(marker.getWorldPosition(new Vector3())).sub(pivot)
        const pixels = new Map<number, MeshStandardMaterial[]>()
        joint.traverse((cell) => {
          const index: unknown = cell.userData.openRigEmitterIndex
          if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return
          cell.traverse((child) => {
            if (!(child instanceof Mesh) || !(child.material instanceof MeshStandardMaterial) ||
              child.material.name !== 'OpenRig Pixel LED') return
            const material = child.material.clone()
            child.material = material
            ownedMaterials.push(material)
            const surfaces = pixels.get(index) ?? []
            surfaces.push(material)
            pixels.set(index, surfaces)
          })
        })
        const panJoint = instance.getObjectByName('Pan')
        const pan = panJoint && {
          joint: panJoint, rest: panJoint.quaternion.clone(),
          pivot: instance.worldToLocal(panJoint.getWorldPosition(new Vector3()))
        }
        onFixtureTilt?.({ joint, rest: joint.quaternion.clone(), pivot, beamOffset, pixels, pan,
          scale: config.asset.embedded ? 1 : o.size.x / config.asset.size.x })
        setArticulated(true)
      }
      setModel(instance)
    }).catch(() => {})
    return () => {
      live = false
      ownedMaterials.forEach((material) => material.dispose())
      onFixtureTilt?.(undefined)
    }
  }, [config.asset.id, onFixtureTilt, o.size.x])
  const { size } = config.asset
  const origin = config.origin ?? { x: 0, y: 0, z: 0 }
  const scale: [number, number, number] = config.asset.embedded ? [1, 1, 1] : articulated
    ? [o.size.x / size.x, o.size.x / size.x, o.size.x / size.x]
    : [o.size.x / size.x, o.size.y / size.y, o.size.z / size.z]
  return <>
    {model ? <group position={[origin.x, origin.y, origin.z]} scale={scale}>
      <primitive object={model} dispose={null} />
    </group> : <mesh><boxGeometry args={[o.size.x, o.size.y, o.size.z]} /><meshStandardMaterial color={o.color} /></mesh>}
    {selected && <>
      <mesh position={[origin.x, origin.y, origin.z]} raycast={() => {}}><boxGeometry args={[o.size.x, o.size.y, o.size.z]} />
        <meshBasicMaterial color="#f1aa32" wireframe transparent opacity={.65} /></mesh>
      {config.attachments?.map((point, index) => <mesh key={index} position={[point.offset.x, point.offset.y, point.offset.z]} raycast={() => {}}>
        <sphereGeometry args={[.05, 10, 6]} /><meshBasicMaterial color="#49d5ee" depthTest={false} />
      </mesh>)}
    </>}
  </>
}
