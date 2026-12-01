// Single-key shortcuts for the 3D view. Users can rebind them (Settings → Interface).
import { useStore } from './store'
import { useMeasure } from '../views/Viewport3D'

type St = ReturnType<typeof useStore.getState>
export interface ShortcutAction { id: string; label: string; key: string; group: string; run: (st: St) => void }

export const SHORTCUTS: ShortcutAction[] = [
  { id: 'view-persp', group: 'Views', label: 'Perspective view', key: '1', run: (st) => st.set({ camView: 'persp' }) },
  { id: 'view-top', group: 'Views', label: 'Top view', key: '2', run: (st) => st.set({ camView: 'top' }) },
  { id: 'view-front', group: 'Views', label: 'Front view', key: '3', run: (st) => st.set({ camView: 'front' }) },
  { id: 'view-side', group: 'Views', label: 'Side view', key: '4', run: (st) => st.set({ camView: 'side' }) },
  { id: 'view-iso', group: 'Views', label: 'Isometric view', key: '5', run: (st) => st.set({ camView: 'iso' }) },
  { id: 'layout-cycle', group: 'Views', label: 'Cycle split layout', key: 'v', run: (st) => { const order = ['single', 'h2', 'v2', 'quad'] as const; st.set({ viewLayout: order[(order.indexOf(st.viewLayout) + 1) % order.length], activePane: 0 }) } },
  { id: 'frame', group: 'Views', label: 'Frame selection', key: 'f', run: (st) => st.frameSelection() },
  { id: 'labels', group: 'Display', label: 'Toggle labels', key: 'l', run: (st) => st.set({ showLabels: !st.showLabels }) },
  { id: 'heat', group: 'Display', label: 'Toggle heat map', key: 'h', run: (st) => st.set({ heatmap: !st.heatmap }) },
  { id: 'hover', group: 'Display', label: 'Toggle fixture hover info', key: 'i', run: (st) => st.setUi({ hoverInfo: !st.ui.hoverInfo }) },
  { id: 'beams', group: 'Display', label: 'Toggle beams', key: 'b', run: (st) => st.set({ showBeams: !st.showBeams }) },
  { id: 'symbols', group: 'Display', label: 'Toggle 2D symbols', key: 'y', run: (st) => st.setUi({ symbols2D: !st.ui.symbols2D }) },
  { id: 'move', group: 'Edit', label: 'Move gizmo', key: 'w', run: (st) => st.setGizmo('translate') },
  { id: 'rotate', group: 'Edit', label: 'Rotate gizmo', key: 'e', run: (st) => st.setGizmo('rotate') },
  { id: 'transform', group: 'Edit', label: 'Transform tools', key: 't', run: (st) => st.set({ showTransform: !st.showTransform }) },
  { id: 'measure', group: 'Edit', label: 'Measure', key: 'm', run: (st) => { const on = !st.measure; st.set({ measure: on, placing: undefined, status: on ? 'Measure: click two points (objects or floor). Esc to finish.' : 'Ready' }); if (!on) useMeasure.setState({ pts: [] }) } },
  { id: 'snap-objects', group: 'Edit', label: 'Toggle object snaps', key: 's', run: (st) => { const s = st.ui.snaps; const on = !(s.end || s.centre || s.chord || s.mount); st.setUi({ snaps: { ...s, end: on, centre: on, chord: on, mount: on } }); st.setStatus(on ? 'Object snaps on' : 'Object snaps off') } },
  { id: 'left-panel', group: 'Interface', label: 'Show / hide step panel', key: '[', run: (st) => st.setUi({ leftCollapsed: !st.ui.leftCollapsed }) },
  { id: 'right-panel', group: 'Interface', label: 'Show / hide inspector', key: ']', run: (st) => st.setUi({ rightCollapsed: !st.ui.rightCollapsed }) },
  { id: 'palette', group: 'Interface', label: 'Command search', key: '/', run: (st) => st.set({ showPalette: true }) },
  { id: 'shortcuts', group: 'Interface', label: 'Keyboard shortcuts', key: '?', run: (st) => st.set({ showShortcuts: true }) }
]

export const keyFor = (a: ShortcutAction, map: Record<string, string>) => (map[a.id] ?? a.key)

/** Action bound to a pressed key (case-insensitive for letters). */
export function actionForKey(key: string, map: Record<string, string>): ShortcutAction | undefined {
  const k = key.length === 1 ? key.toLowerCase() : key
  return SHORTCUTS.find((a) => { const b = keyFor(a, map); return b && (b.length === 1 ? b.toLowerCase() : b) === k })
}
