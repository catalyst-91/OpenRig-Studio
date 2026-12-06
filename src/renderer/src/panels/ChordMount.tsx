import { CLAMPLESS, chordLength, chordPosition, defaultChord, mountingChords, mountStation, trussChords } from '../engine/trussChords'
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
  const clampless = object.kind === 'fixture' && CLAMPLESS.test((project.fixtureTypes[object.typeId]?.name ?? '') + ' ' + object.name)
  const apply = (t: TrussObj, chord: string, station: number, side = mount?.side) => {
    const trussMount = { ...mount, trussId: t.id, chord, station, side, ...(!mount && clampless ? { fixing: 'zip-ties' as const, ties: 2 } : {}) }
    const pos = chordPosition(t, trussMount, object)
    if (pos) updateObj(object.id, { trussMount, pos, ...(object.kind === 'fixture' ? {
      floorMounted: false, rot: { ...object.rot, x: side === 'top' ? 180 : 0, y: 0 },
    } : {}) })
  }
  const topChord = (t: TrussObj) => {
    const station = mountStation(t, object.pos)
    return [...trussChords(t)].sort((a, b) =>
      (chordPosition(t, { trussId: t.id, chord: b.id, station, side: 'top' })?.z ?? 0) -
      (chordPosition(t, { trussId: t.id, chord: a.id, station, side: 'top' })?.z ?? 0))[0]
  }
  return <div className="section">
    <h4>Truss chord mounting</h4>
    <Field label="Truss"><select value={mount?.trussId ?? ''} onChange={(e) => {
      const t = runs.find((r) => r.id === e.target.value)
      if (!t) updateObj(object.id, { trussMount: undefined })
      else {
        const chord = mount?.side === 'top' ? topChord(t) : defaultChord(t)
        if (chord) apply(t, chord.id, mountStation(t, object.pos))
      }
    }}>
      <option value="">Free position / legacy auto-hang</option>
      {mount && !run && <option value={mount.trussId}>Missing truss</option>}
      {runs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select></Field>
    {run && mount && <>
      {object.kind === 'fixture' && <Field label="Mount above or below"><select value={mount.side ?? 'under'} onChange={(event) => {
        const side = event.target.value === 'top' ? 'top' : 'under'
        const chord = side === 'top' ? topChord(run) : defaultChord(run)
        if (chord) apply(run, chord.id, mount.station, side)
      }}><option value="under">Hang below truss</option><option value="top">Mount on top of truss</option></select></Field>}
      {object.kind === 'fixture' && <label className="chk"><input type="checkbox" checked={!!mount.followAngle}
        onChange={(e) => updateObj(object.id, { trussMount: { ...mount, followAngle: e.target.checked } })} /> Follow truss angle</label>}
      <div className="btns">{mountingChords(run, 'under').map((chord) => <button key={chord.id}
        className={'btn small' + (mount.chord === chord.id && mount.side !== 'top' ? ' primary' : '')}
        onClick={() => apply(run, chord.id, mount.station, 'under')}>Hang on {chord.label.toLowerCase()}</button>)}</div>
      <Field label="Chord"><select value={mount.chord} onChange={(e) => apply(run, e.target.value, mount.station)}>
        {!chords.some((chord) => chord.id === mount.chord) && <option value={mount.chord}>Choose a valid chord</option>}
        {chords.map((chord) => <option key={chord.id} value={chord.id}>{chord.label}</option>)}
      </select></Field>
      <Field label={run.piece === 'ring' ? 'Along ring' : 'From start of truss'}>
        <Num unit="mm" value={Math.round(mount.station * 1000)} min={0} max={Math.round(chordLength(run) * 1000)}
          onChange={(mm) => apply(run, mount.chord, mm / 1000)} />
      </Field>
      <Field label="Fixing"><select value={mount.fixing ?? 'clamp'} onChange={(e) => updateObj(object.id, { trussMount: { ...mount, fixing: e.target.value as 'clamp' | 'zip-ties' | 'magnet', ties: mount.ties ?? 2 } })}>
        <option value="clamp">Clamp</option><option value="zip-ties">Cable ties (no clamp)</option><option value="magnet">Magnet</option></select></Field>
      {mount.fixing === 'zip-ties' && <Field label="Ties"><Num value={mount.ties ?? 2} min={1} max={12} onChange={(ties) => updateObj(object.id, { trussMount: { ...mount, ties: Math.max(1, Math.round(ties)) } })} /></Field>}
      {mount.fixing === 'zip-ties' && <p className="hint">For units without a clamp, such as pixel tubes. Use heavy-duty ties at the maker's fixing points and a rated safety bond; ties alone are not a rated suspension.</p>}
      {clampless && (mount.fixing ?? 'clamp') === 'clamp' && <p className="hint">This unit usually has no clamp. Choose cable ties, or fit a rated bracket.</p>}
      <p className="hint">Chord names follow the truss’s local orientation. Check clamp fit and clearance against the manufacturer’s data.</p>
      {findTruss(run.typeId).loadTableUrl && <a href={findTruss(run.typeId).loadTableUrl} target="_blank" rel="noreferrer">Manufacturer chord load table</a>}
    </>}
  </div>
}
