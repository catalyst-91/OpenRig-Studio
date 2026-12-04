import { useMemo } from 'react'
import { Line } from '@react-three/drei'
import type { Analysis } from '../engine/analysis'
import { housePoints } from '../engine/houseRigging'
import { trussEnds3 } from '../engine/joints'
import { loadPaths } from '../engine/loadPaths'
import { useStore } from '../lib/store'
import type { Vec3 } from '../lib/types'

export function LoadPathOverlay({ analysis }: { analysis: Analysis }) {
  const id = useStore((s) => s.showLoadPathFor)
  const project = useStore((s) => s.project)
  const { lines, flags } = useMemo(() => {
    const lines: [Vec3, Vec3][] = []
    const flags = new Map<string, Vec3>()
    if (!id) return { lines, flags }
    const coordinates = new Map(project.objects.map((object) => {
      if (object.kind !== 'truss' || object.piece === 'ring') return [object.id, object.pos] as const
      const [start, end] = trussEnds3(object)
      return [object.id, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2 }] as const
    }))
    for (const { point, world } of housePoints(project)) coordinates.set(point.id, world)
    const seen = new Set<string>()
    for (const route of loadPaths(project, analysis, id)) {
      let previous: string | undefined
      for (const node of route) {
        const pos = coordinates.get(node.id)
        if (node.issue) {
          const at = pos ?? (previous && coordinates.get(previous))
          if (at) flags.set(node.id, at)
        }
        if (!pos) continue
        if (previous) {
          const key = previous + '→' + node.id
          if (!seen.has(key)) lines.push([coordinates.get(previous)!, pos])
          seen.add(key)
        }
        previous = node.id
      }
    }
    return { lines, flags }
  }, [analysis, id, project])
  return <>
    {lines.map(([a, b], i) => <Line key={i} points={[[a.x, a.y, a.z], [b.x, b.y, b.z]]}
      color="#5fc5ec" lineWidth={2.6} dashed dashSize={.18} gapSize={.12} depthTest={false} raycast={() => {}} />)}
    {[...flags].map(([key, point]) => <mesh key={key} position={[point.x, point.y, point.z]} raycast={() => {}}>
      <sphereGeometry args={[.09, 8, 6]} /><meshBasicMaterial color="#f5a04e" depthTest={false} />
    </mesh>)}
  </>
}
