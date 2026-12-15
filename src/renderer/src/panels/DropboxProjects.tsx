import { useEffect, useState } from 'react'
import type { DropboxEntry, DropboxListing } from '../../../main/dropboxProjects'
import { useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { pushRecent } from './Extras'
import { Field, Modal } from './ui'
import { makeDropboxPackage } from '../export/projectPackage'
import { isDropboxPackageName } from '../../../shared/projectPackage'

type Status = Awaited<ReturnType<Window['api']['dropboxStatus']>>

export function DropboxProjects({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<Status>()
  const [key, setKey] = useState('')
  const [code, setCode] = useState('')
  const [authorizing, setAuthorizing] = useState(false)
  const [folder, setFolder] = useState({ path: '', name: 'Dropbox' })
  const [listing, setListing] = useState<DropboxListing>({ entries: [] })
  const [selected, setSelected] = useState<DropboxEntry>()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const name = useStore((s) => s.project.name)
  const work = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError('')
    setMessage('')
    try { await fn() } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }
  const openFolder = async (path: string, name: string) => {
    const contents = await window.api.dropboxList(path)
    setFolder({ path, name })
    setListing(contents)
    setSelected(undefined)
    setLink('')
  }
  useEffect(() => {
    let mounted = true
    void window.api.dropboxStatus().then(async (connection) => {
      if (!mounted) return
      setStatus(connection)
      if (!connection.connected) return
      setBusy('Loading projects…')
      const root = await window.api.dropboxList('')
      if (mounted) setListing(root)
    }).catch((cause) => { if (mounted) setError(String(cause)) })
      .finally(() => { if (mounted) setBusy('') })
    return () => { mounted = false }
  }, [])

  const upload = () => work('Building project package…', async () => {
    const { project, library } = useStore.getState()
    const bytes = await makeDropboxPackage(project, library.userSpeakers, window.api.dropboxReadAsset)
    setBusy('Uploading project package…')
    const uploaded = await window.api.dropboxUpload(folder.path, project.name || 'Show', bytes)
    setListing((current) => ({ ...current, entries: [...current.entries.filter((entry) => entry.path !== uploaded.path), uploaded] }))
    setSelected(uploaded)
    setLink('')
    setMessage(`Uploaded ${uploaded.name}.`)
  })
  const download = (open: boolean) => {
    if (!selected) return
    const original = useStore.getState()
    if (open && original.dirty && !window.confirm('Open the Dropbox project and discard unsaved changes to this show?')) return
    return work(open ? 'Opening project…' : 'Downloading project…', async () => {
      const { name, bytes } = await window.api.dropboxDownload(selected.path)
      const packageFile = isDropboxPackageName(name)
      if (open) {
        const local = packageFile ? await window.api.dropboxUnpack(bytes) : undefined
        const project = JSON.parse(new TextDecoder().decode(local?.bytes ?? bytes)) as Project
        if (project?.format !== 'openrig-project' || !Array.isArray(project.objects) || !project.fixtureTypes) throw new Error('This file is not a valid OpenRig project.')
        if (useStore.getState().project !== original.project) throw new Error('The current show changed during download. Save it before opening the Dropbox project.')
        useStore.getState().loadProject(project, local?.path)
        if (local) pushRecent(local.path, project.name)
        useStore.setState({ dirty: !local, status: local
          ? `Opened ${project.name} and its assets from Dropbox.`
          : `Opened ${name} from Dropbox. Use Save for a local copy.` })
        onClose()
      } else {
        const path: string | undefined = await window.api.saveFile(name, [
          packageFile ? { name: 'OpenRig project package', extensions: ['zip'] } : { name: 'OpenRig project', extensions: ['orig'] },
        ], bytes)
        if (path) {
          if (!packageFile) pushRecent(path, name.replace(/\.orig$/i, ''))
          setMessage(`Downloaded ${name}.`)
        }
      }
    })
  }

  return <Modal title="Dropbox projects" onClose={() => { if (!busy) onClose() }} wide>
    {!status && !error && <p role="status">Checking Dropbox connection…</p>}
    {status && !status.connected && <>
      {!status.configured && <>
        <Field label="Dropbox app key"><input value={key} onChange={(event) => setKey(event.target.value)} disabled={!!busy} /></Field>
        <details>
          <summary>Set up the Dropbox app key</summary>
          <p>In the <a href="https://www.dropbox.com/developers/apps" target="_blank" rel="noreferrer">Dropbox App Console</a>, create a scoped app and allow public clients. Use Full Dropbox to browse shared folders, or App Folder to work only inside the app’s folder. Enable <code>files.metadata.read</code>, <code>files.content.read</code>, <code>files.content.write</code>, <code>sharing.read</code>, and <code>sharing.write</code>. Enter its app key here.</p>
        </details>
      </>}
      {!status.remembered && <p className="hint">This computer has no available secure keychain. The connection will last until OpenRig closes.</p>}
      <div className="btns"><button className="btn" disabled={!!busy || !status.configured && !key.trim()} onClick={() => void work('Opening Dropbox…', async () => {
        await window.api.dropboxAuthorize(key)
        setAuthorizing(true)
      })}>Authorize in Dropbox</button></div>
      {authorizing && <>
        <Field label="Dropbox authorization code"><input type="password" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} disabled={!!busy} /></Field>
        <button className="btn primary" disabled={!!busy || !code.trim()} onClick={() => void work('Connecting to Dropbox…', async () => {
          await window.api.dropboxConnect(code)
          setCode('')
          setAuthorizing(false)
          setStatus(await window.api.dropboxStatus())
          await openFolder('', 'Dropbox')
        })}>Connect</button>
      </>}
    </>}
    {status?.connected && <>
      <div className="row">
        <strong>{folder.name}</strong>
        {folder.path && <button className="btn small" disabled={!!busy} onClick={() => {
          const parent = folder.path.slice(0, folder.path.lastIndexOf('/'))
          void work('Loading folder…', () => openFolder(parent, parent.split('/').at(-1) || 'Dropbox'))
        }}>Up a folder</button>}
        <button className="btn small" disabled={!!busy} onClick={() => void work('Refreshing projects…', () => openFolder(folder.path, folder.name))}>Refresh</button>
        <button className="btn small" disabled={!!busy} onClick={() => void work('Disconnecting…', async () => {
          await window.api.dropboxDisconnect()
          setStatus(await window.api.dropboxStatus())
          setSelected(undefined)
          setLink('')
        })}>Disconnect</button>
      </div>
      <div className="list" style={{ maxHeight: 280, overflow: 'auto' }}>
        {!listing.entries.length && !busy && <p className="hint">No OpenRig projects or folders here.</p>}
        {[...listing.entries].sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || a.name.localeCompare(b.name)).map((entry) =>
          <div className="row" key={entry.path}>
            <button type="button" className={selected?.path === entry.path ? 'btn small primary' : 'btn small'} disabled={!!busy}
              onClick={() => entry.kind === 'folder' ? void work('Loading folder…', () => openFolder(entry.path, entry.name)) : (setSelected(entry), setLink(''))}>
              {entry.name}{entry.kind === 'folder' ? ' /' : ''}
            </button>
          </div>)}
        {listing.cursor && <button className="btn small" disabled={!!busy} onClick={() => void work('Loading more projects…', async () => {
          const next = await window.api.dropboxList(folder.path, listing.cursor)
          setListing({ entries: [...new Map([...listing.entries, ...next.entries].map((entry) => [entry.path, entry])).values()], cursor: next.cursor })
        })}>Load more</button>}
      </div>
      <div className="btns">
        <button className="btn primary" disabled={!!busy} onClick={() => void upload()}>Upload {name || 'current show'} package</button>
        <button className="btn" disabled={!!busy || !selected} onClick={() => void download(false)}>Download</button>
        <button className="btn" disabled={!!busy || !selected} onClick={() => void download(true)}>Open from Dropbox</button>
        <button className="btn" disabled={!!busy || !selected} onClick={() => selected && void work('Getting share link…', async () => {
          setLink(await window.api.dropboxShare(selected.path))
        })}>Get share link</button>
      </div>
      {link && <Field label="Share link"><input value={link} readOnly onFocus={(event) => event.target.select()} />
        <button className="btn small" onClick={() => void work('Copying link…', async () => {
          await navigator.clipboard.writeText(link)
          setMessage('Share link copied.')
        })}>Copy link</button>
      </Field>}
      <p className="hint">Packages include the show and its linked files. Reconnect live cameras or display captures on the other computer.</p>
    </>}
    {(busy || message) && <p role="status">{busy || message}</p>}
    {error && <p className="bad" role="alert">{error}</p>}
  </Modal>
}
