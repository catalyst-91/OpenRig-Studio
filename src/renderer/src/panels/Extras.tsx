import { couplerCrossing } from '../engine/rigHardwareSelection'
// Quality-of-life UI: corner-cube prompt, command palette, shortcuts sheet, welcome screen, recent files.
import { useEffect, useMemo, useRef, useState } from 'react'
import { SHORTCUTS as KEY_ACTIONS, keyFor } from '../lib/shortcuts'
import { useStore, WORKFLOW } from '../lib/store'
import type { Project, SceneObj } from '../lib/types'
import { findTruss } from '../library/builtin'
import { cubeKg, uprightLengthAfter } from '../engine/joints'
import { breakdownText } from '../engine/trussSections'
import { Modal } from './ui'
import { Calculator, FileInput, FolderOpen, LayoutTemplate, Plus, Import } from 'lucide-react'
import { CAT } from './icons'

/** Schematic of a small rig – hoists, truss, fixtures and beams – drawn in the app's colour code. */
function RigArt() {
  const fx = [150, 230, 310, 410, 490, 570]
  return (
    <svg className="wc-art" viewBox="0 0 720 150" role="img" aria-label="Truss on two hoists with lights and a PA hang">
      <defs>
        <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={CAT.lighting} stopOpacity="0.28" /><stop offset="1" stopColor={CAT.lighting} stopOpacity="0" /></linearGradient>
      </defs>
      <line x1="40" y1="16" x2="680" y2="16" stroke="#3a414c" strokeWidth="3" />
      {[170, 550].map((x) => (
        <g key={x} stroke={CAT.rigging} strokeWidth="1.6" fill="none">
          <line x1={x} y1="16" x2={x} y2="30" /><rect x={x - 9} y="30" width="18" height="14" rx="2" fill="#2a1d14" /><line x1={x} y1="44" x2={x} y2="58" strokeDasharray="2 2" />
        </g>
      ))}
      <g stroke={CAT.truss} strokeWidth="1.4" fill="none">
        <rect x="110" y="58" width="500" height="14" />
        {Array.from({ length: 25 }, (_, i) => <line key={i} x1={110 + i * 20} y1={i % 2 ? 58 : 72} x2={130 + i * 20} y2={i % 2 ? 72 : 58} />)}
      </g>
      {fx.map((x) => (
        <g key={x}>
          <path d={`M${x - 6} 84 L${x - 46} 150 L${x + 46} 150 L${x + 6} 84 Z`} fill="url(#beam)" />
          <rect x={x - 6} y="74" width="12" height="11" rx="3" fill="#2b2410" stroke={CAT.lighting} strokeWidth="1.3" />
        </g>
      ))}
      {[[50, 1], [670, -1]].map(([x, d]) => (
        <g key={x} stroke={CAT.audio} strokeWidth="1.4" fill="#10222b">
          <line x1={x} y1="16" x2={x} y2="34" />
          {Array.from({ length: 5 }, (_, i) => <rect key={i} x={x - 16 + d * i * 1.5} y={36 + i * 15} width="32" height="13" rx="1.5" transform={`rotate(${d * i * 3} ${x} ${36 + i * 15})`} />)}
        </g>
      ))}
      <line x1="0" y1="149" x2="720" y2="149" stroke="#3a414c" />
    </svg>
  )
}

// ---------- recent files ----------
export interface Recent { path: string; name: string; time: number }
export function getRecent(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem('openrig-recent') ?? '[]')
  } catch {
    return []
  }
}
export function pushRecent(path: string, name: string) {
  try {
    const list = [{ path, name, time: Date.now() }, ...getRecent().filter((r) => r.path !== path)].slice(0, 8)
    localStorage.setItem('openrig-recent', JSON.stringify(list))
  } catch {
    /* storage unavailable */
  }
}
export async function openRecent(path: string) {
  try {
    const d = await window.api.readFile(path)
    const p = JSON.parse(new TextDecoder().decode(d)) as Project
    if (p.format !== 'openrig-project') throw new Error('Not an OpenRig project')
    useStore.getState().loadProject(p, path)
    pushRecent(path, p.name)
    useStore.setState({ status: `Opened ${path}` })
  } catch (e) {
    useStore.setState({ status: `Could not open ${path}: ${e}` })
  }
}

// ---------- corner cube prompt ----------
export function JoinPrompt() {
  const j = useStore((s) => s.joinPrompt)
  const p = useStore((s) => s.project)
  const set = useStore((s) => s.set)
  const join = useStore((s) => s.joinTrusses)
  const [fitLength, setFitLength] = useState(true)
  if (!j) return null
  const A = p.objects.find((o) => o.id === j.a)
  const B = p.objects.find((o) => o.id === j.b)
  if (!A || !B || A.kind !== 'truss' || B.kind !== 'truss') return null
  const typeId = findTruss(A.typeId).depth >= findTruss(B.typeId).depth ? A.typeId : B.typeId
  const tt = findTruss(typeId)
  const upLen = uprightLengthAfter(p, j)
  const crossing = couplerCrossing(A, B, p.trussCouplers)
  return (
    <div className="join-prompt">
      <div className="jp-t">{j.kind === 'tower' ? 'Truss meets an upright' : 'Trusses meet at a corner'}</div>
      <div className="jp-b">
        <b>{B.name}</b> ends {Math.round(j.gap * 1000)} mm from <b>{A.name}</b>. {j.triangular ? 'Choose a triangular corner or use a cube. ' : ''}Cube option: {Math.round(tt.depth * 1000)} mm ({tt.maker} {tt.model.split(' ')[0]}, ≈{cubeKg(typeId)} kg).
        <div className="hint" style={{ marginTop: 4 }}>
          {upLen != null
            ? `${B.name} moves under the corner and becomes ${Math.round(upLen * 1000)} mm long so it stands on the floor (was ${Math.round(B.length * 1000)} mm).`
            : `${B.name} and anything hung on it move to meet the corner. Review the updated run makeup in the Inspector.`}
        </div>
      </div>
      <div className="btns" style={{ justifyContent: 'flex-end' }}>
        {upLen == null && <label className="chk"><input type="checkbox" checked={fitLength} onChange={(event) => setFitLength(event.target.checked)} /> Fit run length</label>}
        <button className="btn small" onClick={() => useStore.getState().dismissCorner()}>Not now</button>
        <button className="btn small" onClick={() => { set({ joinPrompt: null, status: 'Corner prompts turned off (turn back on in Truss).' }); useStore.getState().setUi({ askJoins: false }) }}>Don't ask again</button>
        <button className={j.triangular ? 'btn small' : 'btn small primary'} autoFocus={!j.triangular} onClick={() => join(j, false, fitLength)}>Add cube & join</button>
        {crossing && <button className="btn small" onClick={() => useStore.getState().openCouplerFit(A.id, B.id)}>
          {crossing.kind === 'fixed' ? 'Review 90° coupler' : 'Review swivel coupler'}
        </button>}
        {j.triangular && <button className="btn small primary" autoFocus onClick={() => join(j, true, fitLength)}>Add triangular corner & join</button>}
      </div>
    </div>
  )
}

// ---------- truss resize prompt ----------
export function ResizePrompt() {
  const rs = useStore((s) => s.resizePrompt)
  const apply = useStore((s) => s.applyTrussResize)
  const set = useStore((s) => s.set)
  const setUi = useStore((s) => s.setUi)
  const joinOpen = useStore((s) => !!s.joinPrompt)
  if (joinOpen || !rs?.length) return null
  const verb = (r: { from: number; to: number }) => (r.to > r.from ? 'Stretch' : 'Shorten')
  return (
    <div className="join-prompt resize-prompt">
      <div className="jp-t">{rs[0].reason === 'follow' ? 'Keep joined truss joined?' : 'Close the gap between trusses?'}</div>
      <div className="jp-b">
        {rs.map((r) => (
          <div key={r.id + r.to} style={{ marginBottom: 4 }}>
            {verb(r)} <b>{r.name}</b> from {r.from.toFixed(2)} m to <b>{r.to.toFixed(2)} m</b>{' '}
            ({r.reason === 'follow' ? `follows ${r.partner}` : r.reason === 'gap' ? `${Math.round(Math.abs(r.to - r.from) * 1000)} mm gap to ${r.partner}` : `overlaps ${r.partner}`})
            <div className="hint">Build: {breakdownText(r.to)}</div>
          </div>
        ))}
      </div>
      <div className="btns" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn small" onClick={() => { set({ resizePrompt: null }); setUi({ trussResize: 'off' }) }} title="Stop offering to resize truss (change in Truss step)">Never</button>
        <button className="btn small" onClick={() => { setUi({ trussResize: 'auto' }); apply(rs) }} title="Resize automatically from now on">Always</button>
        <button className="btn small" onClick={() => set({ resizePrompt: null })}>Ignore</button>
        <button className="btn small primary" autoFocus onClick={() => apply(rs)}>Resize</button>
      </div>
    </div>
  )
}

// ---------- command palette ----------
interface Cmd { id: string; label: string; group: string; hint?: string; run: () => void }

export function CommandPalette({ actions }: { actions: { save: (as?: boolean) => void; open: () => void; importMvr: () => void; newProject: () => void; autoDesign: () => void } }) {
  const show = useStore((s) => s.showPalette)
  const p = useStore((s) => s.project)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (show) {
      setQ('')
      setI(0)
      setTimeout(() => input.current?.focus(), 0)
    }
  }, [show])
  const cmds = useMemo<Cmd[]>(() => {
    const st = () => useStore.getState()
    const set = (x: Parameters<ReturnType<typeof useStore.getState>['set']>[0]) => st().set(x)
    const list: Cmd[] = [
      ...WORKFLOW.map((w, n) => ({ id: 'step-' + w.id, group: 'Go to step', label: `${n + 1}. ${w.label}`, run: () => set({ step: w.id, placing: undefined }) })),
      { id: 'new', group: 'File', label: 'New project', run: actions.newProject },
      { id: 'auto-design', group: 'File', label: 'Auto Design Wizard', run: actions.autoDesign },
      { id: 'smart-production', group: 'Tools', label: 'Smart Production Design • compare / inventory / cables', run: () => set({showSmartProduction:true}) },
      { id: 'open', group: 'File', label: 'Open project…', hint: '⌘O', run: actions.open },
      { id: 'save', group: 'File', label: 'Save', hint: '⌘S', run: () => actions.save(false) },
      { id: 'saveas', group: 'File', label: 'Save as…', hint: '⇧⌘S', run: () => actions.save(true) },
      { id: 'mvr', group: 'File', label: 'Import MVR…', run: actions.importMvr },
      { id: 'underlay', group: 'File', label: 'Import drawing (PDF / DXF)…', run: () => set({ showUnderlay: true }) },
      { id: 'pdf', group: 'File', label: 'Export PDF set…', run: () => set({ step: 'plot', showExport: true }) },
      { id: 'console', group: 'File', label: 'Export to lighting console…', run: () => set({ step: 'export' }) },
      { id: 'assist', group: 'Tools', label: 'Layout Assistant', run: () => set({ showAssistant: true }) },
      { id: 'smart-led', group: 'Tools', label: 'Smart LED Creation / Creative LED Design', run: () => set({ step: 'led', showSmartLed: true }) },
      { id: 'led', group: 'Tools', label: 'LED setup (data & power cabling, rigging)', run: () => set({ ledSetup: useStore.getState().project.objects.find((o) => o.kind === 'box' && o.role === 'screen' && !o.projection)?.id ?? 'none' }) },
      { id: 'calc', group: 'Tools', label: 'Rigging Calculator (bridles, slings, spans, steel)', run: () => set({ showRigCalc: true }) },
      { id: 'measure', group: 'Tools', label: 'Measure distance', hint: 'M', run: () => set({ measure: true, step: st().step, status: 'Measure: click two points' }) },
      { id: 'frame', group: 'View', label: 'Frame selection', hint: 'F', run: () => st().frameSelection() },
      { id: 'v3d', group: 'View', label: '3D view', hint: '1', run: () => set({ camView: 'persp' }) },
      { id: 'vtop', group: 'View', label: 'Top view', hint: '2', run: () => set({ camView: 'top' }) },
      { id: 'vfront', group: 'View', label: 'Front view', hint: '3', run: () => set({ camView: 'front' }) },
      { id: 'vside', group: 'View', label: 'Side view', hint: '4', run: () => set({ camView: 'side' }) },
      { id: 'viso', group: 'View', label: 'Isometric view', hint: '5', run: () => set({ camView: 'iso' }) },
      { id: 'lay1', group: 'View', label: 'Layout: single view', run: () => set({ viewLayout: 'single', activePane: 0 }) },
      { id: 'lay2', group: 'View', label: 'Layout: two views side by side', run: () => set({ viewLayout: 'h2', activePane: 0 }) },
      { id: 'lay2v', group: 'View', label: 'Layout: two views stacked', run: () => set({ viewLayout: 'v2', activePane: 0 }) },
      { id: 'lay4', group: 'View', label: 'Layout: four views (3D, Top, Front, Iso)', run: () => set({ viewLayout: 'quad', activePane: 0, paneViews: [st().camView, 'top', 'front', 'iso'] }) },
      { id: 'hover', group: 'View', label: 'Toggle fixture hover info', hint: 'I', run: () => st().setUi({ hoverInfo: !st().ui.hoverInfo }) },
      { id: 'sym2d', group: 'View', label: 'Toggle 2D plan symbols in Top view', run: () => st().setUi({ symbols2D: !st().ui.symbols2D }) },
      ...(st().project.savedViews ?? []).map((v) => ({ id: 'sv-' + v.id, group: 'Saved views', label: v.name, hint: v.camView, run: () => void import('./LayersPanel').then((m) => m.restoreView(v)) })),
      { id: 'saveview', group: 'View', label: 'Save current view…', run: () => void import('./LayersPanel').then((m) => { const v = m.captureView(`View ${(st().project.savedViews?.length ?? 0) + 1}`); st().commit((x) => { x.savedViews = [...(x.savedViews ?? []), v] }); set({ status: 'Saved ' + v.name }) }) },
      { id: 'xform', group: 'Edit', label: 'Transform tools (move, rotate, mirror, align, distribute, array)', hint: 'T', run: () => set({ showTransform: true }) },
      { id: 'mirrorx', group: 'Edit', label: 'Mirror selection left ↔ right', run: () => void import('../engine/transforms').then((m) => st().commit((x) => m.mirror(x, st().selection, 'x'))) },
      { id: 'alignz', group: 'Edit', label: 'Align selection bottoms', run: () => void import('../engine/transforms').then((m) => st().commit((x) => m.align(x, st().selection, 'z', 'min'))) },
      { id: 'distx', group: 'Edit', label: 'Distribute selection across X', run: () => void import('../engine/transforms').then((m) => st().commit((x) => m.distribute(x, st().selection, 'x'))) },
      { id: 'library', group: 'Tools', label: 'Stage objects library (furniture, backline, foldback)', run: () => set({ step: 'venue', showLibrary: true }) },
      { id: 'previews', group: 'Tools', label: 'Stage previews', run: () => set({ showTools: 'preview' }) },
      { id: 'tools', group: 'Tools', label: 'Planning tools', run: () => set({ showTools: 'seating-sections' }) },
      { id: 'paperwork', group: 'Tools', label: 'Show paperwork', run: () => set({ showTools: 'preflight' }) },
      { id: 'scripts', group: 'Tools', label: 'Scripts and plugins', run: () => set({ showTools: 'scripts' }) },
      ...(st().project.scripts ?? []).filter((x) => x.plugin).map((x) => ({ id: 'plug-' + x.id, group: 'Plugins', label: x.name, hint: x.description, run: () => set({ showTools: 'scripts', runScriptId: x.id }) })),
      { id: 'drafting', group: 'Tools', label: 'Drafting tools', run: () => set({ showTools: 'drafting' }) },
      { id: 'finder', group: 'Tools', label: 'Find objects', run: () => set({ showTools: 'finder' }) },
      { id: 'sightlines', group: 'Tools', label: 'Seat view and sightlines', run: () => set({ showTools: 'sightlines' }) },
      { id: 'rig-changes', group: 'Tools', label: 'What changed in my rig (revised venue drawing)', run: () => set({ showTools: 'rig-changes' }) },
      { id: 'engineer', group: 'Tools', label: "Engineer's summary (structural)", run: () => set({ showTools: 'engineer' }) },
      { id: 'timeline', group: 'Tools', label: 'Load-in timeline and crew calls', run: () => set({ showTools: 'timeline' }) },
      { id: 'cables', group: 'View', label: 'Toggle cable routes', run: () => set({ showCables: !st().showCables }) },
      { id: 'drag', group: 'Edit', label: 'Toggle drag objects directly', run: () => set({ directDrag: !st().directDrag }) },
      { id: 'plan', group: 'View', label: 'Render mode: Plan (wireframe)', run: () => set({ renderMode: 'wire' }) },
      { id: 'white-wireframe', group: 'View', label: 'Render mode: Wireframe on white', run: () => useStore.getState().showWhiteWireframe() },
      { id: 'shaded', group: 'View', label: 'Render mode: Shaded', run: () => set({ renderMode: 'shaded' }) },
      { id: 'render', group: 'View', label: 'Render mode: Render (beams & light)', run: () => set({ renderMode: 'render' }) },
      { id: 'real', group: 'View', label: 'Render mode: Realistic (materials, shadows, haze)', run: () => set({ renderMode: 'real' }) },
      { id: 'labels', group: 'View', label: 'Toggle labels', hint: 'L', run: () => set({ showLabels: !st().showLabels }) },
      { id: 'beams', group: 'View', label: 'Toggle beams', run: () => set({ showBeams: !st().showBeams }) },
      { id: 'heat', group: 'View', label: 'Toggle structural heat map', hint: 'H', run: () => set({ heatmap: !st().heatmap }) },
      { id: 'dup', group: 'Edit', label: 'Duplicate selection', hint: '⌘D', run: () => st().duplicateSelected() },
      { id: 'del', group: 'Edit', label: 'Delete selection', hint: '⌫', run: () => st().removeSelected() },
      { id: 'undo', group: 'Edit', label: 'Undo', hint: '⌘Z', run: () => st().undo() },
      { id: 'redo', group: 'Edit', label: 'Redo', hint: '⇧⌘Z', run: () => st().redo() },
      ...(['truss', 'hoist', 'fixture', 'speaker'] as const).map((k) => ({
        id: 'sel-' + k,
        group: 'Edit',
        label: `Select all ${{ truss: 'trusses', hoist: 'hoists', fixture: 'fixtures', speaker: 'speakers & arrays' }[k]}`,
        run: () => st().select(st().project.objects.filter((o) => o.kind === k).map((o) => o.id))
      })),
      { id: 'settings', group: 'App', label: 'Settings', run: () => set({ showSettings: true }) },
      { id: 'help', group: 'App', label: 'Help and user guide (F1)', run: () => void window.api.openHelp() },
      { id: 'keys', group: 'App', label: 'Keyboard shortcuts', hint: '?', run: () => set({ showShortcuts: true }) },
      { id: 'update', group: 'App', label: 'Check for updates', run: () => window.api.updateCheck() }
    ]
    const objLabel = (o: SceneObj) => (o.kind === 'fixture' ? `${o.fid} · ${o.name}` : o.name)
    for (const o of p.objects) list.push({ id: 'obj-' + o.id, group: 'Objects', label: objLabel(o), hint: o.kind, run: () => { st().select([o.id]); st().frameSelection() } })
    return list
  }, [p.objects, actions])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = (words.length ? cmds.filter((c) => words.every((w) => `${c.group} ${c.label} ${c.hint ?? ''}`.toLowerCase().includes(w))) : cmds.filter((c) => c.group !== 'Objects')).slice(0, 60)
  if (!show) return null
  const close = () => useStore.getState().set({ showPalette: false })
  const run = (c?: Cmd) => {
    if (!c) return
    close()
    c.run()
  }
  return (
    <div className="modal-back palette-back" onMouseDown={close}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          placeholder="Type a command, step, fixture number or object name…"
          onChange={(e) => (setQ(e.target.value), setI(0))}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
            else if (e.key === 'ArrowDown') (e.preventDefault(), setI(Math.min(hits.length - 1, i + 1)))
            else if (e.key === 'ArrowUp') (e.preventDefault(), setI(Math.max(0, i - 1)))
            else if (e.key === 'Enter') run(hits[i])
          }}
        />
        <div className="pal-list">
          {hits.length === 0 && <div className="pal-empty">Nothing matches “{q}”.</div>}
          {hits.map((c, n) => (
            <div key={c.id} className={`pal-row${n === i ? ' on' : ''}`} onMouseEnter={() => setI(n)} onClick={() => run(c)}>
              <span className="pal-g">{c.group}</span>
              <span className="pal-l">{c.label}</span>
              {c.hint && <kbd>{c.hint}</kbd>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------- shortcuts ----------
const mod = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'
export const SHORTCUTS: [string, string][] = [
  [`${mod}K`, 'Command palette – find any action, step or object'],
  [`${mod}S / ${mod}⇧S`, 'Save / Save as'],
  [`${mod}O`, 'Open project'],
  [`${mod}Z / ${mod}⇧Z`, 'Undo / Redo'],
  [`${mod}D`, 'Duplicate selection'],
  [`${mod}A`, 'Select all'],
  ['Delete / ⌫', 'Delete selection'],
  ['Esc', 'Stop placing, measuring, or clear selection'],
  ['Arrow keys', 'Nudge selection by the snap step (Shift ×10)'],
  ['Page Up / Down', 'Raise / lower selection (trim)'],
  ['Shift-click', 'Add to selection; keep placing'],
  ['F1', 'Help for the current step'],
  ['?', 'This list']
]
const showKey = (k: string) => (k.length === 1 ? k.toUpperCase() : k)
export function ShortcutsModal() {
  const set = useStore((s) => s.set)
  const keymap = useStore((s) => s.ui.keymap)
  const single = KEY_ACTIONS.filter((a) => keyFor(a, keymap)).map((a) => [showKey(keyFor(a, keymap)), a.label] as [string, string])
  return (
    <Modal title="Keyboard shortcuts" onClose={() => set({ showShortcuts: false })} footer={<><button className="btn" onClick={() => set({ showShortcuts: false, showSettings: true })}>Customise…</button><button className="btn primary" onClick={() => set({ showShortcuts: false })}>Close</button></>}>
      <table className="keys">
        <tbody>{[...SHORTCUTS, ...single].map(([k, d]) => <tr key={k + d}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody>
      </table>
      <p className="hint">Number fields accept arithmetic (e.g. <code>12.2/2</code> or <code>3+0.29</code>) and arrow keys step the value.</p>
    </Modal>
  )
}

// ---------- welcome ----------
export function Welcome({ open, importMvr, autoDesign }: { open: () => void; importMvr: () => void; autoDesign: () => void }) {
  const p = useStore((s) => s.project)
  const filePath = useStore((s) => s.filePath)
  const set = useStore((s) => s.set)
  const [hidden, setHidden] = useState(false)
  const recent = useMemo(getRecent, [])
  if (hidden || p.objects.length || filePath) return null
  return (
    <div className="welcome">
      <div className="wc-card">
        <RigArt />
        <h2>Start a rig</h2>
        <div className="wc-grid">
          <button className="wc-tile primary" onClick={autoDesign}><b><LayoutTemplate size={15}/>Auto Design Wizard</b><span>Build an editable show from venue, equipment, focus and available power. Works offline.</span></button>
          <button className="wc-tile primary" style={{ ['--c' as string]: CAT.export }} onClick={() => set({ showAssistant: true })}><b><LayoutTemplate size={15} />Layout Assistant</b><span>Answer a few questions – stage, truss, hoists, lights and PA are built for you.</span></button>
          <button className="wc-tile" style={{ ['--c' as string]: CAT.venue }} onClick={() => { setHidden(true); set({ step: 'venue' }) }}><b><Plus size={15} />Blank project</b><span>Work through the steps along the top, left to right.</span></button>
          <button className="wc-tile" style={{ ['--c' as string]: CAT.plot }} onClick={open}><b><FolderOpen size={15} />Open project…</b><span>An .orig file saved from OpenRig Studio.</span></button>
          <button className="wc-tile" style={{ ['--c' as string]: CAT.patch }} onClick={() => set({ showUnderlay: true })}><b><FileInput size={15} />Start from a drawing…</b><span>Import a venue PDF or DXF and trace over it.</span></button>
          <button className="wc-tile" style={{ ['--c' as string]: CAT.lighting }} onClick={importMvr}><b><Import size={15} />Import MVR…</b><span>From Vectorworks, grandMA3, Capture, Depence and others.</span></button>
          <button className="wc-tile" style={{ ['--c' as string]: CAT.rigging }} onClick={() => set({ showRigCalc: true })}><b><Calculator size={15} />Quick rigging maths</b><span>Bridle legs, sling angles, span loads and steel make-up.</span></button>
        </div>
        {recent.length > 0 && (
          <>
            <h4>Recent</h4>
            <div className="list">
              {recent.map((r) => (
                <div key={r.path} className="li" onClick={() => openRecent(r.path)} title={r.path}>
                  <div className="t"><div className="a">{r.name || r.path.split(/[\\/]/).pop()}</div><div className="b">{r.path}</div></div>
                  <span className="tag">{new Date(r.time).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="hint" style={{ marginTop: 12 }}>Tip: press <kbd>{mod}K</kbd> anywhere to find a command, and <kbd>?</kbd> for shortcuts.</p>
      </div>
    </div>
  )
}
