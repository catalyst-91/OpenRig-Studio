// Floating transform tools: Move, Rotate, Mirror, Duplicate, Align, Distribute and Array.
import { useState } from 'react'
import { AlignCenterHorizontal, AlignEndHorizontal, AlignStartHorizontal, Copy, FlipHorizontal2, Grid3x3, MoveHorizontal, Move3d, RotateCw, X } from 'lucide-react'
import { useStore, cloneObject, nextFid } from '../lib/store'
import { align, arrayCopies, distribute, mirror, moveBy, rotateZ, selectionCentre, type AlignMode, type Axis } from '../engine/transforms'
import type { Vec3 } from '../lib/types'

type Tab = 'move' | 'rotate' | 'mirror' | 'duplicate' | 'align' | 'distribute' | 'array'
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'move', label: 'Move', icon: <Move3d size={13} /> },
  { id: 'rotate', label: 'Rotate', icon: <RotateCw size={13} /> },
  { id: 'mirror', label: 'Mirror', icon: <FlipHorizontal2 size={13} /> },
  { id: 'duplicate', label: 'Duplicate', icon: <Copy size={13} /> },
  { id: 'align', label: 'Align', icon: <AlignCenterHorizontal size={13} /> },
  { id: 'distribute', label: 'Distribute', icon: <MoveHorizontal size={13} /> },
  { id: 'array', label: 'Array', icon: <Grid3x3 size={13} /> }
]

function N({ label, value, onChange, unit = 'm', step = 0.1 }: { label: string; value: number; onChange: (v: number) => void; unit?: string; step?: number }) {
  return (
    <label className="tt-num">{label}
      <input type="number" value={value} step={step} onChange={(e) => onChange(Number(e.target.value) || 0)} />
      <span className="u">{unit}</span>
    </label>
  )
}

export function TransformTools() {
  const show = useStore((s) => s.showTransform)
  const selection = useStore((s) => s.selection)
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const [tab, setTab] = useState<Tab>('move')
  const [d, setD] = useState<Vec3>({ x: 1, y: 0, z: 0 })
  const [angle, setAngle] = useState(90)
  const [copies, setCopies] = useState(1)
  const [axis, setAxis] = useState<Axis>('x')
  const [toFirst, setToFirst] = useState(false)
  const [arr, setArr] = useState({ mode: 'linear' as 'linear' | 'polar' | 'grid', count: 4, rows: 2, step: { x: 1, y: 0, z: 0 }, sweep: 360, rotate: true })
  if (!show) return null
  const objs = project.objects.filter((o) => selection.includes(o.id))
  const n = objs.length
  const c = selectionCentre(objs)
  const done = (msg: string) => set({ status: msg })
  const addCopies = (offset: Vec3, times: number) => {
    let fid = nextFid(project)
    const out = []
    for (let i = 1; i <= times; i++) for (const o of objs) out.push(cloneObject(o, o.kind === 'fixture' ? fid++ : undefined, { x: offset.x * i, y: offset.y * i, z: offset.z * i }))
    useStore.getState().addObjects(out)
    useStore.getState().select(out.map((o) => o.id))
    done(`Added ${out.length} cop${out.length === 1 ? 'y' : 'ies'}`)
  }
  const runArray = () => {
    let fid = nextFid(project)
    const out = arrayCopies(project, selection, { mode: arr.mode, count: arr.count, rows: arr.rows, step: arr.step, angle: arr.sweep, rotateCopies: arr.rotate },
      (src, i) => cloneObject(src, src.kind === 'fixture' ? fid++ : undefined, undefined, `${src.name} ${i + 1}`))
    useStore.getState().addObjects(out)
    done(`Array: added ${out.length} object${out.length === 1 ? '' : 's'}`)
  }
  const axisSeg = (opts: Axis[]) => (
    <div className="seg">{opts.map((a) => <button key={a} className={axis === a ? 'on' : ''} onClick={() => setAxis(a)}>{a.toUpperCase()}</button>)}</div>
  )
  return (
    <div className="tool-float" role="dialog" aria-label="Transform tools">
      <div className="tf-h">
        <b>Transform</b>
        <span className="hint" style={{ margin: 0 }}>{n ? `${n} selected · centre ${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}` : 'Select objects first'}</span>
        <button className="x" aria-label="Close" onClick={() => set({ showTransform: false })}><X size={14} /></button>
      </div>
      <div className="tf-tabs">
        {TABS.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} title={t.label}>{t.icon}<span>{t.label}</span></button>)}
      </div>
      <div className="tf-b">
        {tab === 'move' && <>
          <div className="row" style={{ gap: 6 }}><N label="X" value={d.x} onChange={(x) => setD({ ...d, x })} /><N label="Y" value={d.y} onChange={(y) => setD({ ...d, y })} /><N label="Z" value={d.z} onChange={(z) => setD({ ...d, z })} /></div>
          <div className="btns"><button className="btn primary" disabled={!n} onClick={() => { commit((p) => moveBy(p, selection, d)); done('Moved') }}>Move by</button></div>
        </>}
        {tab === 'rotate' && <>
          <div className="row" style={{ gap: 6 }}><N label="Angle" value={angle} unit="°" step={5} onChange={setAngle} />
            {[-90, -45, 45, 90, 180].map((a) => <button key={a} className="btn small" onClick={() => setAngle(a)}>{a}°</button>)}</div>
          <p className="hint">Turns about the vertical axis through the selection centre.</p>
          <div className="btns"><button className="btn primary" disabled={!n} onClick={() => { commit((p) => rotateZ(p, selection, angle)); done(`Rotated ${angle}°`) }}>Rotate</button></div>
        </>}
        {tab === 'mirror' && <>
          <div className="row" style={{ gap: 6 }}>Mirror across {axisSeg(['x', 'y'])}<label className="chk"><input type="checkbox" checked={toFirst} onChange={(e) => setToFirst(e.target.checked)} /> about the centre line (X = 0)</label></div>
          <p className="hint">{axis === 'x' ? 'Flips stage left ↔ stage right.' : 'Flips upstage ↔ downstage.'} Fixture pan is mirrored too.</p>
          <div className="btns">
            <button className="btn" disabled={!n} onClick={() => { const ids = selection; commit((p) => { const copiesNow = p.objects.filter((o) => ids.includes(o.id)).map((o) => cloneObject(o, o.kind === 'fixture' ? nextFid(p) : undefined, undefined, o.name + ' (mirror)')); p.objects.push(...copiesNow); mirror(p, copiesNow.map((o) => o.id), axis as 'x' | 'y', toFirst ? 0 : selectionCentre(p.objects.filter((o) => ids.includes(o.id)))[axis]) }); done('Mirrored copy added') }}>Mirror a copy</button>
            <button className="btn primary" disabled={!n} onClick={() => { commit((p) => mirror(p, selection, axis as 'x' | 'y', toFirst ? 0 : undefined)); done('Mirrored') }}>Mirror</button>
          </div>
        </>}
        {tab === 'duplicate' && <>
          <div className="row" style={{ gap: 6 }}><N label="X" value={d.x} onChange={(x) => setD({ ...d, x })} /><N label="Y" value={d.y} onChange={(y) => setD({ ...d, y })} /><N label="Z" value={d.z} onChange={(z) => setD({ ...d, z })} /></div>
          <div className="row" style={{ gap: 6 }}><N label="Copies" value={copies} unit="" step={1} onChange={(v) => setCopies(Math.max(1, Math.min(200, Math.round(v))))} /></div>
          <div className="btns"><button className="btn primary" disabled={!n} onClick={() => addCopies(d, copies)}>Duplicate</button></div>
        </>}
        {tab === 'align' && <>
          <div className="row" style={{ gap: 6 }}>Axis {axisSeg(['x', 'y', 'z'])}<label className="chk"><input type="checkbox" checked={toFirst} onChange={(e) => setToFirst(e.target.checked)} /> to the first selected</label></div>
          <div className="btns">
            {(['min', 'centre', 'max'] as AlignMode[]).map((m) => (
              <button key={m} className="btn" disabled={n < 2} onClick={() => { commit((p) => align(p, selection, axis, m, toFirst)); done(`Aligned ${m} ${axis.toUpperCase()}`) }}>
                {m === 'min' ? <AlignStartHorizontal size={13} /> : m === 'max' ? <AlignEndHorizontal size={13} /> : <AlignCenterHorizontal size={13} />}
                {' '}{axis === 'z' ? { min: 'Bottom', centre: 'Middle', max: 'Top' }[m] : axis === 'x' ? { min: 'Left', centre: 'Centre', max: 'Right' }[m] : { min: 'Downstage', centre: 'Centre', max: 'Upstage' }[m]}
              </button>
            ))}
          </div>
        </>}
        {tab === 'distribute' && <>
          <div className="row" style={{ gap: 6 }}>Axis {axisSeg(['x', 'y', 'z'])}</div>
          <p className="hint">Keeps the outer two in place. Needs three or more objects.</p>
          <div className="btns">
            <button className="btn" disabled={n < 3} onClick={() => { commit((p) => distribute(p, selection, axis, 'gap')); done('Distributed with equal gaps') }}>Equal gaps</button>
            <button className="btn primary" disabled={n < 3} onClick={() => { commit((p) => distribute(p, selection, axis, 'centre')); done('Distributed centres') }}>Equal centres</button>
          </div>
        </>}
        {tab === 'array' && <>
          <div className="seg" style={{ marginBottom: 6 }}>{(['linear', 'grid', 'polar'] as const).map((m) => <button key={m} className={arr.mode === m ? 'on' : ''} onClick={() => setArr({ ...arr, mode: m })}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <N label={arr.mode === 'grid' ? 'Columns' : 'Count'} value={arr.count} unit="" step={1} onChange={(v) => setArr({ ...arr, count: Math.max(2, Math.min(100, Math.round(v))) })} />
            {arr.mode === 'grid' && <N label="Rows" value={arr.rows} unit="" step={1} onChange={(v) => setArr({ ...arr, rows: Math.max(1, Math.min(100, Math.round(v))) })} />}
            {arr.mode !== 'polar' && <N label={arr.mode === 'grid' ? 'Col step' : 'Step X'} value={arr.step.x} onChange={(x) => setArr({ ...arr, step: { ...arr.step, x } })} />}
            {arr.mode !== 'polar' && <N label={arr.mode === 'grid' ? 'Row step' : 'Step Y'} value={arr.step.y} onChange={(y) => setArr({ ...arr, step: { ...arr.step, y } })} />}
            {arr.mode === 'linear' && <N label="Step Z" value={arr.step.z} onChange={(z) => setArr({ ...arr, step: { ...arr.step, z } })} />}
            {arr.mode === 'polar' && <N label="Sweep" value={arr.sweep} unit="°" step={15} onChange={(v) => setArr({ ...arr, sweep: v })} />}
            {arr.mode === 'polar' && <label className="chk"><input type="checkbox" checked={arr.rotate} onChange={(e) => setArr({ ...arr, rotate: e.target.checked })} /> Rotate copies</label>}
          </div>
          <p className="hint">{arr.mode === 'polar' ? 'Copies around the selection centre.' : 'Original stays; copies are added in the step direction.'}</p>
          <div className="btns"><button className="btn primary" disabled={!n} onClick={runArray}>Create array</button></div>
        </>}
      </div>
    </div>
  )
}
