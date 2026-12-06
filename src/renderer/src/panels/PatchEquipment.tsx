import { useMemo } from 'react'
import { EQUIPMENT_PRESETS, type EquipmentKind, type EquipmentPort } from '../engine/patchEquipment'
import { planPower } from '../engine/power'
import { DISTRO_PROFILES } from '../library/db/powerEquipment'
import { sceneryDrag } from '../lib/placementDrag'
import { makeBox, useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { Field, Txt } from './ui'

export function PatchEquipmentLibrary() {
  const addObjects = useStore((s) => s.addObjects)
  const make = (kind: EquipmentKind, preset: string, label: string, ports: EquipmentPort[]) => () => {
    const size = kind === 'floor' ? { x: .45, y: .30, z: .12 } : { x: .52, y: .48, z: kind === 'node' ? .13 : .52 }
    const box = makeBox(label, { x: 0, y: 1, z: size.z / 2 }, size, 'set', '#28313b', 'Stage')
    box.patchEquipment = { kind, preset, ports: ports.map((port) => ({ ...port })) }
    return [box]
  }
  const items = [
    ...EQUIPMENT_PRESETS.floor.map((p) => ({ ...p, kind: 'floor' as const })),
    ...EQUIPMENT_PRESETS.node.map((p) => ({ ...p, kind: 'node' as const })),
    ...DISTRO_PROFILES.map((p) => ({ id: p.id, kind: 'distro' as const, name: p.label + ' distro',
      ports: Array.from({ length: p.ways }, (_, i): EquipmentPort => ({ label: String(i + 1), kind: 'power', connector: 'Outlet', assignment: 'L' + (i % 3 + 1) })) }))
  ]
  return <details className="section">
    <summary>Floor boxes, network nodes and power distros</summary>
    <div className="btns">{items.map(({ kind, id, name, ports }) => {
      const create = make(kind, id, name, ports)
      return <button className="btn small" key={id} {...sceneryDrag(create)} onClick={() => addObjects(create())}>{name}</button>
    })}</div>
  </details>
}

export function PatchEquipmentFields({ object }: { object: BoxObj }) {
  const data = object.patchEquipment!
  const project = useStore((s) => s.project)
  const update = useStore((s) => s.updateObj)
  const plan = useMemo(() => data.kind === 'distro' ? planPower(project) : undefined, [project, data.kind])
  const chooseDistro = (name: string) => {
    const distro = plan?.distros.find((item) => item.name === name)
    const ports = distro?.outlets.map((c): EquipmentPort => ({
      label: String(c.outlet), kind: 'power', connector: c.breakerA + ' A', assignment: c.phase + ' · ' + (c.loads.map((load) => load.name).join(', ') || 'Spare')
    })) ?? data.ports
    update(object.id, { patchEquipment: { ...data, distroName: name || undefined, ports } })
  }
  const setPorts = (ports: EquipmentPort[]) => update(object.id, { patchEquipment: { ...data, ports } })
  return <details className="section" open>
    <summary>{data.kind === 'floor' ? 'Floor box' : data.kind === 'distro' ? 'Distro outlets' : 'Network node ports'} · {data.ports.length}</summary>
    {plan && <Field label="Power plan distro"><div className="row">
      <select value={data.distroName ?? ''} onChange={(event) => chooseDistro(event.target.value)}>
        <option value="">Custom circuit labels</option>
        {plan.distros.map((d) => <option key={d.name}>{d.name}</option>)}
      </select>
      {data.distroName && <button className="btn small" onClick={() => chooseDistro(data.distroName!)}>Refresh labels</button>}
    </div></Field>}
    {data.ports.map((port, index) => <details key={index}>
      <summary>{port.label} · {port.kind.toUpperCase()} · {port.assignment || port.connector}</summary>
      <Field label="Label"><Txt value={port.label} onChange={(label) => setPorts(data.ports.map((p, i) => i === index ? { ...p, label } : p))} /></Field>
      <Field label="Signal"><select value={port.kind} onChange={(e) => setPorts(data.ports.map((p, i) => i === index ? { ...p, kind: e.target.value as EquipmentPort['kind'] } : p))}>
        {['audio', 'dmx', 'power', 'data'].map((kind) => <option key={kind}>{kind}</option>)}
      </select></Field>
      <Field label="Connector"><Txt value={port.connector} onChange={(connector) => setPorts(data.ports.map((p, i) => i === index ? { ...p, connector } : p))} /></Field>
      <Field label="Assignment"><Txt value={port.assignment ?? ''} onChange={(assignment) => setPorts(data.ports.map((p, i) => i === index ? { ...p, assignment } : p))} /></Field>
      <button className="btn small" onClick={() => setPorts(data.ports.filter((_, i) => i !== index))}>Remove port</button>
    </details>)}
    <button className="btn small" disabled={data.ports.length >= 96} onClick={() => setPorts([...data.ports, { label: 'Port ' + (data.ports.length + 1), kind: 'data', connector: 'RJ45' }])}>Add port</button>
  </details>
}
