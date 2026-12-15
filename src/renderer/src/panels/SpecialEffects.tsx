import { useState } from 'react'
import { SPECIAL_EFFECTS } from '../library/db/specialFx'
import { makeBox, useStore } from '../lib/store'
import { sceneryDrag } from '../lib/placementDrag'
import { SFX_DEFAULTS, sfxKindOf } from '../engine/sfx'

export function SpecialEffects({ query }: { query: string }) {
  const { addObjects, project, commit } = useStore()
  const fx = project.objects.filter((o) => o.kind === 'box' && o.sfx)
  const anyOn = fx.some((o) => o.kind === 'box' && o.sfx?.on)
  const [kind, setKind] = useState('All')
  const list = SPECIAL_EFFECTS.filter((effect) => (kind === 'All' || effect.kind === kind) &&
    (effect.name + ' ' + effect.kind).toLowerCase().includes(query.toLowerCase()))
  return <>
    <select aria-label="Effect type" value={kind} onChange={(e) => setKind(e.target.value)}>
      {['All', ...new Set(SPECIAL_EFFECTS.map((effect) => effect.kind))].map((group) => <option key={group}>{group}</option>)}
    </select>
    <p className="hint">Placeable FX equipment and pyrotechnic location markers. Lasers, cold sparks, CO₂, flames, fog, haze and confetti play in the 3D view while switched on. Confirm mains figures for the actual supply and product variant.</p>
    {fx.length > 0 && <div className="btns"><button className="btn small primary" onClick={() => commit((p) => { for (const o of p.objects) if (o.kind === 'box' && o.sfx) o.sfx.on = !anyOn })}>{anyOn ? 'Stop all effects' : `Fire all effects (${fx.length})`}</button></div>}
    <div className="list" style={{ maxHeight: 'calc(100vh - 390px)' }}>{list.map((effect) => {
      const create = () => {
        const stage = project.objects.find((o) => o.kind === 'box' && o.role === 'deck')
        const size = effect.size ?? { x: .5, y: .35, z: .26 }
        const b = makeBox(effect.name, { x: 0, y: 2, z: (stage?.kind === 'box' ? stage.pos.z + stage.size.z / 2 : 0) + size.z / 2 },
          size, 'set', effect.kind === 'Pyrotechnic marker' ? '#c85d2e' : '#2b2d33', 'Lighting')
        b.effectId = effect.id
        const sfx = sfxKindOf(effect.kind)
        if (sfx) b.sfx = { ...SFX_DEFAULTS[sfx], on: false, ...(effect.id === 'spark-machine-tilt' ? { tilt: 20 } : {}), ...(effect.id === 'co2-cannon' ? { height: 8 } : {}), ...(effect.id === 'laser-rgb-beam' ? { pattern: 'beam' as const, count: 4 } : {}), ...(effect.id === 'flame-projector-tilt' ? { tilt: 25 } : {}), ...(effect.id === 'confetti-blower' ? { height: 6, tilt: 30 } : {}) }
        b.powerW = effect.watts
        if (effect.id === 'co2rgb' && b.sfx) b.sfx.height = 9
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
