// Marks the joints and supports of the 3D frame check, and the members with no confirmed rating.
import { useMemo } from 'react'
import { Html } from '@react-three/drei'
import type { Analysis } from '../engine/analysis'
import { solveFrame } from '../engine/frame3d'
import { useStore } from '../lib/store'

export function UnresolvedOverlay({ analysis }: { analysis: Analysis }) {
  const on = useStore((s) => s.showFrameLinks), project = useStore((s) => s.project)
  const frame = useMemo(() => on ? solveFrame(project, analysis) : null, [on, project, analysis])
  if (!frame) return null
  return <group>
    {frame.links.map((link) => link.at && <group key={link.kind + link.id + link.name} position={[link.at.x, link.at.y, link.at.z]}>
      <mesh raycast={() => {}}><sphereGeometry args={[.08, 14, 10]} /><meshBasicMaterial color={link.resolved ? '#4fc08d' : '#ef6b53'} depthTest={false} transparent /></mesh>
      {!link.resolved && <Html zIndexRange={[5, 0]} center style={{ pointerEvents: 'none' }} position={[0, 0, .25]}><span className="snap-tag">{{ corner: 'Corner', inline: 'Joint', coupler: 'Coupler', base: 'Base', hoist: 'Motor' }[link.kind]} unresolved</span></Html>}
    </group>)}
    {frame.members.filter((m) => m.basis === 'none' || m.basis === 'indicative').map((m) => {
      const points = frame.shape.members.find((s) => s.id === m.id)?.points, at = points?.[Math.floor(points.length / 2)]?.p
      return at && <Html zIndexRange={[5, 0]} key={m.id} center style={{ pointerEvents: 'none' }} position={[at.x, at.y, at.z]}><span className="snap-tag">{m.basis === 'none' ? 'No rating' : 'Indicative rating'}</span></Html>
    })}
  </group>
}
