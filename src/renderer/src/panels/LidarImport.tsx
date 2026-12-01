import { useMemo, useState } from 'react'
import { readPointScan, readRoomPlan } from '../engine/lidar'
import { saveRestorePoint } from '../lib/restorePoints'
import { makeBox, uid, useStore } from '../lib/store'
import { Field, MM } from './ui'

export function LidarImport({ close }: { close: () => void }) {
  const [source, setSource] = useState<{ name: string; format: 'json' | 'ply' | 'xyz'; text: string }>()
  const [unit, setUnit] = useState(1)
  const [up, setUp] = useState<'y' | 'z'>('z')
  const [measured, setMeasured] = useState(0)
  const [verified, setVerified] = useState(0)
  const [thickness, setThickness] = useState(.15)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const result = useMemo(() => {
    if (!source) return undefined
    try {
      return { scan: source.format === 'json' ? readRoomPlan(source.text) : readPointScan(source.text, source.format, unit, up) }
    } catch (error) { return { error: (error as Error).message } }
  }, [source, unit, up])
  const pick = async () => {
    setError('')
    setBusy(true)
    try {
      const [file] = await window.api.openFiles([{ name: 'RoomPlan JSON or ASCII point cloud', extensions: ['json', 'ply', 'xyz'] }])
      if (!file) return
      const format = file.name.split('.').at(-1)?.toLowerCase()
      if (format !== 'json' && format !== 'xyz' && format !== 'ply') throw new Error('Choose JSON, ASCII PLY or XYZ.')
      if (file.data.byteLength > 80 * 1024 ** 2) throw new Error('Export a smaller scan or thin it to under 80 MB before importing.')
      setMeasured(0); setVerified(0)
      setSource({ name: file.name, format, text: new TextDecoder().decode(file.data) })
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  const factor = measured > 0 && verified > 0 ? verified / measured : 1
  const valid = (measured === 0 && verified === 0) || (measured > 0 && verified > 0 && Number.isFinite(factor))
  const scan = result?.scan
  const apply = async () => {
    if (!source || !scan || !valid || (scan.walls.length > 0 && !(thickness > 0))) return
    setBusy(true); setError('')
    try {
      const store = useStore.getState()
      await saveRestorePoint(store.project, 'Before LiDAR scan import')
      if (useStore.getState().project !== store.project) throw new Error('The project changed during import. Try again.')
      const layer = 'Scanned walls'
      store.commit((p) => {
        if (scan.points.length) p.underlays.push({
          id: uid(), name: source.name, kind: 'point-cloud', scanPoints: scan.points.map((n) => n * factor),
          offset: { x: 0, y: 0 }, z: 0, rotation: 0, opacity: .75, visible: true, color: '#5686a8'
        })
        if (scan.walls.length && !p.layers.some((l) => l.name === layer)) p.layers.push({ name: layer, visible: true, color: '#8693a0' })
        for (const [i, wall] of scan.walls.entries()) {
          const { x, y, z } = wall.position
          const box = makeBox('Scanned wall ' + (i + 1), { x: x * factor, y: y * factor, z: z * factor },
            { x: wall.length * factor, y: thickness, z: wall.height * factor }, 'set', '#8693a0', layer)
          box.rot.z = wall.angle
          p.objects.push(box)
        }
      })
      store.set({ step: 'venue', camView: 'persp', selection: [], frameReq: Date.now(), status: 'Imported LiDAR reference · ' + source.name })
      close()
    } catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="section">
    <h4>Import LiDAR scan</h4>
    <p className="hint">Choose RoomPlan JSON for editable wall references, or ASCII PLY / XYZ for a 3D point reference. The scan is centred in plan and its lowest elevation is placed at floor level.</p>
    <div className="btns"><button className="btn" onClick={pick} disabled={busy}>Choose scan file…</button>{source && <span>{source.name}</span>}</div>
    {source && source.format !== 'json' && <div className="cols2">
      <Field label="Source units"><select value={unit} onChange={(e) => setUnit(Number(e.target.value))}>
        <option value={1}>Metres</option><option value={.001}>Millimetres</option><option value={.01}>Centimetres</option><option value={.0254}>Inches</option><option value={.3048}>Feet</option>
      </select></Field>
      <Field label="Up axis"><select value={up} onChange={(e) => setUp(e.target.value as 'y' | 'z')}><option value="z">Z up</option><option value="y">Y up</option></select></Field>
    </div>}
    {scan && <>
      <p>{scan.walls.length ? scan.walls.length + ' wall references' : scan.count.toLocaleString() + ' source points · ' + (scan.points.length / 3).toLocaleString() + ' displayed'} · {[scan.size.x, scan.size.y, scan.size.z].map((n) => (n * factor).toFixed(3)).join(' × ')} m (width × depth × height)</p>
      <svg aria-label="Top view of scan" width="100%" height="180"
        viewBox={`${-scan.size.x / 2 - .25} ${-scan.size.y / 2 - .25} ${scan.size.x + .5} ${scan.size.y + .5}`}
        style={{ display: 'block', background: '#15191f' }}>
        {scan.walls.map((wall, i) => <line key={i} x1={wall.position.x - wall.length / 2} x2={wall.position.x + wall.length / 2}
          y1={-wall.position.y} y2={-wall.position.y} transform={`rotate(${-wall.angle} ${wall.position.x} ${-wall.position.y})`}
          stroke="#8dd0ef" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
        <path d={Array.from({ length: Math.min(1400, scan.points.length / 3) }, (_, i) => {
          const at = i * Math.max(1, Math.floor(scan.points.length / 4200)) * 3
          return `M${scan.points[at]} ${-scan.points[at + 1]}h0`
        }).join(' ')} fill="none" stroke="#8dd0ef" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="hint">To correct scale, enter the distance between the same two points in the scan and on site. Leave both at zero to use the source scale.</p>
      <div className="cols2">
        <Field label="Distance in scan"><MM value={measured} onChange={setMeasured} /></Field>
        <Field label="Verified site distance"><MM value={verified} onChange={setVerified} /></Field>
        {!!scan.walls.length && <Field label="Wall thickness"><MM value={thickness} onChange={setThickness} /></Field>}
      </div>
      <button className="btn primary" disabled={busy || !valid || (scan.walls.length > 0 && !(thickness > 0))} onClick={apply}>Import scan</button>
    </>}
    {(error || result?.error) && <p role="alert">{error || result?.error}</p>}
  </section>
}
