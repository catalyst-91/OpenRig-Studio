// The show timeline dock under the 3D view: transport and timecode, an audio track with its waveform,
// lighting cues, effects, camera moves, moving scenery, effect triggers, fireworks, drone
// formations and markers. Items drag to retime, bars resize, and the selected item is edited on the right.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { create } from 'zustand'
import { Pause, Play, Repeat, Square, Film, Plus, Trash2, X, Radio } from 'lucide-react'
import { useStore, uid } from '../lib/store'
import type { BoxObj, FixtureObj, FocusObj, Project, Vec3 } from '../lib/types'
import {
  emptyShow, envelope, parseTime, sortShow, timecode, wave, sampleTimes, sceneryPose, projectAtPose,
  type ShowData, type ShowEffect, type EffectParam, type EffectShape, type EffectOrder, type FireworkKind, type DroneShape, type Ease, type MotionIssue
} from '../engine/showTimeline'
import { loadShowAudio, pause, play, seek, showTime, startMtcChase, stop, stopMtcChase, useShowPlay } from '../lib/showPlayback'
import { aimFromFocus } from '../views/meshes'
import { currentShot } from '../views/previewPlayback'
import { analyse } from '../engine/analysis'
import { syncChordMounts } from '../engine/trussChords'
import { previewBounds } from '../engine/showPreview'
import { renderShowVideo, useRenderJob } from '../export/showRender'
import { Field, MM, Num } from './ui'

type Track = 'marker' | 'audio' | 'cue' | 'effect' | 'camera' | 'scenery' | 'sfx' | 'firework' | 'drone'
interface Sel { track: Track; id: string; sub?: string }
export const useTimelineUi = create<{ open: boolean; zoom: number; scroll: number; sel?: Sel; snap: boolean }>(() => ({ open: false, zoom: 30, scroll: 0, snap: true }))

const LABEL_W = 132
const ROW_H = 26
const COLOURS: Record<Track, string> = { marker: '#e8a33c', audio: '#3aa2c9', cue: '#447eea', effect: '#a05ad6', camera: '#2e8e55', scenery: '#c97a2a', sfx: '#d64848', firework: '#e2c13c', drone: '#4bc0c8' }

export function useShowEdit() {
  const commit = useStore((s) => s.commit)
  return (fn: (s: ShowData, p: Project) => void, label?: string) => commit((p) => { const s = (p.show ??= emptyShow()); fn(s, p); sortShow(s) }, label)
}

/** Waveform peaks from the audio data (cached per track). */
const peakCache = new Map<string, Float32Array>()
async function audioPeaks(data: string, buckets = 4000): Promise<{ peaks: Float32Array; duration: number }> {
  const key = data.length + ':' + data.slice(-48)
  const buf = await (await fetch(data)).arrayBuffer()
  const ctx = new OfflineAudioContext(1, 1, 44100)
  const audio = await ctx.decodeAudioData(buf)
  if (peakCache.has(key)) return { peaks: peakCache.get(key)!, duration: audio.duration }
  const ch = audio.getChannelData(0), step = Math.max(1, Math.floor(ch.length / buckets)), peaks = new Float32Array(Math.ceil(ch.length / step))
  for (let i = 0; i < peaks.length; i++) { let m = 0; for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j++) m = Math.max(m, Math.abs(ch[j])); peaks[i] = m }
  peakCache.set(key, peaks)
  return { peaks, duration: audio.duration }
}

function aimOf(p: Project) {
  const focus = Object.fromEntries(p.objects.filter((o): o is FocusObj => o.kind === 'focus').map((f) => [f.id, f]))
  return (f: FixtureObj) => f.focusId && focus[f.focusId] ? aimFromFocus(f, focus[f.focusId].pos) : undefined
}

export function ShowTimelineDock() {
  const ui = useTimelineUi()
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const setStatus = useStore((s) => s.setStatus)
  const edit = useShowEdit()
  const play$ = useShowPlay()
  const show = project.show ?? emptyShow()
  const lane = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const tc = useRef<HTMLSpanElement>(null)
  const [peaks, setPeaks] = useState<Float32Array>()
  const job = useRenderJob()
  const px = ui.zoom
  const width = Math.max(600, show.length * px + 40)

  useEffect(() => { loadShowAudio(show.audio?.data, show.audio?.offset ?? 0) }, [show.audio?.data, show.audio?.offset])
  useEffect(() => {
    if (!show.audio?.data) { setPeaks(undefined); return }
    let live = true
    void audioPeaks(show.audio.data).then((r) => {
      if (!live) return
      setPeaks(r.peaks)
      if (!show.audio?.duration) edit((s) => { if (s.audio) { s.audio.duration = r.duration; if (s.length < r.duration + (s.audio.offset ?? 0)) s.length = Math.ceil(r.duration + (s.audio.offset ?? 0)) } })
    }).catch(() => setStatus('Could not read that audio file.'))
    return () => { live = false }
  }, [show.audio?.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // playhead and timecode follow the clock without re-rendering the dock
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const t = showTime()
      if (head.current) head.current.style.transform = `translateX(${t * px}px)`
      if (tc.current) tc.current.textContent = timecode(t, show.fps, show.tcStart)
      const el = lane.current
      if (el && useShowPlay.getState().playing) {
        const x = t * px - el.scrollLeft
        if (x > el.clientWidth - 60 || x < 0) el.scrollLeft = Math.max(0, t * px - 80)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [px, show.fps, show.tcStart])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.code === 'Space' && useTimelineUi.getState().open) { e.preventDefault(); useShowPlay.getState().playing ? pause() : play() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const at = () => Math.round(showTime() * show.fps) / show.fps
  const snapT = (t: number) => {
    if (!ui.snap) return Math.max(0, t)
    const marks = show.markers.map((m) => m.t)
    const near = marks.find((m) => Math.abs(m - t) * px < 6)
    if (near != null) return near
    if (show.bpm) { const beat = 60 / show.bpm, b = Math.round(t / beat) * beat; if (Math.abs(b - t) * px < 6) return b }
    return Math.max(0, Math.round(t * show.fps) / show.fps)
  }
  const fixtures = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const selFixtures = fixtures.filter((f) => selection.includes(f.id))

  // ---------- add actions ----------
  const live = () => { const st = useStore.getState(), all = st.project.objects.filter((o): o is FixtureObj => o.kind === 'fixture'), sel = all.filter((f) => st.selection.includes(f.id)); return sel.length ? sel : all }
  const addCue = () => {
    const list = live()
    if (!list.length) { setStatus('Add fixtures first, then set their looks and record a cue.'); return }
    const id = uid(), t = at()
    edit((s, p) => {
      const looks: ShowData['cues'][number]['looks'] = {}
      const aim = aimOf(p)
      for (const f of list) { const a = aim(f); looks[f.id] = { intensity: f.intensity, color: f.beamColor, pan: a?.pan ?? f.pan, tilt: a?.tilt ?? f.tilt, zoom: f.zoom, gobo: f.gobo } }
      s.cues.push({ id, name: 'Cue ' + (s.cues.length + 1), t, fade: 2, looks })
    }, 'Record cue')
    useTimelineUi.setState({ sel: { track: 'cue', id } })
    setStatus(`Cue recorded at ${timecode(t, show.fps, show.tcStart)} with ${list.length} fixtures.`)
  }
  const addEffect = () => {
    const list = live()
    if (!list.length) { setStatus('Select fixtures for the effect.'); return }
    const id = uid()
    edit((s) => { s.effects.push({ id, name: 'Effect ' + (s.effects.length + 1), t: at(), duration: 8, fixtureIds: list.map((f) => f.id), param: 'intensity', shape: 'sine', rate: 1, size: 1, spread: 360, order: 'left-right', fade: 1, colourB: '#ff2a6d' }) }, 'Add effect')
    useTimelineUi.setState({ sel: { track: 'effect', id } })
  }
  const addCamera = () => {
    const shot = currentShot()
    if (!shot) { setStatus('Switch to the perspective view and frame the shot first.'); return }
    const id = uid()
    edit((s) => { s.camera.push({ id, t: at(), eye: shot.eye, target: shot.target, focalMm: Math.round(shot.focalMm) }) }, 'Camera key')
    useTimelineUi.setState({ sel: { track: 'camera', id } })
  }
  const addScenery = () => {
    const { project, selection } = useStore.getState()
    const objs = project.objects.filter((o) => selection.includes(o.id) && o.kind !== 'fixture' && o.kind !== 'focus')
    if (!objs.length) { setStatus('Select a truss, set piece or other object, move it where it should be, then add a key.'); return }
    edit((s) => {
      for (const o of objs) {
        let tr = s.scenery.find((x) => x.objectId === o.id)
        if (!tr) { tr = { id: uid(), objectId: o.id, keys: [] }; s.scenery.push(tr) }
        const t = at(), k = tr.keys.find((x) => Math.abs(x.t - t) < 1e-3)
        if (k) { k.pos = { ...o.pos }; k.rot = { ...o.rot } } else tr.keys.push({ id: uid(), t, pos: { ...o.pos }, rot: { ...o.rot }, ease: 'smooth' })
      }
    }, 'Scenery key')
    setStatus(`Position keyed for ${objs.length === 1 ? objs[0].name : objs.length + ' objects'}. Move ${objs.length === 1 ? 'it' : 'them'} and key again later in the show to animate.`)
  }
  const addSfx = () => {
    const { project, selection } = useStore.getState()
    const objs = project.objects.filter((o): o is BoxObj => selection.includes(o.id) && o.kind === 'box' && !!o.sfx)
    if (!objs.length) { setStatus('Select a laser, spark, CO2, flame, fog or confetti unit first.'); return }
    edit((s) => { for (const o of objs) s.sfx.push({ id: uid(), objectId: o.id, t: at(), duration: o.sfx?.kind === 'co2' ? o.sfx.burst ?? 2 : ['fog', 'haze', 'low-fog'].includes(o.sfx!.kind) ? 20 : 3 }) }, 'Effect trigger')
  }
  const addFirework = () => {
    const o = project.objects.find((x) => selection.includes(x.id))
    const stage = project.objects.find((x) => x.kind === 'box' && x.layer === 'Stage') as BoxObj | undefined
    const pos: Vec3 = o ? { ...o.pos, z: 0 } : stage ? { x: stage.pos.x, y: stage.pos.y + stage.size.y / 2 + 30, z: 0 } : { x: 0, y: 40, z: 0 }
    const id = uid()
    edit((s) => { s.fireworks.push({ id, t: at(), pos, kind: 'peony', colour: '#ff3b3b', colour2: '#ffd34d', caliberMm: 100, height: 90, count: 1, spread: 0 }) }, 'Firework')
    useTimelineUi.setState({ sel: { track: 'firework', id } })
  }
  const addDrones = () => {
    const stage = project.objects.find((x) => x.kind === 'box' && x.layer === 'Stage') as BoxObj | undefined
    const id = uid()
    edit((s) => {
      s.drones ??= { count: 300, origin: stage ? { x: stage.pos.x, y: stage.pos.y + 40, z: 0 } : { x: 0, y: 60, z: 0 }, transit: 6, formations: [] }
      const shapes: DroneShape[] = ['grid', 'circle', 'heart', 'sphere', 'star', 'text']
      s.drones.formations.push({ id, t: Math.max(at(), s.drones.transit), shape: shapes[s.drones.formations.length % shapes.length], text: 'HELLO', colour: ['#ffffff', '#3ad1ff', '#ff3b6b', '#ffd34d'][s.drones.formations.length % 4], size: 60, height: 70 })
    }, 'Drone formation')
    useTimelineUi.setState({ sel: { track: 'drone', id } })
  }
  const addMarker = () => { const id = uid(); edit((s) => { s.markers.push({ id, t: at(), name: 'Marker ' + (s.markers.length + 1) }) }); useTimelineUi.setState({ sel: { track: 'marker', id } }) }
  const loadAudio = async () => {
    const [f] = await window.api.openFiles([{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }])
    if (!f) return
    if (f.data.length > 120 * 1024 * 1024) { setStatus('That audio file is over 120 MB. Use a compressed copy (MP3 or AAC).'); return }
    const ext = f.name.split('.').pop()?.toLowerCase() ?? 'mp3'
    const mime = ext === 'wav' ? 'audio/wav' : ext === 'ogg' ? 'audio/ogg' : ext === 'flac' ? 'audio/flac' : ext === 'm4a' || ext === 'aac' ? 'audio/mp4' : 'audio/mpeg'
    const data = `data:${mime};base64,` + await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(new Blob([f.data as BlobPart])) })
    edit((s) => { s.audio = { name: f.name, data, offset: 0 } }, 'Load show audio')
    setStatus('Loaded ' + f.name + '. It is saved inside the project file.')
  }

  // ---------- items ----------
  type Item = { track: Track; id: string; sub?: string; t: number; dur?: number; label: string; row: string }
  const items = useMemo(() => {
    const out: Item[] = []
    show.markers.forEach((m) => out.push({ track: 'marker', id: m.id, t: m.t, label: m.name, row: 'marker' }))
    show.cues.forEach((c) => out.push({ track: 'cue', id: c.id, t: c.t, dur: c.fade, label: c.name, row: 'cue' }))
    show.effects.forEach((e) => out.push({ track: 'effect', id: e.id, t: e.t, dur: e.duration, label: e.name, row: 'effect' }))
    show.camera.forEach((c, i) => out.push({ track: 'camera', id: c.id, t: c.t, label: 'Cam ' + (i + 1), row: 'camera' }))
    show.scenery.forEach((tr) => tr.keys.forEach((k, i) => out.push({ track: 'scenery', id: tr.id, sub: k.id, t: k.t, label: String(i + 1), row: 'scenery:' + tr.id })))
    show.sfx.forEach((e) => out.push({ track: 'sfx', id: e.id, t: e.t, dur: e.duration, label: project.objects.find((o) => o.id === e.objectId)?.name ?? 'Effect', row: 'sfx:' + e.objectId }))
    show.fireworks.forEach((f) => out.push({ track: 'firework', id: f.id, t: f.t, label: f.kind, row: 'firework' }))
    show.drones?.formations.forEach((f) => out.push({ track: 'drone', id: f.id, t: f.t, label: f.shape === 'text' ? '“' + (f.text ?? '') + '”' : f.shape, row: 'drone' }))
    return out
  }, [show, project.objects])
  const rows = useMemo(() => {
    const r: { key: string; label: string; track: Track }[] = [{ key: 'audio', label: show.audio ? '♪ ' + show.audio.name : 'Audio', track: 'audio' }, { key: 'cue', label: 'Cues', track: 'cue' }]
    // effects stack into lanes where they overlap
    const lanes: number[] = []
    for (const e of show.effects) { let l = lanes.findIndex((end) => end <= e.t); if (l < 0) { l = lanes.length; lanes.push(0) } lanes[l] = e.t + e.duration }
    r.push({ key: 'effect', label: 'Effects', track: 'effect' })
    r.push({ key: 'camera', label: 'Camera', track: 'camera' })
    show.scenery.forEach((tr) => r.push({ key: 'scenery:' + tr.id, label: '↔ ' + (project.objects.find((o) => o.id === tr.objectId)?.name ?? 'Scenery'), track: 'scenery' }))
    ;[...new Set(show.sfx.map((e) => e.objectId))].forEach((id) => r.push({ key: 'sfx:' + id, label: '✦ ' + (project.objects.find((o) => o.id === id)?.name ?? 'Effect'), track: 'sfx' }))
    if (show.fireworks.length) r.push({ key: 'firework', label: 'Fireworks', track: 'firework' })
    if (show.drones?.formations.length) r.push({ key: 'drone', label: `Drones (${show.drones.count})`, track: 'drone' })
    return r
  }, [show, project.objects])
  const effectLane = useMemo(() => {
    const m = new Map<string, number>(), ends: number[] = []
    for (const e of show.effects) { let l = ends.findIndex((end) => end <= e.t); if (l < 0) { l = ends.length; ends.push(0) } ends[l] = e.t + e.duration; m.set(e.id, l) }
    return { m, n: Math.max(1, ends.length) }
  }, [show.effects])

  // ---------- dragging ----------
  const drag = useRef<{ item: Item; mode: 'move' | 'size'; x0: number; t0: number; d0: number; el: HTMLElement } | null>(null)
  const startDrag = (e: RPointerEvent<HTMLElement>, item: Item, mode: 'move' | 'size') => {
    e.stopPropagation()
    useTimelineUi.setState({ sel: { track: item.track, id: item.id, sub: item.sub } })
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { item, mode, x0: e.clientX, t0: item.t, d0: item.dur ?? 0, el: (mode === 'size' ? e.currentTarget.parentElement : e.currentTarget) as HTMLElement }
  }
  const moveDrag = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d) return
    const dt = (e.clientX - d.x0) / px
    if (d.mode === 'move') d.el.style.left = snapT(d.t0 + dt) * px + 'px'
    else d.el.style.width = Math.max(4, Math.max(0.1, d.d0 + dt) * px) + 'px'
  }
  const endDrag = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const dt = (e.clientX - d.x0) / px
    if (Math.abs(e.clientX - d.x0) < 2) return
    const t = snapT(d.t0 + dt), dur = Math.max(0.1, Math.round((d.d0 + dt) * show.fps) / show.fps)
    const { item } = d
    edit((s) => {
      const find = <T extends { id: string }>(list: T[]) => list.find((x) => x.id === item.id)
      if (d.mode === 'size') {
        if (item.track === 'cue') { const c = find(s.cues); if (c) c.fade = dur }
        if (item.track === 'effect') { const c = find(s.effects); if (c) c.duration = dur }
        if (item.track === 'sfx') { const c = find(s.sfx); if (c) c.duration = dur }
        return
      }
      if (item.track === 'scenery') { const k = s.scenery.find((x) => x.id === item.id)?.keys.find((x) => x.id === item.sub); if (k) k.t = t; return }
      const list = item.track === 'marker' ? s.markers : item.track === 'cue' ? s.cues : item.track === 'effect' ? s.effects : item.track === 'camera' ? s.camera
        : item.track === 'sfx' ? s.sfx : item.track === 'firework' ? s.fireworks : item.track === 'drone' ? s.drones?.formations ?? [] : []
      const x = (list as { id: string; t: number }[]).find((y) => y.id === item.id)
      if (x) x.t = t
    }, 'Retime')
  }
  const seekAt = (e: RPointerEvent<HTMLElement>) => {
    const el = lane.current
    if (!el) return
    const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft
    seek(snapT(x / px))
    const move = (ev: PointerEvent) => seek(Math.max(0, (ev.clientX - el.getBoundingClientRect().left + el.scrollLeft) / px))
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const removeSel = () => {
    const sel = ui.sel
    if (!sel) return
    edit((s) => {
      const drop = <T extends { id: string }>(list: T[]) => list.filter((x) => x.id !== sel.id)
      if (sel.track === 'marker') s.markers = drop(s.markers)
      if (sel.track === 'cue') s.cues = drop(s.cues)
      if (sel.track === 'effect') s.effects = drop(s.effects)
      if (sel.track === 'camera') s.camera = drop(s.camera)
      if (sel.track === 'sfx') s.sfx = drop(s.sfx)
      if (sel.track === 'firework') s.fireworks = drop(s.fireworks)
      if (sel.track === 'drone' && s.drones) s.drones.formations = drop(s.drones.formations)
      if (sel.track === 'scenery') { const tr = s.scenery.find((x) => x.id === sel.id); if (tr) { tr.keys = tr.keys.filter((k) => k.id !== sel.sub); if (!tr.keys.length) s.scenery = s.scenery.filter((x) => x.id !== tr.id) } }
      if (sel.track === 'audio') delete s.audio
    }, 'Delete from timeline')
    useTimelineUi.setState({ sel: undefined })
  }

  const ticks = useMemo(() => {
    const step = px >= 60 ? 1 : px >= 25 ? 2 : px >= 10 ? 5 : px >= 4 ? 15 : 30
    return Array.from({ length: Math.floor(show.length / step) + 1 }, (_, i) => i * step)
  }, [px, show.length])
  const rowTop = (key: string) => {
    let y = 0
    for (const r of rows) { if (r.key === key) return y; y += r.key === 'effect' ? ROW_H * effectLane.n : r.key === 'audio' ? ROW_H * 1.6 : ROW_H }
    return y
  }
  const totalH = rows.reduce((h, r) => h + (r.key === 'effect' ? ROW_H * effectLane.n : r.key === 'audio' ? ROW_H * 1.6 : ROW_H), 0)

  return (
    <div className="timeline" onKeyDown={(e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && (e.target as HTMLElement).tagName !== 'INPUT') removeSel() }} tabIndex={-1}>
      <div className="tl-bar">
        <button className="tbtn" title="Play / pause (Space)" onClick={() => (play$.playing ? pause() : play())}>{play$.playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <button className="tbtn" title="Stop and return to editing" onClick={stop}><Square size={13} /></button>
        <button className={'tbtn' + (play$.loop ? ' on' : '')} title="Loop" onClick={() => useShowPlay.setState({ loop: !play$.loop })}><Repeat size={14} /></button>
        <span className="tl-tc" ref={tc}>{timecode(0, show.fps, show.tcStart)}</span>
        <select aria-label="Playback speed" value={play$.rate} onChange={(e) => { const r = Number(e.target.value); const t = showTime(); useShowPlay.setState({ rate: r, startTime: t, startPerf: performance.now() }) }}>
          {[0.25, 0.5, 1, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
        </select>
        <label className={'tl-mode' + (play$.active ? ' on' : '')} title="Preview shows the timeline in the scene; Edit shows the fixtures' own settings"><input type="checkbox" checked={play$.active} onChange={(e) => e.target.checked ? useShowPlay.setState({ active: true }) : stop()} />{play$.active ? 'Preview' : 'Edit'}</label>
        <span className="tl-sep" />
        <button className="btn small" onClick={addCue} title="Record the selected fixtures (or all) as a cue at the playhead">+ Cue</button>
        <button className="btn small" onClick={addEffect} title="Add a waveform effect on the selected fixtures">+ Effect</button>
        <button className="btn small" onClick={addCamera} title="Key the current camera view">+ Camera</button>
        <button className="btn small" onClick={addScenery} title="Key the selected objects' positions (moving truss, set wagons…)">+ Move</button>
        <button className="btn small" onClick={addSfx} title="Fire the selected effect units at the playhead">+ Trigger</button>
        <button className="btn small" onClick={addFirework}>+ Firework</button>
        <button className="btn small" onClick={addDrones}>+ Drones</button>
        <button className="btn small" onClick={addMarker}>+ Marker</button>
        <button className="btn small" onClick={() => void loadAudio()}>{show.audio ? 'Replace audio' : 'Load audio…'}</button>
        <span className="spacer" />
        <button className={'tbtn' + (play$.chase === 'mtc' ? ' on' : '')} title={play$.chaseStatus ?? 'Chase MIDI timecode (MTC) from a console or playback system'} onClick={async () => {
          if (play$.chase === 'mtc') { stopMtcChase(); return }
          try { setStatus('Chasing MIDI timecode from ' + await startMtcChase(show.tcStart)) } catch (e) { setStatus(String((e as Error).message ?? e)) }
        }}><Radio size={14} />{play$.chase === 'mtc' ? ' MTC' : ''}</button>
        <input type="range" min={3} max={200} value={px} aria-label="Zoom" onChange={(e) => useTimelineUi.setState({ zoom: Number(e.target.value) })} style={{ width: 90 }} />
        <button className="btn small primary" disabled={!!job.running} onClick={() => useTimelineUi.setState({ sel: { track: 'audio', id: '__render' } })}><Film size={13} /> Render video</button>
        <button className="tbtn" title="Close the timeline" onClick={() => useTimelineUi.setState({ open: false })}><X size={14} /></button>
      </div>
      <div className="tl-body">
        <div className="tl-labels" ref={labels}>
          <div className="tl-ruler-label">{show.fps} fps</div>
          {rows.map((r) => <div key={r.key} className="tl-label" style={{ height: r.key === 'effect' ? ROW_H * effectLane.n : r.key === 'audio' ? ROW_H * 1.6 : ROW_H, borderLeftColor: COLOURS[r.track] }} title={r.label}>{r.label}</div>)}
        </div>
        <div className="tl-lane" ref={lane} onScroll={(e) => { const el = e.target as HTMLElement; if (labels.current) labels.current.scrollTop = el.scrollTop }}>
          <div style={{ width, position: 'relative', height: totalH + 22 }}>
            <div className="tl-ruler" onPointerDown={seekAt}>
              {ticks.map((t) => <span key={t} style={{ left: t * px }}>{t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : t + 's'}</span>)}
              {items.filter((i) => i.track === 'marker').map((m) => <div key={m.id} className={'tl-marker' + (ui.sel?.id === m.id ? ' sel' : '')} style={{ left: m.t * px }}
                onPointerDown={(e) => startDrag(e, m, 'move')} onPointerMove={moveDrag} onPointerUp={endDrag}>{m.label}</div>)}
            </div>
            <div className="tl-rows" style={{ top: 22 }} onPointerDown={seekAt}>
              {rows.map((r) => <div key={r.key} className="tl-row" style={{ top: rowTop(r.key), height: r.key === 'effect' ? ROW_H * effectLane.n : r.key === 'audio' ? ROW_H * 1.6 : ROW_H }} />)}
              {show.audio && <Waveform peaks={peaks} px={px} offset={show.audio.offset} duration={show.audio.duration} top={rowTop('audio')} selected={ui.sel?.track === 'audio' && ui.sel.id === 'audio'}
                onSelect={() => useTimelineUi.setState({ sel: { track: 'audio', id: 'audio' } })} />}
              {items.filter((i) => i.track !== 'marker').map((i) => {
                const top = rowTop(i.row) + (i.track === 'effect' ? (effectLane.m.get(i.id) ?? 0) * ROW_H : 0)
                const sel = ui.sel?.id === i.id && (i.track !== 'scenery' || ui.sel.sub === i.sub)
                const bar = i.dur != null && i.track !== 'cue'
                return <div key={i.id + (i.sub ?? '')} className={'tl-item ' + (bar ? 'bar' : i.track === 'cue' ? 'cue' : 'key') + (sel ? ' sel' : '')}
                  style={{ left: i.t * px, top: top + 3, width: bar ? Math.max(4, (i.dur ?? 0) * px) : undefined, ['--c' as string]: COLOURS[i.track] }}
                  onPointerDown={(e) => startDrag(e, i, 'move')} onPointerMove={moveDrag} onPointerUp={endDrag} title={i.label}>
                  {i.track === 'cue' && <span className="tl-fade" style={{ width: Math.max(2, (i.dur ?? 0) * px) }} />}
                  <span className="tl-text">{i.label}</span>
                  {(bar || i.track === 'cue') && <span className="tl-grip" onPointerDown={(e) => startDrag(e, i, 'size')} onPointerMove={moveDrag} onPointerUp={endDrag} style={i.track === 'cue' ? { left: Math.max(2, (i.dur ?? 0) * px) - 4 } : undefined} />}
                </div>
              })}
            </div>
            <div className="tl-head" ref={head} />
          </div>
        </div>
        <div className="tl-edit">
          {ui.sel?.id === '__render' ? <RenderPanel show={show} /> : <ItemEditor show={show} />}
        </div>
      </div>
    </div>
  )
}

function Waveform({ peaks, px, offset, duration, top, selected, onSelect }: { peaks?: Float32Array; px: number; offset: number; duration?: number; top: number; selected: boolean; onSelect: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const w = Math.max(10, (duration ?? 10) * px), h = ROW_H * 1.6 - 4
  useEffect(() => {
    const c = ref.current
    if (!c || !peaks) return
    const W = Math.min(16000, Math.round(w)), ctx = c.getContext('2d')!
    c.width = W; c.height = h * 2
    ctx.clearRect(0, 0, W, h * 2)
    ctx.fillStyle = selected ? '#7fd1ee' : '#3aa2c9'
    for (let x = 0; x < W; x++) {
      const i = Math.floor((x / W) * peaks.length), v = peaks[i] ?? 0
      const y = v * h * 0.95
      ctx.fillRect(x, h - y, 1, Math.max(1, y * 2))
    }
  }, [peaks, w, h, selected])
  return <canvas ref={ref} className="tl-wave" style={{ left: offset * px, top: top + 2, width: w, height: h }} onPointerDown={(e) => { e.stopPropagation(); onSelect() }} />
}

const SHAPES: EffectShape[] = ['sine', 'square', 'saw', 'ramp', 'triangle', 'pulse', 'random', 'custom']
const ORDERS: [EffectOrder, string][] = [['left-right', 'Left to right'], ['right-left', 'Right to left'], ['centre-out', 'Centre out'], ['outside-in', 'Outside in'], ['selection', 'Selection order'], ['random', 'Random']]
const PARAMS: [EffectParam, string][] = [['intensity', 'Intensity'], ['pan', 'Pan'], ['tilt', 'Tilt'], ['color', 'Colour'], ['zoom', 'Zoom']]
const FIREWORKS: FireworkKind[] = ['peony', 'chrysanthemum', 'willow', 'ring', 'palm', 'strobe', 'comet', 'crossette']
const DRONE_SHAPES: DroneShape[] = ['grid', 'circle', 'sphere', 'heart', 'spiral', 'wave', 'star', 'text']

function TimeField({ show, value, onChange, label = 'Time' }: { show: ShowData; value: number; onChange: (t: number) => void; label?: string }) {
  const [txt, setTxt] = useState(timecode(value, show.fps, show.tcStart))
  useEffect(() => setTxt(timecode(value, show.fps, show.tcStart)), [value, show.fps, show.tcStart])
  return <Field label={label}><input type="text" value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => { const t = parseTime(txt, show.fps, show.tcStart); if (t != null && t >= 0) onChange(t); else setTxt(timecode(value, show.fps, show.tcStart)) }}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></Field>
}

function EffectGraph({ e }: { e: ShowEffect }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const edit = useShowEdit()
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!, W = c.width, H = c.height
    ctx.clearRect(0, 0, W, H)
    ctx.strokeStyle = '#2b2f36'; ctx.beginPath(); for (let i = 1; i < 4; i++) { ctx.moveTo((W * i) / 4, 0); ctx.lineTo((W * i) / 4, H) } ctx.stroke()
    ctx.strokeStyle = '#a05ad6'; ctx.lineWidth = 2; ctx.beginPath()
    for (let x = 0; x <= W; x++) { const v = wave(e.shape, (x / W) * 2, e.points, 1); const y = H - 4 - v * (H - 8); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y) }
    ctx.stroke()
  }, [e.shape, e.points])
  // drawing on the graph makes a custom waveform
  const drawAt = (ev: RPointerEvent<HTMLCanvasElement>) => {
    if (ev.buttons !== 1 && ev.type !== 'pointerdown') return
    const r = ev.currentTarget.getBoundingClientRect(), u = ((ev.clientX - r.left) / r.width * 2) % 1, v = 1 - (ev.clientY - r.top) / r.height
    edit((s) => {
      const fx = s.effects.find((x) => x.id === e.id)
      if (!fx) return
      const pts = fx.points?.length === 16 ? [...fx.points] : Array.from({ length: 16 }, (_, i) => wave(fx.shape === 'custom' ? 'sine' : fx.shape, i / 16, fx.points))
      pts[Math.min(15, Math.floor(u * 16))] = Math.max(0, Math.min(1, v))
      fx.points = pts; fx.shape = 'custom'
    })
  }
  return <canvas ref={ref} width={260} height={70} className="tl-graph" title="Two cycles of the waveform. Draw on it to make a custom shape." onPointerDown={drawAt} onPointerMove={drawAt} />
}

function ItemEditor({ show }: { show: ShowData }) {
  const sel = useTimelineUi((s) => s.sel)
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const setStatus = useStore((s) => s.setStatus)
  const edit = useShowEdit()
  const [issues, setIssues] = useState<MotionIssue[] | null>(null)
  useEffect(() => setIssues(null), [sel?.id])
  const remove = () => {
    if (!sel) return
    edit((s) => {
      const drop = <T extends { id: string }>(list: T[]) => list.filter((x) => x.id !== sel.id)
      if (sel.track === 'marker') s.markers = drop(s.markers)
      if (sel.track === 'cue') s.cues = drop(s.cues)
      if (sel.track === 'effect') s.effects = drop(s.effects)
      if (sel.track === 'camera') s.camera = drop(s.camera)
      if (sel.track === 'sfx') s.sfx = drop(s.sfx)
      if (sel.track === 'firework') s.fireworks = drop(s.fireworks)
      if (sel.track === 'drone' && s.drones) s.drones.formations = drop(s.drones.formations)
      if (sel.track === 'scenery') { const tr = s.scenery.find((x) => x.id === sel.id); if (tr) { tr.keys = tr.keys.filter((k) => k.id !== sel.sub); if (!tr.keys.length) s.scenery = s.scenery.filter((x) => x.id !== tr.id) } }
      if (sel.track === 'audio') delete s.audio
    }, 'Delete from timeline')
    useTimelineUi.setState({ sel: undefined })
  }
  const del = <button className="btn small danger" onClick={remove}><Trash2 size={12} /> Delete</button>
  if (!sel) return <ShowSettings show={show} />
  if (sel.track === 'marker') {
    const m = show.markers.find((x) => x.id === sel.id)
    if (!m) return null
    return <><h4>Marker</h4>
      <Field label="Name"><input type="text" value={m.name} onChange={(e) => edit((s) => { const x = s.markers.find((y) => y.id === m.id); if (x) x.name = e.target.value })} /></Field>
      <TimeField show={show} value={m.t} onChange={(t) => edit((s) => { const x = s.markers.find((y) => y.id === m.id); if (x) x.t = t })} />
      <div className="btns">{del}</div></>
  }
  if (sel.track === 'audio') {
    if (!show.audio) return <ShowSettings show={show} />
    return <><h4>Audio</h4><p className="hint">{show.audio.name}{show.audio.duration ? ` · ${timecode(show.audio.duration, show.fps)}` : ''}</p>
      <TimeField show={show} label="Starts at" value={show.audio.offset} onChange={(t) => edit((s) => { if (s.audio) s.audio.offset = t })} />
      <div className="btns">{del}</div></>
  }
  if (sel.track === 'cue') {
    const c = show.cues.find((x) => x.id === sel.id)
    if (!c) return null
    const ch = (fn: (x: NonNullable<typeof c>) => void) => edit((s) => { const x = s.cues.find((y) => y.id === c.id); if (x) fn(x) })
    return <><h4>Cue</h4>
      <Field label="Name"><input type="text" value={c.name} onChange={(e) => ch((x) => { x.name = e.target.value })} /></Field>
      <TimeField show={show} value={c.t} onChange={(t) => ch((x) => { x.t = t })} />
      <Field label="Fade" unit="s"><Num value={c.fade} min={0} step={0.1} onChange={(v) => ch((x) => { x.fade = Math.max(0, v) })} /></Field>
      <p className="hint">{Object.keys(c.looks).length} fixtures. Fixtures not in the cue keep their previous look.</p>
      <div className="btns">
        <button className="btn small" onClick={() => {
          const list = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && (selection.length ? selection.includes(o.id) : !!c.looks[o.id]))
          const aim = aimOf(project)
          ch((x) => { for (const f of list) { const a = aim(f); x.looks[f.id] = { intensity: f.intensity, color: f.beamColor, pan: a?.pan ?? f.pan, tilt: a?.tilt ?? f.tilt, zoom: f.zoom, gobo: f.gobo } } })
          setStatus(`Updated ${list.length} fixtures in ${c.name}.`)
        }}>Update from fixtures</button>
        <button className="btn small" onClick={() => useStore.getState().set({ selection: Object.keys(c.looks) })}>Select its fixtures</button>
        {del}
      </div>
      <p className="hint">To change a look: switch to Edit, set the fixtures in the Inspector or Programmer, then Update from fixtures.</p></>
  }
  if (sel.track === 'effect') {
    const e = show.effects.find((x) => x.id === sel.id)
    if (!e) return null
    const ch = (fn: (x: ShowEffect) => void) => edit((s) => { const x = s.effects.find((y) => y.id === e.id); if (x) fn(x) })
    return <><h4>Effect</h4>
      <Field label="Name"><input type="text" value={e.name} onChange={(ev) => ch((x) => { x.name = ev.target.value })} /></Field>
      <TimeField show={show} value={e.t} onChange={(t) => ch((x) => { x.t = t })} />
      <Field label="Length" unit="s"><Num value={e.duration} min={0.1} step={0.5} onChange={(v) => ch((x) => { x.duration = Math.max(0.1, v) })} /></Field>
      <Field label="Parameter"><select value={e.param} onChange={(ev) => ch((x) => { x.param = ev.target.value as EffectParam; if (x.param === 'pan' || x.param === 'tilt') x.size = Math.max(x.size, 30); if (x.param === 'intensity') x.size = Math.min(1, x.size) })}>{PARAMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label="Shape"><select value={e.shape} onChange={(ev) => ch((x) => { x.shape = ev.target.value as EffectShape })}>{SHAPES.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
      <EffectGraph e={e} />
      <Field label="Speed" unit="Hz"><Num value={e.rate} min={0.01} step={0.1} onChange={(v) => ch((x) => { x.rate = Math.max(0.01, v) })} /></Field>
      {show.bpm ? <div className="btns"><button className="btn small" onClick={() => ch((x) => { x.rate = show.bpm! / 60 })}>1 beat</button><button className="btn small" onClick={() => ch((x) => { x.rate = show.bpm! / 120 })}>2 beats</button><button className="btn small" onClick={() => ch((x) => { x.rate = show.bpm! / 240 })}>1 bar</button></div> : null}
      <Field label={e.param === 'intensity' ? 'Depth (0–1)' : e.param === 'color' ? 'Amount (0–1)' : 'Size (°)'}><Num value={e.size} min={0} step={e.param === 'intensity' || e.param === 'color' ? 0.05 : 5} onChange={(v) => ch((x) => { x.size = Math.max(0, v) })} /></Field>
      {e.param === 'color' && <Field label="Colour B"><input type="color" value={e.colourB ?? '#ffffff'} onChange={(ev) => ch((x) => { x.colourB = ev.target.value })} /></Field>}
      <Field label="Spread" unit="°"><Num value={e.spread} min={0} step={15} onChange={(v) => ch((x) => { x.spread = v })} /></Field>
      <Field label="Order"><select value={e.order} onChange={(ev) => ch((x) => { x.order = ev.target.value as EffectOrder })}>{ORDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label="Wings"><Num value={e.groups ?? 1} min={1} max={8} onChange={(v) => ch((x) => { x.groups = Math.max(1, Math.round(v)) })} /></Field>
      <Field label="Ramp in/out" unit="s"><Num value={e.fade} min={0} step={0.25} onChange={(v) => ch((x) => { x.fade = Math.max(0, v) })} /></Field>
      <p className="hint">{e.fixtureIds.length} fixtures · envelope now {Math.round(envelope(e, showTime()) * 100)}%</p>
      <div className="btns">
        <button className="btn small" disabled={!selection.length} onClick={() => ch((x) => { x.fixtureIds = project.objects.filter((o) => o.kind === 'fixture' && selection.includes(o.id)).map((o) => o.id) })}>Use selected fixtures</button>
        <button className="btn small" onClick={() => useStore.getState().set({ selection: e.fixtureIds })}>Select its fixtures</button>
        {del}
      </div></>
  }
  if (sel.track === 'camera') {
    const c = show.camera.find((x) => x.id === sel.id)
    if (!c) return null
    return <><h4>Camera key</h4>
      <TimeField show={show} value={c.t} onChange={(t) => edit((s) => { const x = s.camera.find((y) => y.id === c.id); if (x) x.t = t })} />
      <Field label="Lens" unit="mm"><Num value={c.focalMm} min={8} max={300} onChange={(v) => edit((s) => { const x = s.camera.find((y) => y.id === c.id); if (x) x.focalMm = v })} /></Field>
      <div className="btns">
        <button className="btn small" onClick={() => { const sh = currentShot(); if (sh) edit((s) => { const x = s.camera.find((y) => y.id === c.id); if (x) { x.eye = sh.eye; x.target = sh.target; x.focalMm = Math.round(sh.focalMm) } }) }}>Update from view</button>
        {del}
      </div>
      <p className="hint">While playing, the camera glides between keys. Frame a view in Perspective and click Update to change this one.</p></>
  }
  if (sel.track === 'scenery') {
    const tr = show.scenery.find((x) => x.id === sel.id), k = tr?.keys.find((x) => x.id === sel.sub)
    const obj = project.objects.find((o) => o.id === tr?.objectId)
    if (!tr || !k) return null
    const ch = (fn: (x: NonNullable<typeof k>) => void) => edit((s) => { const x = s.scenery.find((y) => y.id === tr.id)?.keys.find((y) => y.id === k.id); if (x) fn(x) })
    const check = () => {
      const base = new Set(analyse(project).warnings.filter((w) => w.level !== 'info').map((w) => w.text))
      const out: MotionIssue[] = []
      const attached = new Set(project.objects.filter((o) => o.trussMount?.trussId === tr.objectId).map((o) => o.id))
      for (const t of sampleTimes(tr)) {
        const pose = sceneryPose(tr, t)!
        const q = projectAtPose(project, tr.objectId, pose, syncChordMounts)
        for (const w of analyse(q).warnings) if (w.level !== 'info' && !base.has(w.text)) out.push({ t, level: w.level as 'error' | 'warn', text: w.text })
        const moving = q.objects.find((o) => o.id === tr.objectId)!
        const box = previewBounds(moving).expandByScalar(-0.01)
        for (const o of q.objects) {
          if (o.id === tr.objectId || attached.has(o.id) || o.kind === 'focus' || (o.kind === 'box' && o.seatsAt === tr.objectId)) continue
          if (box.intersectsBox(previewBounds(o))) out.push({ t, level: 'warn', text: `${moving.name} meets ${o.name}.` })
        }
      }
      const seen = new Set<string>()
      setIssues(out.filter((i) => { const key = i.text; if (seen.has(key)) return false; seen.add(key); return true }))
    }
    return <><h4>Move: {obj?.name ?? 'object'}</h4>
      <TimeField show={show} value={k.t} onChange={(t) => ch((x) => { x.t = t })} />
      {(['x', 'y', 'z'] as const).map((a) => <Field key={a} label={a.toUpperCase()} unit="mm"><MM value={k.pos[a]} onChange={(v) => ch((x) => { x.pos = { ...x.pos, [a]: v } })} /></Field>)}
      <Field label="Turn" unit="°"><Num value={k.rot.z} onChange={(v) => ch((x) => { x.rot = { ...x.rot, z: v } })} /></Field>
      <Field label="Ease in"><select value={k.ease} onChange={(e) => ch((x) => { x.ease = e.target.value as Ease })}><option value="smooth">Smooth</option><option value="linear">Constant speed</option><option value="in">Accelerate</option><option value="out">Decelerate</option></select></Field>
      <div className="btns">
        <button className="btn small" disabled={!obj} onClick={() => obj && ch((x) => { x.pos = { ...obj.pos }; x.rot = { ...obj.rot } })}>Set from object</button>
        <button className="btn small primary" onClick={check}>Check the move</button>
        {del}
      </div>
      {issues && (issues.length ? <ul className="tl-issues">{issues.slice(0, 12).map((i, n) => <li key={n} className={i.level}><b>{timecode(i.t, show.fps, show.tcStart)}</b> {i.text}</li>)}</ul>
        : <p className="hint ok">Loads, clamps and clearances pass at every key and between them.</p>)}
      <p className="hint">Fixtures clamped to a moving truss travel with it. The check runs the load and clearance checks at each key and in between.</p></>
  }
  if (sel.track === 'sfx') {
    const e = show.sfx.find((x) => x.id === sel.id)
    if (!e) return null
    const ch = (fn: (x: NonNullable<typeof e>) => void) => edit((s) => { const x = s.sfx.find((y) => y.id === e.id); if (x) fn(x) })
    return <><h4>Trigger: {project.objects.find((o) => o.id === e.objectId)?.name}</h4>
      <TimeField show={show} value={e.t} onChange={(t) => ch((x) => { x.t = t })} />
      <Field label="Length" unit="s"><Num value={e.duration} min={0.1} step={0.5} onChange={(v) => ch((x) => { x.duration = Math.max(0.1, v) })} /></Field>
      <div className="btns">{del}</div></>
  }
  if (sel.track === 'firework') {
    const f = show.fireworks.find((x) => x.id === sel.id)
    if (!f) return null
    const ch = (fn: (x: NonNullable<typeof f>) => void) => edit((s) => { const x = s.fireworks.find((y) => y.id === f.id); if (x) fn(x) })
    const o = project.objects.find((x) => selection.includes(x.id))
    return <><h4>Firework</h4>
      <TimeField show={show} value={f.t} onChange={(t) => ch((x) => { x.t = t })} />
      <Field label="Effect"><select value={f.kind} onChange={(e) => ch((x) => { x.kind = e.target.value as FireworkKind })}>{FIREWORKS.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
      <Field label="Colour"><input type="color" value={f.colour} onChange={(e) => ch((x) => { x.colour = e.target.value })} /></Field>
      <Field label="Second colour"><input type="color" value={f.colour2 ?? f.colour} onChange={(e) => ch((x) => { x.colour2 = e.target.value })} /></Field>
      <Field label="Calibre" unit="mm"><Num value={f.caliberMm} min={25} max={300} step={25} onChange={(v) => ch((x) => { x.caliberMm = v; x.height = Math.round(v * 0.9) })} /></Field>
      <Field label="Burst height" unit="m"><Num value={f.height} min={5} max={400} onChange={(v) => ch((x) => { x.height = v })} /></Field>
      <Field label="Shells (salvo)"><Num value={f.count} min={1} max={30} onChange={(v) => ch((x) => { x.count = Math.max(1, Math.round(v)) })} /></Field>
      {f.count > 1 && <Field label="Spread" unit="m"><Num value={f.spread} min={0} onChange={(v) => ch((x) => { x.spread = v })} /></Field>}
      {(['x', 'y'] as const).map((a) => <Field key={a} label={'Launch ' + a.toUpperCase()} unit="mm"><MM value={f.pos[a]} onChange={(v) => ch((x) => { x.pos = { ...x.pos, [a]: v } })} /></Field>)}
      <div className="btns"><button className="btn small" disabled={!o} onClick={() => o && ch((x) => { x.pos = { x: o.pos.x, y: o.pos.y, z: 0 } })}>Launch from selected</button>{del}</div>
      <p className="hint">A guide burst only: shell sizes and fallout areas must come from the pyrotechnician's safety plan. Typical burst height is about 0.9 m per mm of calibre... check with the supplier.</p></>
  }
  if (sel.track === 'drone') {
    const f = show.drones?.formations.find((x) => x.id === sel.id)
    const d = show.drones
    if (!f || !d) return null
    const ch = (fn: (x: NonNullable<typeof f>) => void) => edit((s) => { const x = s.drones?.formations.find((y) => y.id === f.id); if (x) fn(x) })
    return <><h4>Drone formation</h4>
      <TimeField show={show} value={f.t} onChange={(t) => ch((x) => { x.t = t })} />
      <Field label="Shape"><select value={f.shape} onChange={(e) => ch((x) => { x.shape = e.target.value as DroneShape })}>{DRONE_SHAPES.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
      {f.shape === 'text' && <Field label="Text"><input type="text" value={f.text ?? ''} maxLength={24} onChange={(e) => ch((x) => { x.text = e.target.value })} /></Field>}
      <Field label="Colour"><input type="color" value={f.colour} onChange={(e) => ch((x) => { x.colour = e.target.value })} /></Field>
      <Field label="Size" unit="m"><Num value={f.size} min={5} max={500} onChange={(v) => ch((x) => { x.size = v })} /></Field>
      <Field label="Height" unit="m"><Num value={f.height} min={5} max={400} onChange={(v) => ch((x) => { x.height = v })} /></Field>
      <h4>Swarm</h4>
      <Field label="Drones"><Num value={d.count} min={10} max={5000} step={50} onChange={(v) => edit((s) => { if (s.drones) s.drones.count = Math.max(10, Math.round(v)) })} /></Field>
      <Field label="Transit" unit="s"><Num value={d.transit} min={1} max={60} onChange={(v) => edit((s) => { if (s.drones) s.drones.transit = Math.max(1, v) })} /></Field>
      {(['x', 'y'] as const).map((a) => <Field key={a} label={'Centre ' + a.toUpperCase()} unit="mm"><MM value={d.origin[a]} onChange={(v) => edit((s) => { if (s.drones) s.drones.origin = { ...s.drones.origin, [a]: v } })} /></Field>)}
      <div className="btns">{del}</div>
      <p className="hint">Drones fly from the launch grid into each formation, arriving at its time. Flight paths and airspace need the operator's approval.</p></>
  }
  return <ShowSettings show={show} />
}

function ShowSettings({ show }: { show: ShowData }) {
  const edit = useShowEdit()
  return <><h4>Show</h4>
    <TimeField show={show} label="Length" value={show.length} onChange={(t) => edit((s) => { s.length = Math.max(1, t) })} />
    <Field label="Frame rate"><select value={show.fps} onChange={(e) => edit((s) => { s.fps = Number(e.target.value) as ShowData['fps'] })}><option value={24}>24 fps</option><option value={25}>25 fps</option><option value={30}>30 fps</option></select></Field>
    <Field label="Start timecode"><input type="text" defaultValue={timecode(0, show.fps, show.tcStart)} onBlur={(e) => { const t = parseTime(e.target.value, show.fps); if (t != null) edit((s) => { s.tcStart = t }) }} /></Field>
    <Field label="Tempo" unit="bpm"><Num value={show.bpm ?? 0} min={0} max={300} onChange={(v) => edit((s) => { s.bpm = v > 0 ? v : undefined })} /></Field>
    <label className="chk"><input type="checkbox" checked={useTimelineUi.getState().snap} onChange={(e) => useTimelineUi.setState({ snap: e.target.checked })} /> Snap to frames, beats and markers</label>
    <p className="hint">Record looks as cues, add effects on fixture groups, key camera moves and moving scenery, then play. Space plays and pauses. The radio button chases MIDI timecode from a console. Select an item to edit it; Delete removes it.</p></>
}

function RenderPanel({ show }: { show: ShowData }) {
  const job = useRenderJob()
  const project = useStore((s) => s.project)
  const [opts, setOpts] = useState({ width: 1920, height: 1080, fps: 30, from: 0, to: show.length, audio: true, people: true })
  const presets: [string, number, number][] = [['720p', 1280, 720], ['1080p (HD)', 1920, 1080], ['1440p', 2560, 1440], ['4K UHD', 3840, 2160]]
  const frames = Math.ceil((opts.to - opts.from) * opts.fps)
  return <><h4>Render video</h4>
    <Field label="Size"><select value={opts.width} onChange={(e) => { const p = presets.find((x) => x[1] === Number(e.target.value))!; setOpts({ ...opts, width: p[1], height: p[2] }) }}>{presets.map(([l, w]) => <option key={w} value={w}>{l}</option>)}</select></Field>
    <Field label="Frame rate"><select value={opts.fps} onChange={(e) => setOpts({ ...opts, fps: Number(e.target.value) })}><option value={24}>24</option><option value={25}>25</option><option value={30}>30</option><option value={50}>50</option><option value={60}>60</option></select></Field>
    <TimeField show={show} label="From" value={opts.from} onChange={(t) => setOpts({ ...opts, from: t })} />
    <TimeField show={show} label="To" value={opts.to} onChange={(t) => setOpts({ ...opts, to: Math.max(opts.from + 0.5, t) })} />
    <label className="chk"><input type="checkbox" checked={opts.audio} disabled={!show.audio} onChange={(e) => setOpts({ ...opts, audio: e.target.checked })} /> Include the show audio</label>
    <p className="hint">{frames.toLocaleString()} frames, rendered one at a time at full quality (not real time). The camera follows the timeline's camera keys, or else the current view. MP4 (H.264{show.audio && opts.audio ? ' + AAC' : ''}).</p>
    {job.running ? <><div className="tl-progress"><span style={{ width: `${Math.round(job.progress * 100)}%` }} /></div><p className="hint">{job.message}</p>
      <div className="btns"><button className="btn small danger" onClick={() => useRenderJob.setState({ cancel: true })}>Cancel</button></div></>
      : <div className="btns"><button className="btn primary" disabled={frames < 1} onClick={() => void renderShowVideo(project, { ...opts })}>Render {frames.toLocaleString()} frames</button></div>}
    {!job.running && job.message && <p className="hint">{job.message}</p>}
    <div className="btns"><button className="btn small" onClick={() => useTimelineUi.setState({ sel: undefined })}>Back</button></div></>
}
