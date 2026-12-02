// Offline show rendering: the timeline is stepped one frame at a time, each frame is rendered off
// screen at full size, encoded with WebCodecs (H.264, or VP9 where H.264 is unavailable) and muxed
// to MP4 with the show audio (AAC, or Opus). High-resolution stills, with optional long exposure,
// use the same off-screen renderer.
import { create } from 'zustand'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import type { Project } from '../lib/types'
import { cameraPose, type ShowData } from '../engine/showTimeline'
import { useShowPlay, showTime } from '../lib/showPlayback'
import { renderPixels } from '../views/Viewport3D'
import { useStore } from '../lib/store'

export const useRenderJob = create<{ running: boolean; progress: number; message?: string; cancel: boolean }>(() => ({ running: false, progress: 0, cancel: false }))

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))

/** Hold the scene at a show time, let the scene update, then return. */
async function holdAt(t: number) {
  useShowPlay.setState({ rendering: true, renderTime: t })
  await nextFrame()
}

async function pickVideoCodec(width: number, height: number, fps: number) {
  const bitrate = Math.round(width * height * fps * 0.18)
  const options: [VideoEncoderConfig, 'avc' | 'vp9'][] = [
    [{ codec: width * height > 2_228_224 ? 'avc1.640033' : 'avc1.640028', width, height, bitrate, framerate: fps, avc: { format: 'avc' } }, 'avc'],
    [{ codec: 'avc1.4d0033', width, height, bitrate, framerate: fps, avc: { format: 'avc' } }, 'avc'],
    [{ codec: 'vp09.00.51.08', width, height, bitrate, framerate: fps }, 'vp9'],
    [{ codec: 'vp09.00.41.08', width, height, bitrate, framerate: fps }, 'vp9']
  ]
  for (const [config, kind] of options) {
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, kind } } catch { /* next */ }
  }
  throw new Error(`This computer cannot encode ${width}×${height} video. Try a smaller size.`)
}

async function pickAudioCodec(sampleRate: number, channels: number) {
  for (const [codec, kind] of [['mp4a.40.2', 'aac'], ['opus', 'opus']] as const) {
    const config: AudioEncoderConfig = { codec, sampleRate, numberOfChannels: channels, bitrate: 192_000 }
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) return { config, kind } } catch { /* next */ }
  }
  return undefined
}

/** The show audio between two show times, as planar float channels at 48 kHz. */
async function showAudioSlice(show: ShowData, from: number, to: number) {
  if (!show.audio) return undefined
  const rate = 48000
  const buf = await (await fetch(show.audio.data)).arrayBuffer()
  const decoded = await new OfflineAudioContext(2, rate, rate).decodeAudioData(buf)
  const frames = Math.ceil((to - from) * rate)
  const ctx = new OfflineAudioContext(2, frames, rate)
  const src = ctx.createBufferSource()
  src.buffer = decoded
  src.connect(ctx.destination)
  const at = show.audio.offset - from
  if (at >= 0) src.start(at); else src.start(0, -at)
  const out = await ctx.startRendering()
  return { rate, channels: [out.getChannelData(0), out.getChannelData(1)], frames }
}

export async function renderShowVideo(project: Project, opts: { width: number; height: number; fps: number; from: number; to: number; audio: boolean }) {
  const show = project.show
  if (!show) return
  const job = useRenderJob
  const setStatus = useStore.getState().setStatus
  if (typeof VideoEncoder === 'undefined') { job.setState({ message: 'Video encoding is not available in this build.' }); return }
  const { width, height, fps } = opts
  const w = width - (width % 2), h = height - (height % 2)
  const before = { ...useShowPlay.getState() }
  job.setState({ running: true, progress: 0, cancel: false, message: 'Preparing…' })
  let encoder: VideoEncoder | undefined, aEncoder: AudioEncoder | undefined
  try {
    const video = await pickVideoCodec(w, h, fps)
    const audio = opts.audio && show.audio ? await showAudioSlice(show, opts.from, opts.to) : undefined
    const aCodec = audio ? await pickAudioCodec(audio.rate, 2) : undefined
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: video.kind, width: w, height: h, frameRate: fps },
      audio: audio && aCodec ? { codec: aCodec.kind, sampleRate: audio.rate, numberOfChannels: 2 } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    })
    let failure: Error | undefined
    encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e } })
    encoder.configure(video.config)
    useShowPlay.setState({ playing: false, active: true })
    const frames = Math.ceil((opts.to - opts.from) * fps)
    const started = performance.now()
    for (let i = 0; i < frames; i++) {
      if (job.getState().cancel) throw new Error('cancelled')
      if (failure) throw failure
      const t = opts.from + i / fps
      await holdAt(t)
      const cam = show.camera.length ? cameraPose(show.camera, t) : undefined
      const pixels = renderPixels(w, h, cam)
      if (!pixels) throw new Error('Open the 3D view before rendering.')
      const frame = new VideoFrame(pixels, { format: 'RGBA', codedWidth: w, codedHeight: h, timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) })
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      frame.close()
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5))
      if (i % 5 === 0) {
        const done = (i + 1) / frames, left = ((performance.now() - started) / (i + 1)) * (frames - i - 1) / 1000
        job.setState({ progress: done * 0.95, message: `Frame ${i + 1} of ${frames} · about ${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s'} left` })
      }
    }
    await encoder.flush()
    if (audio && aCodec) {
      job.setState({ message: 'Encoding audio…' })
      aEncoder = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { failure = e } })
      aEncoder.configure(aCodec.config)
      const block = 1024
      for (let s = 0; s < audio.frames; s += block) {
        const n = Math.min(block, audio.frames - s), data = new Float32Array(n * 2)
        data.set(audio.channels[0].subarray(s, s + n), 0)
        data.set(audio.channels[1].subarray(s, s + n), n)
        const ad = new AudioData({ format: 'f32-planar', sampleRate: audio.rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((s * 1e6) / audio.rate), data })
        aEncoder.encode(ad)
        ad.close()
      }
      await aEncoder.flush()
    }
    if (failure) throw failure
    muxer.finalize()
    const bytes = new Uint8Array((muxer.target as ArrayBufferTarget).buffer)
    job.setState({ progress: 1, message: 'Saving…' })
    const name = (project.name || 'Show') + `-${h >= 2160 ? '4K' : h + 'p'}.mp4`
    const path = await window.api.saveFile(name, [{ name: 'MP4 video', extensions: ['mp4'] }], bytes)
    job.setState({ message: path ? `Saved ${frames} frames (${(bytes.length / 1048576).toFixed(1)} MB) to ${path}` : 'Render finished but was not saved.' })
    if (path) setStatus('Video saved to ' + path)
  } catch (e) {
    job.setState({ message: (e as Error).message === 'cancelled' ? 'Render cancelled.' : 'Render failed: ' + String((e as Error).message ?? e) })
  } finally {
    try { if (encoder && encoder.state !== 'closed') encoder.close() } catch { /* closed */ }
    try { if (aEncoder && aEncoder.state !== 'closed') aEncoder.close() } catch { /* closed */ }
    useShowPlay.setState({ rendering: false, active: before.active, time: before.time, startTime: before.time, startPerf: performance.now() })
    job.setState({ running: false })
  }
}

/** A still at up to 8K. With exposure > 0, frames across that many seconds of show time are
 *  averaged, so moving beams, fireworks and drones streak like a long camera exposure. */
export async function renderStill(project: Project, opts: { width: number; height: number; exposure: number; samples: number; format: 'png' | 'jpeg' }) {
  const { width: w, height: h } = opts
  const show = project.show
  const playing = useShowPlay.getState()
  const t0 = playing.active || playing.rendering ? showTime() : 0
  const long = opts.exposure > 0 && !!show
  const n = long ? Math.max(2, Math.min(240, opts.samples)) : 1
  const acc = long ? new Float32Array(w * h * 4) : undefined
  let last: Uint8Array | undefined
  const wasActive = playing.active
  try {
    for (let i = 0; i < n; i++) {
      if (long) await holdAt(t0 + (opts.exposure * i) / (n - 1))
      else if (playing.active) await holdAt(t0)
      const cam = show && (playing.active || long) && show.camera.length ? cameraPose(show.camera, t0) : undefined
      const px = renderPixels(w, h, cam)
      if (!px) throw new Error('Open the 3D view first.')
      if (acc) {
        // light adds up like film: average, then lift so short bright streaks still read
        for (let j = 0; j < px.length; j++) acc[j] += px[j]
      }
      last = px
    }
  } finally {
    if (long || wasActive) useShowPlay.setState({ rendering: false })
  }
  if (!last) return
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(w, h)
  if (acc) {
    for (let j = 0; j < acc.length; j += 4) {
      for (let c = 0; c < 3; c++) {
        const mean = acc[j + c] / n / 255
        // screen-like response: a streak at 1/n of the time still shows clearly
        image.data[j + c] = Math.round(255 * Math.min(1, 1 - Math.pow(1 - mean, Math.min(8, 1 + n / 12))))
      }
      image.data[j + 3] = 255
    }
  } else image.data.set(last)
  ctx.putImageData(image, 0, 0)
  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.94))
  if (!blob) throw new Error('Could not encode the image (it may be too large for this computer).')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const name = `${project.name || 'Render'}-${w}x${h}${long ? '-exposure' : ''}.${opts.format === 'png' ? 'png' : 'jpg'}`
  return window.api.saveFile(name, [{ name: opts.format.toUpperCase() + ' image', extensions: [opts.format === 'png' ? 'png' : 'jpg'] }], bytes)
}
