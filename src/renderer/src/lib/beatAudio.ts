import { create } from 'zustand'
import { beatLock, type BeatLock } from '../engine/beatTempo'

type AudioSource = 'system' | 'input'
export const useBeatAudio = create<{
  source: AudioSource
  status: 'off' | 'starting' | 'listening' | 'error'
  lock?: BeatLock
  message?: string
}>(() => ({ source: 'system', status: 'off' }))

export function beatVisualPulse(): number {
  const lock = useBeatAudio.getState().lock
  if (!lock) return 0
  const elapsed = performance.now() / 1000 - lock.at
  if (elapsed < 0 || elapsed > 2) return 0
  return (1 + Math.cos(2 * Math.PI * elapsed * lock.bpm / 60)) / 2
}

let generation = 0
let dispose: (() => void) | undefined

export function stopBeatAudio() {
  generation++
  dispose?.()
  dispose = undefined
  useBeatAudio.setState({ status: 'off', lock: undefined, message: undefined })
}

export async function startBeatAudio(source: AudioSource, deviceId?: string) {
  stopBeatAudio()
  const request = generation
  useBeatAudio.setState({ source, status: 'starting' })
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const cleanup = () => {
    clearInterval(timer)
    stream?.getTracks().forEach((track) => track.stop())
    if (context && context.state !== 'closed') void context.close().catch(() => {})
  }
  try {
    stream = source === 'system'
      ? await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { frameRate: 1 } })
      : await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined,
        autoGainControl: false, echoCancellation: false, noiseSuppression: false }, video: false })
    if (request !== generation) { cleanup(); return }
    stream.getVideoTracks().forEach((track) => track.stop())
    const audio = stream.getAudioTracks()
    if (!audio.length) throw new Error('The selected source did not provide an audio track.')
    dispose = cleanup
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = .15
    context.createMediaStreamSource(new MediaStream(audio)).connect(analyser)
    await context.resume()
    if (request !== generation) return
    const bins = new Float32Array(analyser.frequencyBinCount)
    const bass = Math.max(3, Math.floor(200 * analyser.fftSize / context.sampleRate))
    const onsets: number[] = []
    let average = 0, lastEnergy = 0, novelty = 0, lastOnset = -Infinity, lastReport = 0
    useBeatAudio.setState({ status: 'listening' })
    audio[0].addEventListener('ended', () => {
      if (request !== generation) return
      stopBeatAudio()
      useBeatAudio.setState({ status: 'error', message: 'Audio capture ended. Reconnect the source to resume.' })
    }, { once: true })
    timer = setInterval(() => {
      analyser.getFloatFrequencyData(bins)
      const now = performance.now() / 1000
      let energy = 0
      for (let i = 1; i <= bass; i++) energy += 10 ** (bins[i] / 20)
      energy /= bass
      const rise = Math.max(0, energy - lastEnergy)
      if (energy > Math.max(.0005, average * 1.05) && rise > Math.max(.00015, novelty * 2.1) && now - lastOnset > .24) {
        lastOnset = now
        onsets.push(now)
        while (onsets[0] < now - 10) onsets.shift()
      }
      lastEnergy = energy
      average += (energy - average) * .04
      novelty += (rise - novelty) * .08
      if (now - lastReport >= .25) {
        useBeatAudio.setState({ lock: beatLock(onsets, now) })
        lastReport = now
      }
    }, 20)
  } catch (error) {
    cleanup()
    if (request === generation) {
      dispose = undefined
      useBeatAudio.setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }
}
