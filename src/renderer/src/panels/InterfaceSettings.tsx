// Settings → Interface: panel layout, toolbar, hover info, snapping and keyboard shortcuts.
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { SHORTCUTS, keyFor } from '../lib/shortcuts'
import { VIEWBAR_ITEMS } from './Viewbar'

const show = (k: string) => (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k)
const RESERVED = new Set(['Escape', 'Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Tab', 'Enter', 'Shift', 'Control', 'Alt', 'Meta'])

export function InterfaceSettings() {
  const ui = useStore((s) => s.ui)
  const setUi = useStore((s) => s.setUi)
  const [listen, setListen] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!listen) return
    const k = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') { setListen(null); return }
      if (RESERVED.has(e.key) || e.metaKey || e.ctrlKey || e.altKey) { setMsg(`${show(e.key)} is reserved. Choose a single key.`); return }
      const clash = SHORTCUTS.find((a) => a.id !== listen && keyFor(a, ui.keymap).toLowerCase() === e.key.toLowerCase())
      const map = { ...ui.keymap, [listen]: e.key.length === 1 ? e.key.toLowerCase() : e.key }
      if (clash) map[clash.id] = '' // free the other binding
      setUi({ keymap: map })
      setMsg(clash ? `${show(e.key)} moved from “${clash.label}”, which is now unbound.` : '')
      setListen(null)
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [listen, ui.keymap, setUi])
  const groups = [...new Set(SHORTCUTS.map((a) => a.group))]
  return (
    <div className="cols2">
      <div>
        <div className="section">
          <h4>Appearance</h4>
          <label className="row" style={{ gap: 8 }}>Theme
            <select value={ui.theme} onChange={e => setUi({ theme: e.target.value as typeof ui.theme })}>
              <option value="system">System default</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </label>
          <h4>Panels</h4>
          <label className="chk"><input type="checkbox" checked={ui.swapPanels} onChange={(e) => setUi({ swapPanels: e.target.checked })} /> Inspector on the left, step panel on the right</label>
          <label className="chk"><input type="checkbox" checked={!ui.leftCollapsed} onChange={(e) => setUi({ leftCollapsed: !e.target.checked })} /> Show step panel ( [ )</label>
          <label className="chk"><input type="checkbox" checked={!ui.rightCollapsed} onChange={(e) => setUi({ rightCollapsed: !e.target.checked })} /> Show inspector ( ] )</label>
          <p className="hint">Drag the dividers to resize panels. Double-click a divider to reset it.</p>
        </div>
        <div className="section">
          <h4>3D view</h4>
          <label className="chk"><input type="checkbox" checked={ui.hoverInfo} onChange={(e) => setUi({ hoverInfo: e.target.checked })} /> Fixture details on mouse over (universe, address, number, weight, circuit)</label>
          <label className="chk"><input type="checkbox" checked={ui.symbols2D} onChange={(e) => setUi({ symbols2D: e.target.checked })} /> 2D plan symbols in the Top view</label>
          <label className="row" style={{ gap: 6 }}>Resize joined truss
            <select value={ui.trussResize} onChange={(e) => setUi({ trussResize: e.target.value as typeof ui.trussResize })}>
              <option value="ask">Ask each time</option><option value="auto">Automatically</option><option value="off">Never</option>
            </select>
          </label>
          <label className="chk"><input type="checkbox" checked={ui.askJoins} onChange={(e) => setUi({ askJoins: e.target.checked })} /> Offer a corner cube when trusses meet</label>
        </div>
        <div className="section">
          <h4>Toolbar</h4>
          <div className="pop-list cols" style={{ minWidth: 0 }}>
            {VIEWBAR_ITEMS.map((i) => <label key={i.id} className="chk"><input type="checkbox" checked={!ui.viewbarHidden.includes(i.id)} onChange={(e) => setUi({ viewbarHidden: e.target.checked ? ui.viewbarHidden.filter((x) => x !== i.id) : [...ui.viewbarHidden, i.id] })} /> {i.label}</label>)}
          </div>
        </div>
      </div>
      <div>
        <div className="section">
          <h4>Keyboard shortcuts</h4>
          <p className="hint" style={{ marginTop: 0 }}>Click a key, then press the new key. Esc cancels. ⌘/Ctrl shortcuts (save, undo, command search ⌘K) are fixed.</p>
          <div className="kbd-table">
            {groups.map((g) => [
              <h5 key={g}>{g}</h5>,
              ...SHORTCUTS.filter((a) => a.group === g).flatMap((a) => {
                const k = keyFor(a, ui.keymap)
                return [
                  <span key={a.id + 'l'}>{a.label}</span>,
                  <button key={a.id + 'k'} className={'kbd-cap' + (listen === a.id ? ' listen' : ui.keymap[a.id] !== undefined ? ' changed' : '')} onClick={() => setListen(a.id)}>{listen === a.id ? 'Press a key…' : k ? show(k) : '—'}</button>
                ]
              })
            ])}
          </div>
          {msg && <p className="hint">{msg}</p>}
          <div className="btns"><button className="btn small" onClick={() => { setUi({ keymap: {} }); setMsg('Shortcuts reset.') }}>Reset to defaults</button></div>
        </div>
      </div>
    </div>
  )
}
