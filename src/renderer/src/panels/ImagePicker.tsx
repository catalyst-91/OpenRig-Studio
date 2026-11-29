import { useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { loadSetImage } from '../views/setMeshes'
import { Modal } from './ui'

interface Artwork {
  url: string
  name: string
}

const extensions = ['png', 'jpg', 'jpeg', 'webp', 'svg']
let recent: Artwork[] = []

export function ImagePickerButton({ label, current, onApply }: {
  label: string; current?: Artwork; onApply: (art: Artwork) => void
}) {
  const [open, setOpen] = useState(false)
  return <>
    <button className="btn small" onClick={() => setOpen(true)}><ImagePlus size={14} />{label}</button>
    {open && <ImagePicker current={current} close={() => setOpen(false)} apply={(art) => {
      recent = [art, ...recent.filter((image) => image.url !== art.url)].slice(0, 8)
      onApply(art)
      setOpen(false)
    }} />}
  </>
}

function ImagePicker({ close, apply, current }: { close: () => void; apply: (art: Artwork) => void; current?: Artwork }) {
  const objects = useStore((s) => s.project.objects)
  const [selected, setSelected] = useState<Artwork | undefined>(current)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const library = new Map<string, Artwork>()
  for (const art of recent) library.set(art.url, art)
  for (const o of objects) {
    if (o.kind !== 'box') continue
    if (o.image) library.set(o.image, library.get(o.image) ?? { url: o.image, name: o.name })
    if (o.media?.imageData) library.set(o.media.imageData, library.get(o.media.imageData) ?? { url: o.media.imageData, name: o.media.label ?? o.name })
  }
  const load = async (getFile: () => Promise<{ data: Uint8Array; name: string } | undefined>) => {
    setBusy(true)
    setError('')
    try {
      const file = await getFile()
      if (file) {
        const { url } = await loadSetImage(file.data, file.name)
        setSelected({ url, name: file.name })
      }
    } catch {
      setError('Could not open that image. Choose a PNG, JPEG, WebP or SVG.')
    } finally {
      setBusy(false)
    }
  }
  return <Modal title="Choose image" wide onClose={close} footer={
    <div className="btns">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!selected || busy} onClick={() => selected && apply(selected)}>Apply image</button>
    </div>
  }>
    <div className="artwork-picker">
      <div className="artwork-preview" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault()
        const file = e.dataTransfer.files[0]
        if (!file || busy) return
        void load(async () => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) }))
      }}>
        {selected ? <img src={selected.url} alt={selected.name} /> : <p className="hint">Drop an image here or choose one below.</p>}
      </div>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => void load(async () =>
          (await window.api.openFiles([{ name: 'Images', extensions }]))[0]
        )}>{busy ? 'Loading…' : 'Browse files…'}</button>
        {selected && <span className="artwork-name">{selected.name}</span>}
      </div>
      {error && <p className="bad" role="alert">{error}</p>}
      {library.size > 0 && <>
        <h4>Project and recent images</h4>
        <div className="artwork-recent">
          {[...library.values()].map((art, i) => <button className="btn" type="button" key={i}
            aria-pressed={selected?.url === art.url} disabled={busy} onClick={() => setSelected(art)}>
            <img src={art.url} alt="" /><span>{art.name}</span>
          </button>)}
        </div>
      </>}
    </div>
  </Modal>
}

export function ObjectArtwork({ object, kind }: { object: BoxObj; kind: 'media' | 'surface' }) {
  const update = useStore((s) => s.updateObj)
  const media = kind === 'media'
  const url = media ? object.media?.imageData : object.image
  const name = (media ? object.media?.label : undefined) ?? object.name
  const hasImage = media ? object.media?.kind === 'image' : !!url
  return <div className="artwork-control">
    {url && <img src={url} alt="" />}
    <div className="btns">
      <ImagePickerButton label={hasImage ? 'Replace image…' : 'Choose image…'} current={url ? { url, name } : undefined} onApply={(art) =>
        update(object.id, media
          ? { media: { kind: 'image', imageData: art.url, label: art.name, brightness: object.media?.brightness ?? 1 } }
          : { image: art.url })
      } />
      {hasImage && <button className="btn small" onClick={() => update(object.id, media ? { media: undefined } : { image: undefined })}>Remove image</button>}
    </div>
  </div>
}
