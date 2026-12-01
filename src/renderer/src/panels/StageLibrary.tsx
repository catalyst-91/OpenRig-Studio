// Stage object library: searchable, by category, with isometric thumbnails. Click to place or drag into the view.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { makeBox, useStore } from '../lib/store'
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

export function createStageObject(p: Project, item: StageObject, at?: { x: number; y: number }): BoxObj {
  const n = p.objects.filter((o) => o.kind === 'box' && o.name.startsWith(item.name)).length
  // spread new items on a 1.6 m grid across the stage so they don't land on top of each other
  const k = p.objects.filter((o) => o.kind === 'box' && o.furnitureParts?.length).length
  const x = at?.x ?? ((k % 7) - 3) * 1.6
  const y = at?.y ?? 1.5 + (Math.floor(k / 7) % 4) * 1.6
  const floor = surfaceBelow(p, { x, y, z: 50 })
  const layer = LAYER_FOR[item.cls] ?? 'Stage'
  const o = makeBox(n ? `${item.name} ${n + 1}` : item.name, { x, y, z: floor + item.size.z / 2 }, { ...item.size }, 'set', item.color, layer)
  o.furnitureParts = structuredClone(item.parts)
  o.weightKg = item.kg
  o.cls = item.cls
  return o
}

export function StageLibrary() {
  const add = useStore((s) => s.addObjects)
  const select = useStore((s) => s.select)
  const showLibrary = useStore((s) => s.showLibrary)
  const set = useStore((s) => s.set)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<StageCategory | 'All'>('All')
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!showLibrary) return
    ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    input.current?.focus()
    set({ showLibrary: false })
  }, [showLibrary, set])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const list = STAGE_OBJECTS.filter((o) => (cat === 'All' || o.cat === cat) && words.every((w) => `${o.name} ${o.cat} ${o.tags ?? ''}`.toLowerCase().includes(w)))
  const place = (item: StageObject) => {
    const o = createStageObject(useStore.getState().project, item)
    add([o]); select([o.id])
    set({ status: `Placed ${o.name}. Drag it into position, or drag items from the library straight into the view.` })
  }
  const counts = useMemo(() => Object.fromEntries(STAGE_CATEGORIES.map((c) => [c, STAGE_OBJECTS.filter((o) => o.cat === c).length])), [])
  return (
    <div className="section stage-lib" ref={ref}>
      <h4>Stage objects library <span className="hint" style={{ margin: 0, fontWeight: 400 }}>{STAGE_OBJECTS.length} items</span></h4>
      <div className="lib-search"><Search size={13} /><input ref={input} placeholder="Search tables, wedges, drum kit…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="lib-cats">
        <button className={cat === 'All' ? 'on' : ''} onClick={() => setCat('All')}>All</button>
        {STAGE_CATEGORIES.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c} <small>{counts[c]}</small></button>)}
      </div>
      <div className="lib-grid">
        {list.map((item) => {
          const cls = CLASSES.find((c) => c.id === item.cls)
          return (
            <button key={item.id} className="lib-item" title={`${item.name}\n${item.size.x.toFixed(2)} × ${item.size.y.toFixed(2)} × ${item.size.z.toFixed(2)} m · ${item.kg} kg · ${cls?.label}\nClick to place, or drag into the 3D view`}
              {...sceneryDrag(() => [createStageObject(useStore.getState().project, item)])} onClick={() => place(item)}>
              <IsoThumb o={item} />
              <span className="nm">{item.name}</span>
              <span className="cl" style={{ background: cls?.color }} />
            </button>
          )
        })}
        {!list.length && <p className="hint">Nothing matches “{q}”.</p>}
      </div>
    </div>
  )
}
