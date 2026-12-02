// Light levels and reflections in the 3D view: a false-colour lux map over the stage (or a vertical
// plane facing the audience at face height), and spot beams reflected by mirror surfaces.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { create } from 'zustand'
import * as THREE from 'three'
import type { BoxObj, FixtureObj, FocusObj, Project } from '../lib/types'
import { lightSources, luxColour, luxGrid } from '../engine/photometrics'
import { mirrorsOf, traceBeam } from '../engine/reflect'
import { useShowFrame } from '../lib/showPlayback'
import { aimFromFocus } from './meshes'

export const useLux = create<{ on: boolean; plane: 'stage' | 'faces'; step: number; peak: number; mean: number; min: number; area?: string }>(() => ({ on: false, plane: 'stage', step: 0.25, peak: 0, mean: 0, min: 0 }))

function aimer(p: Project) {
  const focus = new Map(p.objects.filter((o): o is FocusObj => o.kind === 'focus').map((f) => [f.id, f]))
  return (f: FixtureObj) => { const t = f.focusId ? focus.get(f.focusId) : undefined; return t ? aimFromFocus(f, t.pos) : undefined }
}

/** The area to measure: the stage decks, else the floor under the rig. */
export function luxArea(p: Project) {
  const decks = p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'deck' && o.layer === 'Stage')
  const box = new THREE.Box2()
  let top = 0
  if (decks.length) {
    for (const d of decks) {
      const c = Math.abs(Math.cos(d.rot.z * Math.PI / 180)), s = Math.abs(Math.sin(d.rot.z * Math.PI / 180))
      const hx = (d.size.x * c + d.size.y * s) / 2, hy = (d.size.x * s + d.size.y * c) / 2
      box.expandByPoint(new THREE.Vector2(d.pos.x - hx, d.pos.y - hy)).expandByPoint(new THREE.Vector2(d.pos.x + hx, d.pos.y + hy))
      top = Math.max(top, d.pos.z + d.size.z / 2)
    }
  } else {
    for (const o of p.objects) if (o.kind === 'fixture') box.expandByPoint(new THREE.Vector2(o.pos.x, o.pos.y))
    if (box.isEmpty()) return undefined
    box.expandByScalar(4)
  }
  return { min: box.min, max: box.max, top, decks: decks.length }
}

export function LuxOverlay({ project }: { project: Project }) {
  const lux = useLux()
  const looks = useShowFrame((s) => s.looks)
  const [grid, setGrid] = useState<{ tex: THREE.DataTexture; w: number; h: number; cx: number; cy: number; z: number; vertical: boolean } | null>(null)
  const timer = useRef(0)
  useEffect(() => {
    if (!lux.on) { setGrid(null); return }
    clearTimeout(timer.current)
    // recompute after edits settle (and about 4 times a second while the timeline plays)
    timer.current = window.setTimeout(() => {
      const area = luxArea(project)
      if (!area) return
      const src = lightSources(project, looks, aimer(project))
      const vertical = lux.plane === 'faces'
      const z = vertical ? area.top + 1.7 : area.top + 0.005
      // a vertical plane along the downstage edge, facing the audience (−Y), 0.5–2.5 m above the deck
      const g = vertical
        ? (() => { const r = luxGridVertical(src, area.min.x, area.max.x, area.min.y, area.top, lux.step); return r })()
        : luxGrid(src, area.min, area.max, z, lux.step)
      const data = new Uint8Array(g.nx * g.ny * 4), c = new THREE.Color()
      let lo = Infinity
      for (let i = 0; i < g.values.length; i++) { luxColour(g.values[i], c); data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4); lo = Math.min(lo, g.values[i]) }
      const tex = new THREE.DataTexture(data, g.nx, g.ny, THREE.RGBAFormat)
      tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true
      setGrid((old) => { old?.tex.dispose(); return { tex, w: area.max.x - area.min.x, h: vertical ? 2 : area.max.y - area.min.y, cx: (area.min.x + area.max.x) / 2, cy: vertical ? area.min.y - 0.05 : (area.min.y + area.max.y) / 2, z: vertical ? area.top + 1.5 : z, vertical } })
      useLux.setState({ peak: Math.round(g.peak), mean: Math.round(g.mean), min: Math.round(lo), area: area.decks ? `${area.decks} stage deck${area.decks > 1 ? 's' : ''}` : 'the floor under the rig' })
    }, looks ? 250 : 120)
    return () => clearTimeout(timer.current)
  }, [lux.on, lux.plane, lux.step, project, looks])
  if (!grid) return null
  return <mesh position={[grid.cx, grid.cy, grid.z]} rotation={grid.vertical ? [Math.PI / 2, 0, 0] : [0, 0, 0]} raycast={() => {}} renderOrder={5}>
    <planeGeometry args={[grid.w, grid.h]} />
    <meshBasicMaterial map={grid.tex} transparent opacity={0.82} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} />
  </mesh>
}

function luxGridVertical(src: ReturnType<typeof lightSources>, x0: number, x1: number, y: number, top: number, step: number) {
  // reuse the horizontal grid maths by measuring point by point on the X–Z plane
  const nx = Math.max(2, Math.min(400, Math.round((x1 - x0) / step) + 1)), nz = Math.max(2, Math.round(2 / step) + 1)
  const values = new Float32Array(nx * nz)
  let peak = 0, sum = 0
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const g = luxGrid(src, { x: x0 + (x1 - x0) * i / (nx - 1), y }, { x: x0 + (x1 - x0) * i / (nx - 1) + 1e-3, y: y + 1e-3 }, top + 0.5 + 2 * j / (nz - 1), 1, { x: 0, y: -1, z: 0 })
    const v = g.values[0]
    values[j * nx + i] = v; peak = Math.max(peak, v); sum += v
  }
  return { nx, ny: nz, values, peak, mean: sum / values.length }
}

/** Spot beams that strike a mirror carry on from it: one bounce, drawn as a soft cone. */
export function BeamReflections({ project }: { project: Project }) {
  const mirrorCount = useMemo(() => project.objects.filter((o) => o.kind === 'box' && o.mirror).length, [project.objects])
  const group = useRef<THREE.Group>(null)
  const cones = useRef<THREE.Mesh[]>([])
  const geo = useMemo(() => { const g = new THREE.ConeGeometry(1, 1, 24, 1, true); g.translate(0, -0.5, 0); g.rotateX(-Math.PI / 2); return g }, [])
  useFrame(() => {
    const g = group.current
    if (!g) return
    const st = useShowFrame.getState()
    const mirrors = mirrorsOf(project, st.state?.poses)
    const src = lightSources(project, st.looks, aimer(project))
    let n = 0
    for (const s of src) {
      const path = traceBeam(s.pos, s.axis, mirrors, 40, 1)
      if (path.length < 3) continue
      const from = path[1], to = path[2], len = from.distanceTo(to)
      let cone = cones.current[n]
      if (!cone) {
        cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }))
        cone.raycast = () => {}
        g.add(cone); cones.current[n] = cone
      }
      // the cone keeps spreading from where the beam would have converged (the fixture's mirror image)
      const travelled = s.pos.distanceTo(from)
      const r0 = Math.tan((s.zoom / 2) * Math.PI / 180) * travelled, r1 = Math.tan((s.zoom / 2) * Math.PI / 180) * (travelled + len)
      // apex at the fixture's mirror image, so the cone is already r0 wide where it leaves the mirror (the part behind the mirror is hidden by it)
      const dir = to.clone().sub(from).normalize()
      cone.position.copy(from).addScaledVector(dir, -travelled)
      cone.lookAt(to)
      cone.scale.set(r1, r1, travelled + len)
      ;(cone.material as THREE.MeshBasicMaterial).color.set(s.colour).multiplyScalar(0.18 * s.dimmer * Math.min(1, 2 / Math.max(0.5, r0)))
      cone.visible = true
      n++
    }
    for (let i = n; i < cones.current.length; i++) cones.current[i].visible = false
  })
  useEffect(() => () => { cones.current.forEach((c) => (c.material as THREE.Material).dispose()); geo.dispose() }, [geo])
  if (!mirrorCount) return null
  return <group ref={group} />
}
