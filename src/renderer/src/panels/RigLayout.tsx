import { useMemo, useState } from 'react'
import { arrangeFixtures, connectedIds, moveRig, resizeRigSpan, rigConnections, snapTrussAngle, spanAngles, spanRotation } from '../engine/rigLayout'
import type { Analysis } from '../engine/analysis'
import { chordLength, defaultChord, trussChords } from '../engine/trussChords'
import { useStore } from '../lib/store'
import type { SceneObj, TrussObj } from '../lib/types'
import { Field, MM, Num } from './ui'

export function RigLayout({ objects, analysis }: { objects: SceneObj[]; analysis?: Analysis }) {
  const project = useStore((s) => s.project)
  const angleStep = useStore((s) => s.ui.trussAngleStep)
  const setUi = useStore((s) => s.setUi)
  const group = useStore((s) => s.transformConnected)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  const first = objects[0]
  const trusses = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && !!defaultChord(o))
  const [chosen, choose] = useState('')
  const [message, setMessage] = useState('')
  const truss = first.kind === 'truss' ? first : trusses.find((t) => t.id === (chosen || first.trussMount?.trussId))
  const onlyFixtures = objects.every((o) => o.kind === 'fixture')
  const showStructure = objects.some((o) => o.kind === 'truss' || o.trussMount || o.kind === 'hoist' ||
    analysis?.attached[o.id] || project.layoutLinks?.some((link) => link.anchor === o.id || link.target === o.id))
  const graph = useMemo(() => showStructure ? rigConnections(project, analysis?.attached ?? {}) : undefined,
    [showStructure, project, analysis?.attached])
  const members = graph && connectedIds(graph, first.id)
  const linked = members ? project.objects.filter((o) => o.id !== first.id && members.has(o.id)) : []
  if (!showStructure && (!onlyFixtures || !trusses.length)) return null
  return <details className="section rig-layout-card">
    <summary>Connected structure and fixture layout</summary>
    {showStructure && <>
      <label className="chk"><input type="checkbox" checked={group} onChange={(e) => set({ transformConnected: e.target.checked })} />
        Move the whole connected structure</label>
      {linked.length > 0 && <details><summary>{linked.length} linked to {first.name}</summary>
        <ul>{linked.map((o) => <li key={o.id}>{o.name}</li>)}</ul>
      </details>}
      <p className="hint">Use the viewport arrows or rings. Selected trusses carry their chord mounts. Turn on whole-structure move to carry connected trusses too. Multiple selected items move together. Fixed supports and locked items block the move.</p>
    </>}
    {objects.some((object) => object.kind === 'truss') && <>
      <Field label="Truss angle snap"><select value={angleStep} onChange={(e) => setUi({ trussAngleStep: Number(e.target.value) })}>
        <option value={0}>Off</option>{[5, 15, 30, 45, 90].map((step) => <option key={step} value={step}>{step}° increments</option>)}
      </select></Field>
      {angleStep > 0 && <button className="btn small" onClick={() => {
        try {
          let draft = project
          const handled = new Set<string>()
          for (const item of objects) {
            if (item.kind !== 'truss' || item.piece || handled.has(item.id)) continue
            const span = draft.objects.find((candidate): candidate is TrussObj => candidate.kind === 'truss' && candidate.id === item.id)!
            const current = spanAngles(span)
            const members = group && graph ? connectedIds(graph, item.id) : new Set([item.id, ...draft.objects.filter((o) => o.trussMount?.trussId === item.id).map((o) => o.id)])
            for (const id of members) handled.add(id)
            draft = moveRig(draft, span, members, span.pos, spanRotation(span, snapTrussAngle(current.heading, angleStep), snapTrussAngle(current.pitch, angleStep)))
          }
          if (draft !== project) commit((p) => { p.objects = draft.objects })
        } catch (error) { setMessage((error as Error).message) }
      }}>Snap selected truss angles</button>}
    </>}
    {objects.length === 1 && first.kind === 'truss' && !first.piece && analysis && <SpanFields key={first.id + ':' + first.length + ':' + JSON.stringify(first.rot)} truss={first} connected={project.objects.some((object) => object.kind === 'truss' && graph?.get(first.id)?.has(object.id))} apply={(length, heading, pitch, adjustConnected) => {
      try {
        let draft = project
        const graph = rigConnections(project, analysis.attached)
        const current = spanAngles(first)
        if (Math.abs(current.heading - heading) > .0001 || Math.abs(current.pitch - pitch) > .0001)
          draft = moveRig(project, first, connectedIds(graph, first.id), first.pos, spanRotation(first, heading, pitch))
        if (length !== first.length) {
          const span = draft.objects.find((o) => o.id === first.id) as TrussObj
          draft = resizeRigSpan(draft, span, rigConnections(draft, analysis.attached), length, adjustConnected)
        }
        if (draft !== project) commit((p) => { p.objects = draft.objects })
        setMessage('Span updated.')
      } catch (error) { setMessage((error as Error).message) }
    }} />}
    {onlyFixtures && <Field label="Fixture layout truss"><select value={truss?.id ?? ''} onChange={(e) => choose(e.target.value)}>
      <option value="">Choose truss</option>{trusses.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select></Field>}
    {truss && defaultChord(truss) && (onlyFixtures || first.kind === 'truss') && <FixtureLayoutFields key={truss.id} truss={truss}
      ids={objects.length > 1 ? objects.map((o) => o.id) : project.objects.filter((o) => o.kind === 'fixture' && o.trussMount?.trussId === truss.id &&
        (first.kind === 'truss' || !first.trussMount || o.trussMount.chord === first.trussMount.chord)).map((o) => o.id)}
      first={first} apply={(config, ids) => {
        try {
          const draft = arrangeFixtures(project, truss, ids, config)
          commit((p) => { p.objects = draft.objects })
          setMessage('Arranged ' + ids.length + ' fixtures.')
        } catch (error) { setMessage((error as Error).message) }
      }} />}
    {message && <p role="status">{message}</p>}
  </details>
}

function SpanFields({ truss, connected, apply }: { truss: TrussObj; connected: boolean; apply: (length: number, heading: number, pitch: number, adjustConnected: boolean) => void }) {
  const start = spanAngles(truss)
  const [length, setLength] = useState(truss.length)
  const [heading, setHeading] = useState(start.heading)
  const [pitch, setPitch] = useState(start.pitch)
  return <>
    <Field label="Span length"><MM value={length} onChange={setLength} /></Field>
    <Field label="Heading"><Num value={heading} onChange={setHeading} unit="°" /></Field>
    <Field label="Rise angle"><Num value={pitch} onChange={setPitch} unit="°" min={-90} max={90} /></Field>
    {connected && length !== truss.length && <p>Adjust connected trusses to follow the new length?</p>}
    <div className="btns">
      <button className="btn" disabled={!Number.isFinite(heading) || !Number.isFinite(pitch) || length < .1} onClick={() => apply(length, heading, pitch, true)}>{connected && length !== truss.length ? 'Adjust span and connected trusses' : 'Apply angle and span from start'}</button>
      {connected && length !== truss.length && <button className="btn" disabled={!Number.isFinite(heading) || !Number.isFinite(pitch) || length < .1} onClick={() => apply(length, heading, pitch, false)}>Resize this span only</button>}
    </div>
  </>
}

function FixtureLayoutFields({ truss, first, ids, apply }: { truss: TrussObj; first: SceneObj; ids: string[];
  apply: (settings: { chord: string; inset: number; fan: number }, ids: string[]) => void }) {
  const auto = useStore((s) => s.autoFixtureLayout)
  const set = useStore((s) => s.set)
  const [chord, setChord] = useState(first.trussMount?.trussId === truss.id ? first.trussMount.chord : defaultChord(truss)!.id)
  const [inset, setInset] = useState(Math.min(.25, chordLength(truss) / 4))
  const [fan, setFan] = useState(30)
  const linked = auto?.trussId === truss.id
  const options = (degrees: number) => ({ chord, inset, fan: degrees })
  const targets = first.kind === 'fixture' && !ids.includes(first.id) ? [...ids, first.id] : ids
  return <>
    <Field label="Fixture chord"><select value={chord} onChange={(e) => setChord(e.target.value)}>
      {trussChords(truss).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select></Field>
    <Field label="Inset from each end"><MM value={inset} onChange={setInset} /></Field>
    <Field label="Total fan angle"><Num value={fan} onChange={setFan} min={-180} max={180} unit="°" /></Field>
    <div className="btns">
      <button className="btn" disabled={!targets.length} onClick={() => apply(options(0), targets)}>Align and space evenly</button>
      <button className="btn" disabled={!targets.length} onClick={() => apply(options(fan), targets)}>Space and fan fixtures</button>
    </div>
    <label className="chk"><input type="checkbox" checked={linked} onChange={(e) => set({
      autoFixtureLayout: e.target.checked ? { trussId: truss.id, ...options(fan) } : undefined
    })} /> Re-space this chord as fixtures are added or dropped</label>
    {linked && <button className="btn small" onClick={() => set({ autoFixtureLayout: { trussId: truss.id, ...options(fan) } })}>Update automatic layout settings</button>}
    <p className="hint">Fan turns the fixture bodies around the chord. Existing focus assignments stay assigned. Set the fan angle to 0° for automatic alignment only.</p>
  </>
}
