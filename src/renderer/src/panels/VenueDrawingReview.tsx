import { wallOutline } from '../engine/venueFurniture'
import { FURNITURE } from '../library/furniture'
import { STAGE_OBJECTS } from '../library/stageObjects'
import { createStageObject } from './StageLibrary'
import { VenueEvidence } from './VenueEvidence'
import { useRef, useState } from 'react'
import { maskFromDataUrl, outlineAt } from '../library/roomDetect'
import { pointInPolygon, type InkMask } from '../engine/roomOutline'
import type { DrawingOutline } from '../engine/venueDrawing'
import type { Project } from '../lib/types'
import { calibrateVenueSheet, shareSheetScale, siblingSheets, nearbyReviewedPoint, venueMarkKinds, type DrawingPoint, type VenueDrawingMark, type VenueMarkKind } from '../engine/venueDrawing'
import { makeBox, uid, useStore } from '../lib/store'
import type { Underlay } from '../lib/types'
import { Field, MM, Num } from './ui'
import { HEIGHT_LABEL, noteHeight, type HeightKind } from '../engine/sheetNotes'
import { buildLectern, buildSeating, DEFAULT_STAGE_HEIGHT, isSeatingMark } from './venueScene'

const markColours: Record<VenueMarkKind, string> = { 'rig-point': '#df7128', 'lighting-bar': '#447eea', pa: '#11828d', projector: '#8b51c6', screen: '#2e8e55', chair: '#b65729', table: '#a04786', control: '#d9a400', bar: '#b5651d', buffet: '#c48f2c', 'dance-floor': '#7c5cd6', 'photo-booth': '#d6489b', door: '#5f8f3a', 'long-table': '#a04786', lectern: '#c9a227' }
/** Library items laid in a row along a labelled area. */
const ROWS: Partial<Record<VenueMarkKind, string>> = { control: 'Production desk', bar: 'Bar counter 3 m', buffet: 'Buffet station' }
type ClickPurpose = 'pick' | 'add' | 'move' | 'calibrate' | 'walls' | 'room' | 'stage'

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
  const furniture = (m: VenueDrawingMark) => m.kind === 'chair' || m.kind === 'table' || m.kind === 'long-table'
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
  const choose = (mark: VenueDrawingMark) => { setSelected(mark.id); setHeight(mark.heightM ?? 0); setCapacity(mark.maxKg ?? 0); setStatus(''); setMode('pick') }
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
        if (isSeatingMark(row)) {
          // realistic chairs and tables, turned to their table or the stage
          if (buildSeating(p, u, [row]).added) count++; else duplicates++
          continue
        }
        if (row.kind === 'lectern') {
          if (buildLectern(p, u, stageHeightFor(p, u)).placed) count++
          continue
        }
        const angle = u.rotation * Math.PI / 180
        const x = u.offset.x + row.x * Math.cos(angle) - row.y * Math.sin(angle)
        const y = u.offset.y + row.x * Math.sin(angle) + row.y * Math.cos(angle)
        if (row.kind === 'rig-point') {
          if (!(height > 0 && capacity > 0) || !Number.isFinite(height) || !Number.isFinite(capacity)) continue
          if (nearbyReviewedPoint(p, u, row)) { duplicates++; continue }
          ;(u.rigPoints ??= []).push({ id: uid(), x: row.x, y: row.y, label: row.label,
            source: row.source === 'label' ? 'label' : 'symbol', maxKg: capacity, heightM: height, selected: true })
        } else if (ROWS[row.kind] || row.kind === 'photo-booth' || row.kind === 'dance-floor') {
          // operator positions and catering: a row of library items laid along the drawn box
          if (p.objects.some((o) => o.kind === 'box' && o.venueMarker?.markId === row.id) ||
            p.objects.some((o) => o.kind === 'box' && o.venueMarker?.kind === row.kind && Math.hypot(o.pos.x - x, o.pos.y - y) < 1.5)) { duplicates++; continue }
          const deg = u.rotation + (row.angle ?? 0), r = deg * Math.PI / 180
          const marker = { underlayId: u.id, markId: row.id, kind: row.kind }
          if (row.kind === 'dance-floor') {
            const floor = makeBox(row.label, { x, y, z: .015 }, { x: row.width ?? 6, y: row.height ?? 6, z: .03 }, 'set', '#8a6440', 'Venue furniture')
            floor.material = 'wood'; floor.rot.z = deg; floor.venueMarker = marker
            if (!p.layers.some((l) => l.name === floor.layer)) p.layers.push({ name: floor.layer, visible: true, color: '#447eea' })
            p.objects.push(floor)
          } else {
            const item = STAGE_OBJECTS.find((o) => o.name === (row.kind === 'photo-booth' ? 'Photo booth' : ROWS[row.kind]))!
            const length = Math.max(item.size.x, row.width ?? item.size.x)
            const n = row.kind === 'photo-booth' ? 1 : Math.max(1, Math.min(6, Math.round(length / item.size.x)))
            // AV desks go inside the room: slide the row in from a wall it overlaps
            let sx = 0, sy = 0
            const room = u.venueDrawing?.room?.outline
            if (room && row.kind === 'control') {
              const la = (row.angle ?? 0) * Math.PI / 180, hw = n * item.size.x / 2, hd = item.size.y / 2 + .3
              const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([cx, cy]) => ({ x: row.x + cx * Math.cos(la) - cy * Math.sin(la), y: row.y + cx * Math.sin(la) + cy * Math.cos(la) }))
              const c = room.reduce((acc, q) => ({ x: acc.x + q.x / room.length, y: acc.y + q.y / room.length }), { x: 0, y: 0 })
              const dx = c.x - row.x, dy = c.y - row.y, dl = Math.hypot(dx, dy) || 1
              for (let t = 0; t <= 4; t += .05) {
                if (corners.every((q) => pointInPolygon({ x: q.x + dx / dl * t, y: q.y + dy / dl * t }, room))) {
                  const ra = u.rotation * Math.PI / 180, lx = dx / dl * t, ly = dy / dl * t
                  sx = lx * Math.cos(ra) - ly * Math.sin(ra); sy = lx * Math.sin(ra) + ly * Math.cos(ra)
                  break
                }
              }
            }
            for (let i = 0; i < n; i++) {
              const along = (i - (n - 1) / 2) * item.size.x
              const obj = createStageObject(p, item, { x: x + sx + Math.cos(r) * along, y: y + sy + Math.sin(r) * along })
              obj.name = n > 1 ? `${row.label} ${i + 1}` : row.label
              obj.rot.z = deg
              obj.venueMarker = marker
              p.objects.push(obj)
            }
          }
        } else if (row.kind === 'screen' && row.boxed !== undefined) {
          // a screen drawn in plan: the long side is its width, 16:9, bottom edge at 1.2 m
          if (p.objects.some((o) => o.kind === 'box' && o.venueMarker?.markId === row.id)) { duplicates++; continue }
          const w = Math.max(1, row.width ?? 3.66), h = w * 9 / 16
          const allNotes = p.underlays.map((o) => o.venueDrawing?.notes)
          const bottom = allNotes.map((n) => noteHeight(n, 'screen-bottom')).find((v) => v != null)
          const top = allNotes.map((n) => noteHeight(n, 'screen-top')).find((v) => v != null)
          const z0 = bottom ?? (top != null && top - h > 0.3 ? top - h : 1.2)
          const screen = makeBox(row.label, { x, y, z: z0 + h / 2 }, { x: w, y: .08, z: h }, 'screen', markColours.screen, 'Venue equipment')
          screen.rot.z = u.rotation + (row.angle ?? 0)
          screen.venueMarker = { underlayId: u.id, markId: row.id, kind: 'screen' }
          if (!p.layers.some((l) => l.name === screen.layer)) p.layers.push({ name: screen.layer, visible: true, color: '#447eea' })
          p.objects.push(screen)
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
    update((u, p) => { u.venueDrawing!.wallsAdded = true; buildWalls(p, u, perimeter, wallHeight, wallThickness, false, u.venueDrawing!.marks.filter((m) => m.kind === 'door' && !m.imported)) })
    setWallPicks([]); setMode('pick'); setStatus('Walls added to the Venue walls layer.')
  }
  const maskRef = useRef<{ id: string; mask: InkMask } | null>(null)
  const detectAt = async (at: DrawingPoint, kind: 'room' | 'stage') => {
    if (!sheet.image || !sheet.widthM || !sheet.heightM) return
    setStatus('Tracing the outline…')
    try {
      if (maskRef.current?.id !== sheet.id) maskRef.current = { id: sheet.id, mask: await maskFromDataUrl(sheet.image) }
      const clear = kind === 'room' ? marks.filter(furniture).map((m) => ({ x: m.x, y: m.y, r: m.kind === 'table' ? (m.width ?? 1.8) / 2 + 1.2 : m.kind === 'long-table' ? Math.min(2.5, Math.max(m.width ?? 0, m.height ?? 0) / 2 + 0.8) : undefined })) : []
      const found = outlineAt(maskRef.current.mask, { widthM: sheet.widthM, heightM: sheet.heightM }, at, kind, clear)
      if (!found) { setStatus(kind === 'room' ? 'No closed room outline around that point. Click further inside the room, or trace the walls by hand.' : 'No closed outline around that point. Click inside the stage outline.'); return }
      update((u) => { u.venueDrawing![kind] = { ...found, label: kind === 'stage' ? u.venueDrawing!.stage?.label : undefined } })
      setStatus(kind === 'room' ? 'Room outline traced. Check it on the sheet, then add the walls.' : 'Stage outline traced. Check it on the sheet, then add the stage.')
    } catch (e) { setStatus('Could not read the sheet image: ' + String(e)) }
    setMode('pick')
  }
  const clickPlan = (e: React.MouseEvent<SVGSVGElement>) => {
    const matrix = e.currentTarget.getScreenCTM()
    if (!matrix || mode === 'pick') return
    const raw = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const at = { x: raw.x - width / 2, y: pageHeight / 2 - raw.y }
    if (mode === 'room' || mode === 'stage') { void detectAt(at, mode); return }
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
  const rows = visible.filter((m) => m.kind !== 'rig-point' && m.kind !== 'door' && !m.imported && !furniture(m))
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
    {!elevation && <RoomCheck sheet={sheet} update={update} pickMode={(m) => { setMode(m); setStatus(m === 'room' ? 'Click inside the room on the sheet.' : 'Click inside the stage outline on the sheet.') }} onDone={setStatus} />}
    {!elevation && <SeatingCheck sheet={sheet} update={update} onDone={setStatus} />}
    <TitleCheck sheet={sheet} onDone={setStatus} />
    <SheetNotesCheck sheet={sheet} />
    <ShareScale sheet={sheet} onDone={setStatus} />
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
      {data?.legend && <rect x={data.legend.box.x0 + width / 2} y={pageHeight / 2 - data.legend.box.y1} width={data.legend.box.x1 - data.legend.box.x0} height={data.legend.box.y1 - data.legend.box.y0}
        fill="#8e929b" fillOpacity={.08} stroke="#8e929b" strokeWidth={width / 600} strokeDasharray={`${width / 200} ${width / 300}`} pointerEvents="none" />}
      {(data?.secondary ?? []).filter((o) => !o.added).map((o, i) => <polygon key={'sec' + i} points={o.outline.map((p) => `${p.x + width / 2},${pageHeight / 2 - p.y}`).join(' ')}
        fill="#3fae6a" fillOpacity={.12} stroke="#3fae6a" strokeWidth={width / 500} strokeDasharray={`${width / 150} ${width / 300}`} pointerEvents="none" />)}
      {([['room', '#2f8cff', .07], ['stage', '#f08a24', .28]] as const).map(([key, colour, fill]) => {
        const o = data?.[key]
        return o && !o.added ? <polygon key={key} points={o.outline.map((p) => `${p.x + width / 2},${pageHeight / 2 - p.y}`).join(' ')}
          fill={colour} fillOpacity={fill} stroke={colour} strokeWidth={width / 380} strokeLinejoin="round" pointerEvents="none" /> : null
      })}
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
          {!elevation && mark.boxed !== undefined && mark.width && mark.height && <rect x={x - mark.width / 2} y={y - mark.height / 2}
            width={mark.width} height={mark.height} transform={`rotate(${-(mark.angle ?? 0)} ${x} ${y})`} fill={colour} fillOpacity={mark.imported ? .05 : .22}
            stroke={colour} strokeWidth={width / 500} strokeDasharray={mark.boxed ? undefined : `${width / 200} ${width / 300}`} />}
          {mark.kind === 'door' && mark.width && (() => {
            const r = -(mark.angle ?? 0) * Math.PI / 180, hw = mark.width / 2, sw = (mark.swing ?? 1)
            const ax = x - Math.cos(r) * hw, ay = y - Math.sin(r) * hw, bx = x + Math.cos(r) * hw, by = y + Math.sin(r) * hw
            const leaf = (mark.leaves ?? 1) === 2 ? hw : mark.width
            const nx = Math.sin(r) * sw * leaf, ny = -Math.cos(r) * sw * leaf
            return <g pointerEvents="none"><line x1={ax} y1={ay} x2={bx} y2={by} stroke={colour} strokeWidth={width / 260} strokeLinecap="round" />
              <line x1={ax} y1={ay} x2={ax + nx} y2={ay + ny} stroke={colour} strokeWidth={width / 700} />
              {(mark.leaves ?? 1) === 2 && <line x1={bx} y1={by} x2={bx + nx} y2={by + ny} stroke={colour} strokeWidth={width / 700} />}</g>
          })()}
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
        {current.kind === 'rig-point' && (current.maxKg || current.heightM) && <p className="hint">Printed on the sheet: {[current.maxKg && current.maxKg + ' kg', current.heightM && current.heightM.toFixed(2) + ' m'].filter(Boolean).join(', ')}. Check against the venue's rigging plan before confirming.</p>}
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


const METHOD: Record<string, string> = { dimension: 'dimension', 'scale-bar': 'scale bar', ratio: 'printed ratio', furniture: 'furniture sizes' }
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
    {info.applied === 'sheet' ? <>
      <p><b>Scale 1:{Math.round(info.ratio)}</b> <span className="pill" style={{ background: '#18c964' }}>from a matching sheet</span></p>
      <p className="hint">Taken from <b>{info.fromSheet}</b>, which has the same page size in this PDF set. Check a known dimension before confirming.</p>
      <div className="btns"><button className="btn primary" disabled={imported} onClick={() => update((u) => { u.venueDrawing!.scaleConfirmed = true })}>Confirm scale</button></div>
    </> : best ? <>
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


/** Walls along a closed outline, with openings and leaves for the doors drawn on it.
 * `inner`: the outline is the inside face, so walls sit outside it. Returns the wall and door counts. */
function buildWalls(p: Project, u: Underlay, outline: DrawingPoint[], height: number, thickness: number, inner: boolean, doors: VenueDrawingMark[] = [],
  opts: { layer?: string; colour?: string; name?: string; avoid?: DrawingPoint[][] } = {}) {
  const a = u.rotation * Math.PI / 180
  const layer = opts.layer ?? 'Venue walls', wallColour = opts.colour ?? '#8e929b', wallName = opts.name ?? 'Venue wall'
  if (!p.layers.some((l) => l.name === layer)) p.layers.push({ name: layer, visible: true, color: wallColour })
  // edges that run along a wall already built (a corridor beside the hall) are skipped
  const nearBuilt = (q: DrawingPoint) => (opts.avoid ?? []).some((poly) => poly.some((s0, k) => {
    const s1 = poly[(k + 1) % poly.length], L = Math.hypot(s1.x - s0.x, s1.y - s0.y)
    if (L < 1e-6) return false
    const t = Math.max(0, Math.min(1, ((q.x - s0.x) * (s1.x - s0.x) + (q.y - s0.y) * (s1.y - s0.y)) / (L * L)))
    return Math.hypot(s0.x + (s1.x - s0.x) * t - q.x, s0.y + (s1.y - s0.y) * t - q.y) < thickness * 1.5 + 0.45
  }))
  let area = 0
  outline.forEach((q, i) => { const r = outline[(i + 1) % outline.length]; area += q.x * r.y - r.x * q.y })
  const side = area > 0 ? 1 : -1 // outward normal of an edge (dx, dy) is side·(dy, −dx)
  const world = (x: number, y: number) => ({ x: u.offset.x + x * Math.cos(a) - y * Math.sin(a), y: u.offset.y + x * Math.sin(a) + y * Math.cos(a) })
  const DOOR_H = 2.1
  let walls = 0, doorCount = 0
  const used = new Set<string>()
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length]
    const L = Math.hypot(to.x - from.x, to.y - from.y)
    if (L < .05) return
    if (opts.avoid?.length && [0.25, 0.5, 0.75].every((f) => nearBuilt({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f }))) return
    const ux = (to.x - from.x) / L, uy = (to.y - from.y) / L
    const off = inner ? thickness / 2 : 0
    const nx = side * uy, ny = -side * ux
    const deg = u.rotation + Math.atan2(uy, ux) * 180 / Math.PI
    // doors on this edge: near the wall line, running along it
    const openings = doors.flatMap((d) => {
      if (used.has(d.id) || !d.width) return []
      const s = (d.x - from.x) * ux + (d.y - from.y) * uy
      const o = (d.x - from.x) * nx + (d.y - from.y) * ny
      const r = (d.angle ?? 0) * Math.PI / 180
      const parallel = Math.abs(Math.cos(r) * uy - Math.sin(r) * ux) < 0.45
      if (!parallel || o < -0.9 || o > thickness + 0.9 || s < -d.width / 2 || s > L + d.width / 2) return []
      used.add(d.id)
      return [{ d, s0: Math.max(0, s - d.width / 2), s1: Math.min(L, s + d.width / 2) }]
    }).sort((p1, p2) => p1.s0 - p2.s0)
    const piece = (s0: number, s1: number, z0: number, z1: number, name: string, colour: string, depth: number, extra = 0) => {
      const len = s1 - s0 + extra
      if (len < .03 || z1 - z0 < .03) return null
      const mid = (s0 + s1) / 2
      const at = world(from.x + ux * mid + nx * off, from.y + uy * mid + ny * off)
      const box = makeBox(name, { ...at, z: (z0 + z1) / 2 }, { x: len, y: depth, z: z1 - z0 }, 'set', colour === '#8e929b' ? wallColour : colour, layer)
      box.rot.z = deg
      box.material = 'paint'
      p.objects.push(box)
      return box
    }
    let cursor = 0
    for (const { d, s0, s1 } of openings) {
      if (s0 > cursor && piece(cursor, s0, 0, height, wallName + ' ' + (walls + 1), '#8e929b', thickness, cursor === 0 ? thickness : 0)) walls++
      if (height > DOOR_H + .05) piece(s0, s1, DOOR_H, height, wallName + ' ' + ++walls + ' (over ' + d.label + ')', '#8e929b', thickness)
      // the door leaves, closed in the opening
      const n = d.leaves ?? 1, leaf = (s1 - s0) / n
      for (let k = 0; k < n; k++) {
        const box = piece(s0 + k * leaf + .01, s0 + (k + 1) * leaf - .01, 0, DOOR_H - .02, n > 1 ? `${d.label} leaf ${k + 1}` : d.label, '#6d4c33', .045)
        if (box) { box.material = 'wood'; box.venueMarker = { underlayId: u.id, markId: d.id, kind: 'door' } }
      }
      doorCount++
      d.imported = true
      cursor = s1
    }
    if (L > cursor && piece(cursor, L, 0, height, wallName + ' ' + (walls + 1), '#8e929b', thickness, thickness)) walls++
  })
  return { walls, doors: doorCount }
}

export const SECONDARY_WALLS = 'Venue walls (corridors & foyers)'
/** Walls for the corridors and foyers found around the room, on their own layer so they can be hidden. */
function buildSecondaryWalls(p: Project, u: Underlay, height: number, thickness: number) {
  const v = u.venueDrawing!
  const avoid: DrawingPoint[][] = [v.room?.outline ?? [], ...(v.stage ? [v.stage.outline] : [])].filter((o) => o.length)
  let walls = 0, spaces = 0
  for (const o of v.secondary ?? []) {
    if (o.added) continue
    const n = buildWalls(p, u, o.outline, height, thickness, true, v.marks.filter((m) => m.kind === 'door' && !m.imported),
      { layer: SECONDARY_WALLS, colour: '#a3a89f', name: o.label ?? 'Corridor', avoid })
    avoid.push(o.outline)
    o.added = true
    walls += n.walls; spaces++
  }
  return { walls, spaces }
}

/** A raised stage deck with the traced outline. */
function buildStage(p: Project, u: Underlay, o: DrawingOutline, height: number) {
  const xs = o.outline.map((q) => q.x), ys = o.outline.map((q) => q.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const a = u.rotation * Math.PI / 180
  const box = makeBox(o.label ? o.label.replace(/^\w/, (c) => c.toUpperCase()) : 'Stage', {
    x: u.offset.x + cx * Math.cos(a) - cy * Math.sin(a), y: u.offset.y + cx * Math.sin(a) + cy * Math.cos(a), z: height / 2
  }, { x: w, y: d, z: height }, 'deck', '#3a3f47', 'Stage')
  box.shape = 'outline'
  box.outline = o.outline.map((q) => ({ x: (q.x - cx) / w, y: (q.y - cy) / d }))
  box.material = 'stage-black'
  box.rot.z = u.rotation
  if (!p.layers.some((l) => l.name === 'Stage')) p.layers.push({ name: 'Stage', visible: true, color: '#3a3f47' })
  p.objects.push(box)
  return box
}

const outlineSize = (o: DrawingOutline) => {
  const xs = o.outline.map((q) => q.x), ys = o.outline.map((q) => q.y)
  let perimeter = 0
  o.outline.forEach((q, i) => { const r = o.outline[(i + 1) % o.outline.length]; perimeter += Math.hypot(r.x - q.x, r.y - q.y) })
  return { w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys), perimeter }
}

/** Shows the room and stage outlines read from the sheet and turns them into walls and a stage deck. */
function RoomCheck({ sheet, update, pickMode, onDone }: {
  sheet: Underlay
  update: (fn: (s: Underlay, p: Project) => void) => void
  pickMode: (m: 'room' | 'stage') => void
  onDone: (msg: string) => void
}) {
  const data = sheet.venueDrawing
  const others = useStore((st) => st.project.underlays)
  const printed = (...kinds: HeightKind[]) => noteHeight(data?.notes, ...kinds) ?? others.map((o) => noteHeight(o.venueDrawing?.notes, ...kinds)).find((v) => v != null)
  const [wallH, setWallH] = useState(() => printed('ceiling', 'clear', 'grid', 'roof') ?? 6)
  const [wallT, setWallT] = useState(.3)
  const [stageH, setStageH] = useState(() => printed('stage') ?? DEFAULT_STAGE_HEIGHT)
  const [withSecondary, setWithSecondary] = useState(true)
  const room = data?.room, stage = data?.stage
  const secondary = (data?.secondary ?? []).filter((o) => !o.added)
  const ready = !!data?.scaleConfirmed
  const r = room && outlineSize(room), s = stage && outlineSize(stage)
  const tone = room && !room.added ? '#2f8cff' : '#8e929b'
  return <div className="scale-check" style={{ borderColor: tone }}>
    <p><b>Room and stage</b>{room?.added && stage?.added && <span className="pill" style={{ background: '#18c964' }}>added</span>}</p>
    {room ? <p className="hint">{room.added ? 'Walls added' : <>Room outline {room.source === 'detected' ? 'found' : 'traced'}: <b>{r!.w.toFixed(1)} × {r!.d.toFixed(1)} m</b>, {room.outline.length} wall segments, {r!.perimeter.toFixed(0)} m around. It is drawn in blue on the sheet.</>}</p>
      : <p className="hint">No closed room outline was found. Click inside the room to trace it, or use Build room walls below.</p>}
    {stage ? <p className="hint">{stage.added ? 'Stage added' : <>Stage {stage.label ? <>labelled <b>{stage.label}</b></> : 'outline'}: <b>{s!.w.toFixed(1)} × {s!.d.toFixed(1)} m</b>, drawn in orange.</>}</p>
      : <p className="hint">No stage label found. Click inside the stage outline to trace it.</p>}
    <div className="cols2">
      {room && !room.added && <><Field label="Wall height"><MM value={wallH} onChange={setWallH} /></Field>
        <Field label="Wall thickness"><MM value={wallT} onChange={setWallT} /></Field></>}
      {stage && !stage.added && <Field label="Stage height"><MM value={stageH} onChange={setStageH} /></Field>}
    </div>
    {!!data?.secondary?.length && <label className="check" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '6px 0' }}>
      <input type="checkbox" checked={withSecondary} disabled={!secondary.length} onChange={(e) => setWithSecondary(e.target.checked)} />
      <span>{secondary.length ? <>Also build walls for {secondary.length} corridor{secondary.length === 1 ? '' : 's'} and foyer{secondary.length === 1 ? '' : 's'} around the room (green on the sheet: {[...new Set(secondary.map((o) => o.label))].slice(0, 4).join(', ')})</> : 'Corridor and foyer walls added on their own layer. Hide the "Venue walls (corridors & foyers)" layer to turn them off.'}</span>
    </label>}
    {!ready && (room || stage) && <p className="hint">Confirm the scale first.</p>}
    <div className="btns">
      {room && !room.added && <button className="btn primary" disabled={!ready || !(wallH > 0 && wallT > 0)} onClick={() => {
        let n = { walls: 0, doors: 0 }, extra = { walls: 0, spaces: 0 }
        update((u, p) => {
          const v = u.venueDrawing!
          n = buildWalls(p, u, v.room!.outline, wallH, wallT, true, v.marks.filter((m) => m.kind === 'door' && !m.imported))
          v.room!.added = true; v.wallsAdded = true
          if (withSecondary) extra = buildSecondaryWalls(p, u, wallH, wallT)
        })
        onDone(`${n.walls} wall pieces${n.doors ? ` and ${n.doors} door${n.doors === 1 ? '' : 's'}` : ''} added on the Venue walls layer, outside the traced room face.` +
          (extra.spaces ? ` ${extra.walls} more for ${extra.spaces} corridors and foyers on their own layer (hide it to turn them off).` : ''))
      }}>Add walls</button>}
      {room?.added && secondary.length > 0 && <button className="btn" disabled={!ready} onClick={() => {
        let extra = { walls: 0, spaces: 0 }
        update((u, p) => { extra = buildSecondaryWalls(p, u, wallH, wallT) })
        onDone(`${extra.walls} wall pieces for ${extra.spaces} corridors and foyers added on their own layer.`)
      }}>Add corridor and foyer walls</button>}
      {stage && !stage.added && <button className="btn primary" disabled={!ready || !(stageH > 0)} onClick={() => {
        update((u, p) => { buildStage(p, u, u.venueDrawing!.stage!, stageH); u.venueDrawing!.stage!.added = true })
        onDone('Stage deck added on the Stage layer.')
      }}>Add stage</button>}
      {!room?.added && <button className="btn" onClick={() => pickMode('room')}>{room ? 'Trace room again' : 'Click inside the room'}</button>}
      {!stage?.added && <button className="btn" onClick={() => pickMode('stage')}>{stage ? 'Trace stage again' : 'Click inside the stage'}</button>}
    </div>
  </div>
}

/** Printed stage height on any sheet of the project, else the 600 mm default. */
function stageHeightFor(p: Project, u: Underlay) {
  return noteHeight(u.venueDrawing?.notes, 'stage') ?? p.underlays.map((o) => noteHeight(o.venueDrawing?.notes, 'stage')).find((v) => v != null) ?? DEFAULT_STAGE_HEIGHT
}

/** Seating, tables and the lectern read from the sheet, built as realistic 3D furniture in one go. */
function SeatingCheck({ sheet, update, onDone }: { sheet: Underlay; update: (fn: (s: Underlay, p: Project) => void) => void; onDone: (msg: string) => void }) {
  const data = sheet.venueDrawing
  const [fill, setFill] = useState(true)
  const [presenter, setPresenter] = useState(true)
  const [frame, setFrame] = useState<'chrome' | 'gold' | 'black'>('chrome')
  const project = useStore((st) => st.project)
  if (!data) return null
  const open = data.marks.filter((m) => isSeatingMark(m) && !m.imported)
  const chairs = open.filter((m) => m.kind === 'chair').length
  const rounds = open.filter((m) => m.kind === 'table' && (m.width ?? 1.8) >= .9).length
  const cocktail = open.filter((m) => m.kind === 'table' && (m.width ?? 1.8) < .9).length
  const trestles = open.filter((m) => m.kind === 'long-table').length
  const lectern = data.marks.find((m) => m.kind === 'lectern')
  const hasLectern = project.objects.some((o) => o.kind === 'box' && o.venueModel?.kind === 'lectern')
  const ready = !!data.scaleConfirmed
  const roomTodo = !!data.room && !data.room.added, stageTodo = !!data.stage && !data.stage.added
  if (!open.length && !lectern && !data.stage) return null
  const parts = [chairs && `${chairs} chairs`, rounds && `${rounds} round tables`, trestles && `${trestles} trestle tables`, cocktail && `${cocktail} cocktail tables`].filter(Boolean)
  const seat = (u: Underlay, p: Project) => buildSeating(p, u, u.venueDrawing!.marks.filter((m) => isSeatingMark(m) && !m.imported), { fillTables: fill, frame })
  return <div className="scale-check" style={{ borderColor: open.length ? '#b65729' : '#8e929b' }}>
    <p><b>Seating and stage set</b>{!open.length && hasLectern && <span className="pill" style={{ background: '#18c964' }}>added</span>}</p>
    <p className="hint">{parts.length ? <>Read from the drawing: <b>{parts.join(', ')}</b>. Each is built as a 3D chair or dressed table where it is drawn; chairs face their table, or the stage in theatre rows.</> : 'All seating on this sheet is in the scene.'}
      {lectern ? ' A lectern is marked on the sheet.' : data.stage ? ' No lectern is marked; one can stand downstage left.' : ''}</p>
    <div className="cols2">
      <Field label="Chair frame"><select value={frame} onChange={(e) => setFrame(e.target.value as typeof frame)}>
        <option value="chrome">Chrome, black cushion</option><option value="gold">Gold, red cushion</option><option value="black">Black, black cushion</option></select></Field>
    </div>
    {rounds > 0 && <label className="check" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0' }}>
      <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} /><span>Set chairs around round tables drawn without them</span></label>}
    {(lectern || data.stage) && !hasLectern && <label className="check" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0' }}>
      <input type="checkbox" checked={presenter} onChange={(e) => setPresenter(e.target.checked)} /><span>Put a presenter at the lectern</span></label>}
    {!ready && <p className="hint">Confirm the scale first.</p>}
    <div className="btns">
      {(roomTodo || stageTodo || open.length > 0) && <button className="btn primary" disabled={!ready} onClick={() => {
        let msg: string[] = []
        update((u, p) => {
          const v = u.venueDrawing!
          const h = stageHeightFor(p, u)
          if (v.room && !v.room.added) { const n = buildWalls(p, u, v.room.outline, noteHeight(v.notes, 'ceiling', 'clear', 'grid', 'roof') ?? 6, .3, true, v.marks.filter((m) => m.kind === 'door' && !m.imported)); v.room.added = true; v.wallsAdded = true; msg.push(`${n.walls} wall pieces`) }
          if (v.stage && !v.stage.added) { buildStage(p, u, v.stage, h); v.stage.added = true; msg.push(`a ${Math.round(h * 1000)} mm stage`) }
          const r = seat(u, p)
          if (r.added) msg.push(`${r.chairs} chairs and ${r.tables} tables`)
          if ((v.marks.some((m) => m.kind === 'lectern' && !m.imported) || v.stage) && !p.objects.some((o) => o.kind === 'box' && o.venueModel?.kind === 'lectern')) {
            if (buildLectern(p, u, h, presenter).placed) msg.push(presenter ? 'a lectern with a presenter' : 'a lectern')
          }
        })
        onDone(msg.length ? 'Built ' + msg.join(', ') + '.' : 'Nothing new to build from this sheet.')
      }}>Build the scene from this sheet</button>}
      {open.length > 0 && <button className="btn" disabled={!ready} onClick={() => {
        let r = { chairs: 0, tables: 0, added: 0, skipped: 0 }
        update((u, p) => { r = seat(u, p) })
        onDone(`${r.chairs} chairs and ${r.tables} tables added on the Venue furniture layer.` + (r.skipped ? ` ${r.skipped} were already in the scene.` : ''))
      }}>Add seating and tables only</button>}
      {(lectern || data.stage) && !hasLectern && <button className="btn" disabled={!ready} onClick={() => {
        let r = { placed: false, onStage: false }
        update((u, p) => { r = buildLectern(p, u, stageHeightFor(p, u), presenter) })
        onDone(r.placed ? `Lectern${presenter ? ' and presenter' : ''} added${r.onStage ? ' on the stage' : ''}, facing the audience.` : 'No place for a lectern was found.')
      }}>Add lectern{presenter ? ' and presenter' : ''}</button>}
    </div>
  </div>
}

/** After a sheet's scale is confirmed: offer it to the other sheets of the same PDF set. */
function ShareScale({ sheet, onDone }: { sheet: Underlay; onDone: (msg: string) => void }) {
  const { project, commit } = useStore()
  if (!sheet.venueDrawing?.scaleConfirmed || !sheet.venueDrawing.scale) return null
  const open = siblingSheets(project.underlays, sheet).filter((o) => !o.venueDrawing?.scaleConfirmed && !o.venueDrawing?.marks.some((m) => m.imported) && !o.venueDrawing?.wallsAdded)
  if (!open.length) return null
  return <div className="btns"><button className="btn" onClick={() => {
    const result: Record<string, number> = {}
    commit((p) => {
      const src = p.underlays.find((u) => u.id === sheet.id)!
      for (const o of open) {
        const t = p.underlays.find((u) => u.id === o.id)
        if (!t) continue
        const r = shareSheetScale(src, t)
        if (r === 'applied' || r === 'same') t.venueDrawing!.scaleConfirmed = true
        result[r] = (result[r] ?? 0) + 1
      }
    })
    const done = (result.applied ?? 0) + (result.same ?? 0)
    onDone(`Scale 1:${Math.round(sheet.venueDrawing!.scale!.ratio)} confirmed on ${done} matching sheet${done === 1 ? '' : 's'}.` +
      (result.differs ? ` ${result.differs} sheet${result.differs === 1 ? ' reads' : 's read'} a different scale and ${result.differs === 1 ? 'was' : 'were'} left for review.` : ''))
  }}>Use 1:{Math.round(sheet.venueDrawing.scale.ratio)} on {open.length} other sheet{open.length === 1 ? '' : 's'} from this PDF</button></div>
}

/** Heights, loads and the legend read from the sheet text, and where they are used. */
function SheetNotesCheck({ sheet }: { sheet: Underlay }) {
  const notes = sheet.venueDrawing?.notes, legend = sheet.venueDrawing?.legend
  if (!notes && !legend) return null
  const kinds = [...new Set(notes?.heights.map((h) => h.kind) ?? [])]
  const pointLoads = notes?.loads.filter((l) => !l.typical) ?? []
  return <div className="scale-check" style={{ borderColor: '#8b51c6' }}>
    <p><b>Printed on the sheet</b></p>
    {kinds.length > 0 && <ul className="timeline-checks">{kinds.map((k) => {
      const rows = notes!.heights.filter((h) => h.kind === k)
      return <li key={k} className="info">{HEIGHT_LABEL[k]}: <b>{noteHeight(notes, k)!.toFixed(2)} m</b> <span className="hint">({rows.slice(0, 3).map((r) => `“${r.text}”`).join(', ')}{rows.length > 3 ? ` +${rows.length - 3}` : ''})</span></li>
    })}</ul>}
    {notes?.defaultKg != null && <p className="hint">Typical point load: <b>{notes.defaultKg} kg</b>, used for points without their own figure.</p>}
    {pointLoads.length > 0 && <p className="hint">{pointLoads.length} point load{pointLoads.length === 1 ? '' : 's'} read ({[...new Set(pointLoads.map((l) => l.kg))].slice(0, 5).join(', ')} kg), matched to the nearest rigging point within 2 m.</p>}
    {kinds.length > 0 && <p className="hint">Ceiling or grid height fills the wall height, stage height fills the stage, and screen trim sets the screen's bottom edge. Check each against the venue's drawings.</p>}
    {legend && <>
      <p className="hint">Legend “{legend.heading}” (grey box on the sheet): {legend.entries.map((e) => `${e.text} → ${e.kind === 'ignore' ? 'not used' : venueMarkKinds[e.kind]}${e.symbol ? e.found != null ? ` (${e.found} more found)` : ' (symbol matched)' : ''}`).join('; ')}.</p>
      <p className="hint">Symbols inside the legend are not added to the plan.</p>
    </>}
  </div>
}

const TITLE_LABEL: Record<string, string> = { client: 'Client', event: 'Event', venue: 'Venue', room: 'Room', seating: 'Seating', pax: 'PAX', eventDate: 'Event date',
  designer: 'Designer', production: 'Production', drawnBy: 'Drawn by', drawnDate: 'Drawn', title: 'Drawing', sheet: 'Sheet', scale: 'Scale', paper: 'Paper', version: 'Version', job: 'Job / event ID' }

/** What the title block says, a PAX-against-seats check, and any printed rigging point schedule. */
function TitleCheck({ sheet, onDone }: { sheet: Underlay; onDone: (msg: string) => void }) {
  const commit = useStore((s) => s.commit)
  const title = sheet.venueDrawing?.title, schedule = sheet.venueDrawing?.schedule
  if (!title && !schedule) return null
  const marks = sheet.venueDrawing?.marks ?? []
  const chairs = marks.filter((m) => m.kind === 'chair').length
  const pax = title?.pax
  const f = title?.fields ?? {}
  const fill = () => commit((p) => {
    const v = p.titleBlock.values, put = (k: keyof typeof v, value?: string) => { if (value && !v[k]) v[k] = value }
    put('venue', [f.venue, f.room].filter(Boolean).join(', ')); put('client', f.client); put('show', f.event); put('designer', f.designer)
    put('production', f.production); put('drawnBy', f.drawnBy)
    if (!p.venue && f.venue) p.venue = [f.venue, f.room].filter(Boolean).join(', ')
  })
  const loaded = schedule?.points.filter((q) => q.loadKg != null) ?? []
  const heaviest = [...loaded].sort((a, b) => (b.loadKg ?? 0) - (a.loadKg ?? 0))[0]
  return <div className="scale-check" style={{ borderColor: '#3c8dbc' }}>
    {title && <>
      <p><b>Title block</b></p>
      <p className="hint">{Object.entries(f).filter(([k]) => TITLE_LABEL[k]).map(([k, v]) => <span key={k} style={{ marginRight: 10, display: 'inline-block' }}>{TITLE_LABEL[k]}: <b>{v}</b></span>)}</p>
      {pax != null && <p className="hint" style={{ color: chairs && Math.abs(chairs - pax) > pax * 0.1 ? '#e0b12c' : undefined }}>
        PAX {pax}: {chairs ? `${chairs} chairs found on the sheet${Math.abs(chairs - pax) > pax * 0.1 ? '. Check the seating before building it.' : ', which matches.'}` : 'no chairs found yet.'}</p>}
      <div className="btns"><button className="btn small" onClick={() => { fill(); onDone('Venue, client and event copied into the project title block (existing entries kept).') }}>Use for this project's title block</button></div>
    </>}
    {schedule && <>
      <p><b>Rigging point schedule</b></p>
      <p className="hint">{schedule.points.length} points read{loaded.length ? `, ${schedule.totalKg.toLocaleString()} kg in total` : ''}{schedule.unit === 'lb' ? ' (converted from lb)' : ''}{heaviest ? `. Heaviest: ${heaviest.name} at ${heaviest.loadKg} kg` : ''}. Offsets are from the drawing's origin.</p>
      <ul className="timeline-checks">{schedule.points.slice(0, 6).map((q, i) => <li key={i} className="info">{q.name}{q.motor ? ` (${q.motor})` : ''}: {q.x?.toFixed(2) ?? '?'}, {q.y?.toFixed(2) ?? '?'} m{q.loadKg != null ? `, ${q.loadKg} kg` : ''}</li>)}
        {schedule.points.length > 6 && <li className="info">+{schedule.points.length - 6} more</li>}</ul>
    </>}
  </div>
}
