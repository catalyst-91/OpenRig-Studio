import { useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { loadSetImage } from '../views/setMeshes'
import { mediaSurface, spansMedia, type ImageFit } from '../engine/artworkMapping'
import { Field, Modal } from './ui'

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
  const objects = useStore((s) => s.project.objects)
  const media = kind === 'media'
  const followers = media && objects.some((item) => mediaSurface(item) && item.artworkSourceId === object.id)
  const sources = media ? objects.filter((item): item is BoxObj => mediaSurface(item) && item.id !== object.id &&
    spansMedia(item) && !item.artworkSourceId) : []
  const linked = object.artworkSourceId && sources.some((item) => item.id === object.artworkSourceId)
  const url = media ? object.media?.imageData : object.image
  const name = (media ? object.media?.label : undefined) ?? object.name
  const hasImage = media ? object.media?.kind === 'image' : !!url
  return <div className="artwork-control">
    {media && (sources.length > 0 || object.artworkSourceId) && <Field label="Media layout">
      <select value={object.artworkSourceId ?? ''} disabled={followers} onChange={(e) => update(object.id, { artworkSourceId: e.target.value || undefined })}>
        <option value="">Use this surface’s media</option>
        {object.artworkSourceId && !linked && <option value={object.artworkSourceId} disabled>Shared media source missing</option>}
        {sources.map((item) => <option key={item.id} value={item.id}>Span media from {item.name}</option>)}
      </select>
    </Field>}
    {followers && <p className="hint">This media spans linked surfaces using their positions. Change fitting here to update all linked surfaces.</p>}
    {!linked && <Field label={media ? "Media fit" : "Image fit"}><select value={object.imageFit ?? 'contain'} onChange={(e) => update(object.id, { imageFit: e.target.value as ImageFit })}>
      <option value="contain">Fit entire image</option>{media && <option value="cover">Fill and crop</option>}<option value="stretch">Stretch to fit</option>
    </select></Field>}
    {linked && <p className="hint">Uses the shared playback and fit from the source surface.</p>}
    {url && !linked && <img src={url} alt="" />}
    {!linked && <div className="btns">
      <ImagePickerButton label={hasImage ? 'Replace image…' : 'Choose image…'} current={url ? { url, name } : undefined} onApply={(art) =>
        update(object.id, media
          ? { media: { kind: 'image', imageData: art.url, label: art.name, brightness: object.media?.brightness ?? 1 } }
          : { image: art.url })
      } />
      {media && <button className="btn small" onClick={async () => {
        const file = await window.api.pickVideo()
        if (file) update(object.id, { media: { kind: 'video', path: file.path, label: file.name, brightness: object.media?.brightness ?? 1 } })
      }}>{object.media?.kind === 'video' ? 'Replace video…' : 'Choose video…'}</button>}
      {media && object.media?.kind === 'video' && <span className="hint">{object.media.label ?? 'Video file'}</span>}
      {hasImage && <button className="btn small" onClick={() => update(object.id, media ? { media: undefined } : { image: undefined })}>Remove image</button>}
    </div>}
  </div>
}
