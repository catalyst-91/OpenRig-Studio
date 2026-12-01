// Layers, classes and saved views.
import { useState } from 'react'
import { Eye, EyeOff, Lock, Unlock, Camera, Trash2, RefreshCw, Plus } from 'lucide-react'
import { useStore, liveCamera, type RenderMode } from '../lib/store'
import { CLASSES, classOf, classState, type ClassId } from '../engine/classes'
import type { SavedView } from '../lib/types'

const uid = () => Math.random().toString(36).slice(2, 10)

export function captureView(name: string): SavedView {
  const st = useStore.getState()
  const p = st.project
  return {
    id: uid(),
    name,
    camView: st.camView,
    camera: { pos: [...liveCamera.pos], target: [...liveCamera.target], fov: liveCamera.fov, zoom: liveCamera.zoom },
    renderMode: st.renderMode,
    layers: Object.fromEntries(p.layers.map((l) => [l.name, l.visible])),
    classes: Object.fromEntries(CLASSES.map((c) => [c.id, classState(p, c.id).visible])),
    isolatedIds: st.isolatedIds,
    haze: st.haze
  }
}

export function restoreView(v: SavedView) {
  const st = useStore.getState()
  st.commit((p) => {
    for (const l of p.layers) if (v.layers && l.name in v.layers) l.visible = v.layers[l.name]
    p.classes = p.classes ?? {}
    for (const c of CLASSES) if (v.classes && c.id in v.classes) p.classes[c.id] = { ...classState(p, c.id), visible: v.classes[c.id] }
  })
  st.set({
    camView: v.camView,
    renderMode: (v.renderMode as RenderMode) ?? st.renderMode,
    isolatedIds: v.isolatedIds,
    haze: v.haze ?? st.haze,
    status: `View: ${v.name}`
  })
  // camera after the view switch has mounted its camera
  if (v.camera) setTimeout(() => useStore.getState().set({ camReq: { camera: v.camera!, t: Date.now() } }), 60)
}

function IconToggle({ on, onIcon, offIcon, title, onClick }: { on: boolean; onIcon: React.ReactNode; offIcon: React.ReactNode; title: string; onClick: () => void }) {
  return <button type="button" className={'icon-tog' + (on ? ' on' : '')} title={title} aria-pressed={on} onClick={onClick}>{on ? onIcon : offIcon}</button>
}

export function LayersPanel({ compact = false }: { compact?: boolean }) {
  const p = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const [newLayer, setNewLayer] = useState('')
  const [viewName, setViewName] = useState('')
  const counts: Record<string, number> = {}
  for (const o of p.objects) counts[classOf(o)] = (counts[classOf(o)] ?? 0) + 1
  const setClass = (id: ClassId, patch: { visible?: boolean; locked?: boolean }) => commit((x) => {
    x.classes = x.classes ?? {}
    x.classes[id] = { ...classState(x, id), ...patch }
  })
  const only = (id: ClassId) => commit((x) => {
    x.classes = Object.fromEntries(CLASSES.map((c) => [c.id, { ...classState(x, c.id), visible: c.id === id }]))
  })
  const views = p.savedViews ?? []
  return (
    <div className="layers-panel">
      <div className="section">
        <h4>Classes</h4>
        <p className="hint" style={{ marginTop: 0 }}>Discipline groups. An object shows when both its class and its layer are on.</p>
        {CLASSES.map((c) => {
          const st = classState(p, c.id)
          return (
            <div key={c.id} className="lc-row">
              <IconToggle on={st.visible} onIcon={<Eye size={14} />} offIcon={<EyeOff size={14} />} title={st.visible ? 'Hide' : 'Show'} onClick={() => setClass(c.id, { visible: !st.visible })} />
              <IconToggle on={!st.locked} onIcon={<Unlock size={13} />} offIcon={<Lock size={13} />} title={st.locked ? 'Unlock' : 'Lock (stops moving)'} onClick={() => setClass(c.id, { locked: !st.locked })} />
              <span className="sw" style={{ background: c.color }} />
              <span className="nm">{c.label}</span>
              <span className="ct">{counts[c.id] ?? 0}</span>
              <button type="button" className="btn small ghost" title="Show only this class" onClick={() => only(c.id)}>Only</button>
            </div>
          )
        })}
        <div className="btns" style={{ marginTop: 4 }}>
          <button className="btn small" onClick={() => commit((x) => { x.classes = Object.fromEntries(CLASSES.map((c) => [c.id, { ...classState(x, c.id), visible: true }])) })}>Show all classes</button>
        </div>
      </div>
      <div className="section">
        <h4>Layers</h4>
        {p.layers.map((l, i) => (
          <div key={l.name} className="lc-row">
            <IconToggle on={l.visible} onIcon={<Eye size={14} />} offIcon={<EyeOff size={14} />} title={l.visible ? 'Hide' : 'Show'} onClick={() => commit((x) => { x.layers[i].visible = !l.visible })} />
            <IconToggle on={!l.locked} onIcon={<Unlock size={13} />} offIcon={<Lock size={13} />} title={l.locked ? 'Unlock' : 'Lock'} onClick={() => commit((x) => { x.layers[i].locked = !l.locked })} />
            <input type="color" className="sw-in" value={l.color} onChange={(e) => commit((x) => { x.layers[i].color = e.target.value })} title="Layer colour" />
            <span className="nm">{l.name}</span>
            <span className="ct">{p.objects.filter((o) => o.layer === l.name).length}</span>
          </div>
        ))}
        {!compact && <div className="row" style={{ gap: 4, marginTop: 4 }}>
          <input placeholder="New layer name" value={newLayer} onChange={(e) => setNewLayer(e.target.value)} />
          <button className="btn small" disabled={!newLayer.trim() || p.layers.some((l) => l.name === newLayer.trim())}
            onClick={() => { const name = newLayer.trim(); commit((x) => { x.layers.push({ name, visible: true, color: '#8896a7' }) }); setNewLayer('') }}><Plus size={12} /> Add</button>
        </div>}
      </div>
      <div className="section">
        <h4>Saved views</h4>
        <p className="hint" style={{ marginTop: 0 }}>Stores the camera, render mode, haze and which layers and classes are on. Use them as camera positions for renders.</p>
        {views.length === 0 && <p className="hint">No saved views yet.</p>}
        {views.map((v) => (
          <div key={v.id} className="lc-row view-row">
            <Camera size={13} />
            <button type="button" className="nm linkish" title="Restore this view" onClick={() => restoreView(v)}>{v.name}</button>
            <span className="ct">{v.camView}</span>
            <button type="button" className="icon-tog" title="Update with the current view" onClick={() => commit((x) => { const i = (x.savedViews ?? []).findIndex((y) => y.id === v.id); if (i >= 0) x.savedViews![i] = { ...captureView(v.name), id: v.id } })}><RefreshCw size={12} /></button>
            <button type="button" className="icon-tog" title="Delete view" onClick={() => commit((x) => { x.savedViews = (x.savedViews ?? []).filter((y) => y.id !== v.id) })}><Trash2 size={12} /></button>
          </div>
        ))}
        <div className="row" style={{ gap: 4, marginTop: 4 }}>
          <input placeholder={`View ${views.length + 1}`} value={viewName} onChange={(e) => setViewName(e.target.value)} />
          <button className="btn small primary" onClick={() => { const v = captureView(viewName.trim() || `View ${views.length + 1}`); commit((x) => { x.savedViews = [...(x.savedViews ?? []), v] }); setViewName('') }}><Plus size={12} /> Save view</button>
        </div>
      </div>
    </div>
  )
}
