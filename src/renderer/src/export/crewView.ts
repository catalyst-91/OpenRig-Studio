import type { Project, SpeakerType } from '../lib/types'
import { caseLabels } from './productionReports'
import { shortKey } from './labelQr'

export function exportCrewView(project: Project, user: SpeakerType[]) {
  const ids = project.objects.map((o) => o.id)
  const grouped = caseLabels(project, user, ids, true)
  const individual = caseLabels({ ...project, production: { ...project.production, cases: {} } }, user, ids, false)
  const labels = [...new Map([...grouped, ...individual].map((label) => [label.code, label])).values()]
  const tasks = project.loadIn ?? []
  const key = shortKey(project.name + '|' + (project.activeVariant ?? '') + '|' +
    [...project.objects.map((o) => o.id), ...tasks.map((t) => t.id)].join('|'))
  const payload = JSON.stringify({
    key, show: project.name, venue: project.venue, access: project.venueReference?.access, labels, tasks
  }).replaceAll('<', '\\u003c')
  return String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenRig crew view</title><style>
*{box-sizing:border-box}body{font:16px system-ui,sans-serif;margin:0;color:#182531;background:#eef2f6}
main{max-width:770px;margin:auto;padding:18px}h1,h2{margin:.3em 0}p{line-height:1.45}section,article{background:white;border:1px solid #bac8d4;border-radius:8px;padding:13px;margin:10px 0}
label{display:block;margin:8px 0}input[type=search],select{width:100%;font:inherit;padding:10px;border:1px solid #7e8d9d;border-radius:5px}
button{font:inherit;padding:10px;cursor:pointer;border:1px solid #345270;border-radius:5px;background:#e6f2ff;color:#10253b}
small{color:#42566a}#access{white-space:pre-wrap}.blocked{color:#795217}input[type=checkbox]{width:20px;height:20px;vertical-align:middle}
</style></head><body><main><h1 id="show"></h1><p id="venue"></p><p id="access"></p>
<p>Offline show copy. Scan a printed QR with your phone to read its details, then paste its text or type its short code below. Check-offs are stored on this device when the browser permits local storage.</p>
<label>Fixture, case, cable or QR code<input type="search" id="lookup" autocomplete="off" placeholder="Fixture ID, case name or QR text"></label>
<div id="result" aria-live="polite"></div><section><h2>Load-in sequence</h2><label>Department<select id="department"><option>All</option></select></label>
<div id="tasks"></div><button id="download">Save this device’s check-offs</button></section></main>
<script id="data" type="application/json">${payload}</script><script>
'use strict';
const data = JSON.parse(document.getElementById('data').textContent);
const byId = (id) => document.getElementById(id);
const storageKey = 'openrig-crew-' + data.key;
let local = { labels: {}, tasks: {} };
try { const saved = JSON.parse(localStorage.getItem(storageKey)); if (saved && saved.labels && saved.tasks) local = saved; } catch {}
const save = () => { try { localStorage.setItem(storageKey, JSON.stringify(local)); } catch {} };
const node = (tag, text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };
byId('show').textContent = data.show || 'Show';
byId('venue').textContent = data.venue || '';
byId('access').textContent = data.access || '';
const depsReady = (id, seen = new Set()) => {
  if (seen.has(id)) return false;
  const task = data.tasks.find((candidate) => candidate.id === id);
  if (!task || !(task.done || local.tasks[id])) return false;
  return task.after.every((after) => depsReady(after, new Set([...seen, id])));
};
const checkbox = (text, done, action, disabled) => {
  const label = node('label');
  const input = node('input');
  input.type = 'checkbox'; input.checked = done; input.disabled = !!disabled;
  input.addEventListener('change', () => { action(input.checked); save(); render(); });
  label.append(input, document.createTextNode(' ' + text));
  return label;
};
for (const name of new Set(data.tasks.map((t) => t.department))) byId('department').append(node('option', name));
function render() {
  const input = byId('lookup').value.trim();
  const scan = /^OPENRIG\s+([A-Z0-9-]+)/i.exec(input);
  const q = (scan ? scan[1] : input).toLowerCase();
  const results = byId('result'); results.replaceChildren();
  const labels = data.labels.filter((label) => !q || (scan ? label.code.toLowerCase() === q :
    [label.code, label.title, ...label.lines].some((text) => text.toLowerCase().includes(q))));
  if (!labels.length) results.append(node('p', 'No matching labels.'));
  for (const label of labels.slice(0, 24)) {
    const card = node('article');
    card.append(node('h2', label.title), node('small', label.code));
    for (const line of label.lines) card.append(node('p', line));
    const checks = data.tasks.filter((task) => label.objectIds?.includes(task.objectId));
    if (checks.length) card.append(node('small', 'Show checks: ' + checks.map((t) => t.title + ' (' + (depsReady(t.id) ? 'done' : 'open') + ')').join('; ')));
    card.append(checkbox('Checked on this device', !!local.labels[label.code], (checked) => { local.labels[label.code] = checked; }));
    results.append(card);
  }
  if (labels.length > 24) results.append(node('small', 'Showing 24 matches. Narrow your search to see more.'));
  const taskList = byId('tasks'); taskList.replaceChildren();
  const department = byId('department').value;
  for (const task of data.tasks.filter((t) => department === 'All' || t.department === department)) {
    const waiting = task.after.filter((id) => !depsReady(id));
    taskList.append(checkbox(task.department + ' · ' + task.title, depsReady(task.id),
      (checked) => {
        local.tasks[task.id] = checked;
        if (!checked) for (const item of data.tasks) if (local.tasks[item.id] && !depsReady(item.id)) local.tasks[item.id] = false;
      }, task.done || waiting.length > 0));
    if (waiting.length) {
      const text = node('small', 'Waiting for ' + waiting.map((id) => data.tasks.find((t) => t.id === id)?.title || id).join(', '));
      text.className = 'blocked'; taskList.append(text);
    }
  }
  if (!data.tasks.length) taskList.append(node('p', 'No load-in checks were included.'));
}
byId('lookup').addEventListener('input', render);
byId('department').addEventListener('change', render);
byId('download').addEventListener('click', () => {
  const report = { show: data.show, exported: new Date().toISOString(),
    checks: data.tasks.filter((t) => depsReady(t.id)).map((t) => t.title),
    labels: data.labels.filter((l) => local.labels[l.code]).map((l) => ({ code: l.code, label: l.title })) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = node('a'); link.href = url; link.download = 'OpenRig-crew-checkoff.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
render();
</script></body></html>`
}
