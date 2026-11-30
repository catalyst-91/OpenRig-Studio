import { buildProcessorMap, processorMapZip } from '../export/ledProcessorMap'
import { useState } from 'react'
import { ledCanvas } from '../engine/ledCanvas'
import { ledBuild } from '../engine/led'
import { makeBox, useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { findLedPanel, LED_PANELS } from '../library/power'
import { Field, MM, Num, Txt } from './ui'

export function LedCabinetMap({ wall }: { wall: BoxObj }) {
  const { project, addObjects, updateObj, set } = useStore()
  const [busy, setBusy] = useState(false)
  const [panelId, setPanel] = useState(wall.led!.panelId)
  const [offsetX, setX] = useState(wall.size.x / 2 + .25)
  const [offsetZ, setZ] = useState(0)
  const group = ledCanvas(project, wall.id)
  const leader = group?.leader ?? wall
  const info = findLedPanel(panelId)
  const add = () => {
    const rad = leader.rot.z * Math.PI / 180
    const centre = { x: leader.pos.x + offsetX * Math.cos(rad), y: leader.pos.y + offsetX * Math.sin(rad), z: leader.pos.z + offsetZ }
    const cabinet = makeBox(info.name, centre, { x: info.w, y: leader.size.y, z: info.h }, 'screen', leader.color, leader.layer)
    cabinet.rot = { ...leader.rot }
    cabinet.led = { panelId: info.id, canvasLeader: leader.id, mount: leader.led?.mount }
    cabinet.media = leader.media
    addObjects([cabinet])
    set({ ledSetup: cabinet.id })
  }
  const save = async () => {
    if (!group) return
    const quote = (v: unknown) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
    const data = [['Cabinet / section', 'Panel', 'X', 'Y', 'Raster width', 'Raster height', 'Receiver rotation', 'Receiver address', 'Panel kg', 'Max W', 'Primary outputs']]
    for (const row of group.mapping) {
      const box = project.objects.find((o): o is BoxObj => o.id === row.id && o.kind === 'box')
      if (!box?.led) continue
      const build = ledBuild(box)
      const ports = group.runs.filter((run) => run.id.startsWith(box.id + ':')).map((run) => group.ports.routes[run.id]?.primary ?? 'Unassigned')
      data.push([box.name, findLedPanel(box.led.panelId).name, String(row.x), String(row.y), String(row.w), String(row.h),
        String(box.led.receiverRotation ?? 0), box.led.receiverAddress ?? '', String(build?.panelKg ?? ''), String(build?.maxW ?? ''), ports.join(' / ')])
    }
    try {
      await window.api.saveFile(leader.name + '-receiver-map.csv', [{ name: 'Receiver map', extensions: ['csv'] }],
        data.map((row) => row.map((value) => quote(/^[=+@-]/.test(value) ? "'" + value : value)).join(',')).join('\r\n'))
    } catch (error) { set({ status: String(error) }) }
  }
  return <details className="section">
    <summary>Mixed cabinets & receiver map</summary>
    <p className="hint">Add half-height, full-height or shaped sections to the same controller. Each section keeps its own cabinet, power, weight and cable data.</p>
    <Field label="Cabinet"><select value={panelId} onChange={(e) => setPanel(e.target.value)}>
      {LED_PANELS.map((panel) => <option key={panel.id} value={panel.id}>{panel.maker} {panel.name}</option>)}
    </select></Field>
    <Field label="X from leader centre"><MM value={offsetX} onChange={setX} /></Field>
    <Field label="Z from leader centre"><MM value={offsetZ} onChange={setZ} /></Field>
    <button className="btn" onClick={add}>Add cabinet to canvas</button>
    <Field label="Receiver address"><Txt value={wall.led!.receiverAddress ?? ''} onChange={(receiverAddress) => updateObj(wall.id, { led: { ...wall.led!, receiverAddress } })} /></Field>
    <Field label="Receiver orientation"><select value={wall.led?.receiverRotation ?? 0} onChange={(e) => updateObj(wall.id, {
      led: { ...wall.led!, receiverRotation: Number(e.target.value) }
    })}>{[0, 90, 180, 270].map((angle) => <option key={angle} value={angle}>{angle}°</option>)}</select></Field>
    <label className="chk"><input type="checkbox" checked={!!wall.led?.receiverOrigin} onChange={(e) => {
      const mapping = group?.mapping.find((item) => item.id === wall.id)
      updateObj(wall.id, { led: { ...wall.led!, receiverOrigin: e.target.checked ? { x: mapping?.x ?? 0, y: mapping?.y ?? 0 } : undefined } })
    }} /> Set receiver raster origin manually</label>
    {wall.led?.receiverOrigin && (['x', 'y'] as const).map((axis) => <Field key={axis} label={axis.toUpperCase() + ' origin'}>
      <Num value={wall.led!.receiverOrigin![axis]} min={0} max={32768} unit="px" onChange={(value) =>
        updateObj(wall.id, { led: { ...wall.led!, receiverOrigin: { ...wall.led!.receiverOrigin!, [axis]: Math.round(value) } } })} />
    </Field>)}
    <div className="btns"><button className="btn" disabled={!group} onClick={() => void save()}>Export section receiver map…</button>
      <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true)
        try {
          const map = buildProcessorMap(project, wall)
          const file = await window.api.saveFile(leader.name + '-processor-map.zip', [{ name: 'Processor mapping pack', extensions: ['zip'] }], await processorMapZip(map))
          if (file) set({ status: 'Saved processor map and numbered pattern: ' + file })
        } catch (error) { set({ status: String(error) }) } finally { setBusy(false) }
      }}>{busy ? 'Building map…' : 'Export cabinet map & numbered pattern…'}</button></div>
  </details>
}
