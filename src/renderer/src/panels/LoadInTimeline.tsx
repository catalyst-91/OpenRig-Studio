// Load-in timeline: timed tasks against crew calls, a Gantt chart, checks, and a 3D build step-through.
import { useEffect, useMemo, useState } from 'react'
import { DEPARTMENTS, type Department, type LoadInTask } from '../engine/loadIn'
import { buildStateAt, callChecks, clock, defaultCalls, parseClock, schedule, taskCrew, taskMinutes, timedSequence, type CrewCall } from '../engine/loadInTimeline'
import { uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { Field, Num, Txt } from './ui'

export const DEPT_COLOURS: Record<Department, string> = { Venue: '#8e929b', Rigging: '#e6b450', Lighting: '#6fb4f2', Audio: '#b58cf0', Video: '#3fc1a5', Power: '#ef7d2d', Production: '#d85f8a' }

function useSchedule(p: Project) {
  return useMemo(() => {
    const tasks = p.loadIn ?? [], calls = p.crewCalls ?? []
    const sched = schedule(tasks, calls, p.loadInStart ?? 8 * 60)
    const times = Object.values(sched)
    const start = times.length ? Math.min(...times.map((t) => t.start)) : p.loadInStart ?? 480
    const end = times.length ? Math.max(...times.map((t) => t.end)) : start + 60
    return { tasks, calls, sched, start, end }
  }, [p.loadIn, p.crewCalls, p.loadInStart])
}

/** Build state for the viewport while stepping through the load-in. */
export function useBuildState() {
  const minute = useStore((s) => s.buildMinute)
  const project = useStore((s) => s.project)
  const { tasks, sched } = useSchedule(project)
  return useMemo(() => minute == null ? null : buildStateAt(project, tasks, sched, minute), [minute, project, tasks, sched])
}

function ClockInput({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [text, setText] = useState(clock(value))
  useEffect(() => setText(clock(value)), [value])
  return <input type="text" value={text} style={{ width: 74 }} aria-label="Time" onChange={(e) => setText(e.target.value)}
    onBlur={() => { const m = parseClock(text); if (m != null) onChange(m); else setText(clock(value)) }}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export function LoadInTimeline() {
  const { project, commit, set } = useStore()
  const { tasks, calls, sched, start, end } = useSchedule(project)
  const [taskId, setTaskId] = useState('')
  const active = tasks.find((t) => t.id === taskId)
  const span = Math.max(60, end - start)
  const timed = tasks.some((t) => t.minutes != null)
  const issues = tasks.flatMap((t) => (sched[t.id]?.issues ?? []).map((text) => ({ level: 'warn' as const, text: `${t.title}: ${text}` })))
  const checks = [...callChecks(tasks, calls, sched), ...issues]
  const editTask = (change: Partial<LoadInTask>) => commit((p) => { const t = p.loadIn?.find((x) => x.id === taskId); if (t) Object.assign(t, change) })
  const editCall = (id: string, change: Partial<CrewCall>) => commit((p) => { const c = p.crewCalls?.find((x) => x.id === id); if (c) Object.assign(c, change) })
  const hours = []
  for (let h = Math.ceil(start / 60) * 60; h <= end; h += 60) hours.push(h)
  return <section className="section"><h4>Load-in timeline</h4>
    <p className="hint">Each task has a duration and a crew size. Tasks start when their prerequisites are done and their department has enough people on a crew call. Truss is assembled and loaded on the floor, then lifted to trim.</p>
    <div className="btns">
      <button className="btn primary" onClick={() => {
        if (tasks.length && !confirm('Replace the current load-in tasks with a timed sequence built from the rig?')) return
        commit((p) => { p.loadIn = timedSequence(p, uid); if (!p.crewCalls?.length) p.crewCalls = defaultCalls(p.loadIn, uid, p.loadInStart ?? 480) })
      }}>{tasks.length ? 'Rebuild timed sequence from the rig' : 'Build timed sequence from the rig'}</button>
      {tasks.length > 0 && <button className="btn" onClick={() => { set({ showTools: null, buildMinute: start }) }}>Step through the build in 3D</button>}
      {tasks.length > 0 && !calls.length && <button className="btn" onClick={() => commit((p) => { p.crewCalls = defaultCalls(p.loadIn ?? [], uid, p.loadInStart ?? 480) })}>Add crew calls</button>}
    </div>
    {tasks.length > 0 && !timed && <p className="hint">These tasks have no durations yet, so each counts as 30 minutes with 2 crew. Rebuild from the rig or set times below.</p>}
    <Field label="Load-in starts"><ClockInput value={project.loadInStart ?? 480} onChange={(m) => commit((p) => { p.loadInStart = m })} /></Field>

    <h4>Crew calls</h4>
    <table className="grid-table"><thead><tr><th>Department</th><th>Start</th><th>End</th><th>People</th><th>Note</th><th /></tr></thead><tbody>
      {calls.map((c) => <tr key={c.id}>
        <td><select value={c.department} onChange={(e) => editCall(c.id, { department: e.target.value as Department })}>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select></td>
        <td><ClockInput value={c.start} onChange={(m) => editCall(c.id, { start: m })} /></td>
        <td><ClockInput value={c.end} onChange={(m) => editCall(c.id, { end: m })} /></td>
        <td><Num value={c.people} min={1} max={200} onChange={(v) => editCall(c.id, { people: Math.max(1, Math.round(v)) })} /></td>
        <td><Txt value={c.label ?? ''} placeholder="e.g. local crew" onChange={(label) => editCall(c.id, { label })} /></td>
        <td><button className="btn small" onClick={() => commit((p) => { p.crewCalls = (p.crewCalls ?? []).filter((x) => x.id !== c.id) })}>Remove</button></td>
      </tr>)}
    </tbody></table>
    <div className="btns"><button className="btn small" onClick={() => commit((p) => { (p.crewCalls ??= []).push({ id: uid(), department: 'Rigging', start: p.loadInStart ?? 480, end: (p.loadInStart ?? 480) + 240, people: 4 }) })}>Add call</button></div>

    {tasks.length > 0 && <>
      <h4>Schedule · {clock(start)} to {clock(end)} ({Math.floor((end - start) / 60)} h {(end - start) % 60} min)</h4>
      <div className="gantt">
        <div className="gantt-scale">{hours.map((h) => <span key={h} style={{ left: `${(h - start) / span * 100}%` }}>{clock(h)}</span>)}</div>
        {calls.length > 0 && <div className="gantt-calls">{calls.map((c) => <span key={c.id} title={`${c.department} call ${clock(c.start)}–${clock(c.end)}, ${c.people} people`}
          style={{ left: `${Math.max(0, (c.start - start) / span * 100)}%`, width: `${Math.max(0.5, (Math.min(c.end, end) - Math.max(c.start, start)) / span * 100)}%`, background: DEPT_COLOURS[c.department] }} />)}</div>}
        {[...tasks].sort((a, b) => (sched[a.id]?.start ?? 0) - (sched[b.id]?.start ?? 0)).map((t) => {
          const s = sched[t.id]
          if (!s) return null
          return <button key={t.id} className={'gantt-row' + (t.id === taskId ? ' on' : '')} onClick={() => setTaskId(t.id)} title={`${t.title}\n${clock(s.start)}–${clock(s.end)} · ${taskCrew(t)} crew${s.issues.length ? '\n' + s.issues.join('\n') : ''}`}>
            <span className="gantt-name">{t.done ? '✓ ' : ''}{t.title}</span>
            <span className="gantt-track"><span className={'gantt-bar' + (s.issues.length ? ' bad' : '')} style={{ left: `${(s.start - start) / span * 100}%`, width: `${Math.max(0.6, (s.end - s.start) / span * 100)}%`, background: DEPT_COLOURS[t.department] }}>
              {clock(s.start).slice(-5)}</span></span>
          </button>
        })}
      </div>
      <div className="chips" style={{ marginTop: 4 }}>{DEPARTMENTS.filter((d) => tasks.some((t) => t.department === d)).map((d) => <span key={d} className="chk"><span className="sight-dot" style={{ background: DEPT_COLOURS[d] }} />{d}</span>)}</div>
    </>}
    {active && <div className="section">
      <p><b>{active.title}</b> · {active.department}{sched[active.id] ? ` · ${clock(sched[active.id].start)}–${clock(sched[active.id].end)}` : ''}</p>
      <div className="cols2">
        <Field label="Duration"><Num value={taskMinutes(active)} unit="min" min={5} max={1440} step={5} onChange={(v) => editTask({ minutes: Math.max(5, Math.round(v / 5) * 5) })} /></Field>
        <Field label="Crew"><Num value={taskCrew(active)} min={1} max={60} onChange={(v) => editTask({ crew: Math.max(1, Math.round(v)) })} /></Field>
        <Field label="Department"><select value={active.department} onChange={(e) => editTask({ department: e.target.value as Department })}>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Fixed start"><span style={{ display: 'flex', gap: 4 }}>{active.pin != null ? <><ClockInput value={active.pin} onChange={(m) => editTask({ pin: m })} />
          <button className="btn small" onClick={() => editTask({ pin: undefined })}>Unpin</button></> : <button className="btn small" onClick={() => editTask({ pin: sched[active.id]?.start ?? start })}>Pin at {clock(sched[active.id]?.start ?? start)}</button>}</span></Field>
      </div>
      {sched[active.id]?.issues.map((i) => <p key={i} className="hint" style={{ color: '#ef7d2d' }}>{i}</p>)}
      <div className="btns"><button className="btn small" onClick={() => set({ showTools: null, buildMinute: sched[active.id]?.end ?? start })}>Show the build after this task</button></div>
    </div>}
    {tasks.length > 0 && <><h4>Checks</h4>
      {checks.length ? <ul className="timeline-checks">{checks.map((c, i) => <li key={i} className={c.level}>{c.text}</li>)}</ul> : <p className="hint">Every task fits inside its crew call.</p>}</>}
  </section>
}

/** Viewport overlay while stepping through the build. */
export function BuildBar() {
  const minute = useStore((s) => s.buildMinute)
  const set = useStore((s) => s.set)
  const project = useStore((s) => s.project)
  const { tasks, sched, start, end } = useSchedule(project)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => {
      const m = useStore.getState().buildMinute
      if (m == null) { setPlaying(false); return }
      if (m >= end) { setPlaying(false); return }
      useStore.getState().set({ buildMinute: Math.min(end, m + 10) })
    }, 120)
    return () => clearInterval(t)
  }, [playing, end])
  if (minute == null) return null
  const activeTasks = tasks.filter((t) => sched[t.id] && sched[t.id].start <= minute && minute < sched[t.id].end)
  const starts = [...new Set(tasks.map((t) => sched[t.id]?.start).filter((m): m is number => m != null))].sort((a, b) => a - b)
  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? starts.find((m) => m > minute) ?? end : [...starts].reverse().find((m) => m < minute) ?? start
    set({ buildMinute: next })
  }
  return <div className="build-bar" role="group" aria-label="Load-in step-through">
    <div className="build-row">
      <b>{clock(minute)}</b>
      <button className="btn small" onClick={() => step(-1)} aria-label="Previous task">◀</button>
      <button className="btn small primary" onClick={() => { if (minute >= end) set({ buildMinute: start }); setPlaying(!playing) }}>{playing ? 'Pause' : 'Play'}</button>
      <button className="btn small" onClick={() => step(1)} aria-label="Next task">▶</button>
      <input type="range" min={start} max={end} step={5} value={minute} onChange={(e) => { setPlaying(false); set({ buildMinute: Number(e.target.value) }) }} aria-label="Build time" />
      <span className="hint">{clock(end)}</span>
      <button className="btn small" onClick={() => set({ showTools: 'timeline', buildMinute: undefined })}>Timeline</button>
      <button className="btn small" onClick={() => { setPlaying(false); set({ buildMinute: undefined }) }}>Done</button>
    </div>
    <div className="build-tasks">{activeTasks.length ? activeTasks.map((t) => <span key={t.id}><span className="sight-dot" style={{ background: DEPT_COLOURS[t.department] }} />{t.title} · {taskCrew(t)} crew</span>)
      : <span className="hint">{minute >= end ? 'Load-in complete.' : 'Waiting for the next task.'}</span>}</div>
  </div>
}
