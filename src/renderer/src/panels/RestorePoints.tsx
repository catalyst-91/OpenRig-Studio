import { useEffect, useState } from 'react'
import { readRestorePoints, saveRestorePoint, type RestorePoint } from '../lib/restorePoints'
import { useStore } from '../lib/store'

export function RestorePoints() {
  const [points, setPoints] = useState<RestorePoint[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  useEffect(() => { void readRestorePoints().then(setPoints).catch((e) => setMessage(String(e))) }, [])
  return <section className="section"><h4>Restore points</h4>
    <p className="hint">OpenRig keeps the latest five local restore points. Opening one starts an unsaved copy. The current drawing is saved as a restore point first.</p>
    <div className="btns"><input aria-label="Restore point name" placeholder="Optional restore point name" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" disabled={busy} onClick={async () => {
        setBusy(true)
        try { setPoints(await saveRestorePoint(useStore.getState().project, name.trim() || 'Manual restore point')); setName(''); setMessage('Restore point saved.') }
        catch (e) { setMessage(String(e)) } finally { setBusy(false) }
      }}>Save restore point</button></div>
    {points.map((point) => <div key={point.id} className="row">
      <span>{point.project.name} · {point.label} · {new Date(point.at).toLocaleString()}</span>
      <button className="btn small" disabled={busy} onClick={async () => {
        const store = useStore.getState()
        setBusy(true)
        try {
          await saveRestorePoint(store.project, 'Before opening a restore point')
          if (useStore.getState().project !== store.project) throw new Error('The drawing changed while saving. Open the restore point again.')
          store.loadProject(structuredClone(point.project))
          store.set({ showTools: null, dirty: true, status: 'Opened restore point as an unsaved copy.' })
        } catch (e) { setMessage(String(e)) } finally { setBusy(false) }
      }}>Open copy</button>
    </div>)}
    <p role="status">{message}</p>
  </section>
}
