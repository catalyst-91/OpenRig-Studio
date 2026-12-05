import { useState } from 'react'
import type { Analysis } from '../engine/analysis'
import { checkShackles, shackleAngles, shackleSource } from '../engine/rigHardwareSelection'
import { uid, useStore } from '../lib/store'
import { Field, Num } from './ui'

export function ShackleCalc({ analysis }: { analysis: Analysis }) {
  const objects = useStore((s) => s.project.objects)
  const [source, setSource] = useState('')
  const [location, setLocation] = useState('')
  const [message, setMessage] = useState('')
  const [demand, setDemand] = useState(0)
  const [angle, setAngle] = useState(0)
  const [centred, setCentred] = useState(false)
  const [hole, setHole] = useState(0)
  const [plate, setPlate] = useState(0)
  const result = analysis.hoists[source]
  const load = result ? result.designKg + (result.buildingKg - result.loadKg) : demand
  const checked = checkShackles(load, angle, centred, hole, plate)
  const direction = angle * Math.PI / 180
  const x = 95 + Math.sin(direction) * 58
  const y = 98 + Math.cos(direction) * 58
  return <div className="cols2">
    <div>
      <Field label="Load source"><select value={source} onChange={(e) => setSource(e.target.value)}>
        <option value="">Enter a design load</option>
        {objects.filter((o) => o.kind === 'hoist' && o.suspension === 'direct' && !o.legs.length && (analysis.hoists[o.id]?.buildingKg ?? 0) > 0).map((o) => <option key={o.id} value={o.id}>{o.name} · roof side</option>)}
      </select></Field>
      {result ? <p>Roof-side design load {load.toFixed(1)} kg, including motor and rigging weight.</p>
        : <Field label="Design load at this shackle"><Num value={demand} min={0} unit="kg" onChange={setDemand} /></Field>}
      {!result && <Field label="Schedule location"><input value={location} maxLength={100} onChange={(e) => setLocation(e.target.value)} placeholder="Drawing label or connection" /></Field>}
      <Field label="Angle from shackle in-line axis"><Num value={angle} min={0} max={90} unit="°" onChange={setAngle} /></Field>
      <Field label="Mating hole diameter (optional)"><Num value={hole} min={0} unit="mm" onChange={setHole} /></Field>
      <Field label="Mating plate thickness (optional)"><Num value={plate} min={0} unit="mm" onChange={setPlate} /></Field>
      <label className="chk"><input type="checkbox" checked={centred} onChange={(e) => setCentred(e.target.checked)} />
        One pull, centred on the pin and in the plane of the bow</label>
      <p className="hint">Enter the angle between the pull and the shackle’s own in-line axis. Use the actual design force at this connection, including any unequal sharing or dynamic allowance.</p>
    </div>
    <div>
      <svg viewBox="0 0 250 175" role="img" aria-label="Shackle bow and pull direction in the plane of the bow" style={{ width: '100%', maxHeight: 180 }}>
        <path d="M71 40 C47 80 66 107 95 107 C124 107 143 80 119 40" fill="none" stroke="#a4bfd4" strokeWidth="8" />
        <path d="M63 40H127" stroke="#a4bfd4" strokeWidth="9" />
        <path d="M95 30V164" stroke="#a4bfd4" strokeDasharray="5 3" />
        <path d={`M95 98L${x} ${y}`} stroke="#f2a94d" strokeWidth="4" />
        <circle cx={x} cy={y} r={4} fill="#f2a94d" />
        <text x="138" y="42" fill="currentColor" fontSize="12">Pin</text><text x="5" y="163" fill="currentColor" fontSize="12">In-line axis</text>
        <text x="165" y="115" fill="#f2a94d" fontSize="12">{angle.toFixed(1)}° pull</text>
      </svg>
      {checked ? <>
        <p>Crosby G-2130 bolt-type bow shackles · {(checked.factor * 100).toFixed(0)}% of nominal WLL at this angle</p>
        {checked.candidates.length ? <div className="production-table"><table><thead><tr><th>Stock / size</th><th>Adjusted kg</th><th>Pin / min. opening mm</th><th>Schedule</th></tr></thead><tbody>
          {checked.candidates.slice(0, 3).map((shackle) => <tr key={shackle.id}><td>{shackle.id} · {shackle.size}″</td>
            <td>{Math.round(shackle.adjustedKg)}</td><td>{shackle.pinMm} / {shackle.openingMm}</td>
            <td><button className="btn small" disabled={!result && !location.trim()} onClick={() => {
              useStore.getState().commit((p) => {
                const schedule = (p.riggingHardware ??= {})
                const shackles = (schedule.shackles ??= [])
                shackles.push({ id: uid(), location: location.trim(), hoistId: result ? source : undefined,
                  part: shackle.id, demandKg: load, angle, holeMm: hole, plateMm: plate })
              })
              setMessage('Added ' + shackle.id + ' to the rigging hardware schedule.')
            }}>Add to schedule</button></td></tr>)}
        </tbody></table></div> : <p className="warn">No catalogue candidate meets the entered load and dimensions.</p>}
      </> : <p className="hint">Confirm the single in-plane pull and enter a positive load to see candidates. Multi-leg, eccentric and out-of-plane loading require separate review.</p>}
      {message && <p role="status">{message}</p>}
      <p className="hint">Check actual pin and bow fit, contact, and part markings before using a candidate.</p>
      <div className="btns">
        <a className="btn small" href={shackleSource} target="_blank" rel="noreferrer">Manufacturer sizes</a>
        <a className="btn small" href={shackleAngles} target="_blank" rel="noreferrer">Manufacturer angle chart</a>
      </div>
    </div>
  </div>
}
