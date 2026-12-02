// Phone field viewer: one self-contained, read-only page with the plots, fixtures, hoists, focus and power,
// searchable and sized for a phone. Saved as a file, or served over the local network with live updates.
import { analyse } from '../engine/analysis'
import { focusRows } from '../engine/focusPalettes'
import { circuitNames, planPower } from '../engine/power'
import { findHoist } from '../library/builtin'
import type { Project, SpeakerType } from '../lib/types'
import { plotSvg } from './plot'

export interface FieldData {
  show: string; venue?: string; revision?: string; version: string
  fixtures: { fid: string; name: string; type: string; position: string; addr: string; mode: string; circuit: string; colour: string; purpose: string }[]
  hoists: { name: string; type: string; load: string; util: number; trim: string; x: string; y: string }[]
  focus: { palette: string; rows: { fid: string; name: string; target: string; pan: string; tilt: string; zoom: string; note: string }[] }[]
  power: { distro: string; supply: string; phases: string; circuits: { id: string; phase: string; amps: string; loads: string }[] }[]
}

export function fieldData(p: Project, user: SpeakerType[] = []): FieldData {
  const a = analyse(p, user)
  const pw = planPower(p)
  const circ = circuitNames(pw)
  const fixtures = p.objects.filter((o) => o.kind === 'fixture').sort((x, y) => (x.kind === 'fixture' && y.kind === 'fixture' ? x.fid - y.fid || x.unit - y.unit : 0)).map((o) => {
    if (o.kind !== 'fixture') throw new Error()
    const ft = p.fixtureTypes[o.typeId]
    return { fid: o.unit > 1 ? `${o.fid}.${o.unit}` : String(o.fid), name: o.name, type: ft ? `${ft.manufacturer} ${ft.shortName || ft.name}` : o.typeId, position: o.position ?? '', addr: `${o.universe}.${String(o.address).padStart(3, '0')}`, mode: o.mode, circuit: circ[o.id] ?? '', colour: o.color ?? '', purpose: o.purpose ?? '' }
  })
  const hoists = p.objects.filter((o) => o.kind === 'hoist' && o.typeId !== 'tower-gs').map((o) => {
    const h = a.hoists[o.id]
    return { name: o.name, type: o.kind === 'hoist' ? findHoist(o.typeId).name : '', load: h ? `${Math.round(h.loadKg)} kg` : '—', util: h ? h.util : 0, trim: `${o.pos.z.toFixed(2)} m`, x: o.pos.x.toFixed(2), y: o.pos.y.toFixed(2) }
  })
  const focus = (p.focusPalettes ?? []).map((pal) => ({ palette: `${pal.number} ${pal.name}`, rows: focusRows(p, pal).map((r) => ({ fid: String(r.fid), name: r.name, target: r.target, pan: r.pan.toFixed(0), tilt: r.tilt.toFixed(0), zoom: r.zoom.toFixed(0), note: r.note ?? '' })) }))
  const power = pw.distros.map((d) => ({ distro: d.name, supply: `${d.supplyA} A`, phases: `${d.phaseA.L1.toFixed(0)} / ${d.phaseA.L2.toFixed(0)} / ${d.phaseA.L3.toFixed(0)} A`, circuits: d.circuits.filter((c) => c.loads.length).map((c) => ({ id: c.id, phase: c.phase, amps: c.amps.toFixed(1), loads: c.loads.map((l) => l.name).join(', ') })) }))
  const body = { fixtures, hoists, focus, power }
  let h = 0
  const s = JSON.stringify(body) + p.name
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return { show: p.name, venue: p.venue, revision: p.titleBlock?.values?.revision, version: (h >>> 0).toString(36), ...body }
}

const esc = (s: string) => s.replace(/[<&>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The viewer page. `live` adds a poll of ./v that reloads the page when the show is updated on the laptop. */
export function fieldViewerHtml(p: Project, user: SpeakerType[] = [], live = false) {
  const data = fieldData(p, user)
  const a = analyse(p, user)
  const plots = (['lighting', 'rigging', 'front'] as const).map((kind) => ({ kind, svg: plotSvg(p, a, { kind, width: 1000, height: 700 }, user) }))
  const payload = JSON.stringify(data).replaceAll('<', '\\u003c')
  return String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1b2530"><title>${esc(data.show)} · field view</title><style>
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;font:15px/1.4 system-ui,-apple-system,sans-serif;background:#eef2f6;color:#18232e}
header{position:sticky;top:0;z-index:2;background:#1b2530;color:#fff;padding:10px 14px calc(8px) ;padding-top:max(10px,env(safe-area-inset-top))}
header h1{font-size:17px;margin:0}header small{color:#a9b8c7}
input[type=search]{width:100%;margin-top:8px;font:inherit;font-size:16px;padding:9px 11px;border-radius:8px;border:0}
nav{display:flex;gap:4px;overflow-x:auto;background:#24313f;padding:6px 10px;position:sticky;top:var(--hh,92px);z-index:2}
nav button{flex:none;font:inherit;padding:7px 12px;border-radius:16px;border:0;background:transparent;color:#c9d6e3}
nav button[aria-pressed=true]{background:#e8f1fb;color:#14202b;font-weight:600}
main{padding:10px 10px 40px;max-width:900px;margin:auto}section[hidden]{display:none}
.card{background:#fff;border:1px solid #cdd7e0;border-radius:10px;padding:10px 12px;margin:8px 0}
.card h3{margin:0 0 2px;font-size:15px}.row{display:flex;justify-content:space-between;gap:8px;color:#45576a;font-size:13px}
.tag{display:inline-block;padding:1px 7px;border-radius:9px;background:#e6edf4;font-size:12px;margin-right:4px}
.bar{height:6px;border-radius:3px;background:#e2e8ee;overflow:hidden;margin-top:6px}.bar i{display:block;height:100%}
.plot{background:#fff;border-radius:10px;border:1px solid #cdd7e0;overflow:auto;touch-action:pan-x pan-y pinch-zoom}.plot svg{width:200%;height:auto;display:block}
.plot.fit svg{width:100%}select{font:inherit;font-size:16px;padding:7px;border-radius:7px;width:100%}
.empty{color:#5c6e80;padding:20px 4px}#live{font-size:12px;color:#8fd19e}
</style></head><body><header><h1 id="show"></h1><small id="meta"></small> <span id="live"></span>
<input type="search" id="q" placeholder="Search fixture, position, hoist, circuit…" autocomplete="off"></header>
<nav id="tabs"></nav><main>
<section data-tab="Plots"><div class="row" style="margin:4px 0 8px"><select id="plotKind">${plots.map((x) => `<option value="${x.kind}">${{ lighting: 'Lighting plot', rigging: 'Rigging plot', front: 'Front elevation' }[x.kind]}</option>`).join('')}</select>
<button id="fit" style="margin-left:8px;font:inherit;border-radius:7px;border:1px solid #9fb0c1;background:#fff;padding:0 10px">Fit</button></div>
${plots.map((x, i) => `<div class="plot" data-plot="${x.kind}"${i ? ' hidden' : ''}>${x.svg}</div>`).join('')}</section>
<section data-tab="Fixtures" id="fixtures"></section><section data-tab="Hoists" id="hoists"></section>
<section data-tab="Focus" id="focus"></section><section data-tab="Power" id="power"></section></main>
<script id="data" type="application/json">${payload}</script><script>
'use strict';
const D = JSON.parse(document.getElementById('data').textContent);
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
$('show').textContent = D.show;
$('meta').textContent = [D.venue, D.revision && 'Rev ' + D.revision].filter(Boolean).join(' · ');
const tabs = [...document.querySelectorAll('section[data-tab]')];
let current = 'Plots';
try { current = sessionStorage.getItem('fv-tab') || current; } catch {}
const show = (name) => { current = name; try { sessionStorage.setItem('fv-tab', name); } catch {} for (const s of tabs) s.hidden = s.dataset.tab !== name; for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.textContent === name)); };
for (const s of tabs) { const b = el('button', '', s.dataset.tab); b.onclick = () => show(s.dataset.tab); $('tabs').append(b); }
const hh = () => document.documentElement.style.setProperty('--hh', document.querySelector('header').offsetHeight + 'px');
hh(); addEventListener('resize', hh);
$('plotKind').onchange = () => { for (const d of document.querySelectorAll('[data-plot]')) d.hidden = d.dataset.plot !== $('plotKind').value; };
$('fit').onclick = () => { for (const d of document.querySelectorAll('[data-plot]')) d.classList.toggle('fit'); };
const card = (title, rows, tags) => {
  const c = el('div', 'card'); c.append(el('h3', '', title));
  if (tags) { const t = el('div'); for (const x of tags.filter(Boolean)) t.append(el('span', 'tag', x)); c.append(t); }
  for (const [k, v] of rows) { if (!v) continue; const r = el('div', 'row'); r.append(el('span', '', k), el('b', '', v)); c.append(r); }
  return c;
};
const has = (q, ...xs) => !q || xs.some((x) => String(x).toLowerCase().includes(q));
function render() {
  const q = $('q').value.trim().toLowerCase();
  const fx = $('fixtures'); fx.replaceChildren();
  const fl = D.fixtures.filter((f) => has(q, f.fid, f.name, f.type, f.position, f.addr, f.circuit, f.purpose, f.colour));
  for (const f of fl.slice(0, 300)) fx.append(card(f.fid + ' · ' + f.type, [['Position', f.position], ['DMX', f.addr + ' · ' + f.mode], ['Circuit', f.circuit], ['Colour', f.colour], ['Purpose', f.purpose]]));
  if (!fl.length) fx.append(el('p', 'empty', D.fixtures.length ? 'No fixtures match.' : 'No fixtures in this show.'));
  if (fl.length > 300) fx.append(el('p', 'empty', 'Showing 300 of ' + fl.length + '. Search to narrow it down.'));
  const hs = $('hoists'); hs.replaceChildren();
  const hl = D.hoists.filter((h) => has(q, h.name, h.type));
  for (const h of hl) { const c = card(h.name, [['Type', h.type], ['Load', h.load + ' · ' + Math.round(h.util * 100) + ' %'], ['Trim', h.trim], ['Position', h.x + ', ' + h.y + ' m']]); const b = el('div', 'bar'); const i = el('i'); i.style.width = Math.min(100, h.util * 100) + '%'; i.style.background = h.util > 1 ? '#c0392b' : h.util > 0.8 ? '#d68910' : '#1e8e3e'; b.append(i); c.append(b); hs.append(c); }
  if (!hl.length) hs.append(el('p', 'empty', D.hoists.length ? 'No hoists match.' : 'No hoists in this show.'));
  const fo = $('focus'); fo.replaceChildren();
  if (!D.focus.length) fo.append(el('p', 'empty', 'No focus palettes recorded.'));
  for (const pal of D.focus) {
    const rows = pal.rows.filter((r) => has(q, r.fid, r.name, r.target, pal.palette));
    if (!rows.length) continue;
    fo.append(el('h3', '', pal.palette));
    for (const r of rows) fo.append(card(r.fid + ' · ' + r.name, [['Target', r.target], ['Pan / tilt', r.pan + '° / ' + r.tilt + '°'], ['Zoom', r.zoom + '°'], ['Note', r.note]]));
  }
  const pw = $('power'); pw.replaceChildren();
  if (!D.power.length) pw.append(el('p', 'empty', 'No distros planned.'));
  for (const d of D.power) {
    const cs = d.circuits.filter((c) => has(q, d.distro, c.id, c.loads));
    if (!cs.length && q) continue;
    pw.append(card(d.distro, [['Supply', d.supply], ['Phases', d.phases]]));
    for (const c of cs) pw.append(card(c.id, [['Phase', c.phase], ['Load', c.amps + ' A'], ['On it', c.loads]]));
  }
}
$('q').addEventListener('input', () => { if ($('q').value && current === 'Plots') show('Fixtures'); render(); });
show(current); render();
${live ? `let seen = ''; const poll = async () => { try { const r = await fetch('v', { cache: 'no-store' }); const v = await r.text(); $('live').textContent = '● live'; if (seen && v && v !== seen) location.reload(); seen = v; } catch { $('live').textContent = '○ offline'; } };
setInterval(poll, 3000); poll();` : ''}
</script></body></html>`
}
