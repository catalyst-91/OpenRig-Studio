import productionModelsPack from '../../../shared/productionModelsPack.json'
// Stage object library: searchable, by category, with isometric thumbnails. Click to place or drag into the view.
import { PatchEquipmentLibrary } from './PatchEquipment'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Upload, Box as BoxIcon, Trash2 } from 'lucide-react'
import { makeBox, uid, useStore } from '../lib/store'
import { thumbnail } from '../views/thumbs'
import { importModel, type ModelAsset } from '../library/customModels'
import { stageAirEffect, SFX_DEFAULTS } from '../engine/sfx'
import { sceneryDrag } from '../lib/placementDrag'
import { STAGE_CATEGORIES, STAGE_OBJECTS, type StageCategory, type StageObject } from '../library/stageObjects'
import { surfaceBelow } from '../engine/conflicts'
import { CLASSES } from '../engine/classes'
import type { BoxObj, Project } from '../lib/types'

const LAYER_FOR: Record<string, string> = { staging: 'Stage', audio: 'Audio', lighting: 'Lighting', video: 'Video', venue: 'Venue', rigging: 'Rigging' }

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16)
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)))
  return `rgb(${c(16)},${c(8)},${c(0)})`
}

/** Rendered 3D thumbnail, falling back to the SVG drawing when WebGL isn't available. */
export function Thumb({ o, size = 56 }: { o: StageObject; size?: number }) {
  const [url, setUrl] = useState<string | null>(() => thumbnail(o.id, o.parts, o.size, o.color, () => {}))
  useEffect(() => {
    let live = true
    const u = thumbnail(o.id, o.parts, o.size, o.color, (u) => { if (live) setUrl(u) })
    if (u) setUrl(u)
    return () => { live = false }
  }, [o])
  if (url === null) return <IsoThumb o={o} size={size} />
  return url ? <img src={url} width={size} height={size} alt="" draggable={false} /> : <span className="lib-thumb-wait" style={{ width: size, height: size }} />
}

/** Tiny isometric drawing of an object's parts (viewed from front-left, above). */
export function IsoThumb({ o, size = 56 }: { o: StageObject; size?: number }) {
  const { polys, box } = useMemo(() => {
    const S = o.size
    const pr = (x: number, y: number, z: number): [number, number] => [(x - y) / Math.SQRT2, -(x + y + 2 * z) / Math.sqrt(6)]
    const parts = o.parts.map((q) => {
      const c = { x: q.pos.x * S.x, y: q.pos.y * S.y, z: q.pos.z * S.z }
      const h = { x: (q.size.x * S.x) / 2, y: (q.size.y * S.y) / 2, z: (q.size.z * S.z) / 2 }
      return { q, c, h }
    }).sort((a, b) => (b.c.x + b.c.y - b.c.z) - (a.c.x + a.c.y - a.c.z))
    const polys: { d: string; fill: string; ellipse?: [number, number, number, number] }[] = []
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    const grow = ([x, y]: [number, number]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y) }
    for (const { q, c, h } of parts) {
      const col = q.color ?? o.color
      const x0 = c.x - h.x, x1 = c.x + h.x, y0 = c.y - h.y, y1 = c.y + h.y, z0 = c.z - h.z, z1 = c.z + h.z
      const face = (pts: [number, number, number][], k: number) => {
        const pp = pts.map((t) => pr(...t)); pp.forEach(grow)
        polys.push({ d: 'M' + pp.map((t) => t.map((n) => n.toFixed(3)).join(' ')).join('L') + 'Z', fill: shade(col, k) })
      }
      if (q.shape === 'sph') {
        const [cx, cy] = pr(c.x, c.y, c.z); const r = Math.max(h.x, h.y, h.z)
        grow([cx - r, cy - r]); grow([cx + r, cy + r])
        polys.push({ d: '', fill: shade(col, 1), ellipse: [cx, cy, Math.max(h.x, h.y) * 1.05, h.z * 1.05] })
        continue
      }
      face([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], 0.62) // left
      face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], 0.85) // front
      face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], 1.15) // top
    }
    return { polys, box: [minX, minY, maxX - minX || 1, maxY - minY || 1] }
  }, [o])
  const pad = Math.max(box[2], box[3]) * 0.08
  return (
    <svg width={size} height={size} viewBox={`${box[0] - pad} ${box[1] - pad} ${box[2] + 2 * pad} ${box[3] + 2 * pad}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {polys.map((p, i) => p.ellipse
        ? <ellipse key={i} cx={p.ellipse[0]} cy={p.ellipse[1]} rx={p.ellipse[2]} ry={p.ellipse[3]} fill={p.fill} />
        : <path key={i} d={p.d} fill={p.fill} stroke="rgba(0,0,0,.35)" strokeWidth={Math.max(box[2], box[3]) * 0.006} strokeLinejoin="round" />)}
    </svg>
  )
}

/** First clear spot on a grid across the stage for an item of this footprint (0.25 m clearance). */
export function freeSpot(p: Project, w: number, d: number): { x: number; y: number } {
  const boxes = p.objects.filter((o): o is BoxObj => o.kind === 'box' && !!(o.furnitureParts?.length || o.model))
    .map((o) => { const r = ((o.rot?.z ?? 0) * Math.PI) / 180, c = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r)); return { x: o.pos.x, y: o.pos.y, hw: (o.size.x * c + o.size.y * sn) / 2, hd: (o.size.x * sn + o.size.y * c) / 2 } })
  const gap = 0.25
  const clear = (x: number, y: number) => boxes.every((b) => Math.abs(b.x - x) >= b.hw + w / 2 + gap || Math.abs(b.y - y) >= b.hd + d / 2 + gap)
  for (let ring = 0; ring < 60; ring++) {
    const y = 1.5 + d / 2 + ring * 0.5
    for (let i = 0; i <= 24; i++) { const x = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5; if (clear(x, y)) return { x, y } }
  }
  return { x: 0, y: 1.5 + d / 2 }
}

export function createStageObject(p: Project, item: StageObject, at?: { x: number; y: number }): BoxObj {
  const n = p.objects.filter((o) => o.kind === 'box' && o.name.startsWith(item.name)).length
  // put new items in the first clear spot so they don't land on top of each other
  const spot = at ?? freeSpot(p, item.size.x, item.size.y)
  const { x, y } = spot
  const floor = surfaceBelow(p, { x, y, z: 50 })
  const layer = LAYER_FOR[item.cls] ?? 'Stage'
  const o = makeBox(n ? `${item.name} ${n + 1}` : item.name, { x, y, z: floor + (item.hang ?? 0) + item.size.z / 2 }, { ...item.size }, 'set', item.color, layer)
  const airEffect = stageAirEffect(item.name)
  if (airEffect) o.sfx = { ...SFX_DEFAULTS[airEffect] }
  o.furnitureParts = structuredClone(item.parts)
  o.weightKg = item.kg
  if (/^(performer|singer|guitarist|presenter|audience member|seated person|wheelchair user)/i.test(item.name)) o.beatCharacter = true
  o.cls = item.cls
  if (/^(broadcast camera|cinema camera|ptz camera)/i.test(item.name))
    o.cameraSymbol = { ptz: /^ptz/i.test(item.name), show: true }
  return o
}

export function createModelObject(p: Project, asset: ModelAsset): BoxObj {
  const { x, y } = freeSpot(p, asset.size.x, asset.size.y)
  const floor = surfaceBelow(p, { x, y, z: 50 })
  const o = makeBox(asset.name, { x, y, z: floor + asset.size.z / 2 }, { ...asset.size }, 'set', '#8a8f98', 'Stage')
  o.model = { asset }
  return o
}

function OptionalModelPack() {
  const [installed, setInstalled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => { void window.api.productionModelsStatus().then(setInstalled).catch(() => {}) }, [])
  const matches = useMemo(() => productionModelsPack.entries.filter((entry) => entry.toLowerCase().includes(query.trim().toLowerCase())), [query])
  async function install(url?: string | true) {
    setBusy(true)
    setStatus('')
    try {
      if (await window.api.installProductionModelsPack(url)) {
        setInstalled(true)
        setStatus(`Verified and indexed ${productionModelsPack.entries.length} files.`)
      }
    } catch (error) { setStatus((error as Error).message) } finally { setBusy(false) }
  }
  return (
    <details className="section">
      <summary>OpenRig Production Models · {(productionModelsPack.bytes / 1e9).toFixed(2)} GB</summary>
      <p className="hint">Install from a direct ZIP link or select the saved ZIP. Export SketchUp models as GLB or OBJ before placing them in OpenRig.</p>

      <div className="btns">
        {!installed && <button className="btn small" disabled={busy} onClick={() => void install(link.trim() || true)}>Download pack</button>}
        <button className="btn small" disabled={busy} onClick={() => void install()}>Index local ZIP…</button>
        {installed && <button className="btn small" onClick={async () => {
          try {
            if (!await window.api.revealProductionModelsPack()) {
              setInstalled(false)
              setStatus('The indexed ZIP has moved. Select its new location to restore the library.')
            }
          } catch (error) { setStatus((error as Error).message) }
        }}>Show ZIP</button>}
      </div>
      {!installed && <details>
        <summary>Use another server</summary>
        <input type="url" value={link} onChange={(event) => setLink(event.target.value)} aria-label="Alternate pack server URL" placeholder="Direct ZIP or HTTPS folder URL" />
      </details>}
      {(busy || status) && <p className="hint" role="status">{busy ? 'Downloading or verifying the pack…' : status}</p>}
      {installed && <>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search OpenRig Production Models files" aria-label="Search OpenRig Production Models files" />
        <p className="hint">{matches.length} matching files{matches.length > 25 ? ' · showing the first 25' : ''}</p>
        <ul>{matches.slice(0, 25).map((entry) => <li key={entry} title={entry}>{entry.split('/').at(-1)}</li>)}</ul>
      </>}
    </details>
  )
}

function MyModels() {
  const [models, setModels] = useState<ModelAsset[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = useStore((s) => s.addObjects)
  const select = useStore((s) => s.select)
  useEffect(() => { void window.api.libLoad('custom-models').then((d) => { if (Array.isArray(d)) setModels(d) }).catch(() => {}) }, [])
  const save = async (next: ModelAsset[]) => { await window.api.libSave('custom-models', next); setModels(next) }
  return (
    <div className="lib-mine">
      <div className="lib-mine-head">
        <span>My 3D models <small>GLB, OBJ, FBX, DAE, 3DS or STL, kept on this computer</small></span>
        <button className="btn small" disabled={busy} onClick={async () => {
          setBusy(true); setError('')
          try {
            const files = await window.api.openFiles([{ name: '3D model', extensions: ['glb', 'obj', 'fbx', 'dae', '3ds', 'stl'] }], true)
            const added: ModelAsset[] = []
            for (const f of files ?? []) added.push(await importModel(f, uid()))
            if (added.length) await save([...models, ...added])
          } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
        }}><Upload size={12} /> {busy ? 'Importing…' : 'Import model…'}</button>
      </div>
      <OptionalModelPack />
      {error && <p className="hint" role="alert" style={{ color: 'var(--bad, #e66)' }}>{error}</p>}
      {!models.length && <p className="hint">Import a self-contained GLB (with embedded textures) or an OBJ from SketchUp, Blender, Vectorworks or a manufacturer's site. It appears here to place like any other item.</p>}
      {!!models.length && <div className="lib-grid">
        {models.map((m) => (
          <div key={m.id} className="lib-item lib-model" title={`${m.name}\n${m.size.x.toFixed(2)} × ${m.size.y.toFixed(2)} × ${m.size.z.toFixed(2)} m\nClick to place, or drag into the 3D view`}
            role="button" tabIndex={0} {...sceneryDrag(() => [createModelObject(useStore.getState().project, m)])}
            onClick={() => { const o = createModelObject(useStore.getState().project, m); add([o]); select([o.id]) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { const o = createModelObject(useStore.getState().project, m); add([o]); select([o.id]) } }}>
            <BoxIcon size={30} strokeWidth={1.3} />
            <span className="nm">{m.name}</span>
            <button className="lib-del" aria-label={`Remove ${m.name} from my models`} onClick={(e) => { e.stopPropagation(); void save(models.filter((x) => x.id !== m.id)) }}><Trash2 size={11} /></button>
          </div>
        ))}
      </div>}
    </div>
  )
}

export function StageLibrary() {
  const add = useStore((s) => s.addObjects)
  const select = useStore((s) => s.select)
  const showLibrary = useStore((s) => s.showLibrary)
  const set = useStore((s) => s.set)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<StageCategory | 'All' | 'Mine'>('All')
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!showLibrary) return
    ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    input.current?.focus()
    set({ showLibrary: false })
  }, [showLibrary, set])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const list = cat === 'Mine' ? [] : STAGE_OBJECTS.filter((o) => (cat === 'All' || o.cat === cat) && words.every((w) => `${o.name} ${o.cat} ${o.tags ?? ''}`.toLowerCase().includes(w)))
  const place = (item: StageObject) => {
    const o = createStageObject(useStore.getState().project, item)
    add([o]); select([o.id])
    set({ status: `Placed ${o.name}. Drag it into position, or drag items from the library straight into the view.` })
  }
  const counts = useMemo(() => Object.fromEntries(STAGE_CATEGORIES.map((c) => [c, STAGE_OBJECTS.filter((o) => o.cat === c).length])), [])
  return (
    <div className="section stage-lib" ref={ref}>
      <PatchEquipmentLibrary />
      <h4>Stage objects library <span className="hint" style={{ margin: 0, fontWeight: 400 }}>{STAGE_OBJECTS.length} items</span></h4>
      <div className="lib-search"><Search size={13} /><input ref={input} placeholder="Search tables, wedges, drum kit…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="lib-cats">
        <button className={cat === 'All' ? 'on' : ''} onClick={() => setCat('All')}>All</button>
        {STAGE_CATEGORIES.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c} <small>{counts[c]}</small></button>)}
        <button className={cat === 'Mine' ? 'on' : ''} onClick={() => setCat('Mine')}>My models</button>
      </div>
      {cat === 'Mine' && <MyModels />}
      <div className="lib-grid">
        {list.map((item) => {
          const cls = CLASSES.find((c) => c.id === item.cls)
          return (
            <button key={item.id} className="lib-item" title={`${item.name}\n${item.size.x.toFixed(2)} × ${item.size.y.toFixed(2)} × ${item.size.z.toFixed(2)} m · ${item.kg} kg · ${cls?.label}\nClick to place, or drag into the 3D view`}
              {...sceneryDrag(() => [createStageObject(useStore.getState().project, item)])} onClick={() => place(item)}>
              <Thumb o={item} />
              <span className="nm">{item.name}</span>
              <span className="cl" style={{ background: cls?.color }} />
            </button>
          )
        })}
        {!list.length && cat !== 'Mine' && <p className="hint">Nothing matches “{q}”.</p>}
      </div>
    </div>
  )
}
