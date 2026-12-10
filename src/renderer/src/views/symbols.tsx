import { triangularCornerLines } from '../engine/joints'
import { stockLengths } from '../library/structuralDb'
// Hybrid 2D plan symbols drawn over the 3D objects in the Top view.
import { Line } from '@react-three/drei'
import type { FixtureObj, FixtureType, SceneObj, TrussObj } from '../lib/types'
import { findTruss } from '../library/builtin'
import { isCube, isVertical } from '../engine/joints'
import { jointStations } from '../engine/trussSections'

type P = [number, number, number]
const Z = 0.6 // above the object so it reads over the 3D body
const ring = (r: number, n = 28, z = Z, cx = 0, cy = 0): P[] => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r, z])
const rect = (x0: number, y0: number, x1: number, y1: number, z = Z): P[] => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]]
const noRay = () => {}

function L({ pts, color, w = 1.6, dashed = false }: { pts: P[]; color: string; w?: number; dashed?: boolean }) {
  return <Line points={pts} color={color} lineWidth={w} dashed={dashed} dashSize={0.08} gapSize={0.06} depthTest={false} renderOrder={5} raycast={noRay} />
}

export function TrussSymbol({ o, color }: { o: TrussObj; color: string }) {
  const d = findTruss(o.typeId).depth
  if (o.triCorner) return <>{triangularCornerLines(o).map((line, i) => <L key={i} pts={line.map(({ x, y, z }) => [x, y, z])} color={color} />)}</>
  if (isCube(o)) return <><L pts={rect(0, -d / 2, o.length, d / 2)} color={color} /><L pts={[[0, -d / 2, Z], [o.length, d / 2, Z]]} color={color} w={1} /><L pts={[[0, d / 2, Z], [o.length, -d / 2, Z]]} color={color} w={1} /></>
  if (isVertical(o)) return <><L pts={rect(-d / 2, -d / 2, d / 2, d / 2, o.length + 0.05)} color={color} /><L pts={[[-d / 2, -d / 2, o.length + 0.05], [d / 2, d / 2, o.length + 0.05]]} color={color} w={1} /></>
  if (o.piece === 'ring') {
    const r = (o.ringDiameter ?? 4) / 2
    return <><L pts={ring(r - d / 2, 64, 0)} color={color} /><L pts={ring(r + d / 2, 64, 0)} color={color} /></>
  }
  const zig: P[] = []
  const n = Math.max(2, Math.round(o.length / d))
  for (let i = 0; i <= n; i++) zig.push([(o.length * i) / n, i % 2 ? d / 2 : -d / 2, Z])
  return (
    <>
      <L pts={[[0, -d / 2, Z], [o.length, -d / 2, Z]]} color={color} w={2} />
      <L pts={[[0, d / 2, Z], [o.length, d / 2, Z]]} color={color} w={2} />
      <L pts={zig} color={color} w={0.8} />
      <L pts={[[0, -d / 2, Z], [0, d / 2, Z]]} color={color} w={2} />
      <L pts={[[o.length, -d / 2, Z], [o.length, d / 2, Z]]} color={color} w={2} />
      {(o.customLength ? [] : jointStations(o.length, stockLengths(o.typeId))).map((s) => <L key={s} pts={[[s, -d / 2 - 0.06, Z], [s, d / 2 + 0.06, Z]]} color="#f4b942" w={2.2} />)}
    </>
  )
}

/** Fixture plan symbol in the fixture's local frame; the aim line follows pan. */
export function FixtureSymbol({ o, ft, color }: { o: FixtureObj; ft?: FixtureType; color: string }) {
  const cls = ft?.cls ?? 'other'
  const w = Math.max(0.2, ft?.dims.w ?? 0.35), dd = Math.max(0.15, ft?.dims.d ?? 0.3)
  const z = 0.4
  const a = (o.pan * Math.PI) / 180
  // aim line length grows with tilt (0 = straight down)
  const reach = Math.min(1.2, 0.25 + Math.abs(Math.sin((o.tilt * Math.PI) / 180)) * 1.0)
  const aim: P[] = [[0, 0, z], [-Math.sin(a) * reach * Math.sign(o.tilt || 1), Math.cos(a) * reach * Math.sign(o.tilt || 1), z]]
  let body: P[][]
  switch (cls) {
    case 'moving': body = [ring(w * 0.45, 28, z), rect(-w * 0.5, -dd * 0.25, w * 0.5, dd * 0.25, z)]; break
    case 'profile': body = [[[-w * 0.25, -dd * 0.6, z], [w * 0.25, -dd * 0.6, z], [w * 0.35, dd * 0.6, z], [-w * 0.35, dd * 0.6, z], [-w * 0.25, -dd * 0.6, z]], [[-w * 0.35, dd * 0.6, z], [w * 0.35, dd * 0.6, z]]]; break
    case 'wash': case 'fresnel': body = [ring(w * 0.4, 28, z), ring(w * 0.22, 20, z)]; break
    case 'par': body = [rect(-w * 0.3, -dd * 0.45, w * 0.3, dd * 0.45, z), ring(w * 0.22, 20, z)]; break
    case 'bar': body = [rect(-w / 2, -0.08, w / 2, 0.08, z)]; break
    case 'blinder': case 'strobe': body = [rect(-w / 2, -w / 2, w / 2, w / 2, z), [[-w / 2, -w / 2, z], [w / 2, w / 2, z]]]; break
    default: body = [ring(w * 0.35, 20, z)]
  }
  return (
    <>
      {body.map((pts, i) => <L key={i} pts={pts} color={color} w={1.8} />)}
      <L pts={aim} color={color} w={1} dashed />
    </>
  )
}

export function PlanSymbol({ o, ft, color }: { o: SceneObj; ft?: FixtureType; color: string }) {
  if (o.kind === 'truss') return <TrussSymbol o={o} color={color} />
  if (o.kind === 'fixture') return <FixtureSymbol o={o} ft={ft} color={color} />
  return null
}
