import { useFixtureAutoSpecs } from './lib/fixtureAutoSpecs'
import { saveRestorePoint } from './lib/restorePoints'
import { Viewbar } from './panels/Viewbar'
import { actionForKey } from './lib/shortcuts'
import { TransformTools } from './panels/TransformTools'
import { motorUpgrade } from './engine/rigSuggestions'
import { rigStack } from './library/hardware'
import { checkAdvice } from './engine/checkAdvice'
import { VenueTemplates } from './panels/VenueTemplates'
import { ConsoleCompare, type ConsoleUpdateFile } from './panels/ConsoleCompare'
import { PaneResize, usePaneWidths } from './panels/PaneResize'
import { ShowTools } from './panels/ShowTools'
import { Modal } from './panels/ui'
import { DropboxProjects } from './panels/DropboxProjects'
import type React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore, WORKFLOW, newProject } from './lib/store'
import type { Project } from './lib/types'
import { analyse } from './engine/analysis'
import { DrawRunPrompt } from './panels/DrawRun'
import { fixtureReplacementMode, sameFixtureModel } from './engine/fixtureMatching'
import { checkPatch } from './engine/patchcheck'
import { profileMachine } from './engine/perf'
import { Viewport3D } from './views/Viewport3D'
import { Inspector } from './panels/Inspector'
import { StepPanel, PatchTable } from './panels/Steps'
import { PlotCenter, PdfExportModal } from './panels/PlotPanel'
import { AssistantModal, RigCalcModal, SettingsModal, UnderlayImportModal } from './panels/Modals'
import { importMVR } from './export/console'
import { PowerTable } from './panels/PowerPanel'
import { Boundary } from './panels/Boundary'
import { HousePointsModal, LedSupportModal } from './panels/VenueRigging'
import { StandaloneHoist } from './panels/StandaloneHoist'
import { LedSetupModal } from './panels/LedSetup'
import { CommandPalette, JoinPrompt, ResizePrompt, ShortcutsModal, Welcome, pushRecent } from './panels/Extras'
import { useMeasure } from './views/Viewport3D'
import { CAT, Glyph, type Cat } from './panels/icons'
import { Splash } from './panels/Splash'
import { AutoDesignWizard } from './panels/AutoDesignWizard'
import { SmartLedModal } from './panels/SmartLed'
import { SmartProductionModal } from './panels/SmartProduction'
import { ShowTimelineDock, useTimelineUi } from './panels/ShowTimeline'
import { Box, Cable, Calculator, ChevronRight, Cloud, Copy, FilePlus2, FileText, FolderOpen, Grid3x3, HelpCircle, Info, Import, Keyboard, LayoutTemplate, Lightbulb, Move3d, Projector, Redo2, RotateCw, Ruler, Save, Scan, Search, Send, Settings, ShieldCheck, SlidersHorizontal, Sun, Trash2, Undo2, BoxSelect, Wrench } from 'lucide-react'

const STEP_ICON: Record<string, () => React.ReactElement> = {
  venue: () => <Glyph.deck size={15} />,
  rigging: () => <Glyph.hoist size={15} />,
  truss: () => <Glyph.truss size={15} />,
  lighting: () => <Glyph.moving size={15} />,
  audio: () => <Glyph.array size={15} />,
  led: () => <Grid3x3 size={15} strokeWidth={1.6} />,
  projection: () => <Projector size={15} strokeWidth={1.6} />,
  structural: () => <ShieldCheck size={15} strokeWidth={1.6} />,
  patch: () => <Cable size={15} strokeWidth={1.6} />,
  visualise: () => <SlidersHorizontal size={15} strokeWidth={1.6} />,
  plot: () => <FileText size={15} strokeWidth={1.6} />,
  export: () => <Send size={15} strokeWidth={1.6} />
}
const I = { size: 14, strokeWidth: 1.7 }

// help page section for each step (docs/help/index.html ids)
const HELP_SECTION: Record<string, string> = { venue: 'venue', rigging: 'rigging', truss: 'truss', lighting: 'lighting', audio: 'audio', led: 'led', projection: 'projection', structural: 'structural', patch: 'patch', visualise: 'visualise', plot: 'plot', export: 'export' }

export function App() {
  useFixtureAutoSpecs()
  const [splash, setSplash] = useState<false | 'launch' | 'about'>('launch')
  const [autoDesignOpen, setAutoDesignOpen] = useState(false)
  const [dropboxOpen, setDropboxOpen] = useState(false)
  const timelineOpen = useTimelineUi((u) => u.open)
  const s = useStore()
  const { widths, resize } = usePaneWidths()
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => { document.documentElement.dataset.theme = s.ui.theme === 'system' ? media.matches ? 'dark' : 'light' : s.ui.theme }
    apply(); media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [s.ui.theme])
  const project = s.project
  const userSpeakers = s.library.userSpeakers
  const analysis = useMemo(() => analyse(project, userSpeakers), [project, userSpeakers])
  const upgrades = useMemo(() => new Map(project.objects.flatMap((o) => {
    const upgrade = o.kind === 'hoist' ? motorUpgrade(project, analysis, o) : undefined
    return upgrade ? [[o.id, upgrade] as const] : []
  })), [project, analysis])
  const patch = useMemo(() => checkPatch(project), [project])
  const [mvrChoice, setMvrChoice] = useState<ConsoleUpdateFile>()
  const [preferKnownFixtures, setPreferKnownFixtures] = useState(false)
  const [consoleUpdate, setConsoleUpdate] = useState<ConsoleUpdateFile>()
  const [checkFilter, setCheckFilter] = useState<'both' | 'error' | 'warn'>('both')
  const [showChecks, setShowChecks] = useState(false)
  const [showCheckDetails, setShowCheckDetails] = useState(true)
  const listedChecks = useMemo(() => [...analysis.warnings, ...patch.issues].filter((item) =>
    checkFilter === 'both' ? item.level !== 'info' : item.level === checkFilter), [analysis.warnings, patch.issues, checkFilter])
  const checkMarks = useMemo(() => {
    const marks: Record<string, { level: 'error' | 'warn'; text?: string }> = {}
    if (showChecks) for (const item of listedChecks) {
      if (!item.id || item.level === 'info') continue
      const previous = marks[item.id]
      marks[item.id] = {
        level: previous?.level === 'error' ? 'error' : item.level,
        text: showCheckDetails ? [previous?.text, item.text].filter(Boolean).join('\n') : undefined,
      }
    }
    return marks
  }, [listedChecks, showChecks, showCheckDetails])
  const [update, setUpdate] = useState<{ state: string; version?: string; percent?: number; message?: string } | null>(null)
  const [recovery, setRecovery] = useState<{ file: string; name: string; time: number } | null>(null)

  // ---------- autosave ----------
  useEffect(() => {
    try {
      const a = JSON.parse(localStorage.getItem('openrig-autosave') ?? 'null')
      if (a) useStore.setState({ autosave: { ...useStore.getState().autosave, ...a } })
    } catch {
      /* ignore */
    }
    window.api.autosaveLatest().then((r: { crashed: boolean; pauseImportedModels?: boolean; file: string | null; name?: string; time?: number }) => {
      if (r.pauseImportedModels) useStore.setState({ pauseImportedModels: true })
      if (r.crashed && r.file) setRecovery({ file: r.file, name: r.name ?? '', time: r.time ?? 0 })
    })
  }, [])
  useEffect(() => {
    const a = s.autosave
    try {
      localStorage.setItem('openrig-autosave', JSON.stringify({ enabled: a.enabled, minutes: a.minutes, toFile: a.toFile }))
    } catch {
      /* ignore */
    }
    if (!a.enabled) return
    const t = setInterval(async () => {
      const st = useStore.getState()
      if (!st.dirty || !st.project.objects.length) return
      const data = JSON.stringify(st.project)
      await window.api.autosaveWrite(st.project.name, data)
      if (st.autosave.toFile && st.filePath) {
        await window.api.writeFile(st.filePath, data)
        useStore.setState({ dirty: false })
      }
      useStore.setState({ autosave: { ...useStore.getState().autosave, last: Date.now() } })
    }, Math.max(0.5, a.minutes) * 60000)
    return () => clearInterval(t)
  }, [s.autosave.enabled, s.autosave.minutes, s.autosave.toFile]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- startup: machine profile, user libraries, updates ----------
  useEffect(() => {
    profileMachine().then((m) => {
      useStore.setState({ machine: m })
      if (useStore.getState().tierAuto) useStore.setState({ tier: m.tier, status: `Auto-optimised for this computer: ${m.tier} quality (${m.reasons.join(', ')})` })
    })
    window.api.libLoad('speakers').then((sp) => sp && useStore.setState((st) => ({ library: { ...st.library, userSpeakers: sp } })))
    return window.api.onUpdate((u) => setUpdate(u))
  }, [])

  // ---------- file ----------
  const [closePrompt, setClosePrompt] = useState(false)
  const [closingSave, setClosingSave] = useState(false)
  useEffect(() => window.api.onConfirmClose(() => setClosePrompt(true)), [])
  useEffect(() => {
    window.api.projectDirty(useStore.getState().dirty)
    return useStore.subscribe((state, previous) => {
      if (state.dirty !== previous.dirty) window.api.projectDirty(state.dirty)
    })
  }, [])
  const cancelClose = () => { setClosePrompt(false); window.api.cancelClose() }
  const save = useCallback(async (as = false) => {
    const st = useStore.getState()
    const data = JSON.stringify(st.project, null, 1)
    let path = st.filePath
    if (!path || as) path = await window.api.saveFile(`${st.project.name || 'Show'}.orig`, [{ name: 'OpenRig project', extensions: ['orig'] }], data)
    else await window.api.writeFile(path, data)
    if (path) {
      const current = useStore.getState()
      if (current.project === st.project) useStore.setState({ filePath: path, dirty: false, status: `Saved ${path}` })
      pushRecent(path, st.project.name)
    }
  }, [])
  const open = useCallback(async () => {
    const f = await window.api.openFiles([{ name: 'OpenRig project', extensions: ['orig', 'json'] }])
    if (!f[0]) return
    try {
      const p = JSON.parse(new TextDecoder().decode(f[0].data)) as Project
      if (p.format !== 'openrig-project') throw new Error('Not an OpenRig project')
      useStore.getState().loadProject(p, f[0].path)
      pushRecent(f[0].path, p.name)
      useStore.setState({ status: `Opened ${f[0].name}` })
    } catch (e) {
      useStore.setState({ status: `Could not open: ${e}` })
    }
  }, [])
  const addMvrContents = useCallback(async (file: ConsoleUpdateFile, preferKnown = false) => {
    try {
      const original = useStore.getState().project
      const r = await importMVR(file.data, original)
      if (r.objects.length) await saveRestorePoint(original, 'Before MVR import')
      if (useStore.getState().project !== original) throw new Error('The drawing changed during import. Import the file again.')
      const revisions = new Map(r.types.map((t) => [t.id, useStore.getState().addFixtureType(t)]))
      const known = [...Object.values(original.fixtureTypes), ...useStore.getState().library.gdtfFiles]
      const incoming = new Map(r.types.map((type) => [type.id, type]))
      const objects = r.objects.map((o) => {
        if (o.kind !== 'fixture') return o
        const current = incoming.get(o.typeId)
        if (preferKnown && current) {
          const candidates = new Map(known.filter((type) => (type.gdtfPath || type.renderModel) &&
            sameFixtureModel(current, type)).map((type) => [type.gdtfGuid ?? type.id, type]))
          if (candidates.size === 1) {
            const type = [...candidates.values()][0]
            const mode = fixtureReplacementMode(o, current, type)
            if (mode) return { ...o, typeId: useStore.getState().addFixtureType(type), mode: mode.name }
          }
        }
        return { ...o, typeId: revisions.get(o.typeId) ?? o.typeId }
      })
      useStore.getState().addObjects(objects)
      useStore.setState({ status: `MVR: imported ${r.objects.length} objects${r.skipped ? `, skipped ${r.skipped} without GDTF` : ''}` })
    } catch (e) {
      useStore.setState({ status: `MVR import failed: ${e}` })
    }
  }, [])
  const importMvrFile = useCallback(async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'My Virtual Rig', extensions: ['mvr'] }])
      if (!file) return
      setMvrChoice(file)
    } catch (error) { useStore.getState().setStatus(String(error)) }
  }, [])

  const newProj = useCallback(() => {
    if (!useStore.getState().dirty || confirm('Discard unsaved changes?')) useStore.getState().loadProject(newProject())
  }, [])
  const paletteActions = useMemo(() => ({ save, open, importMvr: importMvrFile, newProject: newProj, autoDesign: () => setAutoDesignOpen(true) }), [save, open, importMvrFile, newProj])

  // ---------- keyboard ----------
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const st = useStore.getState()
      if (e.key === 'F1') {
        e.preventDefault()
        void window.api.openHelp(HELP_SECTION[st.step])
        return
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        st.set({ showPalette: !st.showPalette })
        return
      }
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return
      const step = st.snap || 0.05
      const big = e.shiftKey ? 10 : 1
      if (!mod && st.selection.length && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) {
        e.preventDefault()
        const d = step * big
        const v = st.camView
        // arrows follow the screen: in front/side elevations Up/Down raise and lower
        const map: Record<string, [number, number, number]> =
          v === 'front' ? { ArrowLeft: [-d, 0, 0], ArrowRight: [d, 0, 0], ArrowUp: [0, 0, d], ArrowDown: [0, 0, -d] }
          : v === 'side' ? { ArrowLeft: [0, -d, 0], ArrowRight: [0, d, 0], ArrowUp: [0, 0, d], ArrowDown: [0, 0, -d] }
          : { ArrowLeft: [-d, 0, 0], ArrowRight: [d, 0, 0], ArrowUp: [0, d, 0], ArrowDown: [0, -d, 0] }
        map.PageUp = [0, 0, d]
        map.PageDown = [0, 0, -d]
        st.nudge(...map[e.key])
        return
      }
      if (mod && e.key.toLowerCase() === 'z') (e.preventDefault(), e.shiftKey ? st.redo() : st.undo())
      else if (mod && e.key.toLowerCase() === 'y') (e.preventDefault(), st.redo())
      else if (mod && e.key.toLowerCase() === 's') (e.preventDefault(), save(e.shiftKey))
      else if (mod && e.key.toLowerCase() === 'o') (e.preventDefault(), open())
      else if (mod && e.key.toLowerCase() === 'd') (e.preventDefault(), st.duplicateSelected())
      else if (mod && e.key.toLowerCase() === 'a') (e.preventDefault(), st.select(st.project.objects.map((o) => o.id)))
      else if (e.key === 'Delete' || e.key === 'Backspace') st.removeSelected()
      else if (e.key === 'Escape') {
        if (st.drawingCable) st.set({ drawingCable: false, showTools: 'cables' })
        else if (st.measure) { st.set({ measure: false }); useMeasure.setState({ pts: [] }) }
        else if (st.runTool) st.set({ runTool: undefined })
        else if (st.joinPrompt) st.dismissCorner()
        else if (st.resizePrompt) st.set({ resizePrompt: null })
        else st.set({ placing: undefined, selection: [] })
      }
      else if (mod) return
      else {
        const action = actionForKey(e.key, st.ui.keymap)
        if (action) { e.preventDefault(); action.run(st) }
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [save, open])

  const stepIdx = WORKFLOW.findIndex((w) => w.id === s.step)
  const stepDone = useMemo(() => {
    const has = (k: string) => project.objects.some((o) => o.kind === k)
    const fx = project.objects.filter((o) => o.kind === 'fixture')
    const aErr = analysis.warnings.some((w) => w.level === 'error')
    return {
      venue: project.objects.some((o) => o.kind === 'box') || project.underlays.length > 0,
      rigging: has('hoist'),
      truss: has('truss'),
      lighting: fx.length > 0,
      audio: has('speaker'),
      led: project.objects.some((o) => o.kind === 'box' && o.role === 'screen' && !!o.led),
      projection: project.objects.some((o) => o.kind === 'box' && !!o.projection),
      structural: project.objects.length > 0 && !aErr,
      patch: fx.length > 0 && fx.every((f) => (f as { address: number }).address > 0) && !patch.issues.some((i) => i.level === 'error')
    } as Record<string, boolean>
  }, [project, analysis, patch])
  const errs = analysis.warnings.filter((w) => w.level === 'error').length + patch.issues.filter((i) => i.level === 'error').length
  const warns = analysis.warnings.filter((w) => w.level === 'warn').length + patch.issues.filter((i) => i.level === 'warn').length
  const center = s.step === 'plot' ? 'plot' : s.step === 'patch' ? 'patch' : '3d'

  return (
    <div className="app">
      {splash && <Splash about={splash === 'about'} onClose={() => setSplash(false)} />}
      <div className="topbar">
        <span className="brand">{project.name}{s.dirty ? ' •' : ''}</span>
        <button className="tbtn" onClick={newProj} title="Start a new project"><FilePlus2 {...I} /><span className="tl">New</span></button>
        <button className="tbtn" onClick={open} title="Open project (Cmd/Ctrl+O)"><FolderOpen {...I} /><span className="tl">Open</span></button>
        <button className="tbtn" onClick={() => setDropboxOpen(true)} title="Dropbox projects" aria-label="Dropbox projects"><Cloud {...I} /><span className="tl">Dropbox</span></button>
        <button className="tbtn" onClick={() => save(false)} title="Save (Cmd/Ctrl+S)"><Save {...I} /><span className="tl">Save</span></button>
        <button className="tbtn wide-only" onClick={() => save(true)} title="Save as (Cmd/Ctrl+Shift+S)">Save As</button>
        <button className="tbtn" onClick={importMvrFile} title="Import an MVR scene from Vectorworks, grandMA3, Capture…"><Import {...I} /><span className="tl">Import MVR</span></button>
        <div className="tb-sep" />
        <button className="tbtn" disabled={!s.past.length} onClick={s.undo} title="Undo (Cmd/Ctrl+Z)"><Undo2 {...I} /><span className="tl">Undo</span></button>
        <button className="tbtn" disabled={!s.future.length} onClick={s.redo} title="Redo (Cmd/Ctrl+Shift+Z)"><Redo2 {...I} /><span className="tl">Redo</span></button>
        <div className="tb-sep" />
        <button className="tbtn keep" title="Offline Auto Design Wizard" onClick={() => setAutoDesignOpen(true)}><LayoutTemplate {...I} /><span className="tl">Auto Design</span></button>
        <button className="tbtn keep" title="Smart Production Design" onClick={()=>s.set({showSmartProduction:true})}><LayoutTemplate {...I}/><span className="tl">Smart Design</span></button>
        <button className="tbtn keep" title="Layout Assistant – build a rig step by step" onClick={() => s.set({ showAssistant: true })}><LayoutTemplate {...I} /><span className="tl">Layout Assistant</span></button>
        <button className="tbtn keep" title="Rigging Calculator – bridles, slings, spans, steel" onClick={() => s.set({ showRigCalc: true })}><Calculator {...I} /><span className="tl">Rigging Calculator</span></button>
        <button className="tbtn keep" title="Planning tools – seating, sightlines, motors, power, cameras, noise and more" onClick={() => s.set({ showTools: 'seating-sections' })}><Wrench {...I} /><span className="tl">Tools</span></button>
        <button className="tbtn keep" title="Show paperwork – preflight, issue, drawings, reports, crew paperwork" onClick={() => s.set({ showTools: 'preflight' })}><FileText {...I} /><span className="tl">Paperwork</span></button>
        <div className="spacer" />
        <button className="tbtn search" onClick={() => s.set({ showPalette: true })} title="Command palette (Cmd/Ctrl+K)"><Search {...I} /><span className="tl">Search</span> <kbd>{window.api.platform === 'darwin' ? '⌘K' : 'Ctrl K'}</kbd></button>
        <div className="seg" title="Render mode">
          <button className={s.renderMode === 'wire' ? 'on' : ''} title="Plan – wireframe" onClick={() => s.set({ renderMode: 'wire' })}><Grid3x3 {...I} /><span className="tl">Plan</span></button>
          <button className={s.renderMode === 'white-wireframe' ? 'on' : ''} aria-pressed={s.renderMode === 'white-wireframe'} title="Wireframe on white" onClick={s.showWhiteWireframe}><BoxSelect {...I} /><span className="tl">Wireframe</span></button>
          <button className={s.renderMode === 'shaded' ? 'on' : ''} title="Shaded" onClick={() => s.set({ renderMode: 'shaded' })}><Box {...I} /><span className="tl">Shaded</span></button>
          <button className={s.renderMode === 'render' ? 'on' : ''} title="Render – beams and light" onClick={() => s.set({ renderMode: 'render' })}><Lightbulb {...I} /><span className="tl">Render</span></button>
          <button className={s.renderMode === 'real' ? 'on' : ''} title="Realistic – materials, house light, shadows and haze" onClick={() => s.set({ renderMode: 'real' })}><Sun {...I} /><span className="tl">Realistic</span></button>
        </div>
        <div className="tb-sep" />
        <button className="tbtn" title="Settings" onClick={() => s.set({ showSettings: true })}><Settings {...I} /><span className="tl">Settings</span></button>
        <button className="tbtn" onClick={() => s.set({ showShortcuts: true })} title="Keyboard shortcuts (?)"><Keyboard {...I} /></button>
        <button className="tbtn" onClick={() => void window.api.openHelp(HELP_SECTION[s.step])} title="Help for this step (F1)"><HelpCircle {...I} /></button>
        <button className="tbtn" onClick={() => setSplash('about')} title="About OpenRig Studio – version, licences and notices"><Info {...I} /></button>
      </div>

      <div className="steps">
        {WORKFLOW.map((w, i) => {
          const c = CAT[w.id as Cat]
          const on = s.step === w.id
          const done = stepDone[w.id]
          return (
            <span key={w.id} style={{ display: 'flex', alignItems: 'center' }}>
              <button
                className={`step${on ? ' on' : ''}${done ? ' done' : ''}`}
                style={{ ['--c' as string]: c }}
                title={`Step ${i + 1}: ${w.label}${done ? ' (done)' : ''}`}
                onClick={() => s.set({ step: w.id, placing: undefined, drawingCable: false })}
              >
                <span className="chip">{STEP_ICON[w.id]()}{done && !on && <span className="tick" />}</span>
                <span className="lbl"><small>{i + 1}</small>{w.label}</span>
              </button>
              {i < WORKFLOW.length - 1 && <span className={`rail${done ? ' done' : ''}`} style={{ ['--c' as string]: c }} />}
            </span>
          )
        })}
        <div className="spacer" />
        {stepIdx < WORKFLOW.length - 1 && <span className="next-btn"><button className="btn small primary" title={`Next step: ${WORKFLOW[stepIdx + 1].label}`} onClick={() => s.set({ step: WORKFLOW[stepIdx + 1].id, drawingCable: false })}><span className="tl">Next</span><ChevronRight size={13} /></button></span>}
      </div>

      <div className={"main" + (s.ui.swapPanels ? " swapped" : "")} style={{ gridTemplateColumns: `minmax(0, ${s.ui.leftCollapsed ? 0 : widths.left}px) ${s.ui.leftCollapsed ? 0 : 6}px minmax(160px, 1fr) ${s.ui.rightCollapsed ? 0 : 6}px minmax(0, ${s.ui.rightCollapsed ? 0 : widths.right}px)` }}>
        <div className="left" data-step style={{ ['--step-c' as string]: CAT[s.step as Cat] }}><Boundary name="Step panel"><StepPanel analysis={analysis} /></Boundary></div>
        {!s.ui.leftCollapsed && <PaneResize side="left" flip={s.ui.swapPanels} value={widths.left} resize={(value) => resize('left', value)} />}{s.ui.leftCollapsed && <span />}
        <div className="center">
          {center === '3d' && <Viewbar />}
          <div className="view-area">
            {/* the 3D view stays mounted (paused and hidden) on other steps: unmounting the canvas tore down its label portals mid-render */}
            <div className={center === '3d' ? 'vp-host' : 'vp-host vp-hidden'}><Boundary name="3D view"><Viewport3D analysis={analysis} checkMarks={checkMarks} paused={center !== '3d' && !s.paperworkCaptureIds} /></Boundary></div>
            {center === 'plot' && <Boundary name="Plot"><PlotCenter analysis={analysis} /></Boundary>}
            {center === 'patch' && (s.patchView === 'power' ? <PowerTable /> : <PatchTable />)}
            {s.drawingCable && center === '3d' && <div className="placing-hint">Click equipment or the floor to add cable waypoints. Press Esc to finish.</div>}
            {s.runTool && center === '3d' && <div className="placing-hint">Drag from start to end · Esc to cancel</div>}
            {s.placing && center === '3d' && <div className="placing-hint">Placing: click in the view · Shift-click to place several · Esc to stop</div>}
            {s.measure && center === '3d' && <div className="placing-hint">Measuring: click two points on objects or the floor · Esc to finish</div>}
            {center === '3d' && <JoinPrompt />}
            {center === '3d' && <ResizePrompt />}
            {center === '3d' && <TransformTools />}
            {center === '3d' && !s.joinPrompt && !s.ledSupportWall && !s.placing && s.selection.length === 1 &&
              analysis.standalonePicks[s.selection[0]] && <StandaloneHoist key={s.selection[0]} id={s.selection[0]} picks={analysis.standalonePicks[s.selection[0]]} />}
            {center === '3d' && <Welcome open={open} importMvr={importMvrFile} autoDesign={() => setAutoDesignOpen(true)} />}
          </div>
          {center === '3d' && timelineOpen && <Boundary name="Show timeline"><ShowTimelineDock /></Boundary>}
        </div>
        {!s.ui.rightCollapsed && <PaneResize side="right" flip={s.ui.swapPanels} value={widths.right} resize={(value) => resize('right', value)} />}{s.ui.rightCollapsed && <span />}
        <div className="right">
          <div className="ph">Inspector</div>
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}><Boundary name="Inspector"><Inspector analysis={analysis} /></Boundary></div>
          <div className="ph">Checks <span className={errs ? 'bad' : warns ? 'warn' : 'ok'}>{errs ? `${errs} errors` : warns ? `${warns} warnings` : 'OK'}</span></div>
          <div className="pb warnlist" style={{ flex: 'none', maxHeight: 225 }}>
            <div className="row" style={{ marginBottom: 6 }}>
              <select aria-label="Checks to show" value={checkFilter} onChange={(e) => setCheckFilter(e.target.value as typeof checkFilter)}>
                <option value="both">Errors and warnings</option><option value="error">Errors only</option><option value="warn">Warnings only</option>
              </select>
              <label><input type="checkbox" checked={showChecks} onChange={(e) => {
                setShowChecks(e.target.checked)
                if (e.target.checked && center !== '3d') s.set({ step: 'structural' })
              }} /> On drawing</label>
            </div>
            {showChecks && <label className="chk"><input type="checkbox" checked={showCheckDetails} onChange={(e) => setShowCheckDetails(e.target.checked)} /> Show issue text on hover</label>}
            {!listedChecks.length && <p className="hint" style={{ margin: 0 }}>No matching checks.</p>}
            {listedChecks.map((w, i) => (
              <div key={i} className={`w ${w.level}`} onClick={() => {
                if (!w.id) return
                if (center !== '3d') s.set({ step: 'structural' })
                s.select([w.id])
                setShowChecks(true)
                s.frameSelection()
              }}>{w.text}{checkAdvice(w.text) && <small className="check-advice">{checkAdvice(w.text)}</small>}
                {w.id && w.text.includes('design load exceeds') && upgrades.has(w.id) && <button className="btn small" onClick={(e) => {
                  e.stopPropagation()
                  const id = w.id!
                  const type = upgrades.get(id)!
                  s.commit((p) => {
                    const hoist = p.objects.find((o) => o.id === id)
                    if (hoist?.kind !== 'hoist') return
                    hoist.typeId = type.id
                    hoist.hookHeight = rigStack(hoist)?.hookZ ?? hoist.hookHeight
                  })
                  s.setStatus('Changed motor to ' + type.name + '. Review the revised rigging check.')
                }}>Use {upgrades.get(w.id)!.name}</button>}
                {w.id && w.text.includes('floating projector') && <button className="btn small" onClick={(e) => {
                  e.stopPropagation()
                  s.set({ step: 'projection', selection: [w.id!] })
                }}>Plan projector support</button>}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="status">
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.status}</span>
        {update && (
          <span>
            {update.state === 'available' && `Update ${update.version} found – downloading…`}
            {update.state === 'downloading' && `Downloading update ${Math.round(update.percent ?? 0)}%`}
            {update.state === 'manual' && <>Update {update.version} available · <a className="btn small primary" href="https://github.com/catalyst-91/OpenRig-Studio/releases/latest" target="_blank" rel="noreferrer">Download Mac installer</a></>}
            {update.state === 'verifying' && `macOS is verifying update ${update.version}…`}
            {update.state === 'error' && <span title={update.message}>Update could not be installed · <a href="https://github.com/catalyst-91/OpenRig-Studio/releases/latest" target="_blank" rel="noreferrer">GitHub Releases</a></span>}
            {update.state === 'ready' && <>Update {update.version} ready · <button className="btn small primary" onClick={() => window.api.updateInstall()}>Restart to update</button></>}
          </span>
        )}
        {s.autosave.enabled && s.autosave.last && <span>Autosaved {new Date(s.autosave.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
        {s.pauseImportedModels && <button className="btn small" onClick={() => useStore.setState({ pauseImportedModels: false })}>Imported 3D models paused · Resume</button>}
        {project.activeVariant && <span>Variant {project.variants?.find((v) => v.id === project.activeVariant)?.name}</span>}
        <span>{project.objects.length} objects</span>
        <span>Flown {analysis.totals.flownKg.toFixed(0)} kg</span>
        <span className={errs ? 's-bad' : warns ? 's-warn' : 's-ok'}>{errs ? `${errs} errors` : warns ? `${warns} warnings` : 'Checks OK'}</span>
      </div>

      {dropboxOpen && <DropboxProjects onClose={() => setDropboxOpen(false)} />}
      {recovery && (
        <div className="modal-back">
          <div className="modal" style={{ width: 460 }}>
            <div className="modal-h">Recover unsaved work?</div>
            <div className="modal-b">
              <p>OpenRig Studio didn't close properly last time. An autosave of <b>{recovery.name}</b> from {new Date(recovery.time).toLocaleString()} is available.</p>
              {s.pauseImportedModels && <p>Imported 3D models are paused after the memory crash. You can resume them from the status bar.</p>}
            </div>
            <div className="modal-f">
              <button className="btn" onClick={() => window.api.autosaveOpenFolder()}>Show autosaves</button>
              <div className="row" style={{ flex: 'none' }}>
                <button className="btn" onClick={() => { setRecovery(null); window.api.autosaveClean() }}>Discard</button>
                <button className="btn primary" onClick={async () => {
                  const d = await window.api.readFile(recovery.file)
                  useStore.getState().loadProject(JSON.parse(new TextDecoder().decode(d)))
                  useStore.setState({ dirty: true, status: 'Recovered from autosave. Use Save As to keep it.' })
                  setRecovery(null)
                }}>Recover</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {autoDesignOpen && <AutoDesignWizard onClose={() => setAutoDesignOpen(false)} />}
      {s.showAssistant && <AssistantModal />}
      {s.showRigCalc && <RigCalcModal analysis={analysis} />}
      <DrawRunPrompt />
      {closePrompt && <Modal title="Save changes before closing?" onClose={() => { if (!closingSave) cancelClose() }}>
        <p>{project.name} has unsaved changes.</p>
        <div className="btns">
          <button className="btn primary" disabled={closingSave} onClick={async () => {
            setClosingSave(true)
            try {
              await save()
              if (!useStore.getState().dirty) window.api.confirmClose()
            } catch (error) { s.setStatus('Save failed. ' + (error as Error).message) }
            finally { setClosingSave(false) }
          }}>Save and close</button>
          <button className="btn" disabled={closingSave} onClick={cancelClose}>Cancel</button>
          <button className="btn danger" disabled={closingSave} onClick={() => window.api.confirmClose()}>Discard changes</button>
        </div>
      </Modal>}
      {s.showSettings && <SettingsModal />}
      {s.showVenueTemplates && <VenueTemplates />}
      {mvrChoice && <Modal title="Open MVR in this project" onClose={() => setMvrChoice(undefined)}>
        <p>{mvrChoice.name}</p>
        <label className="chk"><input type="checkbox" checked={preferKnownFixtures} onChange={(e) => setPreferKnownFixtures(e.target.checked)} /> Use matching local GDTF or fixture geometry</label>
        <div className="btns">{project.objects.length > 0 && <button className="btn primary" onClick={() => {
          setConsoleUpdate(mvrChoice); setMvrChoice(undefined); s.set({ showConsoleCompare: true })
        }}>Preview updates to existing fixtures</button>}
        <button className="btn" onClick={() => { const file = mvrChoice; setMvrChoice(undefined); void addMvrContents(file, preferKnownFixtures) }}>Add file contents as new objects</button></div>
      </Modal>}
      {s.showConsoleCompare && <ConsoleCompare incoming={consoleUpdate} onClose={() => setConsoleUpdate(undefined)} />}
      {s.showTools && <ShowTools />}
      {s.showExport && <PdfExportModal analysis={analysis} />}
      {s.showUnderlay && <UnderlayImportModal />}
      {s.showSmartLed && <SmartLedModal />}
      {s.showSmartProduction && <SmartProductionModal onWizard={()=>setAutoDesignOpen(true)}/>}
      {s.ledSetup && <LedSetupModal />}
      {s.ledSupportWall && <LedSupportModal key={s.ledSupportWall} wallId={s.ledSupportWall} />}
      {s.showHousePoints && <HousePointsModal />}
      {s.showShortcuts && <ShortcutsModal />}
      <CommandPalette actions={paletteActions} />
    </div>
  )
}
