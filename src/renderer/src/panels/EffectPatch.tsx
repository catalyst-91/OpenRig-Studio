import { useState } from 'react'
import { effectFixture, effectProfile, effectChannels } from '../engine/effectPatch'
import { useStore, makeFixture } from '../lib/store'
import type { BoxObj, FixtureType } from '../lib/types'
import { parseGdtf } from '../library/gdtf'
import { Field, Num, Txt } from './ui'

export function EffectPatch({ box }: { box: BoxObj }) {
  const fixture = useStore((state) => effectFixture(state.project, box.id))
  const types = useStore((state) => state.project.fixtureTypes)
  const update = useStore((state) => state.updateObj)
  const commit = useStore((state) => state.commit)
  const [message, setMessage] = useState('')
  const customId = 'effect:' + box.id
  const type = fixture && types[fixture.typeId]
  const mode = type?.modes.find((item) => item.name === fixture?.mode)
  const attach = (profile: FixtureType) => commit((project) => {
    project.fixtureTypes[profile.id] = profile
    const entry = effectFixture(project, box.id)
    if (entry) {
      entry.typeId = profile.id
      entry.mode = profile.modes[0]?.name ?? 'Custom'
    } else {
      project.objects.push(makeFixture(project, profile.id, box.pos, {
        effectFixtureFor: box.id, purpose: 'Special FX', intensity: 0, clampKg: 0
      }))
    }
  })
  const importProfile = async () => {
    try {
      const [file] = await window.api.openFiles([{ name: 'GDTF fixture', extensions: ['gdtf'] }])
      if (!file) return
      const data = file.data
      const parsed = await parseGdtf(data, file.path)
      parsed.gdtfPath = await window.api.gdtfImport(file.name, data)
      if (!parsed.modes.length) throw new Error('This profile has no DMX modes.')
      attach(parsed)
      if (box.powerW == null && parsed.powerW != null) update(box.id, { powerW: parsed.powerW })
      setMessage('')
    } catch (error) { setMessage((error as Error).message) }
  }
  const custom = (change: (t: FixtureType['modes'][number]) => void) => commit((p) => {
    const settings = p.fixtureTypes[customId].modes[0]
    change(settings)
    const entry = effectFixture(p, box.id)
    if (entry) entry.mode = settings.name
  })
  return <div className="section">
    <h4>Special FX patch</h4>
    <Field label="Power circuit"><Txt value={box.circuit ?? ''} onChange={(circuit) => update(box.id, { circuit: circuit.trim() || undefined })} /></Field>
    <div className="btns">
      {!fixture && <button className="btn small" onClick={() => attach(effectProfile(box))}>Add DMX fixture</button>}
      <button className="btn small" onClick={() => void importProfile()}>Import GDTF…</button>
    </div>
    {message && <p className="hint" role="status">{message}</p>}
    {fixture && <>
      <Field label="Fixture ID"><Num value={fixture.fid} min={1} onChange={(fid) => update(fixture.id, { fid: Math.round(fid) })} /></Field>
      <Field label="Unit"><Num value={fixture.unit} min={1} onChange={(unit) => update(fixture.id, { unit: Math.round(unit) })} /></Field>
      <Field label="Position"><Txt value={fixture.position ?? ''} onChange={(position) => update(fixture.id, { position })} /></Field>
      <Field label="Universe / address"><div className="row">
        <Num value={fixture.universe} min={1} max={63999} onChange={(universe) => update(fixture.id, { universe: Math.round(universe) })} />
        <Num value={fixture.address} min={0} max={512} onChange={(address) => update(fixture.id, { address: Math.round(address) })} />
      </div></Field>
      <Field label="Fixture profile"><select value={fixture.typeId} onChange={(event) => {
        const id = event.target.value
        attach(id === customId ? types[id] ?? effectProfile(box) : types[id])
      }}>
        <option value={customId}>Custom channel layout</option>
        {Object.values(types).filter((item) => !item.id.startsWith('effect:')).map((item) =>
          <option key={item.id} value={item.id}>{item.manufacturer} {item.name}</option>)}
      </select></Field>
      {fixture.typeId === customId && mode ? <>
        <Field label="Mode name"><Txt value={mode.name} onChange={(name) => custom((m) => { m.name = name.trim() || 'Custom' })} /></Field>
        <Field label="DMX channels"><Num value={mode.footprint} min={1} max={512} onChange={(value) => custom((m) => {
          m.footprint = Math.round(value)
          m.channels = effectChannels(m.channels?.join('\n') ?? '', m.footprint)
        })} /></Field>
        <label>Channel names (one per line)
          <textarea aria-label="Channel names" rows={Math.min(8, Math.max(2, mode.footprint))}
            key={mode.channels?.join('\n')} defaultValue={mode.channels?.join('\n')}
            onBlur={(event) => { const text = event.target.value; custom((m) => { m.channels = effectChannels(text, m.footprint) }) }} />
        </label>
      </> : <Field label="DMX mode"><select value={fixture.mode} onChange={(event) => update(fixture.id, { mode: event.target.value })}>
        {type?.modes.map((item) => <option key={item.name} value={item.name}>{item.name} · {item.footprint} ch</option>)}
      </select></Field>}
      {mode?.channels && fixture.typeId !== customId && <details><summary>Channel list</summary><ol>{mode.channels.map((name, index) => <li key={index}>{name}</li>)}</ol></details>}
      {box.sfx && <Field label="DMX preview trigger"><select value={box.sfx.triggerChannel ?? 0} onChange={(event) =>
        update(box.id, { sfx: { ...box.sfx!, triggerChannel: Number(event.target.value) || undefined } })}>
        <option value={0}>Manual / timeline only</option>
        {Array.from({ length: mode?.footprint ?? 0 }, (_, i) => <option key={i} value={i + 1}>{i + 1} · {mode?.channels?.[i] ?? 'Channel ' + (i + 1)}</option>)}
      </select></Field>}
      {box.sfx?.triggerChannel && <Field label="Preview threshold"><Num value={box.sfx.triggerThreshold ?? 128} min={1} max={255} onChange={(value) =>
        update(box.id, { sfx: { ...box.sfx!, triggerThreshold: Math.round(value) } })} /></Field>}
      <p className="hint">Appears in the patch, fixture schedule and console exports. Address 0 leaves the unit unpatched.</p>
    </>}
  </div>
}
