import { useEffect, useRef, useState } from 'react'

const storageKey = 'openrig-side-pane-widths'
const clamp = (value: number, other: number) => Math.max(200, Math.min(580, Math.max(200, window.innerWidth - other - 370), value))

export function usePaneWidths() {
  const [widths, setWidths] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (Number.isFinite(saved?.left) && Number.isFinite(saved?.right)) return {
        left: clamp(saved.left, 300), right: clamp(saved.right, clamp(saved.left, 300))
      }
    } catch { /* use defaults */ }
    return { left: 300, right: 300 }
  })
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(widths)) } catch { /* optional preference */ }
  }, [widths])
  const resize = (side: 'left' | 'right', value: number) => setWidths((old) => ({
    ...old, [side]: clamp(value, old[side === 'left' ? 'right' : 'left'])
  }))
  return { widths, resize }
}

export function PaneResize({ side, value, resize, flip = false }: { side: 'left' | 'right'; value: number; resize: (value: number) => void; flip?: boolean }) {
  const start = useRef<{ x: number; value: number } | undefined>(undefined)
  const [active, setActive] = useState(false)
  const sign = (side === 'left' ? 1 : -1) * (flip ? -1 : 1)
  return <div className={'pane-resize' + (active ? ' active' : '')} role="separator" tabIndex={0}
    aria-label={'Resize ' + side + ' pane'} aria-orientation="vertical" aria-valuenow={value} aria-valuemin={200} aria-valuemax={580}
    title="Drag to resize. Double-click to reset."
    onPointerDown={(e) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = { x: e.clientX, value }
      setActive(true)
    }}
    onPointerMove={(e) => {
      if (start.current) resize(start.current.value + (e.clientX - start.current.x) * sign)
    }}
    onLostPointerCapture={() => { start.current = undefined; setActive(false) }}
    onDoubleClick={() => resize(300)}
    onKeyDown={(e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      resize(e.key === 'Home' ? 300 : value + (e.key === 'ArrowRight' ? 1 : -1) * sign * 16)
    }}
  />
}
