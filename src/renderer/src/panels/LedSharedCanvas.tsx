import { ledCanvas, ledSections } from '../engine/ledCanvas'
import type { BoxObj, LedConfig } from '../lib/types'
import { useStore } from '../lib/store'
import { Field, Num } from './ui'

export function LedSharedCanvas({ wall }: { wall: BoxObj }) {
  const { project, updateObj } = useStore()
  const sections = ledSections(project)
  const leaderOptions = sections.filter((o) => o.id !== wall.id && !o.led?.canvasLeader)
  const hasFollowers = sections.some((o) => o.led?.canvasLeader === wall.id)
  const group = ledCanvas(project, wall.id)
  const update = (change: Partial<LedConfig>) => group && updateObj(group.leader.id, { led: { ...group.leader.led!, ...change } })
  if (!wall.led) return null
  const current = group?.leader.led
  const outputs = group?.ports.outputs ?? []
  const useManual = current?.canvasPortMode === 'manual'
  return <div className="section">
    <h4>Shared processor & split canvas</h4>
    {!hasFollowers && <Field label="Use controller from"><select value={wall.led.canvasLeader ?? ''} onChange={(e) =>
      updateObj(wall.id, { led: { ...wall.led!, canvasLeader: e.target.value || undefined } })}>
      <option value="">Independent wall</option>
      {wall.led.canvasLeader && !leaderOptions.some((o) => o.id === wall.led?.canvasLeader) && <option value={wall.led.canvasLeader}>Missing controller wall</option>}
      {leaderOptions.map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}
    </select></Field>}
    {group && current && <>
      <p><strong>{group.leader.name} · {group.proc.name}</strong><br />Shared raster {group.raster.w} × {group.raster.h} px</p>
      <Field label="Installed processors"><Num value={group.max} min={1} max={32} onChange={(canvasProcessorCount) => update({ canvasProcessorCount: Math.round(canvasProcessorCount) })} /></Field>
      <p className="hint">Set processor and extenders on {group.leader.name}. These offsets preserve the physical gaps in a single content canvas.</p>
      <div className="kv">{group.mapping.map((item) => <div className="row" style={{ gridColumn: '1/-1' }} key={item.id}>
        <span>{item.name}</span><span>X {item.x}, Y {item.y} px</span>
      </div>)}</div>
      {group.gaps.filter((gap) => gap.horizontal || gap.vertical).map((gap, i) => <p className="hint" key={i}>{gap.from} to {gap.to} · {gap.horizontal} px horizontal / {gap.vertical} px vertical gap</p>)}
      <label className="chk"><input type="checkbox" checked={useManual} onChange={(e) => update({
        canvasPortMode: e.target.checked ? 'manual' : 'auto',
        canvasPortRoutes: e.target.checked ? group.ports.routes : current.canvasPortRoutes
      })} /> Manual shared port assignment</label>
      <div className="production-table"><table><thead><tr><th>Data run</th><th>Primary</th>{current.redundant && <th>Backup</th>}</tr></thead>
        <tbody>{group.runs.map((run) => <tr key={run.id}><td>{run.name}</td>
          {(current.redundant ? ['primary', 'secondary'] as const : ['primary'] as const).map((role) => {
            const port = group.ports.routes[run.id]?.[role] ?? ''
            return <td key={role}>{useManual ? <select aria-label={run.name + ' ' + role} value={port} onChange={(e) => update({
              canvasPortRoutes: { ...current.canvasPortRoutes, [run.id]: { ...group.ports.routes[run.id], [role]: e.target.value || undefined } }
            })}>
              <option value="">Unconnected</option>
              {port && !outputs.some((o) => o.id === port) && <option value={port}>Unavailable</option>}
              {outputs.map((o) => <option value={o.id} key={o.id}>{o.label}</option>)}
            </select> : outputs.find((o) => o.id === port)?.label ?? 'Unconnected'}</td>
          })}
        </tr>)}</tbody></table></div>
      {group.warnings.map((message, i) => <p className="warn" key={i}>{message}</p>)}
    </>}
  </div>
}
