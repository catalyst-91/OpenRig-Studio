import { useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import { snapTrussAngle } from '../engine/rigLayout'
import { breakdownText } from '../engine/trussSections'
import { makeBox, makeTruss, useStore } from '../lib/store'
import type { Vec3 } from '../lib/types'
import { Modal } from './ui'

export type RunTool = { kind: 'truss'; typeId: string; elevation: number } |
  { kind: 'wall' | 'steel'; elevation: number }
export type DrawnRun = { tool: RunTool; start: Vec3; end: Vec3 }

export function DrawRunOverlay() {
  const tool = useStore((s) => s.runTool)
  const { gl, camera, controls } = useThree()
  const [line, setLine] = useState<[Vec3, Vec3]>()
  useEffect(() => {
    if (!tool) return
    const canvas = gl.domElement
    const ray = new Raycaster()
    const floor = new Plane(new Vector3(0, 1, 0), 0)
    let start: Vec3 | undefined
    let pointer: number | undefined
    const orbit = controls as { enabled: boolean } | null
    const oldEnabled = orbit?.enabled
    const point = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      ray.setFromCamera(new Vector2((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2), camera)
      const value = ray.ray.intersectPlane(floor, new Vector3())
      if (!value) return
      const grid = useStore.getState().snap || .001
      const snap = (n: number) => Math.round(n / grid) * grid
      return { x: snap(value.x), y: snap(-value.z), z: tool.elevation }
    }
    const endpoint = (e: PointerEvent) => {
      const end = point(e)
      if (!end || !start || tool.kind !== 'truss') return end
      const step = useStore.getState().ui.trussAngleStep
      if (!step) return end
      const dx = end.x - start.x, dy = end.y - start.y
      const angle = snapTrussAngle(Math.atan2(dy, dx) * 180 / Math.PI, step) * Math.PI / 180
      const length = Math.hypot(dx, dy)
      return { ...end, x: start.x + length * Math.cos(angle), y: start.y + length * Math.sin(angle) }
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || pointer != null) return
      start = point(e)
      if (!start) return
      pointer = e.pointerId
      if (e.isTrusted) canvas.setPointerCapture(pointer)
      if (orbit) orbit.enabled = false
      e.stopImmediatePropagation()
      setLine([start, start])
    }
    const move = (e: PointerEvent) => {
      if (pointer !== e.pointerId || !start) return
      const end = endpoint(e)
      if (end) setLine([start, end])
      e.stopImmediatePropagation()
    }
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== pointer || !start) return
      e.stopImmediatePropagation()
      const end = e.type === 'pointerup' ? endpoint(e) : undefined
      const run = end && Math.hypot(end.x - start.x, end.y - start.y) >= .1 ? { tool, start, end } : undefined
      start = undefined
      pointer = undefined
      if (orbit && oldEnabled !== undefined) orbit.enabled = oldEnabled
      setLine(undefined)
      if (!run) return
      const state = useStore.getState()
      state.set({ runTool: undefined })
      if (tool.kind === 'truss') state.set({ drawnRun: run })
      else placeDrawnRun(run)
    }
    canvas.addEventListener('pointerdown', down, true)
    canvas.addEventListener('pointermove', move, true)
    canvas.addEventListener('pointerup', stop, true)
    canvas.addEventListener('pointercancel', stop, true)
    return () => {
      if (orbit && oldEnabled !== undefined) orbit.enabled = oldEnabled
      if (pointer != null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
      setLine(undefined)
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move, true)
      canvas.removeEventListener('pointerup', stop, true)
      canvas.removeEventListener('pointercancel', stop, true)
    }
  }, [tool, gl, camera, controls])
  return line && <Line points={line.map(({ x, y, z }) => [x, y, z])} color="#54d7ff" lineWidth={3} />
}

const stockRunLength = (length: number) => Math.max(.25, Math.round(length * 4) / 4)

function placeDrawnRun(run: DrawnRun, stock = false) {
  const { start, end, tool } = run
  const length = Math.round(Math.hypot(end.x - start.x, end.y - start.y) * 1000) / 1000
  const heading = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI
  const state = useStore.getState()
  if (tool.kind === 'truss') {
    const truss = makeTruss(tool.typeId, start, stock ? stockRunLength(length) : length)
    truss.rot.z = snapTrussAngle(heading, state.ui.trussAngleStep)
    truss.customLength = !stock
    state.addObjects([truss])
    state.checkJoins(truss.id)
    if (!useStore.getState().joinPrompt) state.checkResize(truss.id)
  } else {
    const wall = tool.kind === 'wall'
    const object = makeBox(wall ? 'Wall' : 'Ceiling I-beam', {
      x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: wall ? tool.elevation / 2 : tool.elevation,
    }, { x: length, y: wall ? .15 : .22, z: wall ? tool.elevation : .36 }, 'set', wall ? '#888b92' : '#535d69', 'Set')
    object.rot.z = heading
    if (wall) object.material = 'paint'
    else object.shape = 'i-beam'
    state.addObjects([object])
  }
}

export function DrawRunPrompt() {
  const run = useStore((s) => s.drawnRun)
  if (!run) return null
  const length = Math.round(Math.hypot(run.end.x - run.start.x, run.end.y - run.start.y) * 1000) / 1000
  const nearest = stockRunLength(length)
  const close = () => useStore.getState().set({ drawnRun: undefined })
  return <Modal title="Choose truss makeup" onClose={close}>
    <p>Drawn length {Math.round(length * 1000)} mm. Standard stock changes the endpoint to {Math.round(nearest * 1000)} mm from the start.</p>
    <p>{breakdownText(nearest)}. Confirm available stock lengths for the selected truss.</p>
    <div className="btns">
      <button className="btn primary" onClick={() => { placeDrawnRun(run, true); close() }}>Use standard lengths</button>
      <button className="btn" onClick={() => { placeDrawnRun(run); close() }}>Keep custom length</button>
      <button className="btn" onClick={close}>Cancel</button>
    </div>
  </Modal>
}
