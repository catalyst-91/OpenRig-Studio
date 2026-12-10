import { useMemo, useRef, useState } from 'react'
import { FACES, outlineFromBody, PART_SHAPES, symbolBody, type Face, type Pt, type Shape, type SymbolDef, type SymbolPart } from '../engine/symbols'
import { importModel } from '../library/customModels'
import { uid } from '../lib/store'
import type { Vec3 } from '../lib/types'
import { Field, MM, Num, Txt } from './ui'

const AXES: Record<Face, ['x' | 'y', 'y' | 'z']> = { plan: ['x', 'y'], front: ['x', 'z'], side: ['y', 'z'] }
const VIEW = { w: 620, h: 360 }
type Tool = 'select' | 'line' | 'rect' | 'circle' | 'text' | 'insertion' | 'point'
const TOOLS: Record<Tool, string> = { select: 'Select', line: 'Line', rect: 'Rectangle', circle: 'Circle', text: 'Text', insertion: 'Insertion point', point: 'Attachment' }
const shift = (s: Shape, x: number, y: number): Shape => s.kind === 'line' ? { ...s, points: s.points.map(([a, b]): Pt => [a + x, b + y]) } : { ...s, x: s.x + x, y: s.y + y }

/** Bounds of everything drawn on one face */
function extent(s: SymbolDef, face: Face) {
  const body = symbolBody(s), [h, v] = AXES[face]
  const pts: Pt[] = [[0, 0], [body.centre[h] - body.size[h] / 2, body.centre[v] - body.size[v] / 2], [body.centre[h] + body.size[h] / 2, body.centre[v] + body.size[v] / 2],
    ...s.points.map((p): Pt => [p.pos[h], p.pos[v]]), ...s.views[face].flatMap((x): Pt[] => x.kind === 'line' ? x.points : x.kind === 'circle' ? [[x.x - x.r, x.y - x.r], [x.x + x.r, x.y + x.r]] : [[x.x, x.y], [x.x, x.y + x.h]])]
  const of = (i: 0 | 1) => pts.reduce(([lo, hi], q) => [Math.min(lo, q[i]), Math.max(hi, q[i])], [Infinity, -Infinity])
  const [x0, x1] = of(0), [y0, y1] = of(1)
  return { x0, x1, y0, y1 }
}
export const shapeNode = (s: Shape, i: number, at: (q: Pt) => Pt, scale: number, props: React.SVGProps<SVGElement> = {}) => {
  if (s.kind === 'line') { const points = s.points.map((q) => at(q).join(',')).join(' '), p = { ...props, points, fill: s.closed && s.fill ? 'currentColor' : 'none', fillOpacity: .15 } as React.SVGProps<SVGPolygonElement>; return s.closed ? <polygon key={i} {...p} /> : <polyline key={i} {...p as React.SVGProps<SVGPolylineElement>} /> }
  const [x, y] = at([s.x, s.y])
  return s.kind === 'circle' ? <circle key={i} {...props as React.SVGProps<SVGCircleElement>} cx={x} cy={y} r={s.r * scale} fill="none" />
    : <text key={i} {...props as React.SVGProps<SVGTextElement>} x={x} y={y} fontSize={s.h * scale} textAnchor="middle" fill="currentColor" stroke="none">{s.text}</text>
}

/** Small picture of a symbol's plan, or of its 3D outline when no plan is drawn */
export function SymbolThumb({ symbol, size = 56 }: { symbol: SymbolDef; size?: number }) {
  const shapes = useMemo(() => symbol.views.plan.length ? symbol.views.plan : outlineFromBody(symbol, 'plan'), [symbol])
  const b = extent({ ...symbol, points: [], views: { ...symbol.views, plan: shapes } }, 'plan'), k = (size - 8) / Math.max(.01, b.x1 - b.x0, b.y1 - b.y0)
  return <svg width={size} height={size} aria-hidden className="symbol-thumb" stroke="currentColor" strokeWidth="1">{shapes.slice(0, 2000).map((s, i) => shapeNode(s, i, ([x, y]) => [size / 2 + (x - (b.x0 + b.x1) / 2) * k, size / 2 - (y - (b.y0 + b.y1) / 2) * k], k))}</svg>
}

export function SymbolEditor({ symbol, placed, onSave, onClose }: { symbol: SymbolDef; placed: number; onSave: (s: SymbolDef) => void; onClose: () => void }) {
  const [s, set] = useState(() => structuredClone(symbol)), [past, setPast] = useState<SymbolDef[]>([])
  const [face, setFace] = useState<Face>('plan'), [tool, setTool] = useState<Tool>('select'), [draft, setDraft] = useState<Pt[]>([]), [cursor, setCursor] = useState<Pt>()
  const [chosen, choose] = useState<number>(), [snap, setSnap] = useState(50), [text, setText] = useState('Text'), [message, setMessage] = useState('')
  const [frame, setFrame] = useState(() => extent(symbol, 'plan')), svg = useRef<SVGSVGElement>(null)
  const change = (patch: Partial<SymbolDef>) => { setPast((v) => [...v.slice(-49), s]); set({ ...s, ...patch }) }
  const shapes = s.views[face], setShapes = (next: Shape[]) => change({ views: { ...s.views, [face]: next } })
  const [h, v] = AXES[face], body = symbolBody(s)
  // the drawing area stays still while drawing
  const span = Math.max(frame.x1 - frame.x0, (frame.y1 - frame.y0) * VIEW.w / VIEW.h, .3) * 1.4, k = VIEW.w / span, cx = (frame.x0 + frame.x1) / 2, cy = (frame.y0 + frame.y1) / 2
  const at = ([x, y]: Pt): Pt => [VIEW.w / 2 + (x - cx) * k, VIEW.h / 2 - (y - cy) * k]
  const grid = [.01, .05, .1, .5, 1, 5].find((g) => g * k > 9) ?? 10
  const look = (next: Face) => { setFace(next); setDraft([]); choose(undefined); setFrame(extent(s, next)) }
  const where = (e: React.PointerEvent): Pt => {
    const m = svg.current!.getScreenCTM()!, x = cx + ((e.clientX - m.e) / m.a - VIEW.w / 2) / k, y = cy - ((e.clientY - m.f) / m.d - VIEW.h / 2) / k, g = snap / 1000
    return [Math.round(x / g) * g, Math.round(y / g) * g].map((n) => Math.round(n * 1e4) / 1e4) as Pt
  }
  const finish = (points: Pt[], closed: boolean) => { if (points.length > 1) setShapes([...shapes, { kind: 'line', points, closed: closed || undefined }]); setDraft([]) }
  const click = (e: React.PointerEvent) => {
    const q = where(e)
    if (tool === 'select') return
    if (tool === 'text') return setShapes([...shapes, { kind: 'text', x: q[0], y: q[1], h: Math.max(.03, Math.round(span * 4) / 100), text: text || 'Text' }])
    if (tool === 'point') return change({ points: [...s.points, { name: 'Point ' + (s.points.length + 1), pos: { x: 0, y: 0, z: 0, [h]: q[0], [v]: q[1] } as Vec3 }] })
    if (tool === 'insertion') {
      // everything is measured from the insertion point, so moving it shifts every representation
      const d = { x: 0, y: 0, z: 0, [h]: q[0], [v]: q[1] } as Vec3, move = (p: Vec3) => ({ x: p.x - d.x, y: p.y - d.y, z: p.z - d.z })
      const next: SymbolDef = { ...s, parts: s.parts.map((p) => ({ ...p, pos: move(p.pos) })), points: s.points.map((p) => ({ ...p, pos: move(p.pos) })), model: s.model && { ...s.model, centre: move(s.model.centre) },
        views: { plan: s.views.plan.map((x) => shift(x, -d.x, -d.y)), front: s.views.front.map((x) => shift(x, -d.x, -d.z)), side: s.views.side.map((x) => shift(x, -d.y, -d.z)) } }
      change(next); setFrame(extent(next, face)); setTool('select')
      return
    }
    if (tool === 'line') { if (draft.length > 2 && draft[0][0] === q[0] && draft[0][1] === q[1]) finish(draft, true); else if (!draft.length || draft.at(-1)!.some((n, i) => n !== q[i])) setDraft([...draft, q]); return }
    if (!draft.length) return setDraft([q])
    const [a] = draft
    if (tool === 'rect' && a[0] !== q[0] && a[1] !== q[1]) finish([a, [q[0], a[1]], q, [a[0], q[1]]], true)
    if (tool === 'circle' && (a[0] !== q[0] || a[1] !== q[1])) { setShapes([...shapes, { kind: 'circle', x: a[0], y: a[1], r: Math.hypot(q[0] - a[0], q[1] - a[1]) }]); setDraft([]) }
  }
  const current = chosen === undefined ? undefined : shapes[chosen], setCurrent = (next: Shape) => setShapes(shapes.map((x, i) => i === chosen ? next : x))
  const remove = () => { setShapes(shapes.filter((_, i) => i !== chosen)); choose(undefined) }
  const ghost: Pt[] = cursor && draft.length ? tool === 'rect' ? [draft[0], [cursor[0], draft[0][1]], cursor, [draft[0][0], cursor[1]], draft[0]] : [...draft, cursor] : draft
  const problem = !s.name.trim() ? 'Enter a name.' : !s.model && !s.parts.length ? 'Add a 3D part, so the symbol has a size.' : [...s.parts].some((p) => !(p.size.x > 0 && p.size.y > 0 && p.size.z > 0)) ? 'Every 3D part needs a size above 0.'
    : new Set(s.points.map((p) => p.name)).size < s.points.length ? 'Give each attachment point its own name.' : new Set(s.records.map((r) => r.name)).size < s.records.length || s.records.some((r) => !r.name.trim()) ? 'Give each record field its own name.' : ''
  const part = (i: number, patch: Partial<SymbolPart>) => change({ parts: s.parts.map((p, n) => n === i ? { ...p, ...patch } : p) })
  const vector = (value: Vec3, onChange: (p: Vec3) => void, labels = ['X', 'Y', 'Z']) => <div className="symbol-vec">{(['x', 'y', 'z'] as const).map((a, i) => <Field key={a} label={labels[i]}><MM value={value[a]} onChange={(n) => onChange({ ...value, [a]: n })} /></Field>)}</div>

  return <section className="section symbol-editor" tabIndex={-1} onKeyDown={(e) => {
    if ((e.target as Element).closest('input, textarea, select')) return
    if (e.key === 'Enter' && draft.length) finish(draft, false)
    if (e.key === 'Escape' && draft.length) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setDraft([]) }
    if ((e.key === 'Delete' || e.key === 'Backspace') && current) remove()
  }}><h4>Edit symbol</h4>
    <div className="row"><Field label="Name"><Txt value={s.name} onChange={(name) => change({ name: name.slice(0, 80) })} /></Field><Field label="Search words"><Txt value={s.tags} placeholder="barrier, site, safety" onChange={(tags) => change({ tags })} /></Field></div>
    <div className="btns">{(Object.keys(FACES) as Face[]).map((f) => <button key={f} className={'btn small' + (f === face ? ' primary' : '')} onClick={() => look(f)}>{FACES[f]}</button>)}
      <span className="sheet-tools">{(Object.keys(TOOLS) as Tool[]).map((t) => <button key={t} className={'btn small' + (t === tool ? ' primary' : '')} onClick={() => { setTool(t); setDraft([]) }}>{TOOLS[t]}</button>)}</span></div>
    <div className="btns"><label className="sheet-paper">Snap <select aria-label="Snap" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>{[1, 5, 10, 25, 50, 100, 250].map((n) => <option key={n} value={n}>{n} mm</option>)}</select></label>
      <button className="btn small" disabled={!past.length} onClick={() => { set(past.at(-1)!); setPast(past.slice(0, -1)); choose(undefined) }}>Undo</button>
      <button className="btn small" onClick={() => setFrame(extent(s, face))}>Zoom to fit</button>
      <button className="btn small" onClick={() => setShapes([...shapes, ...outlineFromBody(s, face)])}>Trace 3D outline</button>
      <button className="btn small" onClick={async () => {
        try {
          const [file] = await window.api.openFiles([{ name: 'DXF', extensions: ['dxf'] }])
          if (!file) return
          const { dxfUnderlay, parseDxf } = await import('../library/underlay')
          const info = parseDxf(new TextDecoder().decode(file.data)), lines = Object.values(dxfUnderlay(info, file.name, info.layers.map((l) => l.name), info.unitScale, true).segments ?? {})
          const next = lines.flatMap((g) => Array.from({ length: Math.floor(g.length / 4) }, (_, i): Shape => ({ kind: 'line', points: [[g[i * 4], g[i * 4 + 1]], [g[i * 4 + 2], g[i * 4 + 3]]] })))
          if (!next.length) throw new Error('No linework was found in this DXF.')
          if (next.length > 20000) throw new Error('This DXF has ' + next.length.toLocaleString('en-GB') + ' lines. Use a drawing with up to 20,000.')
          const done = { ...s, views: { ...s.views, [face]: next } }
          change(done); setFrame(extent(done, face)); setMessage('Read ' + next.length + ' lines, centred on the insertion point.')
        } catch (e) { setMessage((e as Error).message) }
      }}>Use a DXF…</button>
      {tool === 'text' && <Txt value={text} onChange={setText} />}{tool === 'line' && draft.length > 1 && <button className="btn small" onClick={() => finish(draft, false)}>Finish line</button>}
      <span className="hint">{tool === 'line' ? 'Click points. Click the first one again to close the shape, or press Enter.' : tool === 'rect' ? 'Click two opposite corners.' : tool === 'circle' ? 'Click the centre, then the edge.' : tool === 'insertion' ? 'Click where the symbol should be held when placed.' : tool === 'point' ? 'Click to add an attachment point. Set its third position below.' : ''}</span></div>
    <svg ref={svg} viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} className={'symbol-canvas' + (tool === 'select' ? '' : ' picking')} onPointerDown={click} onPointerMove={(e) => draft.length && setCursor(where(e))} role="img" aria-label={FACES[face] + ' drawing'}>
      <g className="symbol-grid">{Array.from({ length: Math.ceil(span / grid) + 2 }, (_, i) => { const x = (Math.floor((cx - span / 2) / grid) + i) * grid, X = at([x, 0])[0]; return <line key={'v' + i} x1={X} x2={X} y1={0} y2={VIEW.h} /> })}
        {Array.from({ length: Math.ceil(span * VIEW.h / VIEW.w / grid) + 2 }, (_, i) => { const y = (Math.floor((cy - span * VIEW.h / VIEW.w / 2) / grid) + i) * grid, Y = at([0, y])[1]; return <line key={'h' + i} y1={Y} y2={Y} x1={0} x2={VIEW.w} /> })}</g>
      <g className="symbol-body">{outlineFromBody(s, face).map((x, i) => shapeNode(x, i, at, k))}</g>
      <g stroke="currentColor" strokeWidth="1.4">{shapes.map((x, i) => shapeNode(x, i, at, k, { className: i === chosen ? 'on' : undefined, onPointerDown: () => tool === 'select' && choose(i), style: { cursor: tool === 'select' ? 'pointer' : undefined }, pointerEvents: 'all' }))}</g>
      {!!ghost.length && (tool === 'circle' && cursor ? <circle cx={at(draft[0])[0]} cy={at(draft[0])[1]} r={Math.hypot(cursor[0] - draft[0][0], cursor[1] - draft[0][1]) * k} className="symbol-ghost" /> : <polyline points={ghost.map((q) => at(q).join(',')).join(' ')} className="symbol-ghost" />)}
      {s.points.map((p) => { const [x, y] = at([p.pos[h], p.pos[v]]); return <g key={p.name} className="symbol-point"><circle cx={x} cy={y} r="4" /><text x={x + 7} y={y - 5}>{p.name}</text></g> })}
      <path d={`M${at([0, 0])[0] - 9} ${at([0, 0])[1]}h18m-9 -9v18`} className="symbol-origin" />
      <text x="8" y={VIEW.h - 8} className="symbol-note">Grid {grid * 1000} mm. Dashed is the 3D body, {Math.round(body.size.x * 1000)} × {Math.round(body.size.y * 1000)} × {Math.round(body.size.z * 1000)} mm.</text>
    </svg>
    {current && <div className="btns"><b>{current.kind === 'line' ? current.closed ? 'Closed shape' : 'Line' : current.kind === 'circle' ? 'Circle' : 'Text'}</b>
      {current.kind === 'text' && <><Txt value={current.text} onChange={(t) => setCurrent({ ...current, text: t })} /><Field label="Height"><MM value={current.h} onChange={(n) => n > 0 && setCurrent({ ...current, h: n })} /></Field></>}
      {current.kind === 'circle' && <Field label="Radius"><MM value={current.r} onChange={(n) => n > 0 && setCurrent({ ...current, r: n })} /></Field>}
      {current.kind === 'line' && current.closed && <label className="chk"><input type="checkbox" checked={!!current.fill} onChange={(e) => setCurrent({ ...current, fill: e.target.checked || undefined })} />Fill</label>}
      <button className="btn small" onClick={remove}>Delete shape</button></div>}
    {!shapes.length && <p className="hint">Nothing is drawn for this view, so drawings show the plain outline of the 3D body.</p>}
    <div className="sheet-cols"><div>
      <h4>3D</h4>
      {s.model ? <><p>{s.model.asset.name}</p><p className="hint">Middle of the model from the insertion point</p>{vector(s.model.centre, (centre) => change({ model: { ...s.model!, centre } }))}<button className="btn small" onClick={() => change({ model: undefined })}>Use parts instead</button></> : <>
        {s.parts.map((p, i) => <details key={i} className="section" open={s.parts.length === 1}><summary>{PART_SHAPES[p.shape]} {i + 1}</summary>
          <div className="row"><Field label="Shape"><select value={p.shape} onChange={(e) => part(i, { shape: e.target.value as SymbolPart['shape'] })}>{Object.entries(PART_SHAPES).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></Field><Field label="Colour"><input type="color" value={p.color ?? s.color} onChange={(e) => part(i, { color: e.target.value })} /></Field></div>
          <p className="hint">Size</p>{vector(p.size, (size) => part(i, { size }), ['Width', 'Depth', 'Height'])}<p className="hint">Middle from the insertion point</p>{vector(p.pos, (pos) => part(i, { pos }))}
          <button className="btn small" onClick={() => change({ parts: s.parts.filter((_, n) => n !== i) })}>Remove part</button></details>)}
        <div className="btns"><button className="btn small" onClick={() => change({ parts: [...s.parts, { shape: 'box', pos: { x: 0, y: 0, z: .25 }, size: { x: .5, y: .5, z: .5 } }] })}>Add part</button>
          <button className="btn small" onClick={async () => {
            try {
              const [file] = await window.api.openFiles([{ name: '3D model', extensions: ['glb', 'obj', 'fbx', 'dae', '3ds', 'stl'] }])
              if (!file) return
              const asset = await importModel(file, uid()), next = { ...s, model: { asset, centre: { x: 0, y: 0, z: asset.size.z / 2 } } }
              change(next); setFrame(extent(next, face))
            } catch (e) { setMessage((e as Error).message) }
          }}>Use a 3D model…</button></div></>}
      <Field label="Main colour"><input type="color" value={s.color} onChange={(e) => change({ color: e.target.value })} /></Field>
    </div><div>
      <h4>Attachment points</h4>
      {s.points.map((p, i) => <details key={i} className="section"><summary>{p.name}</summary><Field label="Name"><Txt value={p.name} onChange={(name) => name.trim() && change({ points: s.points.map((x, n) => n === i ? { ...x, name: name.trim() } : x) })} /></Field>{vector(p.pos, (pos) => change({ points: s.points.map((x, n) => n === i ? { ...x, pos } : x) }))}<button className="btn small" onClick={() => change({ points: s.points.filter((_, n) => n !== i) })}>Remove point</button></details>)}
      {!s.points.length && <p className="hint">Dimensions and other symbols can snap to these.</p>}
      <h4>Record fields</h4>
      {s.records.map((r, i) => <div key={i} className="symbol-record"><Txt value={r.name} placeholder="Field" onChange={(name) => change({ records: s.records.map((x, n) => n === i ? { ...x, name: name.trim() } : x) })} /><Txt value={r.value} placeholder="Starting value" onChange={(value) => change({ records: s.records.map((x, n) => n === i ? { ...x, value } : x) })} /><button className="btn small" aria-label="Remove field" onClick={() => change({ records: s.records.filter((_, n) => n !== i) })}>✕</button></div>)}
      <button className="btn small" onClick={() => change({ records: [...s.records, { name: 'Field ' + (s.records.length + 1), value: '' }] })}>Add field</button>
      <h4>Weight</h4>
      <label className="chk"><input type="checkbox" checked={s.weightKg !== undefined} onChange={(e) => change({ weightKg: e.target.checked ? 0 : undefined })} />Weight is known</label>
      {s.weightKg !== undefined ? <Field label="Weight"><Num value={s.weightKg} unit="kg" min={0} onChange={(weightKg) => change({ weightKg })} /></Field> : <p className="hint">Hung copies show an error in the rigging checks until a weight is entered.</p>}
      <Field label="Notes" wide><textarea key={symbol.id} defaultValue={s.notes} maxLength={2000} onBlur={(e) => e.target.value !== (s.notes ?? '') && change({ notes: e.target.value || undefined })} /></Field>
    </div></div>
    <p role="status">{problem || message}</p>
    <div className="btns"><button className="btn primary" disabled={!!problem} onClick={() => onSave(s)}>{placed ? 'Save and update ' + placed + ' placed' : 'Save symbol'}</button><button className="btn" onClick={onClose}>Cancel</button></div>
  </section>
}
