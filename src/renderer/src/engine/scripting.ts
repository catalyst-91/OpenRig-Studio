// Sandboxed scripts and plugins. A script runs in its own Web Worker with no network, storage or
// file access and a time limit. It reads a copy of the show and can only propose changes; nothing is
// applied until the user has seen the list and confirmed it, and then it is one undo step.
import type { Project, SceneObj, Vec3 } from '../lib/types'

export interface ShowScript { id: string; name: string; description?: string; code: string; /** listed in the command palette */ plugin?: boolean }
export interface ScriptEdit { op: 'set'; id: string; patch: Record<string, unknown> }
export interface ScriptAdd { op: 'add'; obj: { kind: 'box'; name: string; pos: Vec3; size: Vec3; layer?: string; color?: string; role?: 'deck' | 'set' | 'screen' | 'load' } }
export interface ScriptRemove { op: 'remove'; id: string }
export type ScriptChange = ScriptEdit | ScriptAdd | ScriptRemove
export interface ScriptResult { ok: boolean; error?: string; logs: string[]; tables: { title: string; rows: (string | number)[][] }[]; changes: ScriptChange[]; ms: number; timedOut?: boolean }

/** Fields a script may change on an existing object. Kind, id and links between objects stay put. */
export const EDITABLE = ['name', 'pos', 'rot', 'layer', 'color', 'notes', 'fid', 'universe', 'address', 'mode', 'gel', 'focus', 'channel', 'circuit', 'gainDb', 'count', 'siteAngle', 'splays', 'length', 'weightKg', 'size', 'locked', 'hidden'] as const
const isVec = (v: unknown): v is Vec3 => !!v && typeof v === 'object' && ['x', 'y', 'z'].every((k) => Number.isFinite((v as Record<string, number>)[k]))

/** The copy of the show a script reads. */
export function scriptSnapshot(p: Project, selection: string[]) {
  return JSON.parse(JSON.stringify({ name: p.name, objects: p.objects, fixtureTypes: Object.fromEntries(Object.entries(p.fixtureTypes).map(([k, t]) => [k, { name: t.name, maker: (t as { maker?: string }).maker, weightKg: (t as { weightKg?: number }).weightKg, powerW: (t as { powerW?: number }).powerW }])), layers: p.layers, selection })) as { name: string; objects: SceneObj[]; selection: string[] }
}

/** Check proposed changes against the show: unknown objects, fields a script may not touch, bad values. */
export function checkChanges(p: Project, changes: unknown[]): { ok: ScriptChange[]; rejected: { change: unknown; why: string }[] } {
  const ok: ScriptChange[] = [], rejected: { change: unknown; why: string }[] = []
  const ids = new Set(p.objects.map((o) => o.id))
  for (const c of changes.slice(0, 5000)) {
    const ch = c as Partial<ScriptChange> & Record<string, unknown>
    if (ch?.op === 'set') {
      if (typeof ch.id !== 'string' || !ids.has(ch.id)) { rejected.push({ change: c, why: 'no object with that id' }); continue }
      const patch: Record<string, unknown> = {}
      const bad: string[] = []
      for (const [k, v] of Object.entries((ch.patch as Record<string, unknown>) ?? {})) {
        if (!(EDITABLE as readonly string[]).includes(k)) { bad.push(k); continue }
        if ((k === 'pos' || k === 'rot' || k === 'size') && !isVec(v)) { bad.push(k); continue }
        if (['fid', 'universe', 'address', 'gainDb', 'count', 'siteAngle', 'length', 'weightKg'].includes(k) && !(typeof v === 'number' && Number.isFinite(v))) { bad.push(k); continue }
        if (['name', 'layer', 'color', 'notes', 'mode', 'gel', 'circuit'].includes(k) && typeof v !== 'string') { bad.push(k); continue }
        patch[k] = v
      }
      if (bad.length) rejected.push({ change: c, why: `can't change ${bad.join(', ')}` })
      if (Object.keys(patch).length) ok.push({ op: 'set', id: ch.id, patch })
    } else if (ch?.op === 'remove') {
      if (typeof ch.id === 'string' && ids.has(ch.id)) ok.push({ op: 'remove', id: ch.id }); else rejected.push({ change: c, why: 'no object with that id' })
    } else if (ch?.op === 'add') {
      const o = ch.obj as ScriptAdd['obj'] | undefined
      if (o && o.kind === 'box' && typeof o.name === 'string' && isVec(o.pos) && isVec(o.size) && o.size.x > 0 && o.size.y > 0 && o.size.z > 0) ok.push({ op: 'add', obj: { kind: 'box', name: o.name.slice(0, 120), pos: o.pos, size: o.size, layer: typeof o.layer === 'string' ? o.layer : undefined, color: typeof o.color === 'string' ? o.color : undefined, role: ['deck', 'set', 'screen', 'load'].includes(o.role as string) ? o.role : 'set' } })
      else rejected.push({ change: c, why: 'scripts can add boxes with a name, position and size' })
    } else rejected.push({ change: c, why: 'unknown change' })
  }
  return { ok, rejected }
}

/** Plain-language line for the confirmation list. */
export function describeChange(p: Project, c: ScriptChange): string {
  const name = (id: string) => p.objects.find((o) => o.id === id)?.name ?? id
  if (c.op === 'remove') return `Delete ${name(c.id)}`
  if (c.op === 'add') return `Add box "${c.obj.name}" at ${c.obj.pos.x.toFixed(2)}, ${c.obj.pos.y.toFixed(2)}, ${c.obj.pos.z.toFixed(2)}`
  const o = p.objects.find((x) => x.id === c.id) as unknown as Record<string, unknown> | undefined
  const fmt = (v: unknown) => isVec(v) ? `${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}` : JSON.stringify(v)
  return `${name(c.id)}: ` + Object.entries(c.patch).map(([k, v]) => `${k} ${o && o[k] !== undefined ? fmt(o[k]) + ' → ' : ''}${fmt(v)}`).join('; ')
}

/** Apply confirmed changes (inside a commit). */
export function applyChanges(p: Project, changes: ScriptChange[], makeBox: (name: string, pos: Vec3, size: Vec3, role: ScriptAdd['obj']['role'], color?: string, layer?: string) => SceneObj) {
  const gone = new Set(changes.filter((c): c is ScriptRemove => c.op === 'remove').map((c) => c.id))
  for (const c of changes) if (c.op === 'set') { const o = p.objects.find((x) => x.id === c.id); if (o) Object.assign(o, structuredClone(c.patch)) }
  if (gone.size) p.objects = p.objects.filter((o) => !gone.has(o.id))
  for (const c of changes) if (c.op === 'add') {
    const layer = c.obj.layer ?? 'Scripts'
    if (!p.layers.some((l) => l.name === layer)) p.layers.push({ name: layer, visible: true, color: '#8a93a0' })
    p.objects.push(makeBox(c.obj.name, c.obj.pos, c.obj.size, c.obj.role, c.obj.color, layer))
  }
}

/** What runs first inside the worker: takes away every way out of the sandbox, then waits for the script. */
export const PRELUDE = `'use strict';
(() => {
const __post = self.postMessage.bind(self);
const __blocked = ['fetch','XMLHttpRequest','WebSocket','WebSocketStream','EventSource','importScripts','indexedDB','caches','BroadcastChannel','Worker','SharedWorker','WebTransport','RTCPeerConnection','RTCDataChannel','navigator','location','Request','Response','Headers','FileReader','FileReaderSync','CacheStorage','IDBFactory','Notification','ServiceWorker','storage','cookieStore','crypto','performance','PushManager','Atomics','SharedArrayBuffer','WebAssembly','close','postMessage','onmessage','addEventListener','removeEventListener','dispatchEvent'];
const __protos = []; for (let o = self; o; o = Object.getPrototypeOf(o)) __protos.push(o);
let __onmsg = null;
self.onmessage = (e) => __onmsg && __onmsg(e.data);
for (const k of __blocked) {
  if (k === 'onmessage') continue;
  for (const o of __protos) { try { delete o[k] } catch (e) {} }
  try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }) } catch (e) {}
}
__onmsg = (msg) => {
  const logs = [], tables = [], changes = [];
  const str = (v) => typeof v === 'string' ? v : (() => { try { return JSON.stringify(v) } catch (e) { return String(v) } })();
  const log = (...a) => { if (logs.length < 2000) logs.push(a.map(str).join(' ').slice(0, 2000)) };
  const table = (title, rows) => { if (tables.length < 50 && Array.isArray(rows)) tables.push({ title: String(title), rows: rows.slice(0, 5000).map((r) => Array.isArray(r) ? r.slice(0, 50).map((c) => typeof c === 'number' ? c : String(c)) : [String(r)]) }) };
  const edit = Object.freeze({
    set: (id, patch) => { if (changes.length < 5000) changes.push({ op: 'set', id, patch: JSON.parse(JSON.stringify(patch ?? {})) }) },
    add: (obj) => { if (changes.length < 5000) changes.push({ op: 'add', obj: JSON.parse(JSON.stringify(obj ?? {})) }) },
    remove: (id) => { if (changes.length < 5000) changes.push({ op: 'remove', id }) }
  });
  const show = msg.show;
  const find = (kind) => show.objects.filter((o) => o.kind === kind);
  const selected = () => show.objects.filter((o) => show.selection.includes(o.id));
  const t0 = Date.now();
  try {
    const fn = new Function('show', 'edit', 'log', 'table', 'find', 'selected', '"use strict";\\n' + msg.code);
    const out = fn(show, edit, log, table, find, selected);
    if (out !== undefined) log(out);
    __post({ ok: true, logs, tables, changes, ms: Date.now() - t0 });
  } catch (e) {
    __post({ ok: false, error: String(e && e.message || e), logs, tables, changes: [], ms: Date.now() - t0 });
  }
};
})();
`

/** Run a script in a fresh sandbox; it is stopped after the time limit. */
export function runScript(code: string, p: Project, selection: string[], timeoutMs = 4000): Promise<ScriptResult> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([PRELUDE], { type: 'text/javascript' }))
    const w = new Worker(url)
    const t0 = performance.now()
    const done = (r: ScriptResult) => { clearTimeout(timer); w.terminate(); URL.revokeObjectURL(url); resolve(r) }
    const timer = setTimeout(() => done({ ok: false, timedOut: true, error: `Stopped after ${(timeoutMs / 1000).toFixed(timeoutMs % 1000 ? 1 : 0)} s. Check for a loop that never ends.`, logs: [], tables: [], changes: [], ms: timeoutMs }), timeoutMs)
    w.onmessage = (e) => {
      const d = e.data as Partial<ScriptResult>
      done({ ok: !!d.ok, error: d.error, logs: Array.isArray(d.logs) ? d.logs.map(String).slice(0, 2000) : [], tables: Array.isArray(d.tables) ? d.tables.slice(0, 50) : [], changes: Array.isArray(d.changes) ? d.changes : [], ms: Math.round(performance.now() - t0) })
    }
    w.onerror = (e) => { e.preventDefault(); done({ ok: false, error: e.message || 'The script could not start.', logs: [], tables: [], changes: [], ms: Math.round(performance.now() - t0) }) }
    w.postMessage({ code, show: scriptSnapshot(p, selection) })
  })
}

export const EXAMPLES: ShowScript[] = [
  { id: 'ex-renumber', name: 'Renumber fixtures left to right', description: 'Fixture numbers by truss height, then stage right to left as seen from the desk.', code:
`// Fixtures sorted by height (top first), then house left to right, numbered from 101
const fx = find('fixture').sort((a, b) => b.pos.z - a.pos.z || a.pos.x - b.pos.x)
fx.forEach((f, i) => edit.set(f.id, { fid: 101 + i }))
log('Renumbered', fx.length, 'fixtures')` },
  { id: 'ex-weights', name: 'Heaviest objects', description: 'Lists the 20 heaviest objects with their positions.', code:
`const rows = show.objects.filter((o) => o.weightKg).sort((a, b) => b.weightKg - a.weightKg).slice(0, 20)
table('Heaviest objects', [['Name', 'Kind', 'kg', 'X', 'Y', 'Z'], ...rows.map((o) => [o.name, o.kind, o.weightKg, o.pos.x.toFixed(2), o.pos.y.toFixed(2), o.pos.z.toFixed(2)])])` },
  { id: 'ex-universe', name: 'Patch by universe', description: 'Counts fixtures and channels used in each universe.', code:
`const by = {}
for (const f of find('fixture')) { const u = f.universe ?? 0; (by[u] ??= []).push(f) }
table('Universes', [['Universe', 'Fixtures', 'Last address'], ...Object.entries(by).map(([u, l]) => [u, l.length, Math.max(...l.map((f) => f.address ?? 0))])])` },
  { id: 'ex-space', name: 'Space selection evenly', description: 'Spreads the selected objects evenly between the outermost two along X.', code:
`const s = selected().sort((a, b) => a.pos.x - b.pos.x)
if (s.length < 3) return 'Select three or more objects first.'
const a = s[0].pos.x, b = s[s.length - 1].pos.x
s.forEach((o, i) => edit.set(o.id, { pos: { ...o.pos, x: a + (b - a) * i / (s.length - 1) } }))` },
  { id: 'ex-names', name: 'Prefix names with their layer', description: 'Adds the layer name in front of every selected object name.', code:
`for (const o of selected()) if (!o.name.startsWith(o.layer)) edit.set(o.id, { name: o.layer + ' ' + o.name })` }
]
