import { positionCoupler } from '../engine/rigLayout'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { couplerCrossing, couplerModel, couplerModels, inspectCoupler, occupiedCouplerStation, type TrussCoupler } from '../engine/rigHardwareSelection'
import { chordLength, defaultChord, trussChords, type TrussMount } from '../engine/trussChords'
import { isLocked } from '../engine/classes'
import { uid, useStore } from '../lib/store'
import type { TrussObj } from '../lib/types'
import { partsFor } from '../library/structuralDb'
import { Field, MM, Modal, Num, Txt } from './ui'

export function CouplerTools({ first, second, attached }: { first: TrussObj; second?: TrussObj; attached: Record<string, string> }) {
  const pick = useStore((s) => s.couplerPick)
  const joints = useStore((s) => s.project.trussCouplers)
  const activePick = pick?.first === first.id && pick?.second === second?.id ? pick : undefined
  const [open, setOpen] = useState(false)
  const shown = open || !!activePick
  const close = () => {
    if (activePick) useStore.getState().set({ couplerPick: undefined })
    setOpen(false)
  }
  const count = joints?.filter((joint) => joint.a.trussId === first.id || joint.b?.trussId === first.id).length ?? 0
  if (!defaultChord(first) && !count) return null
  return <div className="section">
    <button className="btn small" onClick={() => setOpen(true)} aria-haspopup="dialog">Manage couplers and eye bolts · {count}</button>
    {shown && createPortal(<Modal title={`Truss couplers · ${first.name}`} onClose={close} wide>
      <CouplerForm key={activePick?.revision ?? 'manual'} first={first} second={second} attached={attached}
        crossing={activePick && second ? couplerCrossing(first, second, joints) : undefined} />
    </Modal>, document.body)}
  </div>
}

function CouplerForm({ first, second, attached, crossing }: {
  first: TrussObj; second?: TrussObj; attached: Record<string, string>; crossing?: ReturnType<typeof couplerCrossing>
}) {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const [kind, setKind] = useState<TrussCoupler['kind']>(crossing?.kind ?? (second ? 'fixed' : 'eye'))
  const [a, setA] = useState<TrussMount>(crossing?.a ?? { trussId: first.id, chord: defaultChord(first)?.id ?? '', station: chordLength(first) / 2 })
  const [b, setB] = useState<TrussMount | undefined>(crossing?.b ?? (second && { trussId: second.id, chord: defaultChord(second)?.id ?? '', station: chordLength(second) / 2 }))
  const [space, setSpace] = useState(0)
  const [partId, setPartId] = useState('')
  const [reference, setReference] = useState('')
  const [message, setMessage] = useState('')
  const runs = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.id !== first.id && !!defaultChord(o))
  const target = runs.find((o) => o.id === b?.trussId)
  const joints = (project.trussCouplers ?? []).filter((o) => o.a.trussId === first.id || o.b?.trussId === first.id)
  const centresMm = space > 0 ? space * 1000 : couplerModel({ kind, partId }).centresMm ?? (kind === 'swivel' ? 110 : undefined)
  const draft = { id: '', kind, partId: partId || undefined, a, b: kind === 'eye' ? undefined : b, centresMm, reference }
  const check = inspectCoupler(project, draft)
  const valid = !!check.a && (kind === 'eye' || (!!check.b && !!centresMm)) && !isLocked(project, first) && !(target && kind !== 'eye' && isLocked(project, target))
  if (!defaultChord(first) && !joints.length) return null
  const add = (position = false) => {
    if (!valid) return
    const existing = project.trussCouplers ?? []
    if (occupiedCouplerStation(existing, draft.a) || (draft.b && occupiedCouplerStation(existing, draft.b))) {
      setMessage('A coupler already occupies that chord station. Pick another chord or station.')
      return
    }
    try {
      const posed = position ? positionCoupler(project, draft, attached) : undefined
      commit((p) => {
        if (posed) p.objects = posed.objects
        ;(p.trussCouplers ??= []).push({ ...draft, id: uid() })
      })
      const updated = useStore.getState().project
      const moved = updated.objects.find((object) => object.id === target?.id)
      const next = moved?.kind === 'truss' && couplerCrossing(first, moved, updated.trussCouplers)
      if (next) { setA(next.a); setB(next.b) }
      setMessage(!position && check.issues.length ? 'Saved for review. Resolve the geometry flags before moving it as a connected unit.' : 'Coupler recorded.')
    } catch (error) { setMessage((error as Error).message) }
  }
  return <div className="section">
    <p className="hint">Add each coupler at its own chord and station. Use positions near 0 or the run length to work at opposite ends.</p>
    {crossing && <p className="hint">Stations are suggested from the modelled webbing. Confirm actual brace clearance and tube centres before positioning.</p>}
    <Field label="Hardware type"><select value={kind} onChange={(e) => { setKind(e.target.value as TrussCoupler['kind']); setPartId('') }}>
      {Object.entries(couplerModels).map(([id, model]) => <option key={id} value={id}>{model.name}</option>)}
    </select></Field>
    {kind !== 'eye' && <Field label="Exact part"><select value={partId} onChange={(e) => setPartId(e.target.value)}><option value="">Not chosen</option>
      {partsFor('coupler').filter((part) => part.couplerKind === kind).map((part) => <option key={part.id} value={part.id}>{part.maker} {part.sku} · {part.name}</option>)}</select></Field>}
    {check.model.staticKg && <p className="hint">Published for a straight pull only: {check.model.liftingKg} kg lifting, {check.model.staticKg} kg static.</p>}
    {!!check.alongTube.length && <p className="warn">Vertical load would run along the tube of {check.alongTube.join(' and ')}. That relies on grip, and no grip rating is published. Ask the manufacturer or an engineer for a limit.</p>}
    <p className="hint"><a href={check.model.source} target="_blank" rel="noreferrer">{check.model.model} reference</a>
      {kind === 'eye' ? ' · verify the complete clamp and eye assembly separately.' : ' · mount between round chords.'}</p>
    <ChordStation t={first} mount={a} setMount={setA} label="First" />
    {kind !== 'eye' && <>
      <Field label="Second truss"><select value={target?.id ?? ''} onChange={(e) => {
        const t = runs.find((o) => o.id === e.target.value)
        setB(t ? { trussId: t.id, chord: defaultChord(t)!.id, station: chordLength(t) / 2 } : undefined)
      }}><option value="">Choose truss</option>{runs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      {target && b && <ChordStation t={target} mount={b} setMount={setB} label="Second" />}
      {kind === 'fixed' && !centresMm && <p className="hint">Enter the tube centre spacing for your fixed coupler to enable fitting.</p>}
      <Field label="Verified tube centres"><MM value={(centresMm ?? 0) / 1000} onChange={setSpace} /></Field>
      {check.angle != null && <p>Drawing angle {check.angle.toFixed(1)}° · centres {check.distance?.toFixed(1)} mm</p>}
    </>}
    <Field label="Hardware reference"><Txt value={reference} onChange={setReference} placeholder="Part or certificate ID" /></Field>
    {!!check.issues.length && <p className="warn">{check.issues.join(' ')}</p>}
    <div className="btns">
      <button className="btn" disabled={!valid} onClick={() => add()}>{kind === 'eye' ? 'Add eye pickup' : 'Record truss join'}</button>
      {kind !== 'eye' && <button className="btn" disabled={!valid} onClick={() => add(true)}>Position second truss and join</button>}
    </div>
    <p className="hint">Recorded joins connect the layout. Structural checks still require a separately verified load path.</p>
    {joints.map((o) => {
      const saved = inspectCoupler(project, o)
      const rating: NonNullable<TrussCoupler['verticalTransfer']> = o.verticalTransfer ?? { reference: '', stiffnessKNm: 0, limitKg: 0 }
      const setRating = (patch: Partial<typeof rating>) => commit((p) => {
        const joint = p.trussCouplers?.find((item) => item.id === o.id)
        if (joint) joint.verticalTransfer = { ...rating, ...patch }
      })
      return <details key={o.id}>
        <summary>{saved.model.name} · {saved.first?.name ?? 'Missing truss'}{' · ' + o.a.chord + ' @ ' + Math.round(o.a.station * 1000) + ' mm'}{saved.second && o.b ? ' / ' + saved.second.name + ' · ' + o.b.chord + ' @ ' + Math.round(o.b.station * 1000) + ' mm' : ''}{saved.issues.length ? ' · Review' : ''}</summary>
        {o.b && <>
          <p className="hint">The 3D frame models vertical force transfer at the chords, with rotation and horizontal translation released. Enter data for this installed direction and arrangement.</p>
          <Field label="Engineering reference"><Txt value={rating.reference} onChange={(reference) => setRating({ reference })} /></Field>
          <Field label="Vertical stiffness"><Num min={0} unit="kN/m" value={rating.stiffnessKNm} onChange={(stiffnessKNm) => setRating({ stiffnessKNm })} /></Field>
          <Field label="Tube range"><div className="row">
            <Num min={0} unit="mm" value={rating.tubeMinMm ?? saved.model.tube[0]} onChange={(tubeMinMm) => setRating({ tubeMinMm, tubeMaxMm: rating.tubeMaxMm ?? saved.model.tube[1] })} />
            <Num min={0} unit="mm" value={rating.tubeMaxMm ?? saved.model.tube[1]} onChange={(tubeMaxMm) => setRating({ tubeMaxMm, tubeMinMm: rating.tubeMinMm ?? saved.model.tube[0] })} />
          </div></Field>
          <Field label="Vertical limit"><Num min={0} unit="kg" value={rating.limitKg} onChange={(limitKg) => setRating({ limitKg })} /></Field>
        </>}
        {o.b && saved.alongTube.length > 0 && <label className="chk"><input type="checkbox" checked={!!rating.alongTube} onChange={(e) => setRating({ alongTube: e.target.checked })} /> This limit was given for load along the tube of {saved.alongTube.join(' and ')}</label>}
        <button className="btn small" onClick={() => commit((p) => { p.trussCouplers = p.trussCouplers?.filter((c) => c.id !== o.id) })}>Remove</button>
      </details>
    })}
    {message && <p role="status">{message}</p>}
  </div>
}

function ChordStation({ t, mount, setMount, label }: { t: TrussObj; mount: TrussMount; setMount: (value: TrussMount) => void; label: string }) {
  return <div className="cols2">
    <Field label={label + ' chord'}><select value={mount.chord} onChange={(e) => setMount({ ...mount, chord: e.target.value })}>
      {trussChords(t).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select></Field>
    <Field label={label + ' station'}><MM value={mount.station} onChange={(station) => setMount({ ...mount, station })} /></Field>
  </div>
}
