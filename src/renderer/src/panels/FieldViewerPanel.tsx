// Phone field viewer: share a read-only, searchable copy of the show to phones on the same Wi-Fi with a QR
// code (it updates as the show changes), or save it as a single HTML file to send round.
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fieldData, fieldViewerHtml } from '../export/fieldViewer'
import { useStore } from '../lib/store'

const qrSvg = (url: string) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 3, scalable: true }) }

export function FieldViewerPanel() {
  const project = useStore((s) => s.project)
  const user = useStore((s) => s.library.userSpeakers)
  const [urls, setUrls] = useState<string[]>([])
  const [pick, setPick] = useState(0)
  const [status, setStatus] = useState('')
  const data = useMemo(() => fieldData(project, user), [project, user])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { void window.api.fieldStatus().then((s) => setUrls(s.running ? s.urls : [])) }, [])
  // push the latest show to phones a moment after each change
  useEffect(() => {
    if (!urls.length) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { void window.api.fieldUpdate(fieldViewerHtml(project, user, true)) }, 1200)
    return () => clearTimeout(timer.current)
  }, [project, user, urls.length])
  const start = async () => {
    setStatus('')
    try { const r = await window.api.fieldStart(fieldViewerHtml(project, user, true)); setUrls(r.urls); setPick(0) } catch (e) { setStatus((e as Error).message) }
  }
  const stop = async () => { await window.api.fieldStop(); setUrls([]) }
  const save = async () => {
    try { const f = await window.api.saveFile(`${project.name} - field view.html`, [{ name: 'Web page', extensions: ['html'] }], fieldViewerHtml(project, user, false)); if (f) setStatus('Saved ' + f) } catch (e) { setStatus((e as Error).message) }
  }
  const url = urls[Math.min(pick, urls.length - 1)]
  return (
    <section className="section">
      <h4>Phone field viewer</h4>
      <p className="hint">A read-only copy of the show for phones and tablets: lighting and rigging plots, fixtures with address and circuit, hoists with loads and trims, focus palettes and power, all searchable. Share it over this computer's Wi-Fi with a QR code — it updates on the phones as you edit — or save it as one HTML file that works offline.</p>
      <div className="kv">
        <span>Fixtures</span><span>{data.fixtures.length}</span>
        <span>Hoists</span><span>{data.hoists.length}</span>
        <span>Focus palettes</span><span>{data.focus.length}</span>
        <span>Distros</span><span>{data.power.length}</span>
      </div>
      <div className="btns">
        {urls.length ? <button className="btn" onClick={() => void stop()}>Stop sharing</button> : <button className="btn primary" onClick={() => void start()}>Share on Wi-Fi</button>}
        <button className="btn" onClick={() => void save()}>Save as HTML…</button>
      </div>
      {url && <>
        <p className="hint">Scan with the phone camera. The phone must be on the same network as this computer; nothing is sent to the internet. The link includes a private code, so only people with the QR or link can open it.</p>
        <div style={{ background: '#fff', width: 220, height: 220, padding: 6, borderRadius: 6 }} dangerouslySetInnerHTML={{ __html: qrSvg(url) }} />
        {urls.length > 1 && <select value={pick} onChange={(e) => setPick(Number(e.target.value))}>{urls.map((u, i) => <option key={u} value={i}>{u.replace(/\/[0-9a-f]+\/$/, '')}</option>)}</select>}
        <p><code style={{ userSelect: 'all' }}>{url}</code></p>
        <p className="hint">If the phone cannot connect, allow OpenRig Studio through this computer's firewall for private networks, and check guest Wi-Fi is not isolating devices.</p>
      </>}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
