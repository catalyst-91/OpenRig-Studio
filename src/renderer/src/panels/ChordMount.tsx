import { chordLength, chordPosition, defaultChord, mountStation, trussChords } from '../engine/trussChords'
import { findTruss } from '../library/builtin'
import { useStore } from '../lib/store'
import type { BoxObj, FixtureObj, TrussObj } from '../lib/types'
import { Field, Num } from './ui'

export function ChordMount({ object }: { object: FixtureObj | BoxObj }) {
  const { project, updateObj } = useStore()
  const mount = object.trussMount
  const runs = project.objects.filter((o): o is TrussObj => o.kind === 'truss' && o.piece !== 'cube')
  const run = runs.find((o) => o.id === mount?.trussId)
  const chords = run ? trussChords(run) : []
  const apply = (t: TrussObj, chord: string, station: number) => {
    const trussMount = { trussId: t.id, chord, station }
    const pos = chordPosition(t, trussMount, object)
    if (pos) updateObj(object.id, { trussMount, pos })
  }
  return <div className="section">
    <h4>Truss chord mounting</h4>
    <Field label="Truss"><select value={mount?.trussId ?? ''} onChange={(e) => {
      const t = runs.find((r) => r.id === e.target.value)
      if (!t) updateObj(object.id, { trussMount: undefined })
      else {
        const chord = defaultChord(t)
        if (chord) apply(t, chord.id, mountStation(t, object.pos))
      }
    }}>
      <option value="">Free position / legacy auto-hang</option>
      {mount && !run && <option value={mount.trussId}>Missing truss</option>}
      {runs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select></Field>
    {run && mount && <>
      <Field label="Chord"><select value={mount.chord} onChange={(e) => apply(run, e.target.value, mount.station)}>
        {!chords.some((chord) => chord.id === mount.chord) && <option value={mount.chord}>Choose a valid chord</option>}
        {chords.map((chord) => <option key={chord.id} value={chord.id}>{chord.label}</option>)}
      </select></Field>
      <Field label={run.piece === 'ring' ? 'Along ring' : 'From start of truss'}>
        <Num unit="mm" value={Math.round(mount.station * 1000)} min={0} max={Math.round(chordLength(run) * 1000)}
          onChange={(mm) => apply(run, mount.chord, mm / 1000)} />
      </Field>
      <p className="hint">Chord names follow the truss’s local orientation. Check clamp fit and clearance against the manufacturer’s data.</p>
      {findTruss(run.typeId).loadTableUrl && <a href={findTruss(run.typeId).loadTableUrl} target="_blank" rel="noreferrer">Manufacturer chord load table</a>}
    </>}
  </div>
}
