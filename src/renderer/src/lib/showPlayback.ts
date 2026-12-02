// Show playback: the transport (play, pause, seek, loop), the show clock (from the audio when a
// track is loaded, else the system clock, or MIDI timecode when chasing), and the per-frame show
// state the 3D view reads. During a video render the clock is stepped frame by frame instead.
import { create } from 'zustand'
import type { CueLook, ShowState } from '../engine/showTimeline'

interface PlayState {
  /** the timeline drives the scene (false: the scene shows the fixtures' own values for editing) */
  active: boolean
  playing: boolean
  time: number
  rate: number
  loop: boolean
  startPerf: number
  startTime: number
  rendering: boolean
  renderTime: number
  chase: 'off' | 'mtc'
  chaseStatus?: string
}
export const useShowPlay = create<PlayState>(() => ({ active: false, playing: false, time: 0, rate: 1, loop: false, startPerf: 0, startTime: 0, rendering: false, renderTime: 0, chase: 'off' }))

/** What the timeline shows this frame: fixture looks are read by each fixture. */
export const useShowFrame = create<{ looks: Map<string, CueLook> | null; state: ShowState | null }>(() => ({ looks: null, state: null }))

let audio: HTMLAudioElement | null = null
let audioKey = ''
let audioOffset = 0
let length = 120

export function setShowLength(seconds: number) { length = Math.max(1, seconds) }

export function loadShowAudio(data: string | undefined, offset = 0) {
  audioOffset = offset
  if (!data) { audio?.pause(); audio = null; audioKey = ''; return }
  const key = data.length + ':' + data.slice(-64)
  if (key === audioKey && audio) return
  audio?.pause()
  audio = new Audio(data)
  audio.preload = 'auto'
  audioKey = key
}
export const showAudioElement = () => audio

/** Show time now, seconds. */
export function showTime(): number {
  const s = useShowPlay.getState()
  if (s.rendering) return s.renderTime
  if (!s.playing) return s.time
  if (audio && !audio.paused && s.rate === 1) return audio.currentTime + audioOffset
  return s.startTime + ((performance.now() - s.startPerf) / 1000) * s.rate
}

function syncAudio(t: number, play: boolean) {
  if (!audio) return
  const at = t - audioOffset
  if (play && at >= 0 && (!audio.duration || at < audio.duration) && useShowPlay.getState().rate === 1) {
    audio.currentTime = at
    void audio.play().catch(() => {})
  } else audio.pause()
}

export function play() {
  const s = useShowPlay.getState()
  const t = s.time >= length - 0.01 ? 0 : s.time
  useShowPlay.setState({ playing: true, active: true, startPerf: performance.now(), startTime: t, time: t })
  syncAudio(t, true)
}
export function pause() {
  const t = showTime()
  useShowPlay.setState({ playing: false, time: t })
  audio?.pause()
}
export function seek(t: number) {
  t = Math.max(0, Math.min(length, t))
  const s = useShowPlay.getState()
  useShowPlay.setState({ time: t, startTime: t, startPerf: performance.now(), active: true })
  if (s.playing) syncAudio(t, true)
}
export function stop() {
  useShowPlay.setState({ playing: false, time: 0, active: false })
  audio?.pause()
  useShowFrame.setState({ looks: null, state: null })
}
/** Called each frame by the scene: handles the end of the show and looping. */
export function tickShow(): number {
  const s = useShowPlay.getState()
  let t = showTime()
  if (s.playing && t >= length) {
    if (s.loop) { seek(0); t = 0; syncAudio(0, true) } else { useShowPlay.setState({ playing: false, time: length }); audio?.pause(); t = length }
  }
  // audio starting part-way (offset): start it when the playhead reaches it
  if (s.playing && audio && audio.paused && s.rate === 1 && t >= audioOffset && t - audioOffset < (audio.duration || Infinity)) syncAudio(t, true)
  return t
}

/** Clock for animated effects: show time while the timeline drives the scene, else free-running. */
export function fxClock(elapsed: number) {
  const s = useShowPlay.getState()
  return s.active || s.rendering ? showTime() : elapsed
}

// ---------- MIDI timecode chase ----------
let midiAccess: MIDIAccess | null = null
let quarter = new Array(8).fill(0)
let lastQf = 0
const MTC_FPS = [24, 25, 29.97, 30]

function mtcSeconds(h: number, m: number, s: number, f: number, rateCode: number) { return h * 3600 + m * 60 + s + f / MTC_FPS[rateCode] }

export async function startMtcChase(tcStart: number): Promise<string> {
  if (!navigator.requestMIDIAccess) throw new Error('MIDI is not available on this computer.')
  midiAccess = await navigator.requestMIDIAccess({ sysex: true })
  const inputs = [...midiAccess.inputs.values()]
  if (!inputs.length) throw new Error('No MIDI inputs found. Connect the timecode source and try again.')
  const handle = (e: MIDIMessageEvent) => {
    const d = e.data
    if (!d) return
    if (d[0] === 0xf1) {
      // quarter frame: 8 messages make one full timecode
      const piece = d[1] >> 4, value = d[1] & 0x0f
      quarter[piece] = value
      lastQf = performance.now()
      if (piece === 7) {
        const f = quarter[0] | (quarter[1] << 4), s = quarter[2] | (quarter[3] << 4), m = quarter[4] | (quarter[5] << 4)
        const h = quarter[6] | ((quarter[7] & 1) << 4), rate = (quarter[7] >> 1) & 3
        // the time was valid two frames ago when the sequence began
        const t = mtcSeconds(h, m, s, f + 2, rate) - tcStart
        const st = useShowPlay.getState()
        if (!st.playing || Math.abs(showTime() - t) > 0.12) useShowPlay.setState({ playing: true, active: true, startTime: t, startPerf: performance.now(), time: t })
        useShowPlay.setState({ chaseStatus: `Receiving ${MTC_FPS[rate]} fps from ${(e.target as MIDIInput).name ?? 'MIDI'}` })
      }
    } else if (d[0] === 0xf0 && d[1] === 0x7f && d[3] === 0x01 && d[4] === 0x01) {
      // full frame (locate)
      const rate = (d[5] >> 5) & 3, t = mtcSeconds(d[5] & 0x1f, d[6], d[7], d[8], rate) - tcStart
      useShowPlay.setState({ time: t, startTime: t, startPerf: performance.now(), active: true })
    }
  }
  inputs.forEach((i) => { i.onmidimessage = handle })
  useShowPlay.setState({ chase: 'mtc', chaseStatus: 'Waiting for timecode on ' + inputs.map((i) => i.name).join(', ') })
  return inputs.map((i) => i.name ?? 'MIDI').join(', ')
}

export function stopMtcChase() {
  midiAccess?.inputs.forEach((i) => { i.onmidimessage = null })
  midiAccess = null
  quarter = new Array(8).fill(0)
  useShowPlay.setState({ chase: 'off', chaseStatus: undefined })
}
/** Timecode stopped arriving: pause after half a second of silence. */
export function checkMtcDropout() {
  const s = useShowPlay.getState()
  if (s.chase === 'mtc' && s.playing && performance.now() - lastQf > 500) pause()
}
