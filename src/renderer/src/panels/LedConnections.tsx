import { useState } from 'react'
import type { LedConfig, LedPortRoute } from '../lib/types'
import { uid, useStore } from '../lib/store'
import { LED_EXTENDERS, type LedRigItem } from '../library/db/led'
import { LED_MOUNTS, readLedHardware, writeLedHardware } from '../library/ledHardware'
import type { LedBuild } from '../engine/led'
import { Field, Num } from './ui'

interface Props {
  led: LedConfig
  build: LedBuild
  setLed: (patch: Partial<LedConfig>) => void
}

export function LedConnections({ led, build, setLed }: Props) {
  const compatible = LED_EXTENDERS.filter((extender) => extender.family === build.proc.family)
  const groups = led.extenders ?? []
  const [modelId, setModelId] = useState('')
  const model = compatible.find((extender) => extender.id === modelId) ?? compatible[0]
  const { outputs, routes, warnings } = build.portPlan
  const setRoute = (id: string, role: keyof LedPortRoute, port: string) => {
    setLed({ portMode: 'manual', portRoutes: { ...routes, [id]: { ...routes[id], [role]: port || undefined } } })
  }
  return (
    <div className="section led-connections">
      <h4>Extenders</h4>
      <div className="row">
        <select aria-label="Extender model" value={model?.id ?? ''} onChange={(e) => setModelId(e.target.value)}>
          {!compatible.length && <option value="">No supported extender for this processor</option>}
          {compatible.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button className="btn small" disabled={!model || !build.proc.extenderTrunks}
          onClick={() => model && setLed({ extenders: [...groups, { id: uid(), modelId: model.id, quantity: 1, outputLimit: model.reducedOutputs }] })}>Add extender</button>
      </div>
      {groups.map((group, index) => {
        const item = LED_EXTENDERS.find((extender) => extender.id === group.modelId)
        const change = (patch: Partial<typeof group>) => setLed({ extenders: groups.map((g) => g.id === group.id ? { ...g, ...patch } : g) })
        return <div className="card" key={group.id}>
          <div className="row"><b>{item?.name ?? group.modelId} · group {index + 1}</b>
            <button className="btn small" onClick={() => setLed({ extenders: groups.filter((g) => g.id !== group.id) })}>Remove</button>
          </div>
          <Field label="Quantity"><Num value={group.quantity} min={1} max={32} onChange={(quantity) => change({ quantity: Math.max(1, Math.round(quantity)) })} /></Field>
          {!!item?.reducedOutputs && <Field label="Optical encoding">
            <select value={group.outputLimit ?? item.outputs} onChange={(e) => change({ outputLimit: Number(e.target.value) })}>
              <option value={item.reducedOutputs}>8b/10b · {item.reducedOutputs} active outputs</option>
              <option value={item.outputs}>64b/66b · {item.outputs} active outputs</option>
            </select>
          </Field>}
          {item && <a href={item.source} target="_blank" rel="noreferrer">Manufacturer specifications</a>}
        </div>
      })}
      <h4>Data assignments</h4>
      <Field label="Secondary return"><input type="checkbox" checked={!!led.redundant} onChange={(e) => setLed({ redundant: e.target.checked })} /></Field>
      <div className="btns">
        <button className="btn small" onClick={() => setLed({ portMode: 'auto', portRoutes: undefined })}>Auto-assign</button>
        <button className="btn small" onClick={() => setLed({ portMode: 'manual', portRoutes: routes })}>Edit assignments</button>
      </div>
      <p className="hint">{outputs.length} available outputs · {build.ports} required. Secondary returns connect to the last panel. Each wall has its own port plan.</p>
      {build.dataRuns.filter(({ run }) => run.cells.length).map(({ run }) => <div className="card" key={run.id}>
        <b>{run.name}</b>
        {(led.redundant ? ['primary', 'secondary'] as const : ['primary'] as const).map((role) => {
          const id = routes[run.id]?.[role] ?? ''
          const unavailable = id && !outputs.some((port) => port.id === id)
          return <Field label={role === 'primary' ? 'Primary port' : 'Secondary port'} key={role}>
            <select value={id} onChange={(e) => setRoute(run.id, role, e.target.value)}>
              <option value="">Unconnected</option>
              {unavailable && <option value={id}>{id} · unavailable</option>}
              {outputs.map((port) => <option value={port.id} key={port.id}>{port.label}</option>)}
            </select>
          </Field>
        })}
      </div>)}
      {!!warnings.length && <ul className="led-warn">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
    </div>
  )
}

export function CustomLedHardware({ led, build, setLed }: Props) {
  const status = useStore((s) => s.setStatus)
  const item = led.customRig
  const [message, setMessage] = useState('')
  const update = (patch: Partial<LedRigItem>) => {
    if (!item) return
    const customRig = { ...item, ...patch }
    setLed({ customRig, rigId: customRig.id })
  }
  const importHardware = async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'OpenRig LED hardware', extensions: ['json'] }])
      if (!file) return
      const customRig = readLedHardware(new TextDecoder().decode(file.data))
      if (!LED_MOUNTS[build.mount].includes(customRig.kind)) throw new Error('Choose a wall mount that matches the hardware before importing.')
      setLed({ customRig, rigId: customRig.id })
      setMessage('')
    } catch (error) {
      setMessage(String(error))
    }
  }
  const exportHardware = async () => {
    if (!item) return
    try {
      const data = writeLedHardware(item)
      readLedHardware(data)
      const file = await window.api.saveFile(`${item.name.replace(/[^a-z0-9_-]+/gi, '-')}.led-hardware.json`, [{ name: 'OpenRig LED hardware', extensions: ['json'] }], data)
      if (file) status('Custom LED hardware exported.')
      setMessage('')
    } catch (error) {
      setMessage(String(error))
    }
  }
  return <details className="section">
    <summary>Custom hardware</summary>
    <div className="btns">
      {!item && <button className="btn small" onClick={() => {
        const reference = build.rig?.referenceOnly ? build.rig : undefined
        const customRig: LedRigItem = { id: `custom:${uid()}`, name: reference?.name ?? 'Custom hardware',
          kind: reference?.kind ?? LED_MOUNTS[build.mount][0], wide: reference?.wide ?? 1, kg: 0, maxHigh: reference?.maxHigh }
        setLed({ customRig, rigId: customRig.id })
      }}>Add custom</button>}
      <button className="btn small" onClick={() => void importHardware()}>Import JSON</button>
      {item && <button className="btn small" onClick={() => void exportHardware()}>Export JSON</button>}
    </div>
    {item && <>
      <Field label="Name"><input value={item.name} onChange={(e) => update({ name: e.target.value })} /></Field>
      <Field label="Type"><select value={item.kind} onChange={(e) => update({ kind: e.target.value as LedRigItem['kind'] })}>
        {[...new Set([item.kind, ...LED_MOUNTS[build.mount]])].map((kind) => <option key={kind} value={kind}>{kind}</option>)}
      </select></Field>
      <Field label="Panels wide"><Num min={1} value={item.wide} onChange={(wide) => update({ wide: Math.max(1, Math.round(wide)) })} /></Field>
      <Field label="Weight"><Num min={0} step={0.1} unit="kg" value={item.kg} onChange={(kg) => update({ kg: Math.max(0, kg) })} /></Field>
      <Field label="WLL"><Num min={0} unit="kg" value={item.wllKg ?? 0} onChange={(wllKg) => update({ wllKg: wllKg > 0 ? wllKg : undefined })} /></Field>
      <Field label="Max height"><Num min={0} value={item.maxHigh ?? 0} onChange={(maxHigh) => update({ maxHigh: maxHigh > 0 ? Math.max(1, Math.round(maxHigh)) : undefined })} /></Field>
      <Field label="Pick points"><select value={item.picks ?? 1} onChange={(e) => update({ picks: e.target.value === '2' ? 2 : 1 })}>
        <option value="1">One</option><option value="2">Two</option>
      </select></Field>
      <Field label="Notes"><input value={item.notes ?? ''} onChange={(e) => update({ notes: e.target.value })} /></Field>
      <button className="btn small" onClick={() => setLed({ customRig: undefined, rigId: led.rigId === item.id ? undefined : led.rigId })}>Remove custom hardware</button>
    </>}
    {message && <p className="bad">{message}</p>}
  </details>
}
