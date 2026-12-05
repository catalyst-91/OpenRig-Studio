import { useEffect, useState } from 'react'
import { type Object3D } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadModel } from '../library/customModels'
import type { BoxObj } from '../lib/types'

export function CustomModel({ o, selected }: { o: Pick<BoxObj, 'model' | 'size' | 'color'>; selected: boolean }) {
  const config = o.model!
  const [model, setModel] = useState<Object3D>()
  useEffect(() => {
    let live = true
    setModel(undefined)
    void loadModel(config.asset).then((result) => { if (live) setModel(clone(result.model)) }).catch(() => {})
    return () => { live = false }
  }, [config.asset.id])
  const { size } = config.asset
  const origin = config.origin ?? { x: 0, y: 0, z: 0 }
  return <>
    {model ? <group position={[origin.x, origin.y, origin.z]} scale={[o.size.x / size.x, o.size.y / size.y, o.size.z / size.z]}>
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
