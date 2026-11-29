import { useState } from 'react'
import type { UnsupportedPick } from '../engine/analysis'
import { makeHoist, useStore } from '../lib/store'
import { HOIST_TYPES } from '../library/builtin'
import { defaultRig } from '../library/hardware'

const options = HOIST_TYPES.filter(({ id }) => id !== 'tower-gs' && id !== 'deadhang')

export function StandaloneHoist({ id, picks }: { id: string; picks: UnsupportedPick[] }) {
  const object = useStore((s) => s.project.objects.find((o) => o.id === id))
  const factor = useStore((s) => s.project.settings.defaultDynamicFactor)
  const [dismissed, setDismissed] = useState(false)
  const [chosen, setChosen] = useState('')
  if (!object || !picks.length || dismissed) return null

  const demand = Math.max(...picks.map((pick) => pick.kg)) * factor
  const available = options.filter((type) => type.capacityKg >= demand)
  const type = available.find((option) => option.id === chosen) ?? available[0]
  const add = () => {
    if (!type) return
    const state = useStore.getState()
    const motors = picks.map(({ pos }, index) => {
      const h = makeHoist(type.id, { ...pos }, `${object.name} · ${picks.length === 1 ? 'Hoist' : 'Hoist ' + (index + 1)}`)
      h.directLoadId = id
      h.pointName = 'Unassigned roof point'
      h.dynamicFactor = factor
      h.rig = { ...defaultRig(h), roofItem: 'custom', trussItem: 'custom', roofDrop: 0, trussDrop: 0 }
      return h
    })
    state.commit((p) => p.objects.push(...motors))
    state.set({ status: `Added ${motors.length === 1 ? 'a hoist' : motors.length + ' hoists'} for ${object.name}. Assign and verify the roof points in Rigging.` })
  }

  return (
    <div className="join-prompt" role="region" aria-label="Add direct support">
      <div className="jp-t">{picks.length === 1 ? 'Add a hoist?' : 'Add hoists?'}</div>
      <div className="jp-b">
        <b>{object.name}</b> has no support or nearby truss. Add {picks.length === 1 ? 'a motor or chain block at its pick point' : 'one motor or chain block at each of its ' + picks.length + ' pick points'}?
        {type ? (
          <>
            <label className="field" style={{ marginTop: 8 }}>Hoist type
              <select value={type.id} onChange={(e) => setChosen(e.target.value)}>
                {available.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
            <div className="hint">Verify the rigging hardware, roof points and heights before use.</div>
          </>
        ) : <div className="hint">The estimated demand exceeds the catalogue hoist capacities. Review the rigging layout.</div>}
      </div>
      <div className="btns" style={{ justifyContent: 'flex-end' }}>
        <button className="btn small" onClick={() => setDismissed(true)}>Not now</button>
        {type && <button className="btn small primary" onClick={add}>{picks.length === 1 ? 'Add hoist' : 'Add hoists'}</button>}
      </div>
    </div>
  )
}
