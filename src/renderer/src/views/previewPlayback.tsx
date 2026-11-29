import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { PerspectiveCamera, Vector3 } from 'three'
import { create } from 'zustand'
import { between, verticalFov, type Motion, type Shot } from '../engine/showPreview'
import type { Vec3 } from '../lib/types'
import { useStore } from '../lib/store'

type Playback = { shots: Shot[]; start: number; duration: number; recording?: boolean }
type PreviewState = {
  shot?: Shot
  path?: Playback
  motion?: Motion
  fraction: number
  moveFrom?: number
  readings: boolean
  recording: boolean
}
export const usePreview = create<PreviewState>(() => ({ fraction: 0, readings: true, recording: false }))
const world = (p: Vec3) => new Vector3(p.x, p.z, -p.y)
const stage = (p: Vector3) => ({ x: p.x, y: -p.z, z: p.y })
let view: { camera: PerspectiveCamera; target: Vector3; canvas: HTMLCanvasElement } | undefined

export function currentShot(): Pick<Shot, 'eye' | 'target' | 'focalMm' | 'sensorMm'> | undefined {
  if (!view) return
  return { eye: stage(view.camera.position), target: stage(view.target), sensorMm: 36,
    focalMm: 36 / (2 * view.camera.aspect * Math.tan(view.camera.fov * Math.PI / 360)) }
}

export function PreviewPlayback() {
  const { camera, controls, gl } = useThree()
  const orbit = controls as unknown as { target: Vector3; enabled: boolean; update(): void } | null
  const consumed = useRef<Shot | undefined>(undefined)
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || !orbit) return
    view = { camera, target: orbit.target, canvas: gl.domElement }
    return () => { if (view?.camera === camera) view = undefined }
  }, [camera, orbit, gl])
  useFrame(() => {
    const state = usePreview.getState()
    const now = performance.now()
    if (state.motion && state.moveFrom != null) {
      const fraction = Math.min(1, (now - state.moveFrom) / (Math.max(.2, state.motion.seconds) * 1000))
      usePreview.setState({ fraction, ...(fraction >= 1 ? { moveFrom: undefined } : {}) })
    }
    if (!(camera instanceof PerspectiveCamera) || !orbit) return
    let pose = state.shot
    if (state.path) {
      const { shots, start } = state.path
      let elapsed = (now - start) / 1000
      let index = 0
      while (index < shots.length - 1 && elapsed >= shots[index].seconds) { elapsed -= shots[index].seconds; index++ }
      const a = shots[index], b = shots[index + 1]
      if (b) {
        const t = Math.max(0, Math.min(1, elapsed / a.seconds))
        pose = { ...a, eye: between(a.eye, b.eye, t), target: between(a.target, b.target, t),
          focalMm: a.focalMm + (b.focalMm - a.focalMm) * t, sensorMm: a.sensorMm + (b.sensorMm - a.sensorMm) * t }
      } else {
        pose = a
        usePreview.setState({ path: undefined, shot: a })
        if (state.path.recording) setTimeout(stopWalkthrough, 150)
      }
    }
    if (!pose || (pose === consumed.current && !state.path)) return
    if (Math.hypot(pose.eye.x - pose.target.x, pose.eye.y - pose.target.y, pose.eye.z - pose.target.z) < .02) return
    consumed.current = pose
    camera.position.copy(world(pose.eye))
    orbit.target.copy(world(pose.target))
    camera.fov = verticalFov(pose, camera.aspect)
    camera.updateProjectionMatrix()
    orbit.update()
  })
  return null
}

let recorder: MediaRecorder | undefined
let recordingTimer: ReturnType<typeof setTimeout> | undefined

export function recordWalkthrough() {
  if (recorder || !view) throw new Error('Open the perspective viewport before recording.')
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((format) => MediaRecorder.isTypeSupported(format))
  if (!mime) throw new Error('This renderer does not support WebM recording.')
  const stream = view.canvas.captureStream(30)
  const chunks: Blob[] = []
  const projectName = useStore.getState().project.name || 'Show'
  let capture: MediaRecorder
  try {
    capture = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
    capture.start(1000)
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw error
  }
  recorder = capture
  usePreview.setState({ recording: true })
  capture.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  capture.onerror = () => {
    useStore.getState().setStatus('Walkthrough recording failed.')
    if (capture.state !== 'inactive') capture.stop()
  }
  capture.onstop = async () => {
    clearTimeout(recordingTimer)
    stream.getTracks().forEach((track) => track.stop())
    recorder = undefined
    usePreview.setState({ recording: false })
    try {
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())
      if (!bytes.length) throw new Error('No frames were captured.')
      const path = await window.api.saveFile(projectName + '-walkthrough.webm', [{ name: 'Walkthrough video', extensions: ['webm'] }], bytes)
      if (path) useStore.getState().setStatus('Walkthrough saved to ' + path)
    } catch (error) { useStore.getState().setStatus(String(error)) }
  }
  recordingTimer = setTimeout(stopWalkthrough, 180_000)
}

export function stopWalkthrough() {
  if (recorder?.state !== 'inactive') recorder?.stop()
}
