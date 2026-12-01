import { useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import type { BoxObj, HouseRigPoint } from '../lib/types'
import { housePoints, housePointWorld, reviewedHousePoint } from '../engine/houseRigging'
import { planLedSupport, type LedSupportOptions } from '../engine/ledSupport'
import { elecOf, ledBuild } from '../engine/led'
import { HOIST_TYPES, TRUSS_TYPES } from '../library/builtin'
import { Field, MM, Modal, Num, Txt, mmTxt } from './ui'

export function offerLedSupport(wall: BoxObj) {
  const state = useStore.getState()
  if (!wall.directMount && ledBuild(wall, elecOf(state.project.power))?.mount === 'flown'
    && !state.project.objects.some((o) => o.kind === 'truss' && o.ledWallId === wall.id)) {
    state.set({ ledSupportWall: wall.id })
  }
}

export function LedSupportModal({ wallId }: { wallId: string }) {
  const project = useStore((s) => s.project)
  const set = useStore((s) => s.set)
  const wall = project.objects.find((o): o is BoxObj => o.kind === 'box' && o.role === 'screen' && o.id === wallId)
  const [options, setOptions] = useState<LedSupportOptions>(() => ({
    trussId: 'prolyte-h30v', motorId: 'h500-d8p', maxSpan: 3,
    roofHeight: (wall?.pos.z ?? 0) + (wall?.size.z ?? 0) / 2 + 3, useHouse: false
  }))
  const plan = useMemo(() => wall ? planLedSupport(project, wall, options) : null, [project, wall, options])
  const close = () => set({ ledSupportWall: null })
  const patch = (next: Partial<LedSupportOptions>) => setOptions((prev) => ({ ...prev, ...next }))
  const add = () => {
    if (!plan?.truss || !plan.motors) return
    const state = useStore.getState()
    state.addObjects([plan.truss, ...plan.motors])
    set({ ledSupportWall: null, step: 'led', selection: [plan.truss.id], status: `Added dedicated truss and ${plan.motors.length} motors. Review Structural Check.` })
  }
  return <Modal title="Dedicated truss for flown LED wall?" onClose={close} wide
    footer={<div className="btns"><button className="btn" onClick={close}>Keep wall only</button><button className="btn primary" disabled={!plan?.truss} onClick={add}>Add truss and motors</button></div>}>
    {!wall ? <p className="hint">The LED wall is unavailable.</p> : <>
      <p>{wall.name}</p>
      <Field label="Truss section"><select value={options.trussId} onChange={(e) => patch({ trussId: e.target.value })}>
        {TRUSS_TYPES.filter((truss) => !truss.layoutOnly).map((truss) => <option key={truss.id} value={truss.id}>{truss.maker} {truss.model}</option>)}
      </select></Field>
      <Field label="Motor"><select value={options.motorId} onChange={(e) => patch({ motorId: e.target.value })}>
        {HOIST_TYPES.filter((motor) => motor.id !== 'tower-gs' && motor.id !== 'deadhang' && !motor.manual).map((motor) => <option key={motor.id} value={motor.id}>{motor.name}</option>)}
      </select></Field>
      <Field label="Max motor spacing"><MM value={options.maxSpan} onChange={(maxSpan) => patch({ maxSpan: Math.max(0.5, maxSpan) })} /></Field>
      <label className="chk"><input type="checkbox" checked={options.useHouse} onChange={(e) => patch({ useHouse: e.target.checked })} /> Use reviewed house points directly above the truss</label>
      {!options.useHouse && <Field label="Planning roof height"><MM value={options.roofHeight} onChange={(roofHeight) => patch({ roofHeight })} /></Field>}
      {plan?.error && <p className="bad">{plan.error}</p>}
      {plan?.truss && <p className="hint">{mmTxt(plan.truss.length)} truss · {plan.motors.length} motors. {options.useHouse ? 'Roof heights and limits come from the selected points.' : 'Motor positions are provisional until roof points are verified.'}</p>}
      {plan?.warnings && <ul className="led-warn">{plan.warnings.filter((warning) => warning.level !== 'info').map((warning, index) => <li key={index} className={warning.level === 'error' ? 'bad' : 'warn'}>{warning.text}</li>)}</ul>}
    </>}
  </Modal>
}

export function HousePointsModal() {
  const project = useStore((s) => s.project)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  const entries = housePoints(project)
  const [draft, setDraft] = useState<Record<string, HouseRigPoint>>(() => Object.fromEntries(entries.map(({ point }) => [point.id, point])))
  const [filter, setFilter] = useState('')
  const close = () => set({ showHousePoints: false })
  const patch = (id: string, change: Partial<HouseRigPoint>) => setDraft((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }))
  const selected = Object.values(draft).filter((point) => point.selected)
  const incomplete = selected.filter((point) => !reviewedHousePoint(point)).length
  const save = () => {
    commit((p) => {
      for (const underlay of p.underlays) if (underlay.rigPoints) underlay.rigPoints = underlay.rigPoints.map((point) => draft[point.id] ?? point)
    }, 'Reviewed house rigging points')
    set({ showHousePoints: false, status: `${selected.length} house rigging points reviewed.` })
  }
  return <Modal title="Review house rigging points" wide onClose={close}
    footer={<div className="btns"><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!entries.length || incomplete > 0} onClick={save}>Save selected points</button></div>}>
    <p className="hint">Drawing marks are candidates. Check the symbol location against the venue plan. Enter the venue’s maximum permitted load and roof height for every point you select.</p>
    {incomplete > 0 && <p className="warn">{incomplete} selected point{incomplete === 1 ? ' needs' : 's need'} a maximum load and roof height.</p>}
    {!entries.length ? <p>No points detected. Import a DXF with named rigging-point layers or a PDF with searchable rig-point labels.</p> : <>
      <input type="search" aria-label="Find a house rigging point" placeholder="Search point labels or sheets…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="list" style={{ maxHeight: '55vh', marginTop: 8 }}>
        {entries.filter(({ point, underlay }) => `${draft[point.id]?.label ?? point.label} ${underlay.name}`.toLowerCase().includes(filter.trim().toLowerCase())).map(({ point: original, underlay }) => {
          const point = draft[original.id] ?? original
          const world = housePointWorld(underlay, point)
          return <div key={point.id} className="card">
            <label className="chk"><input type="checkbox" checked={!!point.selected} onChange={(e) => patch(point.id, { selected: e.target.checked })} /> {point.label} · {underlay.name}</label>
            <p className="hint">{point.source === 'label' ? 'Approximate label position' : 'Drawing symbol'} · Stage X {mmTxt(world.x)}, Y {mmTxt(world.y)}</p>
            {point.selected && <>
              <Field label="Point name"><Txt value={point.label} onChange={(label) => patch(point.id, { label })} /></Field>
              <Field label="Maximum permitted load"><Num value={point.maxKg ?? 0} unit="kg" min={0} onChange={(maxKg) => patch(point.id, { maxKg })} /></Field>
              <Field label="Roof height"><MM value={point.heightM ?? 0} onChange={(heightM) => patch(point.id, { heightM })} /></Field>
              <Field label="Drawing X / Y"><div className="row"><MM value={point.x} onChange={(x) => patch(point.id, { x })} /><MM value={point.y} onChange={(y) => patch(point.id, { y })} /></div></Field>
            </>}
          </div>
        })}
      </div>
    </>}
  </Modal>
}
