import { wallOutline } from '../engine/venueFurniture'
import { FURNITURE } from '../library/furniture'
import { STAGE_OBJECTS } from '../library/stageObjects'
import { createStageObject } from './StageLibrary'
import { VenueEvidence } from './VenueEvidence'
import { useState } from 'react'
import { calibrateVenueSheet, nearbyReviewedPoint, venueMarkKinds, type DrawingPoint, type VenueDrawingMark, type VenueMarkKind } from '../engine/venueDrawing'
import { makeBox, uid, useStore } from '../lib/store'
import type { Underlay } from '../lib/types'
import { Field, MM, Num } from './ui'

const markColours: Record<VenueMarkKind, string> = { 'rig-point': '#df7128', 'lighting-bar': '#447eea', pa: '#11828d', projector: '#8b51c6', screen: '#2e8e55', chair: '#b65729', table: '#a04786', control: '#d9a400' }
type ClickPurpose = 'pick' | 'add' | 'move' | 'calibrate' | 'walls'

export function VenueDrawingReview() {
  const { project, commit, set, venueDrawingId } = useStore()
  const sheets = project.underlays.filter((u) => u.venueDrawing || (u.kind === 'pdf' && u.image && u.widthM && u.heightM))
  const [id, setId] = useState(sheets.find((u) => u.id === venueDrawingId)?.id ?? sheets.at(-1)?.id ?? '')
  const underlay = sheets.find((u) => u.id === id)
  const activate = (u: Underlay, fn: (sheet: Underlay, draft: typeof project) => void) => commit((p) => {
    const sheet = p.underlays.find((v) => v.id === u.id)
    if (sheet) { sheet.venueDrawing ??= { marks: [] }; fn(sheet, p) }
  })
  return <section className="section"><h4>Interpret venue drawings</h4>
    <p className="hint">Review each inferred symbol on its source drawing. Confirm the scale and align the sheets before adding locations to the project. Click to mark equipment that uses a different symbol or appears only in a scan.</p>
    <Field label="Drawing sheet"><select value={id} onChange={(e) => setId(e.target.value)}>
      <option value="">Choose imported PDF</option>{sheets.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </select></Field>
    {underlay ? <Review key={id} sheet={underlay} update={(fn) => activate(underlay, fn)} align={() => set({ showTools: 'align', alignUnderlayId: id })} />
      : <button className="btn" onClick={() => set({ showTools: null, showUnderlay: true })}>Import PDF drawing…</button>}
  </section>
}

function Review({ sheet, update, align }: {
  sheet: Underlay
  update: (fn: (s: Underlay, p: ReturnType<typeof useStore.getState>['project']) => void) => void
  align: () => void
}) {
  const [kind, setKind] = useState<VenueMarkKind>('screen')
  const [mode, setMode] = useState<ClickPurpose>('pick')
  const [filter, setFilter] = useState<VenueMarkKind | ''>('')
  const [selected, setSelected] = useState('')
  const [tape, setTape] = useState<DrawingPoint[]>([])
  const [length, setLength] = useState(0)
  const [height, setHeight] = useState(0)
  const [capacity, setCapacity] = useState(0)
  const [status, setStatus] = useState('')
  const [wallShape, setWallShape] = useState<'rectangle' | 'oval' | 'trace'>('rectangle')
  const [wallPicks, setWallPicks] = useState<DrawingPoint[]>([])
  const [roomWidth, setRoomWidth] = useState(0)
  const [roomDepth, setRoomDepth] = useState(0)
  const [wallHeight, setWallHeight] = useState(0)
  const [wallThickness, setWallThickness] = useState(.15)
  const [reviewFurniture, setReviewFurniture] = useState(false)
  const [peek, setPeek] = useState<number>(-1)
  const data = sheet.venueDrawing
  const elevation = sheet.venueEvidence?.kind === 'elevation'
  const record = sheet.venueEvidence && ['fixture-schedule', 'distro', 'load-report', 'electrical'].includes(sheet.venueEvidence.kind)
  const marks = data?.marks ?? []
  const current = marks.find((m) => m.id === selected)
  const furniture = (m: VenueDrawingMark) => m.kind === 'chair' || m.kind === 'table'
  const visible = marks.filter((m) => (!filter || m.kind === filter) && (reviewFurniture || !furniture(m)))
  const [wallA, wallB] = wallPicks
  const sizedCorners = wallShape !== 'trace' && wallA && wallB ? (() => {
    const centre = { x: (wallA.x + wallB.x) / 2, y: (wallA.y + wallB.y) / 2 }
    const x = (roomWidth || Math.abs(wallA.x - wallB.x)) / 2
    const y = (roomDepth || Math.abs(wallA.y - wallB.y)) / 2
    return [{ x: centre.x - x, y: centre.y - y }, { x: centre.x + x, y: centre.y + y }]
  })() : wallPicks
  const perimeter = wallOutline(sizedCorners, wallShape)
  const width = sheet.widthM ?? 1, pageHeight = sheet.heightM ?? 1
  const project = useStore((s) => s.project)
  const imported = !!data?.wallsAdded || marks.some((m) => m.imported) || !!sheet.rigPoints?.some((p) => p.selected)
  const choose = (mark: VenueDrawingMark) => { setSelected(mark.id); setHeight(0); setCapacity(0); setStatus(''); setMode('pick') }
  const changeMark = (change: Partial<VenueDrawingMark>) => update((u) => {
    const row = u.venueDrawing?.marks.find((mark) => mark.id === selected)
    if (row && !row.imported) Object.assign(row, change)
  })
  const confirmScale = () => {
    try {
      update((u) => {
        if (tape.length === 2) calibrateVenueSheet(u, tape[0], tape[1], length)
        else u.venueDrawing!.scaleConfirmed = true
      })
      setMode('pick'); setTape([]); setStatus('Drawing scale confirmed.')
    } catch (e) { setStatus((e as Error).message) }
  }
  const addToProject = (input: VenueDrawingMark[], z = height) => {
    if (!data?.scaleConfirmed || elevation || record) return
    let count = 0, duplicates = 0
    update((u, p) => {
      for (const mark of input) {
        const row = u.venueDrawing?.marks.find((m) => m.id === mark.id)
        if (!row || row.imported) continue
        const angle = u.rotation * Math.PI / 180
        const x = u.offset.x + row.x * Math.cos(angle) - row.y * Math.sin(angle)
        const y = u.offset.y + row.x * Math.sin(angle) + row.y * Math.cos(angle)
        if (row.kind === 'rig-point') {
          if (!(height > 0 && capacity > 0) || !Number.isFinite(height) || !Number.isFinite(capacity)) continue
          if (nearbyReviewedPoint(p, u, row)) { duplicates++; continue }
          ;(u.rigPoints ??= []).push({ id: uid(), x: row.x, y: row.y, label: row.label,
            source: row.source === 'label' ? 'label' : 'symbol', maxKg: capacity, heightM: height, selected: true })
        } else if (row.kind === 'control') {
          // the operator position: a row of clothed 6 ft tables for the consoles, laid along the drawn box
          if (p.objects.some((o) => o.kind === 'box' && o.venueMarker?.kind === 'control' && Math.hypot(o.pos.x - x, o.pos.y - y) < 1.5)) { duplicates++; continue }
          const desk = STAGE_OBJECTS.find((o) => o.name === 'Production desk')!
          const length = Math.max(desk.size.x, row.width ?? desk.size.x)
          const n = Math.max(1, Math.min(6, Math.round(length / desk.size.x)))
          const deg = u.rotation + (row.angle ?? 0), r = deg * Math.PI / 180
          for (let i = 0; i < n; i++) {
            const along = (i - (n - 1) / 2) * desk.size.x
            const table = createStageObject(p, desk, { x: x + Math.cos(r) * along, y: y + Math.sin(r) * along })
            table.name = n > 1 ? `${row.label} table ${i + 1}` : `${row.label} table`
            table.rot.z = deg
            table.venueMarker = { underlayId: u.id, markId: row.id, kind: 'control' }
            p.objects.push(table)
          }
        } else {
          if (p.objects.some((o) => o.kind === 'box' && o.venueMarker?.kind === row.kind &&
            Math.hypot(o.pos.x - x, o.pos.y - y) < .12 &&
            (o.venueMarker.underlayId !== u.id || o.venueMarker.markId === row.id))) { duplicates++; continue }
          const isBar = row.kind === 'lighting-bar', isScreen = row.kind === 'screen'
          const chair = row.kind === 'chair' ? FURNITURE.find((preset) => preset.name === 'Chair') : undefined
          const diameter = row.width && row.width >= .7 && row.width <= 3 ? row.width : 1.5
          const size = chair?.size ?? (row.kind === 'table' ? { x: diameter, y: diameter, z: .76 } : { x: row.width ?? (isScreen ? 1.5 : .35), y: isBar || isScreen ? .08 : .35, z: isBar ? .08 : isScreen ? row.height ?? .85 : .25 })
          const box = makeBox(row.label, { x, y, z: Math.max(0, Number.isFinite(z) ? z : 0) || size.z / 2 }, size, isScreen ? 'screen' : 'set', markColours[row.kind], furniture(row) ? 'Venue furniture' : 'Venue equipment')
          if (chair) box.furnitureParts = chair.parts
          if (row.kind === 'table') box.shape = 'cylinder'
          box.rot.z = u.rotation + (row.angle ?? 0)
          box.venueMarker = { underlayId: u.id, markId: row.id, kind: row.kind }
          if (!p.layers.some((l) => l.name === box.layer)) p.layers.push({ name: box.layer, visible: true, color: '#447eea' })
          p.objects.push(box)
        }
        row.imported = true
        count++
      }
    })
    setStatus(count + ' locations added.' + (duplicates ? ' ' + duplicates + ' matching locations already exist.' : ''))
  }
  const addWalls = () => {
    if (!data?.scaleConfirmed || perimeter.length < 3 || !(wallHeight > 0 && wallThickness > 0)) return
    update((u, p) => {
      u.venueDrawing!.wallsAdded = true
      const a = u.rotation * Math.PI / 180
      const layer = 'Venue walls'
      if (!p.layers.some((l) => l.name === layer)) p.layers.push({ name: layer, visible: true, color: '#8e929b' })
      perimeter.forEach((from, i) => {
        const to = perimeter[(i + 1) % perimeter.length]
        const length = Math.hypot(to.x - from.x, to.y - from.y)
        if (length < .05) return
        const x = (from.x + to.x) / 2, y = (from.y + to.y) / 2
        const box = makeBox('Venue wall ' + (i + 1), {
          x: u.offset.x + x * Math.cos(a) - y * Math.sin(a),
          y: u.offset.y + x * Math.sin(a) + y * Math.cos(a),
          z: wallHeight / 2
        }, { x: length + wallThickness / 2, y: wallThickness, z: wallHeight }, 'set', '#8e929b', layer)
        box.rot.z = u.rotation + Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI
        p.objects.push(box)
      })
    })
    setWallPicks([]); setMode('pick'); setStatus('Walls added to the Venue walls layer.')
  }
  const clickPlan = (e: React.MouseEvent<SVGSVGElement>) => {
    const matrix = e.currentTarget.getScreenCTM()
    if (!matrix || mode === 'pick') return
    const raw = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const at = { x: raw.x - width / 2, y: pageHeight / 2 - raw.y }
    if (mode === 'walls') {
      setWallPicks((prev) => wallShape !== 'trace' && prev.length >= 2 ? [at] : [...prev, at])
      return
    }
    if (mode === 'calibrate') {
      setWallPicks([])
      setTape((prev) => prev.length >= 2 ? [at] : [...prev, at])
      return
    }
    if (mode === 'move') { changeMark(at); setMode('pick'); return }
    const mark: VenueDrawingMark = { id: uid(), ...at, kind, label: venueMarkKinds[kind] + ' ' + (marks.filter((m) => m.kind === kind).length + 1), source: 'manual' }
    update((u) => { u.venueDrawing!.marks.push(mark) })
    choose(mark)
  }
  if (record) return <>
    <VenueEvidence sheet={sheet} />
    {sheet.image && <details className="section"><summary>View source sheet</summary><img src={sheet.image} alt="Source PDF sheet" style={{ width: '100%' }} /></details>}
  </>
  const rows = visible.filter((m) => m.kind !== 'rig-point' && !m.imported && !furniture(m))
  const furnitureRows = visible.filter((m) => furniture(m) && !m.imported)
  return <>
    <VenueEvidence sheet={sheet} />
    {elevation && <p className="hint">The vertical axis is elevation. Read screen dimensions here and mark its location on a plan sheet before adding it to the layout.</p>}
    <div className="btns">
      <button className="btn" disabled={imported || elevation} onClick={align}>Align to venue coordinates…</button>
      <button className="btn" disabled={imported} onClick={() => { setMode('calibrate'); setTape([]); setStatus('Click the two endpoints of a known dimension.') }}>Pick scale endpoints</button>
      {data?.bar && <button className="btn" disabled={imported} onClick={() => {
        setTape([data.bar!.from, data.bar!.to]); setMode('pick'); setStatus('Enter the total distance printed on the detected scale bar.')
      }}>Use detected scale bar ({data.bar.divisions} divisions)</button>}
      <button className="btn" disabled={!!data?.scaleConfirmed} onClick={() => { setTape([]); setMode('pick')
        update((u) => { u.venueDrawing!.scaleConfirmed = true }); setStatus('Current drawing scale confirmed.') }}>Confirm current scale</button>
    </div>
    {tape.length === 2 && <div className="btns"><Field label="Known distance"><MM value={length} onChange={setLength} /></Field>
      <button className="btn primary" disabled={!(length > 0) || imported} onClick={confirmScale}>Apply measured scale</button></div>}
    <ScaleCheck sheet={sheet} imported={imported} peek={peek} setPeek={setPeek} onDone={(msg) => { setTape([]); setMode('pick'); setStatus(msg) }} update={update} />
    <p>{data?.scaleConfirmed ? `Drawing scale confirmed${data.scale ? ` (1:${Math.round(data.scale.ratio)})` : ''}.` : 'Confirm the scale before adding locations.'} {marks.length} candidates · {width.toFixed(2)} × {pageHeight.toFixed(2)} m sheet.</p>
    <div className="btns">
      <Field label="Show"><select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
        <option value="">All types</option>{Object.entries(venueMarkKinds).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></Field>
      <Field label="Manual mark type"><select value={kind} onChange={(e) => setKind(e.target.value as VenueMarkKind)}>{Object.entries(venueMarkKinds).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></Field>
      <button className="btn" onClick={() => { setMode('add'); setStatus('Click the equipment symbol on the drawing.'); setFilter(''); if (kind === 'chair' || kind === 'table') setReviewFurniture(true) }}>Mark location on sheet</button>
    </div>
    {!elevation && <>
      <label className="chk"><input type="checkbox" checked={reviewFurniture} onChange={(e) => setReviewFurniture(e.target.checked)} />
        Show furniture symbols ({marks.filter(furniture).length})</label>
      <details className="section">
        <summary>Build room walls</summary>
        <p className="hint">Confirm scale first. Pick opposite bounds for a rectangle or oval. Enter printed width and depth to size it around the picked centre. Trace the wall corners for an irregular room.</p>
        {!!sheet.venueEvidence?.dimensionsM?.length && <p className="hint">Dimensions found on this sheet: {sheet.venueEvidence.dimensionsM.map((m) => m + ' m').join(' · ')}. Check what each annotation measures.</p>}
        <div className="cols2">
          <Field label="Room outline"><select value={wallShape} onChange={(e) => {
            setWallShape(e.target.value as typeof wallShape); setWallPicks([]); setRoomWidth(0); setRoomDepth(0)
          }}><option value="rectangle">Rectangle</option><option value="oval">Oval</option><option value="trace">Trace perimeter</option></select></Field>
          <Field label="Wall height"><MM value={wallHeight} onChange={setWallHeight} /></Field>
          <Field label="Wall thickness"><MM value={wallThickness} onChange={setWallThickness} /></Field>
          {wallShape !== 'trace' && <>
            <Field label="Room width (0 = measured)"><MM value={roomWidth} onChange={(value) => setRoomWidth(Math.max(0, value))} /></Field>
            <Field label="Room depth (0 = measured)"><MM value={roomDepth} onChange={(value) => setRoomDepth(Math.max(0, value))} /></Field>
          </>}
        </div>
        <div className="btns">
          <button className="btn" disabled={!data?.scaleConfirmed} onClick={() => { setMode('walls'); setWallPicks([]) }}>Pick wall outline on sheet</button>
          <button className="btn" disabled={!wallPicks.length} onClick={() => setWallPicks((points) => points.slice(0, -1))}>Undo point</button>
          <button className="btn primary" disabled={!data?.scaleConfirmed || perimeter.length < 3 || !(wallHeight > 0 && wallThickness > 0)} onClick={addWalls}>Add previewed walls</button>
        </div>
      </details>
    </>}
    <svg className="sheet-preview" aria-label="Imported drawing with review markers" viewBox={`0 0 ${width} ${pageHeight}`}
      style={{ display: 'block', width: '100%', minWidth: 400, cursor: mode === 'pick' ? 'default' : 'crosshair' }} onClick={clickPlan}>
      {sheet.image && <image href={sheet.image} width={width} height={pageHeight} />}
      {perimeter.length > 0 && <polygon points={perimeter.map((p) => `${p.x + width / 2},${pageHeight / 2 - p.y}`).join(' ')}
        fill="none" stroke="#a40044" strokeWidth={width / 400} pointerEvents="none" />}
      {wallPicks.map((p, i) => <circle key={i} cx={p.x + width / 2} cy={pageHeight / 2 - p.y}
        r={width / 200} fill="#a40044" pointerEvents="none" />)}
      {tape.length === 2 && <line x1={tape[0].x + width / 2} y1={pageHeight / 2 - tape[0].y} x2={tape[1].x + width / 2} y2={pageHeight / 2 - tape[1].y}
        stroke="#f09726" strokeWidth={width / 280} />}
      {(() => {
        const info = data?.scale
        const c = info && !data?.scaleConfirmed ? (peek >= 0 ? info.candidates[peek] : info.candidates.find((k) => k.agrees && k.from)) : undefined
        if (!c?.from || !c.to) return null
        const a = { x: c.from.x + width / 2, y: pageHeight / 2 - c.from.y }, b = { x: c.to.x + width / 2, y: pageHeight / 2 - c.to.y }
        return <g pointerEvents="none"><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#18c964" strokeWidth={width / 260} strokeOpacity={0.85} />
          {[a, b].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={width / 220} fill="#18c964" />)}</g>
      })()}
      {tape.map((pt, i) => <circle key={i} cx={pt.x + width / 2} cy={pageHeight / 2 - pt.y} r={width / 160} fill="#f09726"/>)}
      {visible.map((mark) => {
        const x = mark.x + width / 2, y = pageHeight / 2 - mark.y
        const colour = markColours[mark.kind]
        return <g key={mark.id} onClick={(e) => { if (mode === 'pick') { e.stopPropagation(); choose(mark) } }}
          style={{ cursor: mode === 'pick' ? 'pointer' : 'inherit' }}>
          {mark.kind === 'screen' && mark.width && mark.height && elevation && <rect x={x - mark.width / 2} y={y - mark.height / 2}
            width={mark.width} height={mark.height} fill="none" stroke={colour} strokeWidth={width / 500} />}
          {mark.kind === 'lighting-bar' && mark.width && <line x1={x - mark.width / 2} x2={x + mark.width / 2} y1={y} y2={y}
            transform={`rotate(${-(mark.angle ?? 0)} ${x} ${y})`} stroke={colour} strokeWidth={width / 330} />}
          {mark.kind === 'chair' ? <rect x={x - width / 440} y={y - width / 440} width={width / 220} height={width / 220}
            rx={width / 1500} fill={mark.imported ? '#fff' : colour} stroke={selected === mark.id ? '#e40040' : '#fff'} strokeWidth={width / 900}><title>{mark.label}</title></rect>
            : <circle cx={x} cy={y} r={mark.kind === 'table' ? (mark.width ?? width / 75) / 2 : width / 180} fill={mark.imported ? '#fff' : colour} stroke={selected === mark.id ? '#e40040' : '#fff'}
            strokeWidth={width / 550}><title>{mark.label}</title></circle>}
        </g>
      })}
    </svg>
    <Field label="Review location"><select value={selected} onChange={(e) => {
      const mark = marks.find((m) => m.id === e.target.value)
      if (mark) choose(mark)
    }}><option value="">Select a marker</option>{visible.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.source}{m.imported ? ' · added' : ''}</option>)}</select></Field>
    {current && <>
      <p>{venueMarkKinds[current.kind]} · {current.source === 'label' ? 'Approximate label position' : current.source === 'symbol' ? 'Drawing symbol candidate' : 'Manually marked'}</p>
      {!current.imported && <>
        <div className="cols2">
          <Field label="Location name"><input value={current.label} onChange={(e) => changeMark({ label: e.target.value })} /></Field>
          <Field label="Location type"><select value={current.kind} onChange={(e) => { setHeight(0); setCapacity(0); changeMark({ kind: e.target.value as VenueMarkKind }) }}>
            {Object.entries(venueMarkKinds).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
          </select></Field>
          {current.kind === 'screen' && <>
            <Field label="Screen width"><MM value={current.width ?? 0} onChange={(width) => changeMark({ width: width > 0 ? width : undefined })}/></Field>
            <Field label="Screen height"><MM value={current.height ?? 0} onChange={(height) => changeMark({ height: height > 0 ? height : undefined })}/></Field>
          </>}
          {current.kind === 'rig-point' && !elevation ? <>
            <Field label="Confirmed roof height"><MM value={height} onChange={setHeight}/></Field>
            <Field label="Confirmed maximum permitted load"><Num value={capacity} unit="kg" min={0} onChange={setCapacity}/></Field>
          </> : <Field label="Reference height (optional)"><MM value={height} onChange={setHeight}/></Field>}
        </div>
        <div className="btns">
          <button className="btn" onClick={() => { setMode('move'); setStatus('Click the correct symbol position on the drawing.') }}>Move marker on sheet</button>
          {!elevation && <button className="btn primary" disabled={!data?.scaleConfirmed || (current.kind === 'rig-point' && (!(height > 0) || !(capacity > 0)))}
            onClick={() => addToProject([current])}>Add reviewed location</button>}
        </div>
      </>}
    </>}
    {!elevation && <button className="btn" disabled={!data?.scaleConfirmed || !rows.length} onClick={() => addToProject(rows, 0)}>Add visible equipment references</button>}
    {!elevation && reviewFurniture && <button className="btn" disabled={!data?.scaleConfirmed || !furnitureRows.length}
      onClick={() => addToProject(furnitureRows, 0)}>Add visible furniture symbols ({furnitureRows.length})</button>}
    <p className="hint">The equipment batch button adds only equipment references. Rigging points need individual load and height confirmation. For a reference bar, PA, projector or screen, choose the real equipment and settings separately.</p>
    {status && <p role="status">{status}</p>}
  </>
}


const METHOD: Record<string, string> = { dimension: 'dimension', 'scale-bar': 'scale bar', ratio: 'printed ratio' }
/** Shows the scale found on import and lets the user confirm it, pick another reading, or measure by hand. */
function ScaleCheck({ sheet, imported, peek, setPeek, onDone, update }: {
  sheet: Underlay; imported: boolean; peek: number; setPeek: (i: number) => void; onDone: (msg: string) => void
  update: (fn: (s: Underlay, p: ReturnType<typeof useStore.getState>['project']) => void) => void
}) {
  const info = sheet.venueDrawing?.scale
  if (!info || sheet.venueDrawing?.scaleConfirmed) return null
  const best = info.applied === 'detected' ? info.candidates.find((c) => c.agrees && c.method === 'dimension') ?? info.candidates.find((c) => c.agrees) : undefined
  const support = info.candidates.filter((c) => c.agrees && c !== best)
  const others = info.candidates.filter((c) => !c.agrees)
  const use = (i: number) => {
    const c = info.candidates[i]
    try {
      update((u) => {
        // rescale so this reading is exact: a measured span when there is one, otherwise the ratio itself
        if (c.from && c.to && c.lengthM) calibrateVenueSheet(u, c.from, c.to, c.lengthM)
        else calibrateVenueSheet(u, { x: 0, y: 0 }, { x: 1, y: 0 }, c.ratio / u.venueDrawing!.scale!.ratio)
      })
      setPeek(-1); onDone(`Scale set from the ${METHOD[c.method]} ${c.label} (1:${Math.round(c.ratio)}) and confirmed.`)
    } catch (e) { onDone((e as Error).message) }
  }
  const tone = info.confidence === 'high' ? '#18c964' : info.confidence === 'medium' ? '#d9a400' : '#e0663a'
  return <div className="scale-check" style={{ borderColor: tone }}>
    {best ? <>
      <p><b>Scale detected: 1:{Math.round(info.ratio)}</b> <span className="pill" style={{ background: tone }}>{info.confidence} confidence</span></p>
      <p className="hint">From the {METHOD[best.method]} <b>{best.label}</b>{support.length ? <> · agrees with {support.map((c) => `${METHOD[c.method]} ${c.label}`).join(', ')}</> : ' · no second reading to cross-check'}.{info.ocr ? ' Some labels were read from outlined text.' : ''} The green line on the sheet shows what was measured.</p>
      <div className="btns">
        <button className="btn primary" disabled={imported} onClick={() => update((u) => { u.venueDrawing!.scaleConfirmed = true })}>Confirm scale</button>
      </div>
    </> : <>
      <p><b>No reliable scale found</b> <span className="pill" style={{ background: tone }}>using 1:{Math.round(info.entered)} from import</span></p>
      <p className="hint">Use <b>Pick scale endpoints</b> on a known dimension, or choose one of the readings below if it looks right.</p>
    </>}
    {others.length > 0 && <details open={!best}><summary>{best ? 'Other readings' : 'Possible readings'} ({others.length})</summary>
      {others.map((c) => { const i = info.candidates.indexOf(c); return <div key={i} className="scale-alt" onMouseEnter={() => setPeek(i)} onMouseLeave={() => setPeek(-1)}>
        <span>{METHOD[c.method]} <b>{c.label}</b> → 1:{Math.round(c.ratio)}</span>
        <button className="btn small" disabled={imported} onClick={() => use(i)}>Use this</button>
      </div> })}
    </details>}
  </div>
}
