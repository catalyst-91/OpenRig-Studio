// Seat view and audience sightline shading.
import { useMemo, useState } from 'react'
import { SIGHT_COLOURS, SIGHT_DEFAULTS, lowScreens, seatSightlines, sightTargets, type SeatSight, type SightState } from '../engine/sightlines'
import { useStore } from '../lib/store'
import type { Vec3 } from '../lib/types'
import { ExportPdf } from './CrewPlanning'
import { Field, MM, Num } from './ui'

const LABEL: Record<SightState, string> = { clear: 'Clear view', poor: 'Poor angle or distance', partial: 'Partly blocked', blocked: 'Mostly blocked' }

/** Put the camera at a seated eye, looking at a point (stage frame, Z up). */
export function lookFrom(eye: Vec3, at: Vec3) {
  const { set } = useStore.getState()
  set({ showTools: null, camView: 'persp' })
  setTimeout(() => useStore.getState().set({ camReq: { camera: { pos: [eye.x, eye.z, -eye.y], target: [at.x, at.z, -at.y], fov: 55 }, t: Date.now() } }), 60)
}

export function SightlinesPanel() {
  const { project, library, selection, set, sightShade } = useStore()
  const targets = useMemo(() => sightTargets(project), [project])
  const [chosen, setChosen] = useState<string[]>([])
  const [eye, setEye] = useState(SIGHT_DEFAULTS.eyeHeight)
  const [side, setSide] = useState(SIGHT_DEFAULTS.maxSideAngle)
  const [up, setUp] = useState(SIGHT_DEFAULTS.maxUpAngle)
  const [far, setFar] = useState(SIGHT_DEFAULTS.maxDistanceHeights)
  const [result, setResult] = useState<{ seats: SeatSight[]; targets: ReturnType<typeof sightTargets> } | null>(null)
  const [filter, setFilter] = useState<SightState | ''>('')
  const [page, setPage] = useState(0)
  const [ms, setMs] = useState(0)
  const run = () => {
    const t0 = performance.now()
    const r = seatSightlines(project, chosen, { eyeHeight: eye, maxSideAngle: side, maxUpAngle: up, maxDistanceHeights: far }, library.userSpeakers)
    setMs(performance.now() - t0)
    setResult(r); setPage(0)
    set({ sightShade: Object.fromEntries(r.seats.map((s) => [s.id, s.state])) })
  }
  const counts = result ? (['clear', 'poor', 'partial', 'blocked'] as SightState[]).map((k) => [k, result.seats.filter((s) => s.state === k).length] as const) : []
  const rows = (result?.seats ?? []).filter((s) => !filter || s.state === filter)
  const selectedSeat = result?.seats.find((s) => selection.includes(s.id))
  const centre = (r: { targets: ReturnType<typeof sightTargets> }) => r.targets[0]?.centre ?? { x: 0, y: 2, z: 2 }
  const blockers = new Map<string, number>()
  result?.seats.forEach((s) => s.blockers.forEach((b) => blockers.set(b, (blockers.get(b) ?? 0) + 1)))
  const low = result ? lowScreens(result.targets) : []
  return <section className="section"><h4>Seat view and sightlines</h4>
    <p className="hint">Checks what each seat can see of the screens or stage: 15 points across each screen, or a standing performer on a stage deck. Walls, set, decks, truss, speaker boxes and LED walls block the view. Heads of the audience in front are not modelled.</p>
    {!targets.length ? <p>Add a screen, LED wall or stage deck to check sightlines.</p> : <>
      <Field label="Look at"><div className="chips">{targets.map((t) => <label key={t.id} className="chk"><input type="checkbox" checked={chosen.includes(t.id)}
        onChange={(e) => setChosen(e.target.checked ? [...chosen, t.id] : chosen.filter((x) => x !== t.id))} />{t.name}{t.kind === 'stage' ? ' (performer)' : ''}</label>)}</div></Field>
      <p className="hint">{chosen.length ? 'Each seat is graded on the best of the chosen targets.' : 'No target ticked: every screen and LED wall is checked, and each seat is graded on the best one.'}</p>
      <details><summary>Viewing limits</summary><div className="cols2">
        <Field label="Seated eye height"><MM value={eye} onChange={(v) => setEye(Math.max(0.5, v))} /></Field>
        <Field label="Widest angle off the screen axis"><Num value={side} unit="°" min={20} max={80} onChange={setSide} /></Field>
        <Field label="Steepest angle to the screen top"><Num value={up} unit="°" min={15} max={60} onChange={setUp} /></Field>
        <Field label="Furthest seat"><Num value={far} unit="× height" min={3} max={15} onChange={setFar} /></Field>
      </div></details>
      <div className="btns">
        <button className="btn primary" onClick={run}>Check sightlines</button>
        {sightShade && <button className="btn" onClick={() => set({ sightShade: undefined })}>Clear seat shading</button>}
        <button className="btn" disabled={!selectedSeat && !result} onClick={() => {
          const seat = selectedSeat ?? result?.seats.find((s) => s.state === 'blocked') ?? result?.seats[0]
          if (seat && result) lookFrom(seat.eye, result.targets.find((t) => t.name === seat.target)?.centre ?? centre(result))
        }}>{selectedSeat ? 'Look from the selected seat' : 'Look from the worst seat'}</button>
      </div>
    </>}
    {result && <>
      <p className="hint">{result.seats.length} seats checked in {(ms / 1000).toFixed(1)} s. The seats are shaded in the 3D view.</p>
      <div className="sight-legend">{counts.map(([k, n]) => <button key={k} className={'btn small' + (filter === k ? ' primary' : '')} onClick={() => { setFilter(filter === k ? '' : k); setPage(0) }}>
        <span className="sight-dot" style={{ background: SIGHT_COLOURS[k] }} />{LABEL[k]} · {n}</button>)}</div>
      {!!blockers.size && <p>Most in the way: {[...blockers].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([b, n]) => `${b} (${n} seats)`).join(', ')}.</p>}
      {low.map((t) => <p key={t.id} className="hint">{t.name}: the bottom edge is {(t.bottomZ * 1000).toFixed(0)} mm above the floor. On a flat floor, heads in front will hide the lower part. Raise it to at least 1800 mm.</p>)}
      <table className="grid"><thead><tr><th>Seat</th><th>Section</th><th>View</th><th>Notes</th><th /></tr></thead><tbody>
        {rows.slice(page * 40, page * 40 + 40).map((s) => <tr key={s.id}>
          <td>{s.name}</td><td>{s.section}</td>
          <td><span className="sight-dot" style={{ background: SIGHT_COLOURS[s.state] }} />{Math.round(s.visible * 100)}% of {s.target}</td>
          <td>{[...s.blockers.map((b) => 'blocked by ' + b), ...s.notes].join('; ')}</td>
          <td><button className="btn small" onClick={() => { set({ selection: [s.id] }); lookFrom(s.eye, result.targets.find((t) => t.name === s.target)?.centre ?? centre(result)) }}>View</button></td>
        </tr>)}
      </tbody></table>
      <div className="btns">
        <button className="btn" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn" disabled={(page + 1) * 40 >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
        <ExportPdf project={project} title="Audience sightlines" headers={['Seat', 'Section', 'View', 'Visible', 'Notes']}
          rows={rows.map((s) => [s.name, s.section, LABEL[s.state], Math.round(s.visible * 100) + '%', [...s.blockers.map((b) => 'blocked by ' + b), ...s.notes].join('; ')])} />
      </div>
    </>}
  </section>
}
