// Applies the show timeline to the scene each frame: fixture looks (read by each fixture), moving
// scenery (set directly on the objects, with anything clamped to a moving truss carried along) and
// the camera move. When the timeline stops driving, everything returns to its saved place.
import { useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Project, SceneObj, Vec3 } from '../lib/types'
import { evaluateShow, type CueLook } from '../engine/showTimeline'
import { checkMtcDropout, setShowLength, tickShow, useShowFrame, useShowPlay } from '../lib/showPlayback'
import { useStore } from '../lib/store'

const D2R = Math.PI / 180
const m4 = (pos: Vec3, rot: Vec3) => new THREE.Matrix4().compose(new THREE.Vector3(pos.x, pos.y, pos.z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(rot.x * D2R, rot.y * D2R, rot.z * D2R, 'XYZ')), new THREE.Vector3(1, 1, 1))
const same = (a: CueLook, b: CueLook) => a.intensity === b.intensity && a.color === b.color && a.pan === b.pan && a.tilt === b.tilt && a.zoom === b.zoom && a.gobo === b.gobo

export function ShowDriver({ project, refs }: { project: Project; refs: MutableRefObject<Record<string, THREE.Group | null>> }) {
  const { camera } = useThree()
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null
  const moved = useRef(new Set<string>())
  const restore = () => {
    for (const id of moved.current) {
      const g = refs.current[id], o = project.objects.find((x) => x.id === id)
      if (!g || !o) continue
      g.position.set(o.pos.x, o.pos.y, o.pos.z)
      g.quaternion.setFromEuler(new THREE.Euler(o.rot.x * D2R, o.rot.y * D2R, o.rot.z * D2R, 'XYZ'))
    }
    moved.current.clear()
  }
  useFrame(() => {
    const show = project.show
    const ps = useShowPlay.getState()
    if (!show || !(ps.active || ps.rendering)) {
      if (moved.current.size) restore()
      if (useShowFrame.getState().state) useShowFrame.setState({ looks: null, state: null })
      return
    }
    setShowLength(show.length)
    checkMtcDropout()
    const t = ps.rendering ? ps.renderTime : tickShow()
    const st = evaluateShow(project, show, t)
    // keep unchanged looks as the same objects so only changing fixtures redraw
    const prev = useShowFrame.getState().looks
    if (prev) for (const [id, look] of st.looks) { const p = prev.get(id); if (p && same(p, look)) st.looks.set(id, p) }
    useShowFrame.setState({ looks: st.looks, state: st })
    // moving scenery, and whatever is clamped to it
    const now = new Set<string>()
    for (const [id, pose] of st.poses) {
      const o = project.objects.find((x) => x.id === id), g = refs.current[id]
      if (!o || !g) continue
      const from = m4(o.pos, o.rot), to = m4(pose.pos, pose.rot)
      const apply = (obj: SceneObj, group: THREE.Group, m: THREE.Matrix4) => {
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
        m.decompose(p, q, s)
        group.position.copy(p); group.quaternion.copy(q)
        now.add(obj.id)
      }
      apply(o, g, to)
      const inv = from.clone().invert()
      for (const a of project.objects) {
        if (a.trussMount?.trussId !== id && !(a.kind === 'box' && a.seatsAt === id)) continue
        const ga = refs.current[a.id]
        if (ga) apply(a, ga, to.clone().multiply(inv).multiply(m4(a.pos, a.rot)))
      }
    }
    for (const id of moved.current) if (!now.has(id)) {
      const g = refs.current[id], o = project.objects.find((x) => x.id === id)
      if (g && o) { g.position.set(o.pos.x, o.pos.y, o.pos.z); g.quaternion.setFromEuler(new THREE.Euler(o.rot.x * D2R, o.rot.y * D2R, o.rot.z * D2R, 'XYZ')) }
    }
    moved.current = now
    // camera move: while playing or rendering, in perspective
    if (st.camera && (ps.playing || ps.rendering) && camera instanceof THREE.PerspectiveCamera && useStore.getState().camView === 'persp') {
      const c = st.camera
      camera.position.set(c.eye.x, c.eye.z, -c.eye.y)
      camera.fov = 2 * Math.atan(36 / (2 * c.focalMm * camera.aspect)) * 180 / Math.PI
      camera.updateProjectionMatrix()
      if (controls) { controls.target.set(c.target.x, c.target.z, -c.target.y); controls.update() } else camera.lookAt(c.target.x, c.target.z, -c.target.y)
    }
  })
  return null
}
