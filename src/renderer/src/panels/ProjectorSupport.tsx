import { useState } from 'react'
import { floatingProjectors } from '../engine/rigSuggestions'
import { makeBox, makeHoist, makeTruss, useStore } from '../lib/store'
import type { BoxObj } from '../lib/types'
import { defaultChord, chordPosition } from '../engine/trussChords'
import { findTruss, HOIST_TYPES } from '../library/builtin'
import { defaultRig, rigStack } from '../library/hardware'
import { Field, MM, Num } from './ui'

export function ProjectorSupport({ screen }: { screen: BoxObj }) {
  const { project, commit, set } = useStore()
  const unresolved = floatingProjectors(project, screen)
  const floating = unresolved.filter(({ index }) => !project.objects.some((o) => o.kind === 'box' && o.projectorSource?.id === screen.id && o.projectorSource.index === index))
  const [mass, setMass] = useState(0)
  const [roof, setRoof] = useState(0)
  const [type, setType] = useState('h250-d8p')
  const [message, notify] = useState('')
  if (!floating.length) return unresolved.length ? <p className="warn">The modelled projector support is out of alignment. Review its position after changing the screen or throw.</p> : null
  const add = () => {
    const profile = findTruss('global-f34')
    const pieces = floating.flatMap(({ pos, index }) => {
      const name = screen.name + ' · P' + (index + 1)
      const yaw = screen.rot.z * Math.PI / 180
      const pose = (x: number, z: number) => ({ x: pos.x + x * Math.cos(yaw), y: pos.y + x * Math.sin(yaw), z })
      const support = makeTruss(profile.id, pose(-1, pos.z + profile.depth / 2 + .14), 2, name + ' support')
      support.rot.z = screen.rot.z
      const load = makeBox(name, pos, { x: .48, y: .4, z: .22 }, 'load', '#4b6178', 'Rigging')
      load.weightKg = mass
      load.projectorSource = { id: screen.id, index }
      load.trussMount = { trussId: support.id, station: 1, chord: defaultChord(support)!.id }
      const mounted = chordPosition(support, load.trussMount, load) ?? pos
      // Shift the truss so the mounted body keeps its designed lens centre.
      support.pos.x += pos.x - mounted.x
      support.pos.y += pos.y - mounted.y
      support.pos.z += pos.z - mounted.z
      const hoists = [-.8, .8].map((offset, i) => {
        const pick = pose(offset, support.pos.z + profile.depth / 2)
        pick.x += pos.x - mounted.x; pick.y += pos.y - mounted.y
        const motor = makeHoist(type, pick, name + ' H' + (i + 1))
        motor.supportTrussId = support.id
        motor.pointName = 'Unassigned roof point'
        motor.dynamicFactor = project.settings.defaultDynamicFactor
        motor.rig = { ...defaultRig(motor), steelZ: roof }
        motor.hookHeight = rigStack(motor)?.hookZ
        return motor
      })
      return [support, load, ...hoists]
    })
    if (pieces.some((o) => o.kind === 'hoist' && rigStack(o)?.warnings.length)) {
      notify('The entered roof height leaves insufficient usable chain travel.')
      return
    }
    commit((p) => p.objects.push(...pieces))
    set({ selection: pieces.filter((o) => o.kind === 'truss').map((o) => o.id), status: 'Added projector supports. Assign verified roof points and check the installation.' })
  }
  return <details className="section" open>
    <summary>{floating.length} projector support {floating.length === 1 ? 'required' : 'positions required'}</summary>
    <p className="hint">Plan one short truss and two hoists per lens position. Enter installed weight including the frame, lens and hardware. Confirm the roof points before use.</p>
    <Field label="Installed weight"><Num value={mass} min={0} unit="kg" onChange={setMass} /></Field>
    <Field label="Roof height"><MM value={roof} onChange={setRoof} /></Field>
    <Field label="Hoist"><select value={type} onChange={(e) => setType(e.target.value)}>
      {HOIST_TYPES.filter((h) => h.id !== 'tower-gs' && h.id !== 'deadhang').map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
    </select></Field>
    <button className="btn" disabled={!(mass > 0 && roof > 0)} onClick={add}>Add provisional projector supports</button>
    {message && <p role="status">{message}</p>}
  </details>
}
