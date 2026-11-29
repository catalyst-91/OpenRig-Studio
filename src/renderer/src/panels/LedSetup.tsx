import { LedCabinetMap } from './LedCabinetMap'
import { ledBend, ledOutlineMask } from '../engine/led'
import { sharedLedTiming } from '../engine/ledCanvas'
import { LedSharedCanvas } from './LedSharedCanvas'
// LED setup: pick the panel, processing and rigging, then drag data and power cables across the
// panels to set the run order. Runs that break the panel's data (pixels per port at the chosen bit
// depth / frame rate) or power (link-through / circuit) limits are flagged as you draw.
import { useMemo, useRef, useState } from 'react'
import { uid, useStore } from '../lib/store'
import type { BoxObj, LedConfig, LedRun } from '../lib/types'
import { Modal, Field, Num, UtilBar, mmTxt } from './ui'
import { LED_PANELS } from '../library/power'
import { LED_PROCESSORS } from '../library/db/led'
import { autoRuns, cellRC, copyLedCabling, elecOf, ledBuild, runColour, type LedBuild } from '../engine/led'
import { Cable, Plug, Grid3x3, Wand2, Trash2, Eraser, AlertTriangle } from 'lucide-react'

import { offerLedSupport } from './VenueRigging'
import { CustomLedHardware, LedConnections } from './LedConnections'

type Mode = 'data' | 'power' | 'panels' | 'ports'

export function LedSetupModal() {
  const id = useStore((s) => s.ledSetup)
  const set = useStore((s) => s.set)
  const objects = useStore((s) => s.project.objects)
  const power = useStore((s) => s.project.power)
  const update = useStore((s) => s.updateObj)
  const walls = useMemo(() => objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'screen' && !o.projection), [objects])
  const o = walls.find((w) => w.id === id) ?? walls[0]
  const [mode, setMode] = useState<Mode>('data')
  const [copyFrom, setCopyFrom] = useState('')
  const [copyMessage, setCopyMessage] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraftState] = useState<LedRun[] | null>(null) // runs while dragging
  const pendingHidden = useRef<Set<number> | null>(null)
  const draftRef = useRef<LedRun[] | null>(null) // same, readable between renders (fast drags)
  const setDraft = (d: LedRun[] | null) => { draftRef.current = d; setDraftState(d) }
  const drag = useRef<{ runId: string; hidden?: boolean; last?: number } | null>(null)
  const elec = elecOf(power)
  const close = () => set({ ledSetup: null })

  if (!o) return <Modal title="LED setup" onClose={close}><p className="hint">Add a screen in Venue & Stage first.</p></Modal>
  const led: LedConfig = o.led ?? { panelId: LED_PANELS[0].id }
  const controller = led.canvasLeader ? walls.find((wall) => wall.id === led.canvasLeader && wall.led && !wall.led.canvasLeader) : undefined
  const b = ledBuild({ ...o, led: controller ? { ...led, ...sharedLedTiming(controller) } : led }, elec)!
  const setLed = (patch: Partial<LedConfig>) => update(o.id, { led: { ...led, ...patch } })

  const applyOutline = (shape: Parameters<typeof ledOutlineMask>[2]) => {
    const hidden = ledOutlineMask(b.cols, b.rows, shape, b.widthM, b.heightM)
    if (hidden.length === b.cols * b.rows) {
      setCopyMessage('Use a larger grid or smaller cabinets for this outline.')
      return
    }
    setLed({ hidden, dataRuns: undefined, powerRuns: undefined, portRoutes: undefined, canvasPortRoutes: undefined })
    setSel(null)
    setCopyMessage('Applied the outline and regenerated the cable runs. Undo restores the previous layout.')
  }

  const copyCabling = (mirror: boolean) => {
    const source = walls.find((wall) => wall.id === copyFrom && wall.id !== o.id)
    const build = source && ledBuild(source, elec)
    if (!build) return
    const cables = copyLedCabling(build, b, mirror)
    if (!cables) {
      setCopyMessage('Choose a wall with the same number of panel rows and columns.')
      return
    }
    setLed(cables)
    setSel(null)
    setCopyMessage(`${mirror ? 'Mirrored' : 'Copied'} data and power runs from ${source.name}.`)
  }
  const duplicateWall = () => {
    const copy = structuredClone(o)
    copy.id = uid()
    copy.name = `${o.name} copy`
    const angle = o.rot.z * Math.PI / 180
    copy.pos.x += Math.cos(angle) * (o.size.x + 0.5)
    copy.pos.y += Math.sin(angle) * (o.size.x + 0.5)
    copy.led = { ...structuredClone(led), canvasLeader: undefined, canvasPortRoutes: undefined }
    useStore.getState().addObjects([copy])
    set({ ledSetup: copy.id })
    setSel(null)
    setCopyFrom(o.id)
    setCopyMessage('')
    offerLedSupport(copy)
  }
  const kind = mode === 'power' ? 'power' : 'data'
  const checks = kind === 'data' ? b.dataRuns : b.powerRuns
  const runs: LedRun[] = draft ?? checks.map((c) => c.run)
  const key = kind === 'data' ? 'dataRuns' : 'powerRuns'
  const limit = kind === 'data' ? b.dataLimit : b.powerLimit

  // grid geometry
  const W = 700, H = 440
  const cell = Math.max(10, Math.min(56, Math.floor(Math.min(W / b.cols, H / b.rows))))
  const gw = cell * b.cols, gh = cell * b.rows
  const centre = (i: number) => { const { r, c } = cellRC(i, b.cols); return [c * cell + cell / 2, r * cell + cell / 2] as const }
  const hidden = new Set(led.hidden ?? [])
  const owner = new Map<number, number>()
  runs.forEach((r, k) => r.cells.forEach((c) => owner.set(c, k)))

  const cellAt = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * (gw + 2) - 1, y = ((e.clientY - rect.top) / rect.height) * (gh + 2) - 1
    const c = Math.floor(x / cell), r = Math.floor(y / cell)
    if (c < 0 || r < 0 || c >= b.cols || r >= b.rows) return -1
    return r * b.cols + c
  }

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = cellAt(e)
    if (i < 0) return
    try { (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId) } catch { /* synthetic pointer */ }
    if (mode === 'panels') {
      const hide = !hidden.has(i)
      drag.current = { runId: '', hidden: hide, last: i }
      togglePanel(i, hide)
      return
    }
    if (hidden.has(i)) return
    let next = runs.map((r) => ({ ...r, cells: [...r.cells] }))
    const selRun = next.find((r) => r.id === sel)
    let target: LedRun
    if (selRun && (selRun.cells[selRun.cells.length - 1] === i || !selRun.cells.length)) target = selRun // carry on the selected cable
    else {
      // start a new cable from this panel
      const prefix = kind === 'data' ? 'D' : 'P'
      let k = 1
      while (next.some((r) => r.id === `${prefix}${k}`)) k++
      target = { id: `${prefix}${k}`, name: `${prefix}${k}`, cells: [] }
      next.push(target)
    }
    next = next.map((r) => (r.id === target.id ? r : { ...r, cells: r.cells.filter((c) => c !== i) }))
    const t = next.find((r) => r.id === target.id)!
    if (!t.cells.includes(i)) t.cells.push(i)
    drag.current = { runId: t.id }
    setSel(t.id)
    setDraft(next)
  }
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return
    const i = cellAt(e)
    if (i < 0) return
    if (mode === 'panels') { if (drag.current.last !== i) { drag.current.last = i; togglePanel(i, !!drag.current.hidden) } return }
    const cur = draftRef.current
    if (hidden.has(i) || !cur) return
    const t = cur.find((r) => r.id === drag.current!.runId)
    if (!t) return
    const last = t.cells[t.cells.length - 1]
    if (i === last) return
    if (t.cells[t.cells.length - 2] === i) { // dragging back: undo the last link
      setDraft(cur.map((r) => (r.id === t.id ? { ...r, cells: r.cells.slice(0, -1) } : r)))
      return
    }
    if (t.cells.includes(i)) return
    setDraft(cur.map((r) => (r.id === t.id ? { ...r, cells: [...r.cells, i] } : { ...r, cells: r.cells.filter((c) => c !== i) })))
  }
  const up = () => {
    if (drag.current && mode !== 'panels' && draftRef.current) setLed({ [key]: draftRef.current.filter((r) => r.cells.length) })
    drag.current = null
    pendingHidden.current = null
    setDraft(null)
  }
  const togglePanel = (i: number, hide: boolean) => {
    const h = pendingHidden.current ?? new Set(hidden)
    if (hide) h.add(i)
    else h.delete(i)
    pendingHidden.current = h
    setLed({ hidden: [...h], dataRuns: led.dataRuns?.map((r) => ({ ...r, cells: r.cells.filter((c) => !h.has(c)) })), powerRuns: led.powerRuns?.map((r) => ({ ...r, cells: r.cells.filter((c) => !h.has(c)) })) })
  }

  const fill = (by: 'col' | 'row', start: 'tl' | 'bl' | 'tr' | 'br') => {
    setLed({ [key]: autoRuns(b, limit, kind, by, start), ...(kind === 'data' ? { portRoutes: undefined } : {}) })
    setSel(null)
  }
  const renameRun = (rid: string, name: string) => setLed({ [key]: runs.map((r) => (r.id === rid ? { ...r, name } : r)) })
  const deleteRun = (rid: string) => {
    const portRoutes = { ...led.portRoutes }
    if (kind === 'data') delete portRoutes[rid]
    setLed({ [key]: runs.filter((r) => r.id !== rid), portRoutes })
  }

  return (
    <Modal title="LED setup" wide onClose={close}
      footer={<><span className="hint" style={{ marginRight: 'auto' }}>Drag across panels to lay a cable. Start on the last panel of the selected run to extend it. Drag back to undo a link.</span><button className="btn primary" onClick={close}>Done</button></>}>
      <div className="led-setup">
        <div className="led-side">
          {walls.length > 1 && (
            <Field label="Screen">
              <select value={o.id} onChange={(e) => { set({ ledSetup: e.target.value }); setSel(null); setCopyFrom(''); setCopyMessage('') }}>
                {walls.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
          )}
          <button className="btn small" onClick={duplicateWall}>Duplicate wall</button>
          {walls.some((wall) => wall.id !== o.id && wall.led) && <div className="section">
            <Field label="Copy cables from">
              <select value={copyFrom} onChange={(e) => { setCopyFrom(e.target.value); setCopyMessage('') }}>
                <option value="">Choose a wall</option>
                {walls.filter((wall) => wall.id !== o.id && wall.led).map((wall) => <option key={wall.id} value={wall.id}>{wall.name}</option>)}
              </select>
            </Field>
            <div className="btns">
              <button className="btn small" disabled={!copyFrom} onClick={() => copyCabling(false)}>Copy cables</button>
              <button className="btn small" disabled={!copyFrom} onClick={() => copyCabling(true)}>Mirror left/right</button>
            </div>
            {copyMessage && <p className="hint" role="status">{copyMessage}</p>}
          </div>}
          {controller && <p className="hint">Timing and ports follow {controller.name}.</p>}
          <Field label="Panel">
            <select value={led.panelId} onChange={(e) => setLed({ panelId: e.target.value, bendDeg: undefined, panelW: undefined, panelH: undefined, maxW: undefined, avgW: undefined, kg: undefined, rigId: undefined, dataRuns: undefined, powerRuns: undefined, hidden: undefined, portRoutes: undefined })}>
              {!LED_PANELS.some((p) => p.id === led.panelId) && <option value={led.panelId}>{b.panel.name} · project spec</option>}
              {[...new Set(LED_PANELS.map((p) => p.maker))].map((m) => (
                <optgroup key={m} label={m}>{LED_PANELS.filter((p) => p.maker === m).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pitch} mm</option>)}</optgroup>
              ))}
            </select>
          </Field>
          <Field label="Processor">
            <select value={b.proc.id} disabled={!!controller} onChange={(e) => {
              const processor = LED_PROCESSORS.find((item) => item.id === e.target.value)
              setLed({ processorId: e.target.value, portRoutes: undefined,
                ...(processor?.supportedDepths && !processor.supportedDepths.includes(b.bitDepth) ? { bitDepth: processor.supportedDepths[0] } : {}),
                ...(processor?.maxFps && b.fps > processor.maxFps ? { fps: processor.maxFps } : {}) })
            }}>
              {LED_PROCESSORS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          {b.proc.notes && <p className="hint">{b.proc.notes}</p>}
          <Field label="Bit depth">
            <div className="seg">
              {([8, 10, 12] as const).map((d) => <button key={d} disabled={!!controller || !!b.proc.supportedDepths && !b.proc.supportedDepths.includes(d)} className={b.bitDepth === d ? 'on' : ''} onClick={() => setLed({ bitDepth: d })}>{d}-bit</button>)}
            </div>
          </Field>
          <Field label="Frame rate">
            <select value={b.fps} disabled={!!controller} onChange={(e) => setLed({ fps: Number(e.target.value) })}>
              {[24, 25, 30, 50, 60, 100, 120].filter((f) => f <= (b.proc.maxFps ?? 120) || f === b.fps).map((f) => <option key={f} value={f}>{f} Hz</option>)}
            </select>
          </Field>
          <Field label="Mount">
            <div className="seg">
              {(['flown', 'ground', 'floor'] as const).map((m) => <button key={m} className={b.mount === m ? 'on' : ''} onClick={() => {
                if (m === b.mount) return
                setLed({ mount: m, rigId: undefined })
                if (m === 'flown') offerLedSupport({ ...o, led: { ...led, mount: m, rigId: undefined } })
              }}>{m === 'flown' ? 'Flown' : m === 'ground' ? 'Ground' : 'Floor'}</button>)}
            </div>
          </Field>
          <Field label="Rigging">
            <select value={b.rig?.id ?? ''} onChange={(e) => setLed({ rigId: e.target.value })}>
              {!b.rig && <option value="">Select hardware</option>}
              {b.rigOptions.filter((r) => (b.mount === 'flown' ? ['hang-bar', 'flying-frame'] : b.mount === 'ground' ? ['ground-stack'] : ['floor-frame']).includes(r.kind)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          {b.panel.type === 'flex' && b.panel.curve && <Field label="Bend per cabinet">
            <Num value={ledBend(o, b.cols)} min={Math.max(b.panel.curve[0], -360 / b.cols)} max={Math.min(b.panel.curve[1], 360 / b.cols)}
              step={b.panel.bendStep ?? 1} unit="°" onChange={(angle) => {
                const step = b.panel.bendStep ?? 1
                setLed({ bendDeg: Math.round(angle / step) * step })
              }} />
          </Field>}
          <CustomLedHardware key={o.id} led={led} build={b} setLed={setLed} />

          {b.panel.sourceUrl && <a href={b.panel.sourceUrl} target="_blank" rel="noreferrer">Cabinet specifications ↗</a>}
          <Summary b={b} />
        </div>

        <div className="led-main">
          <div className="led-tools">
            <div className="seg">
              <button className={mode === 'data' ? 'on' : ''} onClick={() => { setMode('data'); setSel(null) }}><Cable size={13} /> Data</button>
              <button className={mode === 'power' ? 'on' : ''} onClick={() => { setMode('power'); setSel(null) }}><Plug size={13} /> Power</button>
              <button className={mode === 'panels' ? 'on' : ''} onClick={() => setMode('panels')}><Grid3x3 size={13} /> Panels</button>
              <button className={mode === 'ports' ? 'on' : ''} onClick={() => { setMode('ports'); setSel(null) }}>Ports</button>
            </div>
            {mode !== 'panels' && mode !== 'ports' && (
              <>
                <span className="led-lim">Max {limit} panels per {kind} run</span>
                <div className="btns" style={{ marginLeft: 'auto' }}>
                  <button className="btn small" title="Columns, snaking from the bottom left" onClick={() => fill('col', 'bl')}><Wand2 size={13} /> Fill by columns</button>
                  <button className="btn small" title="Columns, snaking from the top left (flown walls)" onClick={() => fill('col', 'tl')}>from top</button>
                  <button className="btn small" title="Rows, snaking from the bottom left" onClick={() => fill('row', 'bl')}>by rows</button>
                  <button className="btn small" title="Remove every run and draw your own" onClick={() => { setLed({ [key]: [], ...(kind === 'data' ? { portRoutes: undefined } : {}) }); setSel(null) }}><Eraser size={13} /> Clear</button>
                </div>
              </>
            )}
            {mode === 'panels' && <>
              <span className="led-lim">Click or drag to leave panels out</span>
              <div className="btns">
                <button className="btn small" onClick={() => applyOutline('rectangle')}>Rectangle</button>
                <button className="btn small" onClick={() => applyOutline('triangle')}>Triangle</button>
                <button className="btn small" onClick={() => applyOutline('circle')}>Circle</button>
              </div>
            </>}
          </div>

          {mode === 'ports' ? <><LedSharedCanvas wall={o} /><LedCabinetMap wall={{ ...o, led }} />{!led.canvasLeader && <LedConnections key={o.id} led={led} build={b} setLed={setLed} />}</> : <>
          <div className="led-canvas">
            <svg viewBox={`-1 -1 ${gw + 2} ${gh + 2}`} width={gw + 2} height={gh + 2} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ touchAction: 'none' }}>
              {Array.from({ length: b.cols * b.rows }, (_, i) => {
                const { r, c } = cellRC(i, b.cols)
                const k = owner.get(i)
                const off = hidden.has(i)
                const col = k != null && mode !== 'panels' ? runColour(kind, k) : undefined
                const over = k != null && checks[k]?.over && !draft
                return (
                  <g key={i}>
                    <rect x={c * cell + 1} y={r * cell + 1} width={cell - 2} height={cell - 2} rx={2}
                      className={`led-cell${off ? ' off' : ''}`}
                      style={col ? { fill: col, fillOpacity: runs[k!]?.id === sel ? 0.42 : 0.22, stroke: over ? 'var(--bad)' : col, strokeWidth: over ? 2 : 1 } : undefined} />
                  </g>
                )
              })}
              {mode !== 'panels' && runs.map((r, k) => {
                if (!r.cells.length) return null
                const col = runColour(kind, k)
                const pts = r.cells.map(centre)
                const [sx, sy] = pts[0]
                return (
                  <g key={r.id} className="led-run" onPointerDown={() => setSel(r.id)}>
                    <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={col} strokeWidth={r.id === sel ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />
                    {pts.slice(1).map(([x, y], j) => {
                      const [px, py] = pts[j]
                      const a = Math.atan2(y - py, x - px)
                      const mx = (x + px) / 2, my = (y + py) / 2
                      return <path key={j} d={`M${mx - 4 * Math.cos(a) + 3 * Math.sin(a)},${my - 4 * Math.sin(a) - 3 * Math.cos(a)} L${mx + 3 * Math.cos(a)},${my + 3 * Math.sin(a)} L${mx - 4 * Math.cos(a) - 3 * Math.sin(a)},${my - 4 * Math.sin(a) + 3 * Math.cos(a)}`} fill="none" stroke={col} strokeWidth={1.5} />
                    })}
                    <circle cx={sx} cy={sy} r={Math.min(9, cell / 3)} fill={col} />
                    {cell >= 22 && <text x={sx} y={sy + 3.5} textAnchor="middle" className="led-run-lbl">{r.name.slice(0, 3)}</text>}
                    {cell >= 30 && r.cells.slice(1).map((c, j) => { const [x, y] = centre(c); return <text key={c} x={x + cell / 2 - 4} y={y - cell / 2 + 11} textAnchor="end" className="led-seq">{j + 2}</text> })}
                  </g>
                )
              })}
            </svg>
          </div>

          {mode !== 'panels' && (
            <div className="led-runs">
              {checks.length === 0 && <p className="hint">No runs yet – drag across the panels, or use Fill.</p>}
              {(draft ? draft.map((r) => ({ run: r, count: r.cells.length, util: r.cells.length / limit, over: r.cells.length > limit, jumps: 0, pixels: r.cells.length * b.pxPerPanel, watts: r.cells.length * b.maxPer, amps: 0 })) : checks).map((c, k) => (
                <div key={c.run.id} className={`led-run-row${c.run.id === sel ? ' sel' : ''}${c.over ? ' over' : ''}`} onClick={() => setSel(c.run.id)}>
                  <i style={{ background: runColour(kind, k) }} />
                  <input className="led-run-name" value={c.run.name} onChange={(e) => renameRun(c.run.id, e.target.value)} onClick={(e) => e.stopPropagation()} title={kind === 'data' ? 'Processor port, e.g. P1 A' : 'Circuit or distro way, e.g. L1-03'} />
                  <span className="n">{c.count}/{limit}</span>
                  <div className="u"><UtilBar u={c.util} /></div>
                  <span className="d">{kind === 'data' ? `${(c.pixels / 1000).toFixed(0)}k px` : `${(c.watts / 1000).toFixed(2)} kW · ${(c.watts / (elec.voltage * elec.pf)).toFixed(1)} A`}</span>
                  {c.over && <AlertTriangle size={13} className="bad" />}
                  {c.jumps > 0 && <span className="pill warn" title="Consecutive panels that aren't neighbours">{c.jumps} jump</span>}
                  <button className="x" title="Delete run" onClick={(e) => { e.stopPropagation(); deleteRun(c.run.id) }}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          )}
          <p className="hint led-why">{kind === 'data' ? b.dataWhy : b.powerWhy}. {(kind === 'data' ? b.dataAuto : b.powerAuto) ? 'Runs shown are worked out automatically until you draw your own.' : ''}</p>
          </>}
        </div>
      </div>
    </Modal>
  )
}

function Summary({ b }: { b: LedBuild }) {
  const warn = b.warnings
  return (
    <div className="led-sum">
      <div className="kv">
        <span>Build</span><span>{b.cols} × {b.rows}{b.n !== b.cols * b.rows ? ` (${b.n} panels)` : ` = ${b.n}`}</span>
        <span>Size</span><span>{mmTxt(b.widthM)} × {mmTxt(b.heightM)}</span>
        <span>Resolution</span><span>{b.resW} × {b.resH} px</span>
        <span>Port capacity</span><span>{(b.portPx / 1000).toFixed(0)}k px</span>
        <span>Data</span><span>{b.dataRuns.length} runs · {b.ports} ports · {b.processors} × {b.proc.name.split(' (')[0]}</span>
        <span>Power</span><span>{(b.maxW / 1000).toFixed(2)} kW max · {(b.avgW / 1000).toFixed(2)} avg</span>
        <span>Current</span><span>{b.ampsMax.toFixed(1)} A single-phase · {b.ampsPerPhase.toFixed(1)} A/phase on 3φ</span>
        <span>Power runs</span><span>{b.powerRuns.length}</span>
        <span>Weight</span><span>{b.totalKg.toFixed(0)} kg ({b.panelKg.toFixed(0)} panels + {b.rigKg.toFixed(0)} rigging + {b.cableKg.toFixed(0)} cable)</span>
        {b.mount === 'flown' && <><span>Hanging</span><span>{b.bars.length} bars · {b.hang.length} points · max {Math.max(0, ...b.hang.map((h) => h.kg)).toFixed(0)} kg/point</span></>}
        {!!b.maxHigh && Number.isFinite(b.maxHigh) && <><span>Max height</span><span>{b.maxHigh} panels on this rigging</span></>}
      </div>
      {warn.length > 0 && <ul className="led-warn">{warn.slice(0, 8).map((w, i) => <li key={i}><AlertTriangle size={12} /> {w}</li>)}{warn.length > 8 && <li>…and {warn.length - 8} more</li>}</ul>}
      {b.panel.approx && <p className="hint">Panel, processor and rigging figures are typical – check the manufacturer's manual.</p>}
    </div>
  )
}

