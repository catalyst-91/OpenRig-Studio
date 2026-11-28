import { useEffect, useState, type ReactNode } from 'react'

/** Length input: shows and accepts millimetres, stores metres. */
export function MM({ value, onChange, disabled }: { value: number; onChange: (m: number) => void; disabled?: boolean }) {
  return <Num value={Math.round(value * 1000)} unit="mm" step={1} disabled={disabled} onChange={(v) => onChange(v / 1000)} />
}

export function Num({ value, onChange, unit, step = 1, min, max, disabled, decimals }: {
  value: number; onChange: (v: number) => void; unit?: string; step?: number; min?: number; max?: number; disabled?: boolean; decimals?: number
}) {
  const fmt = (v: number) => (decimals != null ? v.toFixed(decimals) : String(Math.round(v * 1000) / 1000))
  const [txt, setTxt] = useState(fmt(value))
  useEffect(() => setTxt(fmt(value)), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    // allow simple arithmetic e.g. "6000+290/2"
    let v = Number(txt)
    if (isNaN(v) && /^[\d+\-*/(). ]+$/.test(txt)) {
      try {
        v = Function(`"use strict";return (${txt})`)()
      } catch {
        v = NaN
      }
    }
    if (isNaN(v)) return setTxt(fmt(value))
    if (min != null) v = Math.max(min, v)
    if (max != null) v = Math.min(max, v)
    if (v !== value) onChange(v)
    else setTxt(fmt(value))
  }
  const input = (
    <input
      type="text"
      inputMode="decimal"
      value={txt}
      disabled={disabled}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
          onChange(Math.round((value + d) * 1e6) / 1e6)
        }
      }}
    />
  )
  return unit ? <div className="unit" data-unit={unit}>{input}</div> : input
}

export function Field({ label, children, wide, unit }: { label: string; children: ReactNode; wide?: boolean; unit?: string }) {
  return (
    <label className={`field${wide ? ' wide' : ''}`}>
      <span>{label}{unit && <span className="u">{unit}</span>}</span>
      {children}
    </label>
  )
}

export function Txt({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [t, setT] = useState(value)
  useEffect(() => setT(value), [value])
  return <input type="text" value={t} placeholder={placeholder} onChange={(e) => setT(e.target.value)} onBlur={() => t !== value && onChange(t)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`}>
        <div className="modal-h">
          <span>{title}</span>
          <button className="x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  )
}

export function Util({ u }: { u: number }) {
  const c = u > 1 ? 'bad' : u > 0.85 ? 'warn' : 'ok'
  return <span className={`pill ${c}`}>{isFinite(u) ? `${Math.round(u * 100)}%` : '—'}</span>
}

export function UtilBar({ u }: { u: number }) {
  const c = u > 1 ? 'var(--bad)' : u > 0.85 ? 'var(--warn)' : 'var(--ok)'
  return <div className="bar"><i style={{ width: `${Math.min(100, u * 100)}%`, background: c }} /></div>
}

export const mmTxt = (m: number) => `${Math.round(m * 1000).toLocaleString('en-GB')} mm`
