import { useMemo, useState } from 'react'
import { ampChannelName, amplifiers, audioOutputCount, audioSources, cableDraft, clearAudioOut, rackChannels, setAudioOut,
  type AutoCableOptions, type CableMode } from '../engine/autoCable'
import { cableRun } from '../engine/production'
import { planPower } from '../engine/power'
import { fieldPdf } from '../export/fieldReports'
import { stageBoxCsv, stageBoxPages, stagePatchRows } from '../export/stageBoxPatch'
import { STAGE_BOXES, stageBoxFor } from '../library/db/stageBoxes'
import { uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, Num } from './ui'

const modes: Record<CableMode, string> = {
  truss: 'DMX by truss', universe: 'Fill a DMX universe', power: 'Power by distro outlet', 'amp-side': 'Fill amplifier inputs', signals: 'From existing signal links'
}

export function AutoCable({ initial = 'truss' }: { initial?: CableMode }) {
  const { project, selection, commit, set } = useStore()
  const [options, setOptions] = useState<AutoCableOptions>({ mode: initial, sourceId: initial === 'amp-side'
    ? audioSources(project).find((o) => selection.includes(o.id))?.id ?? audioSources(project)[0]?.id ?? '' : '', trussId: project.objects.find((o) => o.kind === 'truss' && selection.includes(o.id))?.id ?? '',
    universe: 1, distro: '', side: 'all', firstOut: 1, slackM: 1, limitM: 0 })
  const [preview, setPreview] = useState<{ base: Project; result: ReturnType<typeof cableDraft> }>()
  const [status, setStatus] = useState('')
  const distros = useMemo(() => options.mode === 'power' ? planPower(project).distros : [], [project, options.mode])
  const patch = (change: Partial<AutoCableOptions>) => { setOptions({ ...options, ...change }); setPreview(undefined); setStatus('') }
  const sources = options.mode === 'amp-side' ? audioSources(project) : project.objects.filter((o) => o.kind !== 'focus' && o.kind !== 'truss' &&
    (options.mode === 'power' || o.kind !== 'fixture'))
  const trusses = project.objects.filter((o) => o.kind === 'truss' && o.piece !== 'cube')
  return <section className="section">
    <h4>Auto cable</h4>
    <p className="hint">Preview cables from the drawing and its patch. Lengths follow the proposed points, with service slack added to each run. Check physical cable paths and connector requirements before pulling cables.</p>
    <Field label="Routing method"><select value={options.mode} onChange={(e) => {
      const mode = e.target.value as CableMode
      patch({ mode, sourceId: mode === 'amp-side' ? audioSources(project)[0]?.id ?? '' : '' })
    }}>{Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    {options.mode !== 'signals' && <Field label={options.mode === 'amp-side' ? 'Stagebox or console' : 'Source in drawing'}>
      <select value={options.sourceId} onChange={(e) => patch({ sourceId: e.target.value })}><option value="">Choose source object</option>{sources.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
    </Field>}
    {options.mode === 'truss' && <Field label="Truss"><select value={options.trussId} onChange={(e) => patch({ trussId: e.target.value })}><option value="">Choose truss</option>{trusses.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>}
    {options.mode === 'universe' && <Field label="Patched universe"><Num min={1} value={options.universe} onChange={(universe) => patch({ universe: Math.round(universe) })} /></Field>}
    {options.mode === 'power' && <Field label="Planned distro"><select value={options.distro} onChange={(e) => patch({ distro: e.target.value })}><option value="">Choose planned distro</option>{distros.map((d) => <option key={d.name}>{d.name}</option>)}</select></Field>}
    {options.mode === 'amp-side' && <>
      <Field label="Rack side"><select value={options.side} onChange={(e) => patch({ side: e.target.value as AutoCableOptions['side'] })}>
        <option value="all">Both sides</option><option value="negative">Stage plan −X</option><option value="positive">Stage plan +X (including centre)</option>
      </select></Field>
      <Field label="Fill from output"><Num min={1} value={options.firstOut} onChange={(firstOut) => patch({ firstOut: Math.round(firstOut) })} /></Field>
    </>}
    <div className="cols2">
      <Field label="Slack per cable"><Num unit="m" min={0} value={options.slackM} onChange={(slackM) => patch({ slackM })} /></Field>
      <Field label="Maximum run (0 skips)"><Num unit="m" min={0} value={options.limitM} onChange={(limitM) => patch({ limitM })} /></Field>
    </div>
    <button className="btn" onClick={() => {
      setStatus(''); setPreview(undefined)
      try { setPreview({ base: project, result: cableDraft(project, options, uid) }) } catch (e) { setStatus((e as Error).message) }
    }}>Preview cable runs</button>
    {preview && <>
      <p>{preview.result.routes.length} proposed runs · {preview.result.replacing.length} prior generated runs in this group · Existing manual and edited runs kept</p>
      {!!preview.result.routes.length && <div className="production-table"><table className="grid-table">
        <thead><tr><th>ID</th><th>From</th><th>To</th><th>Required</th><th>Stock</th></tr></thead>
        <tbody>{preview.result.routes.map((route) => {
          const run = cableRun(project, route)
          return <tr key={route.id}><td>{route.name}</td><td>{route.from}</td><td>{route.to}</td><td>{run.requiredM.toFixed(1)} m</td><td>{run.stockM ? run.stockM + ' m' : 'Review'}</td></tr>
        })}</tbody></table></div>}
      {preview.result.warnings.map((message) => <p className="warn" key={message}>{message}</p>)}
      {preview.base !== project && <p className="warn">The project changed. Preview again to apply current data.</p>}
      <button className="btn primary" disabled={preview.base !== project || (!preview.result.routes.length && !preview.result.replacing.length && !preview.result.audioOuts?.length)} onClick={() => {
        const { result, base } = preview
        if (useStore.getState().project !== base) return
        commit((draft) => {
          const production = draft.production ??= {}
          const replaced = new Set(result.replacing)
          production.routes = [...(production.routes ?? []).filter((route) => !replaced.has(route.id)), ...result.routes]
          if (result.audioOuts) production.audioOuts = result.audioOuts
        })
        if (result.routes[0]) set({ cableRoute: result.routes[0].id, showCables: true })
        setPreview(undefined); setStatus('Cable plan applied. Runs are available under Cable routes.')
      }}>Apply cable plan</button>
    </>}
    {status && <p role="status">{status}</p>}
  </section>
}

export function AudioPatch() {
  const { project, selection, updateObj, commit, set } = useStore()
  const sources = audioSources(project), racks = amplifiers(project)
  const [modelId, setModel] = useState(STAGE_BOXES[0].id)
  const defaultSource = sources.find((o) => selection.includes(o.id))?.id ?? sources[0]?.id ?? ''
  const defaultRack = racks.find((o) => selection.includes(o.id))?.id ?? racks[0]?.id ?? ''
  const initialPatch = project.production?.audioOuts?.find((row) => row.sourceId === defaultSource && row.out === 1)
  const [sourceId, setSource] = useState(defaultSource)
  const [rackId, setRack] = useState(initialPatch?.rackId ?? defaultRack)
  const [out, setOut] = useState(1)
  const [channel, setChannel] = useState(initialPatch?.channel ?? 1)
  const [label, setLabel] = useState(initialPatch?.label ?? '')
  const chooseOutput = (id: string, number: number) => {
    const saved = project.production?.audioOuts?.find((row) => row.sourceId === id && row.out === number)
    setSource(id); setOut(number); setLabel(saved?.label ?? '')
    if (saved) { setRack(saved.rackId); setChannel(saved.channel) }
  }
  const [report, setReport] = useState('')
  const [editingAuto, setEditingAuto] = useState(false)
  const [busy, setBusy] = useState(false)
  const source = sources.find((o) => o.id === sourceId)
  const rack = racks.find((o) => o.id === rackId)
  const model = stageBoxFor(modelId)!
  const canExport = sources.length > 0
  const existing = project.production?.audioOuts?.find((row) => row.sourceId === sourceId && row.out === out)
  const rows = useMemo(() => stagePatchRows(project, sourceId)[0]?.rows ?? [], [project, sourceId])
  const locate = (typeId: string, name: string) => set({ showTools: null, step: 'audio', placing: { kind: 'box', typeId }, status: 'Click in the view to place ' + name })
  const save = async (kind: 'PDF' | 'CSV') => {
    setBusy(true); setReport('')
    try {
      const path = kind === 'PDF' ? await window.api.savePdf(project.name + '-stagebox-patch-outs.pdf', fieldPdf(project, stageBoxPages(project)), true, 'A4')
        : await window.api.saveFile(project.name + '-stagebox-patch-outs.csv', [{ name: 'CSV', extensions: ['csv'] }], stageBoxCsv(project))
      if (path) setReport('Stagebox patch outs saved.')
    } catch (e) { setReport((e as Error).message) } finally { setBusy(false) }
  }
  return <section className="section"><h4>Stageboxes and amp patch</h4>
    <p className="hint">Set the analogue returns from stageboxes or the local console outputs to the amplifier inputs. Digital transport can be drawn as a compatible signal link and cabled separately. This patch describes line-level connections to the amp racks.</p>
    <Field label="Stagebox model"><select value={modelId} onChange={(e) => setModel(e.target.value)}>{STAGE_BOXES.map((model) => <option value={model.id} key={model.id}>{model.name}</option>)}</select></Field>
    <p>{model.inputs} inputs · {model.outputs} analogue outputs · {model.transport}{model.source && <> · <a href={model.source} target="_blank" rel="noreferrer">Manufacturer specs</a></>}</p>
    <div className="btns"><button className="btn" onClick={() => locate('stagebox:' + model.id, model.name)}>Place output device</button>
      <button className="btn" onClick={() => locate('amp-rack', 'amp rack')}>Place amp rack</button>
      <button className="btn" onClick={() => set({ showTools: 'signals' })}>Draw transport signal links…</button></div>
    <div className="cols2">
      <Field label="Source device"><select value={sourceId} onChange={(e) => chooseOutput(e.target.value, 1)}>
        <option value="">Choose source</option>{sources.map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}</select></Field>
      <Field label="Destination amp rack"><select value={rackId} onChange={(e) => { setRack(e.target.value); setChannel(1) }}>
        <option value="">Choose rack</option>{racks.map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}</select></Field>
    </div>
    {source?.stageIo?.modelId === 'console' && <Field label="Local console output count"><Num value={audioOutputCount(source)} min={1} max={128} onChange={(outputs) => updateObj(source.id, { stageIo: { ...source.stageIo!, outputs: Math.round(outputs) } })}/></Field>}
    {rack && <>
      <Field label="Rack input channels"><Num value={rackChannels(rack)} min={1} max={128} onChange={(channels) => updateObj(rack.id, { ampRack: { ...rack.ampRack!, channels: Math.round(channels) } })}/></Field>
      <Field label="Rack input labels, one per line"><textarea key={rack.id} rows={3} defaultValue={(rack.ampRack?.labels ?? []).join('\n')}
        onBlur={(e) => { const labels = e.target.value.split('\n').slice(0, 128); if (labels.join('\n') !== (rack.ampRack?.labels ?? []).join('\n')) updateObj(rack.id, { ampRack: { ...rack.ampRack!, labels } }) }} /></Field>
    </>}
    {source && <>
      <div className="cols2">
        <Field label="Physical output"><select value={out} onChange={(e) => chooseOutput(sourceId, Number(e.target.value))}>{Array.from({ length: audioOutputCount(source) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></Field>
        {rack && <Field label="Amp input"><select value={channel} onChange={(e) => setChannel(Number(e.target.value))}>
          {Array.from({ length: rackChannels(rack) }, (_, i) => <option key={i} value={i + 1}>{ampChannelName(rack, i + 1)}</option>)}</select></Field>}
        <Field label="Signal or console bus"><input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      </div>
      <div className="btns">
        <button className="btn" disabled={!rack} onClick={() => {
          if (!rack) return
          try { commit((p) => setAudioOut(p, { sourceId, out, rackId: rack.id, channel, label: label.trim() })); setReport('Output patched. Use Auto cable to draw the run.') }
          catch (e) { setReport((e as Error).message) }
        }}>Patch selected output</button>
        <button className="btn" disabled={!existing} onClick={() => { commit((p) => clearAudioOut(p, sourceId, out)); setReport('Output cleared.') }}>Clear selected output</button>
      </div>
      <div className="production-table"><table className="grid-table"><thead><tr><th>Out</th><th>Signal</th><th>Destination</th><th>Amp input</th><th>Cable</th><th>Status</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.out}><td>{row.out}</td><td>{row.label}</td><td>{row.rack}</td><td>{row.channel}</td><td>{row.cable}</td><td>{row.status}</td></tr>)}</tbody></table></div>
    </>}
    <div className="btns"><button className="btn" onClick={() => {
      if (source) useStore.getState().select([source.id])
      setEditingAuto(!editingAuto)
    }}>{editingAuto ? 'Hide auto cable' : 'Auto cable amp inputs…'}</button>
      <button className="btn" disabled={busy || !canExport} onClick={() => void save('PDF')}>Patch outs PDF…</button>
      <button className="btn" disabled={busy || !canExport} onClick={() => void save('CSV')}>Patch outs CSV…</button></div>
    {editingAuto && <AutoCable key={sourceId} initial="amp-side" />}
    {report && <p role="status">{report}</p>}
  </section>
}
