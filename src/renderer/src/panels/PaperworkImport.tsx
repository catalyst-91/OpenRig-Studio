import { useState } from 'react'
import type { PaperworkAttachment } from '../lib/paperwork'
import { importPaperwork } from '../library/paperwork'
import { uid, useStore } from '../lib/store'

export function PaperworkImport() {
  const files = useStore((s) => s.project.paperwork)
  const commit = useStore((s) => s.commit)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setBusy(true)
    setMessage('')
    try {
      const selected = await window.api.openFiles([{ name: 'PDF and images', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'svg'] }], true)
      const added: PaperworkAttachment[] = []
      const errors: string[] = []
      for (const file of selected) {
        try { added.push(await importPaperwork(file, uid())) }
        catch { errors.push(file.name) }
      }
      if (added.length) commit((p) => { (p.paperwork ??= []).push(...added) })
      setMessage(errors.length ? 'Could not import ' + errors.join(', ') : added.length ? 'Imported ' + added.length + ' document(s).' : '')
    } catch (error) { setMessage(String(error)) }
    finally { setBusy(false) }
  }
  return <div className="section">
    <h4>Imported paperwork</h4>
    <button className="btn" disabled={busy} onClick={() => void load()}>{busy ? 'Importing…' : 'Import paperwork…'}</button>
    <p className="hint">Add PDFs and images. Save Word, spreadsheets or other documents as PDF first. Exported pages use the source filename and the show title block.</p>
    {message && <p role="status">{message}</p>}
    <div className="list">{files?.map((file) => <div className="row" key={file.id}>
      <span>{file.name} · {file.pages.length} page{file.pages.length === 1 ? '' : 's'}</span>
      <button className="btn small" onClick={() => commit((p) => { p.paperwork = p.paperwork?.filter((f) => f.id !== file.id) })}>Remove</button>
    </div>)}</div>
  </div>
}
