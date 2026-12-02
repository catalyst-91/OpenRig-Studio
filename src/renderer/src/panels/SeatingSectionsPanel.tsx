// Seating sections: draw a boundary on the plan and it fills with tables or rows that keep clear of the
// stage, dance floor and walls, split by aisles, and re-flow whenever anything around them moves.
import { useMemo, useState } from 'react'
import { layoutSection, polyArea, STYLE_DEFAULTS, STYLE_LABEL, type SeatingSection, type SectionStyle } from '../engine/seatingSections'
import { useStore } from '../lib/store'
import { finishPoly } from '../views/Viewport3D'
import { Field, Num, Txt } from './ui'

export function SeatingSectionsPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const set = useStore((s) => s.set)
  const dp = useStore((s) => s.drawPoly)
  const sections = project.seatingSections ?? []
  const [selId, setSel] = useState<string | undefined>(undefined)
  const s = sections.find((x) => x.id === selId) ?? sections[sections.length - 1]
  const put = (patch: Partial<SeatingSection>) => s && commit((p) => { const x = p.seatingSections?.find((y) => y.id === s.id); if (x) Object.assign(x, patch) })
  const lay = useMemo(() => (s ? layoutSection(project, s) : null), [project, s])

  const draw = (mode: 'section' | 'aisle') => { set({ camView: 'top', showTools: null, drawPoly: { mode, sectionId: s?.id, pts: [] } }) }
  const longestEdgeAngle = () => {
    if (!s) return
    let best = 0, ang = 0
    s.boundary.forEach((a, i) => { const b = s.boundary[(i + 1) % s.boundary.length]; const L = Math.hypot(b.x - a.x, b.y - a.y); if (L > best) { best = L; ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI } })
    // rows run along the edge: keep the angle within ±90° so the audience still faces the stage side
    let a = ((ang % 180) + 180) % 180
    if (a > 90) a -= 180
    put({ angle: Math.round(a) })
  }

  return (
    <section className="section">
      <h4>Seating sections</h4>
      <p className="hint">Draw a section's outline on the plan and it fills with round tables, cabaret, long tables, classroom or theatre rows. The fill keeps clear of the stage, dance floor, walls, bars and anything else on the floor, leaves aisles open, and re-flows as soon as anything nearby moves or changes size. Each layout tries several grid offsets and keeps the one that seats the most.</p>
      {dp && <p style={{ color: 'var(--accent, #5aa0e6)' }}>
        {dp.mode === 'section' ? `Click the corners of the section on the plan (${dp.pts.length} so far). Click the first point or press Enter to finish.` : `Click the two ends of the aisle (${dp.pts.length} of 2).`} Backspace removes the last point, Esc cancels.
        {dp.mode === 'section' && dp.pts.length >= 3 && <button className="btn small" style={{ marginLeft: 6 }} onClick={() => finishPoly()}>Finish</button>}
      </p>}
      <div className="btns">
        {sections.map((x) => <button key={x.id} className={`btn${x.id === s?.id ? ' primary' : ''}`} onClick={() => setSel(x.id)}>{x.name}</button>)}
        <button className="btn" onClick={() => draw('section')}>Draw section</button>
      </div>
      {!s && <p className="hint">No sections yet. Draw one over the room on the plan.</p>}
      {s && <>
        <Field label="Name"><Txt value={s.name} onChange={(name) => put({ name, sig: undefined })} /></Field>
        <Field label="Layout"><select value={s.style} onChange={(e) => { const style = e.target.value as SectionStyle; put({ style, ...STYLE_DEFAULTS[style] }) }}>
          {(Object.keys(STYLE_LABEL) as SectionStyle[]).map((k) => <option key={k} value={k}>{STYLE_LABEL[k]}</option>)}
        </select></Field>
        {s.style !== 'theatre' && <>
          <Field label={s.style === 'round' || s.style === 'cabaret' ? 'Table diameter' : 'Table length'}><select value={s.tableSize} onChange={(e) => put({ tableSize: Number(e.target.value) })}>
            {(s.style === 'round' || s.style === 'cabaret' ? [[0.76, '760 mm (cocktail)'], [1.22, '1220 mm (4 ft, 4–6)'], [1.52, '1520 mm (5 ft, 8–10)'], [1.83, '1830 mm (6 ft, 10–12)']] : [[1.22, '1220 mm (4 ft)'], [1.52, '1520 mm (5 ft)'], [1.83, '1830 mm (6 ft)'], [2.44, '2440 mm (8 ft)']]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></Field>
          <Field label="Seats per table"><Num value={s.seatsPerTable} step={1} min={1} max={14} onChange={(n) => put({ seatsPerTable: Math.round(n) })} /></Field>
        </>}
        <Field label={s.style === 'theatre' ? 'Seat pitch' : 'Across'}><Num value={s.spacingX} unit="m" step={0.05} min={0.3} onChange={(spacingX) => put({ spacingX })} /></Field>
        <Field label={s.style === 'theatre' ? 'Row pitch' : 'Along'}><Num value={s.spacingY} unit="m" step={0.05} min={0.3} onChange={(spacingY) => put({ spacingY })} /></Field>
        <Field label="Angle"><div className="btns" style={{ alignItems: 'center' }}><input type="range" min={-90} max={90} step={1} value={s.angle} onChange={(e) => put({ angle: Number(e.target.value) })} style={{ flex: 1 }} /><Num value={s.angle} unit="°" step={5} onChange={(angle) => put({ angle })} /></div></Field>
        <div className="btns"><button className="btn small" onClick={longestEdgeAngle}>Line up with the longest edge</button><button className="btn small" onClick={() => put({ angle: 0 })}>Square to the stage</button><button className="btn small" onClick={() => put({ angle: 45 })}>45°</button></div>
        <label className="chk"><input type="checkbox" checked={s.stagger} onChange={(e) => put({ stagger: e.target.checked })} /> Stagger alternate rows</label>
        <Field label="Clear of obstacles"><Num value={s.clearance} unit="m" step={0.1} min={0} onChange={(clearance) => put({ clearance })} /></Field>

        <h4>Aisles</h4>
        {s.aisles.map((a, i) => <div key={a.id} className="btns" style={{ alignItems: 'center' }}>
          <span style={{ flex: 1 }}>Aisle {i + 1} · {Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y).toFixed(1)} m</span>
          <Num value={a.width} unit="m wide" step={0.1} min={0.6} onChange={(width) => put({ aisles: s.aisles.map((x) => (x.id === a.id ? { ...x, width } : x)) })} />
          <button className="btn small" onClick={() => put({ aisles: s.aisles.filter((x) => x.id !== a.id) })}>✕</button>
        </div>)}
        <div className="btns"><button className="btn" onClick={() => draw('aisle')}>Draw aisle</button></div>
        <p className="hint">Draw an aisle as a line across the section; the tables re-flow either side of it. Check the widths against your venue's licence and the egress plan.</p>

        {lay && <p>
          <b>{s.count?.tables ? `${s.count.tables} tables, ` : ''}{s.count?.chairs ?? lay.chairs} chairs</b> in {polyArea(s.boundary).toFixed(0)} m² ({((s.count?.chairs ?? lay.chairs) ? polyArea(s.boundary) / (s.count?.chairs ?? lay.chairs) : 0).toFixed(2)} m² a guest).
          {lay.blockers.length ? ` Kept clear of ${lay.blockers.join(', ')}.` : ''}
        </p>}
        <div className="btns">
          <button className="btn" onClick={() => put({ sig: undefined })}>Re-flow now</button>
          <button className="btn" onClick={() => commit((p) => { p.seatingSections = (p.seatingSections ?? []).filter((x) => x.id !== s.id) })}>Delete section</button>
        </div>
      </>}
    </section>
  )
}
