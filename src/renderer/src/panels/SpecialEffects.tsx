import { useState } from 'react'
import { SPECIAL_EFFECTS } from '../library/db/specialFx'
import { makeBox, useStore } from '../lib/store'
import { sceneryDrag } from '../lib/placementDrag'

export function SpecialEffects({ query }: { query: string }) {
  const { addObjects, project } = useStore()
  const [kind, setKind] = useState('All')
  const list = SPECIAL_EFFECTS.filter((effect) => (kind === 'All' || effect.kind === kind) &&
    (effect.name + ' ' + effect.kind).toLowerCase().includes(query.toLowerCase()))
  return <>
    <select aria-label="Effect type" value={kind} onChange={(e) => setKind(e.target.value)}>
      {['All', ...new Set(SPECIAL_EFFECTS.map((effect) => effect.kind))].map((group) => <option key={group}>{group}</option>)}
    </select>
    <p className="hint">Placeable FX equipment and pyrotechnic location markers. Confirm mains figures for the actual supply and product variant.</p>
    <div className="list" style={{ maxHeight: 'calc(100vh - 390px)' }}>{list.map((effect) => {
      const create = () => {
        const stage = project.objects.find((o) => o.kind === 'box' && o.role === 'deck')
        const size = effect.size ?? { x: .5, y: .35, z: .26 }
        const b = makeBox(effect.name, { x: 0, y: 2, z: (stage?.kind === 'box' ? stage.pos.z + stage.size.z / 2 : 0) + size.z / 2 },
          size, 'set', effect.kind === 'Pyrotechnic marker' ? '#c85d2e' : '#484b6b', 'Lighting')
        b.effectId = effect.id
        b.powerW = effect.watts
        b.weightKg = effect.kg ?? 0
        return [b]
      }
      return <div className="row" key={effect.id}>
        <button className="btn small" {...sceneryDrag(create)} onClick={() => addObjects(create())}>{effect.name}{effect.watts ? ' · ' + effect.watts + ' W' : ''}</button>
        {effect.source && <a href={effect.source} target="_blank" rel="noreferrer">Specs</a>}
      </div>
    })}</div>
  </>
}
