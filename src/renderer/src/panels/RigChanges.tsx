// Side-by-side and blended view of an original venue sheet and its revision, with the rig drawn on both.
import { useMemo, useState } from 'react'
import { trussEnds } from '../engine/analysis'
import { drawingChanges, worldBounds } from '../engine/rigChanges'
import { useStore } from '../lib/store'
import type { Project, Underlay } from '../lib/types'
import { Field } from './ui'

type P2 = { x: number; y: number }
const pts = (poly: P2[]) => poly.map((q) => `${q.x},${-q.y}`).join(' ')

function SheetImage({ u, opacity = 1, blend }: { u: Underlay; opacity?: number; blend?: string }) {
  if (!u.image) return null
  const w = u.widthM ?? 10, h = u.heightM ?? 10
  return <g transform={`translate(${u.offset.x} ${-u.offset.y}) rotate(${-u.rotation})`} style={{ mixBlendMode: blend as React.CSSProperties['mixBlendMode'] }}>
    <image href={u.image} x={-w / 2} y={-h / 2} width={w} height={h} opacity={opacity} preserveAspectRatio="none" />
  </g>
}

function RigOverlay({ p, flagged, stroke }: { p: Project; flagged: Set<string>; stroke: number }) {
  return <g pointerEvents="none">
    {p.objects.map((o) => {
      const bad = flagged.has(o.id)
      const c = bad ? '#d8403a' : o.kind === 'truss' ? '#e6b450' : o.kind === 'hoist' ? '#ef7d2d' : o.kind === 'speaker' ? '#b58cf0' : '#6fb4f2'
      if (o.kind === 'truss' && o.piece !== 'cube' && o.piece !== 'ring') { const [a, b] = trussEnds(o); return <line key={o.id} x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke={c} strokeWidth={stroke * (bad ? 3 : 2)} /> }
      if (o.kind === 'hoist') return <circle key={o.id} cx={o.pos.x} cy={-o.pos.y} r={stroke * (bad ? 5 : 3.5)} fill={c} stroke="#111" strokeWidth={stroke * 0.5} />
      if (o.kind === 'speaker') return <rect key={o.id} x={o.pos.x - 0.4} y={-o.pos.y - 0.3} width={0.8} height={0.6} fill={c} />
      if (o.kind === 'box' && (o.role === 'deck' || bad) && !o.venueMarker && !o.layer.startsWith('Venue walls'))
        return <rect key={o.id} x={o.pos.x - o.size.x / 2} y={-o.pos.y - o.size.y / 2} width={o.size.x} height={o.size.y} fill="none" stroke={c} strokeWidth={stroke * (bad ? 2.5 : 1.2)}
          transform={`rotate(${-o.rot.z} ${o.pos.x} ${-o.pos.y})`} />
      return null
    })}
  </g>
}

export function RigChanges() {
  const { project, set } = useStore()
  const sheets = project.underlays.filter((u) => u.image && (u.venueDrawing || u.rigPoints?.length))
  const [origId, setOrig] = useState(sheets[0]?.id ?? '')
  const [revId, setRev] = useState(sheets[1]?.id ?? '')
  const [mode, setMode] = useState<'side' | 'blend'>('side')
  const [mix, setMix] = useState(0.5)
  const original = sheets.find((u) => u.id === origId), revised = sheets.find((u) => u.id === revId)
  const result = useMemo(() => original && revised && original !== revised ? drawingChanges(project, original, revised) : null, [project, original, revised])
  if (sheets.length < 2) return <section className="section"><h4>What changed in my rig</h4>
    <p className="hint">Import the venue's revised drawing next to the original (Import → venue drawing). Both sheets need a confirmed scale and the same alignment, then this view compares them and lists the motors and objects each change affects.</p></section>
  const b = original && revised ? worldBounds([original, revised]) : { x0: -10, y0: -10, x1: 10, y1: 10 }
  const pad = 1, vb = `${b.x0 - pad} ${-b.y1 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.y1 - b.y0 + 2 * pad}`
  const stroke = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 900
  const flagged = new Set(result?.affected.map((a) => a.id))
  const changeMarks = (which: 'was' | 'now') => result?.marks.changes.filter((c) => c[which]).map((c, i) => {
    const q = c[which]!, colour = c.status === 'added' ? '#2fb86b' : c.status === 'missing' ? '#d8403a' : '#e0b12c'
    return <g key={which + i}><circle cx={q.x} cy={-q.y} r={stroke * 9} fill="none" stroke={colour} strokeWidth={stroke * 2} /></g>
  })
  const pointMarks = (which: 'was' | 'now') => result?.points.rows.filter((r) => r.status !== 'Unchanged').map((r) => {
    const q = which === 'was' ? r.was : r.now
    return q ? <rect key={which + r.point.id} x={q.x - stroke * 6} y={-q.y - stroke * 6} width={stroke * 12} height={stroke * 12} fill="none" stroke={r.status.startsWith('Missing') ? '#d8403a' : '#e0b12c'} strokeWidth={stroke * 2} /> : null
  })
  const Sheet = ({ u, which, room, stage }: { u: Underlay; which: 'was' | 'now'; room: P2[]; stage: P2[] }) => <figure className="rig-change-sheet">
    <figcaption>{which === 'was' ? 'Original' : 'Revised'}: {u.name}</figcaption>
    <svg viewBox={vb} aria-label={(which === 'was' ? 'Original' : 'Revised') + ' sheet with the rig'}>
      <SheetImage u={u} />
      {room.length > 2 && <polygon points={pts(room)} fill="none" stroke="#2f8cff" strokeWidth={stroke * 1.5} />}
      {stage.length > 2 && <polygon points={pts(stage)} fill="#f08a24" fillOpacity={.15} stroke="#f08a24" strokeWidth={stroke * 1.5} />}
      <RigOverlay p={project} flagged={flagged} stroke={stroke} />
      {changeMarks(which)}{pointMarks(which)}
    </svg>
  </figure>
  return <section className="section"><h4>What changed in my rig</h4>
    <p className="hint">Compares the original venue sheet with a revision: house points, room and stage outlines, doors and marked areas. Your rig is drawn on both; anything a change touches is shown in red and listed below.</p>
    <div className="cols2">
      <Field label="Original"><select value={origId} onChange={(e) => setOrig(e.target.value)}>{sheets.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
      <Field label="Revised"><select value={revId} onChange={(e) => setRev(e.target.value)}>{sheets.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
    </div>
    {original === revised && <p className="hint">Choose two different sheets.</p>}
    {result && original && revised && <>
      <div className="btns">
        <button className={'btn small' + (mode === 'side' ? ' primary' : '')} onClick={() => setMode('side')}>Side by side</button>
        <button className={'btn small' + (mode === 'blend' ? ' primary' : '')} onClick={() => setMode('blend')}>Blend</button>
        {mode === 'blend' && <label className="chk" style={{ minWidth: 260 }}>Original <input type="range" min={0} max={1} step={0.05} value={mix} onChange={(e) => setMix(Number(e.target.value))} aria-label="Blend between original and revised" /> Revised</label>}
      </div>
      {mode === 'side' ? <div className="rig-change-pair">
        <Sheet u={original} which="was" room={result.roomA} stage={result.stageA} />
        <Sheet u={revised} which="now" room={result.roomB} stage={result.stageB} />
      </div> : <figure className="rig-change-sheet wide"><figcaption>Original in grey, revised blended over it. Lines that moved show twice.</figcaption>
        <svg viewBox={vb} aria-label="Original and revised sheets blended">
          <g style={{ filter: 'grayscale(1)' }}><SheetImage u={original} opacity={1 - mix * 0.7} /></g>
          <g style={{ filter: 'hue-rotate(160deg) saturate(4)' }}><SheetImage u={revised} opacity={mix} blend="multiply" /></g>
          {result.roomA.length > 2 && <polygon points={pts(result.roomA)} fill="none" stroke="#8e929b" strokeDasharray={`${stroke * 6} ${stroke * 4}`} strokeWidth={stroke * 1.5} />}
          {result.roomB.length > 2 && <polygon points={pts(result.roomB)} fill="none" stroke="#2f8cff" strokeWidth={stroke * 1.5} />}
          <RigOverlay p={project} flagged={flagged} stroke={stroke} />
          {changeMarks('was')}{changeMarks('now')}
        </svg></figure>}
      <div className="chips"><span className="sight-dot" style={{ background: '#e0b12c' }} />moved <span className="sight-dot" style={{ background: '#d8403a' }} />removed or affected <span className="sight-dot" style={{ background: '#2fb86b' }} />added</div>

      <h4>Rig affected ({result.affected.length})</h4>
      {result.affected.length ? <div className="production-table"><table className="grid-table"><thead><tr><th>Object</th><th>Change</th><th /></tr></thead><tbody>
        {result.affected.map((a, i) => <tr key={i}><td style={{ color: a.level === 'error' ? '#ef6b62' : undefined }}>{a.name}</td><td>{a.reason}</td>
          <td><button className="btn small" onClick={() => set({ selection: [a.id], showTools: null })}>Select</button></td></tr>)}
      </tbody></table></div> : <p className="hint">Nothing in the rig is touched by the revision.</p>}

      <h4>House points ({result.counts.points} changed)</h4>
      {result.points.rows.some((r) => r.status !== 'Unchanged') || result.points.added.length ? <div className="production-table"><table className="grid-table"><thead><tr><th>Point</th><th>Status</th><th>Moved</th><th>Rating</th></tr></thead><tbody>
        {result.points.rows.filter((r) => r.status !== 'Unchanged').map((r) => <tr key={r.point.id}><td>{r.point.label}</td><td>{r.status}</td><td>{r.movement != null ? (r.movement * 1000).toFixed(0) + ' mm' : '—'}</td>
          <td>{r.match && r.point.maxKg !== r.match.maxKg ? `${r.point.maxKg ?? '?'} → ${r.match.maxKg ?? '?'} kg` : r.point.maxKg ? r.point.maxKg + ' kg' : '—'}</td></tr>)}
        {result.points.added.map((q) => <tr key={q.id}><td>{q.label}</td><td>New on the revision</td><td>—</td><td>{q.maxKg ? q.maxKg + ' kg' : '—'}</td></tr>)}
      </tbody></table></div> : <p className="hint">{original.rigPoints?.length ? 'No house point changed.' : 'Neither sheet has reviewed house points.'}</p>}
      {result.counts.points > 0 && <div className="btns"><button className="btn small" onClick={() => set({ showTools: 'survey' })}>Apply point moves in Venue survey</button></div>}

      <h4>Room, stage and marked areas</h4>
      <ul className="timeline-checks">
        {result.outlines.map((o) => <li key={o.key} className={o.max > 0.3 ? 'warn' : 'info'}>{o.key === 'room' ? 'Room walls' : 'Stage outline'}: {o.missing ? (o.missing === 'neither' ? 'not traced on either sheet' : `only traced on the ${o.missing === 'original' ? 'revised' : 'original'} sheet`) :
          o.max <= 0.1 ? 'unchanged' : `moved up to ${o.max.toFixed(2)} m (average ${(o.mean * 1000).toFixed(0)} mm)`}</li>)}
        {result.marks.changes.map((c, i) => <li key={i} className={c.status === 'missing' ? 'warn' : 'info'}>{c.label}: {c.status === 'moved' ? `moved ${c.distance!.toFixed(2)} m` : c.status === 'resized' ? `width changed ${c.distance!.toFixed(2)} m` : c.status === 'added' ? 'new on the revision' : 'not on the revision'}</li>)}
        {result.marks.seats.before !== result.marks.seats.after && <li className="info">Seats: {result.marks.seats.before} → {result.marks.seats.after}</li>}
      </ul>
    </>}
  </section>
}
