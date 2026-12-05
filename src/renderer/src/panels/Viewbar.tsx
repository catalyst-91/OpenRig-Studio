// Configurable toolbar above the 3D view.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Clapperboard, Camera, Columns2, Copy, Layers, LayoutGrid, Magnet, MoreHorizontal, Move3d, Rows2, Ruler, RotateCw, Scan, Square, Trash2, Wrench } from 'lucide-react'
import { useStore, type CamView, type ViewLayout } from '../lib/store'
import { useMeasure } from '../views/Viewport3D'
import { WalkthroughControls } from './PreviewTools'
import { LayersPanel, restoreView } from './LayersPanel'
import { useTimelineUi } from './ShowTimeline'
import { StillRender } from './StillRender'
import { FixtureSchematic } from './FixtureSchematic'

const I = { size: 14, strokeWidth: 1.7 }
const VIEWS: { id: CamView; label: string; key: string }[] = [
  { id: 'persp', label: '3D', key: '1' }, { id: 'top', label: 'Top', key: '2' }, { id: 'front', label: 'Front', key: '3' },
  { id: 'side', label: 'Side', key: '4' }, { id: 'iso', label: 'Iso', key: '5' }
]
const LAYOUTS: { id: ViewLayout; label: string; icon: ReactNode }[] = [
  { id: 'single', label: 'Single view', icon: <Square {...I} /> },
  { id: 'h2', label: 'Two side by side', icon: <Columns2 {...I} /> },
  { id: 'v2', label: 'Two stacked', icon: <Rows2 {...I} /> },
  { id: 'quad', label: 'Four views', icon: <LayoutGrid {...I} /> }
]

/** Every item the viewbar can show, in order. `right` items sit after the spacer. */
export const VIEWBAR_ITEMS: { id: string; label: string; right?: boolean }[] = [
  { id: 'views', label: 'View buttons' }, { id: 'layout', label: 'Split layouts' }, { id: 'saved', label: 'Saved views' },
  { id: 'layers', label: 'Layers & classes' }, { id: 'gizmo', label: 'Move / Rotate' }, { id: 'tools', label: 'Transform tools' },
  { id: 'labels', label: 'Labels' }, { id: 'focus', label: 'Focus points' }, { id: 'beams', label: 'Beams' }, { id: 'hover', label: 'Hover info' }, { id: 'symbols', label: '2D symbols' },
  { id: 'heat', label: 'Heat map' }, { id: 'atmos', label: 'Haze / house' }, { id: 'drag', label: 'Drag objects' }, { id: 'cables', label: 'Cables' },
  { id: 'previews', label: 'Stage previews' }, { id: 'walk', label: 'Walkthrough' }, { id: 'timeline', label: 'Show timeline' }, { id: 'still', label: 'High-res still' }, { id: 'schematic', label: 'Fixture schematic' }, { id: 'drafting', label: 'Drafting' }, { id: 'find', label: 'Find' },
  { id: 'autohang', label: 'Auto-hang' }, { id: 'measure', label: 'Measure' }, { id: 'frame', label: 'Frame' },
  { id: 'snap', label: 'Snapping', right: true }, { id: 'duplicate', label: 'Duplicate', right: true }, { id: 'delete', label: 'Delete', right: true }
]

export function Popover({ button, title, children, className = '', align = 'left' }: { button: ReactNode; title: string; children: ReactNode; className?: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className={'pop ' + className} ref={ref}>
      <button className={'btn small' + (open ? ' primary' : '')} title={title} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={'pop-panel ' + align}>{children}</div>}
    </div>
  )
}

export function Viewbar() {
  const s = useStore()
  const hidden = new Set(s.ui.viewbarHidden)
  const on = (id: string) => !hidden.has(id)
  const views = s.project.savedViews ?? []
  const snaps = s.ui.snaps
  const item = (id: string): ReactNode => {
    switch (id) {
      case 'views': return <div className="seg" key={id}>{VIEWS.map((v) => <button key={v.id} className={s.camView === v.id ? 'on' : ''} title={`${v.id === 'iso' ? 'Isometric' : v.id === 'persp' ? 'Perspective' : v.label} (key ${v.key})`} onClick={() => s.set({ camView: v.id })}>{v.label}</button>)}</div>
      case 'layout': return <div className="seg" key={id}>{LAYOUTS.map((l) => <button key={l.id} className={s.viewLayout === l.id ? 'on' : ''} title={l.label} aria-label={l.label} onClick={() => s.set({ viewLayout: l.id, activePane: 0, paneViews: [s.camView, ...s.paneViews.slice(1)] })}>{l.icon}</button>)}</div>
      case 'saved': return (
        <Popover key={id} title="Saved views" button={<><Camera {...I} /><span className="tl">Views</span></>}>
          <div className="pop-list">
            {views.length === 0 && <p className="hint">No saved views. Save one from Layers & classes.</p>}
            {views.map((v) => <button key={v.id} className="pop-item" onClick={() => restoreView(v)}>{v.name}<span className="hint" style={{ margin: 0 }}>{v.camView}</span></button>)}
          </div>
        </Popover>
      )
      case 'layers': return (
        <Popover key={id} title="Layers, classes and saved views" className="wide" button={<><Layers {...I} /><span className="tl">Layers</span></>}>
          <LayersPanel compact />
        </Popover>
      )
      case 'gizmo': return (
        <div className="seg" key={id}>
          <button className={s.gizmo === 'translate' ? 'on' : ''} title="Move along object axes (W)" onClick={() => s.setGizmo('translate')}><Move3d {...I} /><span className="tl">Move</span></button>
          <button className={s.gizmo === 'rotate' ? 'on' : ''} title="Rotate around object axes (E)" onClick={() => s.setGizmo('rotate')}><RotateCw {...I} /><span className="tl">Rotate</span></button>
          {s.gizmo === 'rotate' && !s.directDrag && <select title="Rotation increment" value={s.rotationSnapDeg} onChange={(e) => s.set({ rotationSnapDeg: Number(e.target.value) })} style={{ marginLeft: 4 }}>
            <option value={0}>Free</option>{[1, 5, 15, 45, 90].map((a) => <option key={a} value={a}>{a}°</option>)}
          </select>}
        </div>
      )
      case 'tools': return <button key={id} className={'btn small' + (s.showTransform ? ' primary' : '')} title="Transform tools: mirror, align, distribute, array (T)" onClick={() => s.set({ showTransform: !s.showTransform })}><Wrench {...I} /><span className="tl">Tools</span></button>
      case 'focus': return <label key={id} title="Viewport only. Focus points remain in export."><input type="checkbox" checked={s.ui.showFocusPoints} onChange={(e) => s.setUi({ showFocusPoints: e.target.checked })} /> Focus points</label>
      case 'labels': return <label key={id}><input type="checkbox" checked={s.showLabels} onChange={(e) => s.set({ showLabels: e.target.checked })} /> Labels</label>
      case 'beams': return <label key={id}><input type="checkbox" checked={s.showBeams} onChange={(e) => s.set({ showBeams: e.target.checked })} /> Beams</label>
      case 'hover': return <label key={id} title="Show fixture details on mouse over (I)"><input type="checkbox" checked={s.ui.hoverInfo} onChange={(e) => s.setUi({ hoverInfo: e.target.checked })} /> Hover info</label>
      case 'symbols': return <label key={id} title="Plan symbols in the Top view"><input type="checkbox" checked={s.ui.symbols2D} onChange={(e) => s.setUi({ symbols2D: e.target.checked })} /> 2D symbols</label>
      case 'heat': return <label key={id}><input type="checkbox" checked={s.heatmap} onChange={(e) => s.set({ heatmap: e.target.checked })} /> Heat map</label>
      case 'atmos': return (s.renderMode === 'render' || s.renderMode === 'real') ? <span key={id} className="row" style={{ gap: 8, flex: 'none' }}>
        <label title="Atmosphere">Haze <input type="range" min={0} max={1} step={0.05} value={s.haze} onChange={(e) => s.set({ haze: Number(e.target.value) })} style={{ width: 70 }} /></label>
        {s.renderMode === 'real' && <label title="House / work light level">House <input type="range" min={0} max={1} step={0.05} value={s.houseLights} onChange={(e) => s.set({ houseLights: Number(e.target.value) })} style={{ width: 70 }} /></label>}
      </span> : null
      case 'drag': return <label key={id}><input type="checkbox" checked={s.directDrag} onChange={(e) => s.set({ directDrag: e.target.checked })} /> Drag objects</label>
      case 'cables': return <label key={id}><input type="checkbox" checked={s.showCables} onChange={(e) => s.set({ showCables: e.target.checked })} /> Cables</label>
      case 'previews': return <button key={id} className="btn small" onClick={() => s.set({ showTools: 'preview' })}>Stage previews</button>
      case 'walk': return <WalkthroughControls key={id} />
      case 'timeline': return <TimelineButton key={id} />
      case 'still': return <StillRender key={id} />
      case 'schematic': return <FixtureSchematic key={id} />
      case 'drafting': return <button key={id} className="btn small" onClick={() => s.set({ showTools: 'drafting' })}>Drafting</button>
      case 'find': return <button key={id} className="btn small" onClick={() => s.set({ showTools: 'finder' })}>Find</button>
      case 'autohang': return <label key={id}><input type="checkbox" checked={s.autoHang} onChange={(e) => s.set({ autoHang: e.target.checked })} /> Auto-hang</label>
      case 'measure': return <button key={id} className={`btn small${s.measure ? ' primary' : ''}`} title="Measure distance (M)" onClick={() => { const v = !s.measure; s.set({ measure: v, placing: undefined }); if (!v) useMeasure.setState({ pts: [] }) }}><Ruler {...I} /><span className="tl">Measure</span></button>
      case 'frame': return <button key={id} className="btn small" title="Frame selection, or everything (F)" onClick={s.frameSelection}><Scan {...I} /><span className="tl">Frame</span></button>
      case 'snap': return (
        <span key={id} className="row" style={{ gap: 4, flex: 'none' }}>
          <label title="Grid snap">Grid <select value={snaps.grid ? s.snap : 0} onChange={(e) => { const v = Number(e.target.value); s.set({ snap: v || s.snap }); s.setUi({ snaps: { ...snaps, grid: v > 0 } }) }} style={{ width: 76 }}>{[0, 0.001, 0.01, 0.05, 0.1, 0.25, 0.5].map((v) => <option key={v} value={v}>{v ? `${v * 1000} mm` : 'off'}</option>)}</select></label>
          <Popover title="Object snaps" align="right" button={<><Magnet {...I} /><span className="tl">Snaps</span></>}>
            <div className="pop-list">
              {([['end', 'End points', 'Truss ends and box corners'], ['centre', 'Centres', 'Truss, cube and deck centres'], ['chord', 'Truss chords', 'Anywhere along a chord tube'], ['mount', 'Mounting positions', 'Clamp positions every 250 mm, clear of couplers']] as const).map(([k, label, hint]) => (
                <label key={k} className="chk" title={hint}><input type="checkbox" checked={snaps[k]} onChange={(e) => s.setUi({ snaps: { ...snaps, [k]: e.target.checked } })} /> {label}<span className="hint" style={{ margin: '0 0 0 6px' }}>{hint}</span></label>
              ))}
            </div>
          </Popover>
        </span>
      )
      case 'duplicate': return <button key={id} className="btn small" disabled={!s.selection.length} onClick={s.duplicateSelected}><Copy {...I} /><span className="tl">Duplicate</span></button>
      case 'delete': return <button key={id} className="btn small danger" disabled={!s.selection.length} onClick={s.removeSelected}><Trash2 {...I} /><span className="tl">Delete</span></button>
    }
    return null
  }
  return (
    <div className="viewbar">
      {VIEWBAR_ITEMS.filter((i) => !i.right && on(i.id)).map((i) => item(i.id))}
      {s.isolatedIds && <button className="btn small primary" onClick={() => s.set({ isolatedIds: undefined })}>Clear isolation</button>}
      {s.showLoadPathFor && <button className="btn small primary" onClick={() => s.set({ showLoadPathFor: undefined })}>Hide load path</button>}
      {s.drawingCable && <button className="btn small primary" onClick={() => s.set({ drawingCable: false, showTools: 'cables' })}>Finish route</button>}
      <div className="spacer" />
      {VIEWBAR_ITEMS.filter((i) => i.right && on(i.id)).map((i) => item(i.id))}
      <Popover title="Customise toolbar" align="right" button={<MoreHorizontal {...I} />}>
        <div className="pop-list cols">
          <b style={{ gridColumn: '1 / -1' }}>Show on toolbar</b>
          {VIEWBAR_ITEMS.map((i) => <label key={i.id} className="chk"><input type="checkbox" checked={on(i.id)} onChange={(e) => s.setUi({ viewbarHidden: e.target.checked ? s.ui.viewbarHidden.filter((x) => x !== i.id) : [...s.ui.viewbarHidden, i.id] })} /> {i.label}</label>)}
          <button className="btn small" style={{ gridColumn: '1 / -1' }} onClick={() => s.setUi({ viewbarHidden: [] })}>Show all</button>
        </div>
      </Popover>
    </div>
  )
}

function TimelineButton() {
  const open = useTimelineUi((u) => u.open)
  return <button className={'btn small' + (open ? ' primary' : '')} title="Show timeline: cues, effects, camera moves, scenery, fireworks and drones to music" onClick={() => useTimelineUi.setState({ open: !open })}><Clapperboard {...I} /><span className="tl">Timeline</span></button>
}
