import { useEffect, useState } from 'react'
import { readFurniture, type FurniturePreset } from '../library/furniture'
import { StageLibrary } from './StageLibrary'
import { makeBox, useStore } from '../lib/store'
import { sceneryDrag } from '../lib/placementDrag'
import { Field, MM, Num } from './ui'

export function StageDetails({ floor }: { floor: number }) {
  const add = useStore((s) => s.addObjects)
  const [type, setType] = useState<'backdrop' | 'legs' | 'border' | 'traveller' | 'gauze'>('backdrop')
  const [width, setWidth] = useState(8)
  const [height, setHeight] = useState(5)
  const [fullness, setFullness] = useState(1.5)
  const [gap, setGap] = useState(0)
  const [color, setColor] = useState('#16171c')
  const [custom, setCustom] = useState<FurniturePreset[]>([])
  const [selected, setSelected] = useState(0)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let live = true
    void window.api.libLoad('furniture').then((saved) => { if (live && saved) setCustom(readFurniture(saved)) }).catch(() => {})
    return () => { live = false }
  }, [])
  const drapes = () => {
    const label = { backdrop: 'Backdrop drape', legs: 'Masking leg', border: 'Border drape', traveller: 'Traveller', gauze: 'Gauze' }[type]
    const top = floor + (type === 'border' ? 6 : height)
    const split = type === 'traveller' || type === 'legs'
    const leaf = split ? width / 2 : width
    return (split ? [-1, 1] : [0]).map((side) => {
      const o = makeBox(label + (side < 0 ? ' SR' : side ? ' SL' : ''), { x: side * (leaf / 2 + gap / 2), y: 6, z: top - height / 2 },
        { x: leaf, y: type === 'gauze' ? .02 : .15, z: height }, 'set', color, 'Set')
      o.drapeFullness = type === 'gauze' ? 1 : fullness
      o.shape = 'drape'
      o.material = type === 'gauze' ? 'gauze' : 'velour'
      o.opacity = type === 'gauze' ? .45 : 1
      return o
    })
  }
  const presets = custom
  const preset = presets[selected] ?? presets[0]
  const furniture = () => {
    const o = makeBox(preset.name, { x: 0, y: 3, z: floor + preset.size.z / 2 }, { ...preset.size }, 'set', preset.color ?? '#665a50', 'Set')
    o.furnitureParts = structuredClone(preset.parts)
    return [o]
  }
  const importPresets = async () => {
    try {
      const files = await window.api.openFiles([{ name: 'Furniture presets', extensions: ['json'] }])
      if (!files[0]) return
      const next = [...custom, ...readFurniture(JSON.parse(new TextDecoder().decode(files[0].data)))]
      if (next.length > 150) throw new Error('The saved library supports up to 150 custom presets.')
      await window.api.libSave('furniture', next)
      setCustom(next)
      setMessage('Furniture presets imported.')
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)) }
  }
  return <>
    <div className="section">
      <h4>Draping</h4>
      <Field label="Style"><select value={type} onChange={(e) => {
        const next = e.target.value as typeof type
        setType(next)
        setHeight(next === 'border' ? 1 : 5)
        setGap(next === 'legs' ? 6 : 0)
      }}>
        <option value="backdrop">Backdrop</option><option value="legs">Masking legs</option><option value="border">Border / teaser</option>
        <option value="traveller">Split traveller</option><option value="gauze">Gauze / scrim</option>
      </select></Field>
      <Field label="Finished width"><Num value={width} min={.05} step={.1} unit="m" onChange={setWidth} /></Field>
      <Field label="Drop"><Num value={height} min={.05} step={.1} unit="m" onChange={setHeight} /></Field>
      {(type === 'legs' || type === 'traveller') && <Field label="Centre opening"><MM value={gap} onChange={(v) => setGap(Math.max(0, v))} /></Field>}
      <Field label="Fullness"><Num value={type === 'gauze' ? 1 : fullness} min={1} max={3} step={.1} disabled={type === 'gauze'} onChange={setFullness} /></Field>
      <Field label="Colour"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
      <p className="hint">Cloth width before hems {(width * (type === 'gauze' ? 1 : fullness)).toFixed(2)} m.</p>
      <button className="btn" {...sceneryDrag(drapes)} onClick={() => add(drapes())}>Add draping</button>
    </div>
    <StageLibrary />
    <div className="section">
      <h4>Custom object presets</h4>
      {!presets.length && <p className="hint" style={{ marginTop: 0 }}>Import your own preset JSON files (name, size in metres, normalised parts).</p>}
      {presets.length > 0 && <Field label="Preset"><select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
        {presets.map((f, i) => <option key={i} value={i}>{f.name}</option>)}
      </select></Field>}
      <div className="btns">
        {preset && <button className="btn" {...sceneryDrag(furniture)} onClick={() => add(furniture())}>Place selected item</button>}
        <button className="btn" onClick={() => void importPresets()}>Import presets…</button>
        {preset && <button className="btn" onClick={() => void window.api.saveFile('Furniture-preset.json', [{ name: 'Furniture preset', extensions: ['json'] }], JSON.stringify(preset, null, 2))}>Save preset JSON…</button>}
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  </>
}
