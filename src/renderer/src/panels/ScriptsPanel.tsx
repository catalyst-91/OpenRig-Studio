// Scripts and plugins: run JavaScript against a copy of the show in a sandbox; changes need confirming.
import { useEffect, useState } from 'react'
import { applyChanges, checkChanges, describeChange, EXAMPLES, runScript, type ScriptChange, type ScriptResult, type ShowScript } from '../engine/scripting'
import { makeBox, uid, useStore } from '../lib/store'
import { Field, Txt } from './ui'

/** Run a saved script and open the panel with its result (used by the command palette). */
export function runSavedScript(id: string) {
  useStore.getState().set({ showTools: 'scripts', runScriptId: id })
}

export function ScriptsPanel() {
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const commit = useStore((s) => s.commit)
  const runId = useStore((s) => s.runScriptId)
  const set = useStore((s) => s.set)
  const saved = project.scripts ?? []
  const [cur, setCur] = useState<ShowScript>(() => saved.find((x) => x.id === runId) ?? { id: uid(), name: 'New script', code: EXAMPLES[1].code })
  const [result, setResult] = useState<ScriptResult | null>(null)
  const [checked, setChecked] = useState<{ ok: ScriptChange[]; rejected: { change: unknown; why: string }[] } | null>(null)
  const [running, setRunning] = useState(false)
  const [msg, setMsg] = useState('')

  const run = async (s = cur) => {
    setRunning(true); setMsg(''); setChecked(null)
    const r = await runScript(s.code, useStore.getState().project, useStore.getState().selection)
    setResult(r)
    if (r.ok) setChecked(checkChanges(useStore.getState().project, r.changes))
    setRunning(false)
  }
  // opened from the command palette: run it straight away
  useEffect(() => {
    if (!runId) return
    set({ runScriptId: undefined })
    const s = (useStore.getState().project.scripts ?? []).find((x) => x.id === runId)
    if (s) { setCur(s); void run(s) }
  }, [runId]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (plugin = cur.plugin) => commit((p) => { const list = p.scripts ?? []; const s = { ...cur, plugin }; p.scripts = list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]; setCur(s) })
  const apply = () => {
    if (!checked?.ok.length) return
    commit((p) => applyChanges(p, checked.ok, (name, pos, size, role, color, layer) => makeBox(name, pos, size, role, color ?? '#6a7280', layer)))
    setMsg(`Applied ${checked.ok.length} change${checked.ok.length === 1 ? '' : 's'}. Undo takes them all back.`)
    setChecked(null)
  }

  return (
    <section className="section">
      <h4>Scripts & plugins</h4>
      <p className="hint">Write JavaScript to query or tidy the show. Scripts run in a sealed sandbox with no network, files or storage, and stop after 4 seconds. A script reads a copy of the show and can only propose changes, which you review before applying (one undo step). Save a script as a plugin to run it from the command palette.</p>
      <div className="btns">
        <select value="" onChange={(e) => { const x = [...saved, ...EXAMPLES].find((y) => y.id === e.target.value); if (x) { setCur(x.id.startsWith('ex-') ? { ...x, id: uid(), name: x.name } : x); setResult(null); setChecked(null) } }}>
          <option value="">Open…</option>
          {saved.length > 0 && <optgroup label="This show">{saved.map((x) => <option key={x.id} value={x.id}>{x.plugin ? '★ ' : ''}{x.name}</option>)}</optgroup>}
          <optgroup label="Examples">{EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
        </select>
        <button className="btn" onClick={() => { setCur({ id: uid(), name: 'New script', code: '// show.objects, show.selection, find(kind), selected()\n// log(...), table(title, rows), edit.set(id, patch), edit.add(box), edit.remove(id)\n' }); setResult(null); setChecked(null) }}>New</button>
      </div>
      <Field label="Name"><Txt value={cur.name} onChange={(name) => setCur({ ...cur, name })} /></Field>
      <Field label="Description"><Txt value={cur.description ?? ''} onChange={(description) => setCur({ ...cur, description })} /></Field>
      <textarea className="code-edit" spellCheck={false} value={cur.code} onChange={(e) => setCur({ ...cur, code: e.target.value })} rows={14}
        onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); const t = e.currentTarget, a = t.selectionStart; const v = t.value.slice(0, a) + '  ' + t.value.slice(t.selectionEnd); setCur({ ...cur, code: v }); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 2 }) } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void run() } }} />
      <div className="btns">
        <button className="btn primary" disabled={running} onClick={() => void run()}>{running ? 'Running…' : 'Run (⌘↵)'}</button>
        <button className="btn" onClick={() => save()}>Save to show</button>
        <label className="chk"><input type="checkbox" checked={!!cur.plugin} onChange={(e) => save(e.target.checked)} /> Plugin (in the command palette)</label>
        {saved.some((x) => x.id === cur.id) && <button className="btn" onClick={() => commit((p) => { p.scripts = (p.scripts ?? []).filter((x) => x.id !== cur.id) })}>Delete</button>}
        <span className="hint">{selection.length} selected</span>
      </div>
      {result && <>
        <p style={{ color: result.ok ? 'var(--ok)' : 'var(--bad)' }}>{result.ok ? `Ran in ${result.ms} ms.` : result.error}</p>
        {result.logs.length > 0 && <pre className="code-out">{result.logs.join('\n')}</pre>}
        {result.tables.map((t, i) => <div key={i}><h4>{t.title}</h4><div className="production-table"><table className="grid-table">
          {t.rows[0] && <thead><tr>{t.rows[0].map((c, j) => <th key={j}>{c}</th>)}</tr></thead>}
          <tbody>{t.rows.slice(1, 500).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
        </table></div></div>)}
      </>}
      {checked && (checked.ok.length > 0 || checked.rejected.length > 0) && <>
        <h4>Proposed changes ({checked.ok.length})</h4>
        <ul className="hint" style={{ maxHeight: 220, overflowY: 'auto' }}>{checked.ok.slice(0, 300).map((c, i) => <li key={i}>{describeChange(project, c)}</li>)}{checked.ok.length > 300 && <li>…and {checked.ok.length - 300} more</li>}</ul>
        {checked.rejected.length > 0 && <p style={{ color: 'var(--warn)' }}>{checked.rejected.length} change{checked.rejected.length === 1 ? '' : 's'} refused: {[...new Set(checked.rejected.map((r) => r.why))].join('; ')}.</p>}
        <div className="btns"><button className="btn primary" disabled={!checked.ok.length} onClick={apply}>Apply {checked.ok.length} change{checked.ok.length === 1 ? '' : 's'}</button><button className="btn" onClick={() => setChecked(null)}>Discard</button></div>
      </>}
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}
