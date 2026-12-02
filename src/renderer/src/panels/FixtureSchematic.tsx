// 2D fixture schematic: every fixture from above, drawn in its live colour and level (timeline,
// DMX or its own settings). Click to select, Shift-click to add, drag a box to select a group,
// which is the quick way to pick fixtures for cues and effects.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { LayoutGrid } from 'lucide-react'
import { useStore } from '../lib/store'
import type { FixtureObj } from '../lib/types'
import { useShowFrame } from '../lib/showPlayback'
import { Popover } from './Viewbar'

const W = 560, H = 340, PAD = 24

export function FixtureSchematic() {
  return <Popover title="Fixture schematic: see and select fixtures from above" className="schematic-pop" button={<><LayoutGrid size={14} strokeWidth={1.7} /><span className="tl">Schematic</span></>}>
    <SchematicBody />
  </Popover>
}

function SchematicBody() {
  const objects = useStore((s) => s.project.objects)
  const selection = useStore((s) => s.selection)
  const fixtures = useMemo(() => objects.filter((o): o is FixtureObj => o.kind === 'fixture'), [objects])
  const [, tick] = useState(0)
  const box = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  // repaint about 12 times a second so timeline looks show live
  useEffect(() => { const t = setInterval(() => { if (useShowFrame.getState().looks) tick((n) => n + 1) }, 80); return () => clearInterval(t) }, [])
  const looks = useShowFrame.getState().looks
  const bounds = useMemo(() => {
    if (!fixtures.length) return { x0: -1, x1: 1, y0: -1, y1: 1 }
    const xs = fixtures.map((f) => f.pos.x), ys = fixtures.map((f) => f.pos.y)
    return { x0: Math.min(...xs) - 0.5, x1: Math.max(...xs) + 0.5, y0: Math.min(...ys) - 0.5, y1: Math.max(...ys) + 0.5 }
  }, [fixtures])
  const k = Math.min((W - PAD * 2) / (bounds.x1 - bounds.x0), (H - PAD * 2) / (bounds.y1 - bounds.y0))
  // audience at the bottom: +Y (upstage) is up the screen
  const sx = (x: number) => W / 2 + (x - (bounds.x0 + bounds.x1) / 2) * k
  const sy = (y: number) => H / 2 - (y - (bounds.y0 + bounds.y1) / 2) * k
  const r = Math.max(5, Math.min(14, k * 0.22))
  const pick = (e: RPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect(), x = (e.clientX - rect.left) * W / rect.width, y = (e.clientY - rect.top) * H / rect.height
    e.currentTarget.setPointerCapture(e.pointerId)
    box.current = { x0: x, y0: y, x1: x, y1: y }
    tick((n) => n + 1)
  }
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!box.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    box.current.x1 = (e.clientX - rect.left) * W / rect.width; box.current.y1 = (e.clientY - rect.top) * H / rect.height
    tick((n) => n + 1)
  }
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    const b = box.current
    box.current = null
    if (!b) return
    const lo = { x: Math.min(b.x0, b.x1), y: Math.min(b.y0, b.y1) }, hi = { x: Math.max(b.x0, b.x1), y: Math.max(b.y0, b.y1) }
    const small = hi.x - lo.x < 3 && hi.y - lo.y < 3
    const hit = fixtures.filter((f) => {
      const x = sx(f.pos.x), y = sy(f.pos.y)
      return small ? Math.hypot(x - b.x0, y - b.y0) <= r + 2 : x >= lo.x && x <= hi.x && y >= lo.y && y <= hi.y
    }).map((f) => f.id)
    const cur = useStore.getState().selection
    const next = e.shiftKey ? [...new Set([...cur, ...hit])] : hit
    useStore.getState().set({ selection: small && !hit.length && !e.shiftKey ? [] : next })
    tick((n) => n + 1)
  }
  if (!fixtures.length) return <p className="hint" style={{ width: 300 }}>No fixtures yet. Hang some, and they appear here from above.</p>
  const b = box.current
  return <div style={{ width: W }}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="schematic" onPointerDown={pick} onPointerMove={move} onPointerUp={up}>
      <text x={W / 2} y={H - 6} textAnchor="middle" className="sch-note">Audience</text>
      {fixtures.map((f) => {
        const look = looks?.get(f.id)
        const level = look?.intensity ?? f.intensity, colour = look?.color ?? f.beamColor
        const sel = selection.includes(f.id)
        return <g key={f.id} transform={`translate(${sx(f.pos.x)},${sy(f.pos.y)})`}>
          <circle r={r} fill={colour} fillOpacity={0.15 + 0.85 * level} stroke={sel ? '#ffd34d' : '#555b66'} strokeWidth={sel ? 2.5 : 1} />
          {r >= 8 && <text y={r + 10} textAnchor="middle" className="sch-id">{f.fid}</text>}
        </g>
      })}
      {b && <rect x={Math.min(b.x0, b.x1)} y={Math.min(b.y0, b.y1)} width={Math.abs(b.x1 - b.x0)} height={Math.abs(b.y1 - b.y0)} className="sch-box" />}
    </svg>
    <p className="hint">{selection.filter((id) => fixtures.some((f) => f.id === id)).length} of {fixtures.length} selected. Drag to select a group, Shift adds. Colours follow the timeline and DMX.</p>
  </div>
}
