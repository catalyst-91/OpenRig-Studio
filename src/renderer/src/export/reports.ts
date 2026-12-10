import { inspectCoupler } from '../engine/rigHardwareSelection'
import { chordDescription } from '../engine/trussChords'
import { housePoints, reviewedHousePoint } from '../engine/houseRigging'
// Paperwork: HTML tables used on screen and in the PDF set. All lengths to the millimetre.
import { SPEAKER_ROLES } from '../lib/types'
import type { FixtureObj, HoistObj, Project, SpeakerArrayObj, SpeakerType, TitleBlock, TitleField, TrussObj } from '../lib/types'
import { findHoist, findSpeaker, findTruss } from '../library/builtin'
import { arrayGeometry, ratingText, type Analysis } from '../engine/analysis'
import { planPower } from '../engine/power'
import { ROOF_ATTACH, TRUSS_ATTACH, motorSpec, rigStack } from '../library/hardware'
import { steelMakeUp } from '../engine/rigmath'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const mm = (m: number) => Math.round(m * 1000).toLocaleString('en-GB')
const kg = (v: number) => v.toFixed(1)
const pct = (u: number) => `${Math.round(u * 100)}%`
const cls = (u: number) => (u > 1 ? 'bad' : u > 0.85 ? 'warn' : '')

function table(head: string[], rows: (string | number)[][], foot?: (string | number)[]) {
  return `<table class="rep"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${typeof c === 'string' && c.startsWith('<') ? c : esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody>${foot ? `<tfoot><tr>${foot.map((c) => `<td>${esc(c)}</td>`).join('')}</tr></tfoot>` : ''}</table>`
}

export function instrumentSchedule(p: Project) {
  const fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture').sort((a, b) => (a.position ?? '').localeCompare(b.position ?? '') || a.unit - b.unit || a.fid - b.fid)
  return table(
    ['Position', 'Unit', 'Fixture ID', 'Type', 'Mode', 'Univ.Addr', 'Purpose', 'Colour', 'X mm', 'Y mm', 'Z mm', 'Weight kg', 'Truss / chord'],
    fx.map((f) => {
      const ft = p.fixtureTypes[f.typeId]
      return [f.position ?? '', f.unit, f.fid, `${ft?.manufacturer ?? ''} ${ft?.shortName || ft?.name || ''}`, f.mode, f.address ? `${f.universe}.${String(f.address).padStart(3, '0')}` : '—', f.purpose ?? '', f.color ?? '', mm(f.pos.x), mm(f.pos.y), mm(f.pos.z), kg((ft?.weightKg ?? 0) + f.clampKg), chordDescription(p, f)]
    }),
    ['', '', `${fx.length} fixtures`, '', '', '', '', '', '', '', '', kg(fx.reduce((s, f) => s + (p.fixtureTypes[f.typeId]?.weightKg ?? 0) + f.clampKg, 0)), '']
  )
}

export function hoistReport(p: Project, a: Analysis) {
  const hs = p.objects.filter((o): o is HoistObj => o.kind === 'hoist')
  const anchors = new Map(housePoints(p).map(({ point }) => [point.id, point]))
  return table(
    ['Point', 'House roof point', 'House max kg', 'Hoist', 'Suspension', 'X mm', 'Y mm', 'Hook Z mm', 'Chain m', 'Load kg', 'Design kg (×DF)', 'Capacity kg', 'Util', 'To structure kg'],
    hs.map((h) => {
      const r = a.hoists[h.id]
      const ht = findHoist(h.typeId)
      const anchor = h.housePointId ? anchors.get(h.housePointId) : undefined
      return [h.name, anchor?.label ?? '—', anchor && reviewedHousePoint(anchor) ? anchor.maxKg! : '—', ht.name, h.suspension, mm(h.pos.x), mm(h.pos.y), mm(h.pos.z), r ? r.chainLength.toFixed(2) : '', r ? kg(r.loadKg) : '', r ? kg(r.designKg) : '', ht.capacityKg, r ? `<span class="${cls(r.util)}">${pct(r.util)}</span>` : '', r ? kg(r.buildingKg) : '']
    }),
    ['', '', '', `${hs.length} points`, '', '', '', '', '', kg(hs.reduce((s, h) => s + (a.hoists[h.id]?.loadKg ?? 0), 0)), '', '', '', kg(a.totals.flownKg)]
  )
}

/** Rig hardware schedule: every motor's stack from roof steel to truss, with lengths. */
export function rigHardwareReport(p: Project, a: Analysis) {
  const hs = p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && o.suspension !== 'ground')
  const rows = hs.map((h) => {
    const st = rigStack(h)
    const ht = findHoist(h.typeId)
    if (!st || !h.rig) return [h.name, ht.name, '—', '—', '—', '—', '—', mm(h.pos.z), a.hoists[h.id] ? a.hoists[h.id].chainLength.toFixed(2) : '', '—', 'No stack entered']
    const roof = ROOF_ATTACH.find((x) => x.id === h.rig!.roofItem)
    const tr = TRUSS_ATTACH.find((x) => x.id === h.rig!.trussItem)
    return [
      h.name, `${ht.name}${h.rig.mode === 'climbing' ? ' (climbing)' : ''}`, mm(st.levels[0].z), `${esc(roof?.name ?? '')} – ${mm(h.rig.roofDrop)}`,
      mm(motorSpec(h.typeId).headroom), `${esc(tr?.name ?? '')} – ${mm(h.rig.trussDrop)}`, h.rig.lift ? `${h.rig.lift} m` : '—', mm(h.pos.z),
      `<span class="${st.chainOut < 0 || st.chainSpare < 0 ? 'bad' : ''}">${st.chainOut.toFixed(3)}</span>`, h.rig.lift ? st.chainSpare.toFixed(2) : '—',
      st.warnings.length ? `<span class="bad">${esc(st.warnings[0])}</span>` : 'OK'
    ]
  })
  const joinRows = (p.trussCouplers ?? []).map((c) => {
    const check = inspectCoupler(p, c)
    const chord = (t: TrussObj | undefined, mount: typeof c.a) =>
      `<span>${esc(t?.name ?? 'Missing truss')} · ${esc(mount.chord)} at ${mm(mount.station)} mm</span>`
    return [check.model.name, chord(check.first, c.a), c.b ? chord(check.second, c.b) : 'Eye pickup',
      check.angle?.toFixed(1) ?? '—', check.distance?.toFixed(1) ?? '—',
      `<span>${esc(c.reference || '—')}</span>`, check.issues.join(' ') || 'Review load path']
  })
  return table(['Point', 'Motor / block', 'Steel Z mm', 'Roof attachment – drop mm', 'Motor height mm', 'Truss attachment – drop mm', 'Chain fitted', 'Truss top Z mm', 'Chain out m', 'In bag m', 'Check'], rows) +
    (joinRows.length ? '<h3>Truss couplers and eye pickups</h3>' +
      table(['Hardware', 'First chord', 'Second chord', 'Angle °', 'Centres mm', 'Reference', 'Check'], joinRows) : '')
}

export function trussReport(p: Project, a: Analysis) {
  const ts = p.objects.filter((o): o is TrussObj => o.kind === 'truss')
  const rows = ts.map((t) => {
    const r = a.trusses[t.id]
    const tt = findTruss(t.typeId)
    if (!r || !r.beam.ok) return [t.name, tt.model, mm(t.length), mm(t.pos.z), kg(r?.selfKg ?? 0), '—', '—', '—', '—', '—', `<span class="bad">${esc(r?.beam.error ?? 'n/a')}</span>`]
    return [
      t.name, tt.model, mm(t.length), mm(t.pos.z), kg(r.selfKg), kg(r.loads.reduce((s, l) => s + l.kg, 0)),
      mm(r.beam.maxSpan), mm(r.beam.maxCantilever), `${r.beam.maxMomentKNm.toFixed(2)}${r.basis === 'project' ? ' / ' + t.structural!.momentKNm : r.basis === 'indicative' ? ' / ' + tt.allowMoment : ''}`, `${(r.beam.maxDeflection * 1000).toFixed(1)} mm`,
      `<span class="${r.basis === 'none' ? 'bad' : cls(r.util)}">${ratingText(r)}</span>`
    ]
  })
  const reactions = ts
    .map((t) => {
      const r = a.trusses[t.id]
      if (!r?.beam.ok) return ''
      return `<div class="sub"><b>${esc(t.name)}</b> – reactions: ${r.beam.reactions.map((x) => `${esc(p.objects.find((o) => o.id === x.id)?.name ?? x.id)} @ ${mm(x.s)} mm = ${kg(x.kg)} kg`).join(' · ')}</div>`
    })
    .join('')
  return (
    table(['Truss', 'Type', 'Length mm', 'Trim mm', 'Self kg', 'Applied kg', 'Max span mm', 'Max cantilever mm', 'M kNm / allow', 'Deflection', 'Utilisation'], rows) +
    reactions +
    `<p class="note">Indicative check using a linear beam model (Euler–Bernoulli) with vertical reactions at the modelled supports. Allowable values are indicative – verify against the manufacturer's certified load tables and have the rig signed off by a competent person.</p>`
  )
}

export function bridleReport(p: Project, a: Analysis) {
  const hs = p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && o.suspension === 'bridle2')
  if (!hs.length) return '<p class="note">No bridled points in this rig.</p>'
  const rows: (string | number)[][] = []
  for (const h of hs) {
    const r = a.hoists[h.id]?.bridle
    if (!r) continue
    r.legs.forEach((l, i) => {
      const mu = steelMakeUp(l.length)
      rows.push([
        i === 0 ? h.name : '', `Leg ${i + 1}${h.legs[i].anchorName ? ` (${h.legs[i].anchorName})` : ''}`, mm(l.length), mu.parts.filter((x) => x.label.includes('steel')).map((x) => x.length).join(' + '), mm(mu.deckChain),
        l.angleFromVertical.toFixed(1) + '°', i === 0 ? r.includedAngle.toFixed(1) + '°' : '', kg(l.tensionKg), kg(l.horizontalKg), h.legs[i].wllKg,
        `<span class="${cls(l.tensionKg / h.legs[i].wllKg)}">${pct(l.tensionKg / h.legs[i].wllKg)}</span>`
      ])
    })
  }
  return table(['Point', 'Leg', 'Length mm', 'Steel make-up m', 'Deck chain mm', 'From vertical', 'Included', 'Tension kg', 'Horizontal kg', 'WLL kg', 'Util'], rows)
}

export function speakerReport(p: Project, user: SpeakerType[]) {
  const ss = p.objects.filter((o): o is SpeakerArrayObj => o.kind === 'speaker')
  if (!ss.length) return '<p class="note">No PA in this rig.</p>'
  return table(
    ['Array', 'Role', 'Element', 'Qty', 'Mode', 'X mm', 'Y mm', 'Pick Z mm', 'Bottom mm', 'Site °', 'Splays °', 'Total kg', 'Front kg', 'Rear kg'],
    ss.map((s) => {
      const g = arrayGeometry(s, user)
      const t = findSpeaker(s.typeId, user)
      return [s.name, SPEAKER_ROLES[s.role ?? 'main'], `${t.maker} ${t.model}`, s.count, s.stack ? 'Ground stack' : s.pickMode, mm(s.pos.x), mm(s.pos.y), mm(s.pos.z), s.stack ? '—' : mm(s.pos.z + g.bottomZ), s.siteAngle.toFixed(1), s.splays.map((x) => x.toFixed(1)).join(' / '), kg(g.totalKg), s.pickMode === 'single' ? kg(g.totalKg) : kg(g.front), s.pickMode === 'single' ? '' : kg(g.rear)]
    })
  ) + '<p class="note">Speaker weights and dimensions are approximate. Confirm array mechanics and splay limits in the manufacturer\'s prediction software.</p>'
}

export function patchReport(p: Project) {
  const fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture').sort((a, b) => a.universe - b.universe || a.address - b.address)
  const schedule = table(
    ['Universe', 'Address', 'Footprint', 'Fixture ID', 'Type', 'Mode', 'Position'],
    fx.map((f) => {
      const ft = p.fixtureTypes[f.typeId]
      const fp = ft?.modes.find((m) => m.name === f.mode)?.footprint ?? 1
      return [f.universe, f.address || '—', `${fp} (${f.address ? `${f.address}–${f.address + fp - 1}` : ''})`, f.fid, `${ft?.manufacturer ?? ''} ${ft?.shortName || ft?.name || ''}`, f.mode, f.position ?? '']
    })
  )
  const fxRows = fx.flatMap((fixture) => {
    if (!fixture.effectFixtureFor) return []
    const unit = p.objects.find((o) => o.id === fixture.effectFixtureFor)
    const mode = p.fixtureTypes[fixture.typeId]?.modes.find((m) => m.name === fixture.mode)
    return [[fixture.fid, esc(fixture.name), esc(mode?.channels?.map((name, i) => `${i + 1} · ${name}`).join(', ') ?? ''), unit?.powerW ?? '—', esc(unit?.circuit ?? '')]]
  })
  return schedule + (fxRows.length ? '<h3>Special FX channels and power</h3>' + table(['Fixture ID', 'Unit', 'DMX channels', 'Power W', 'Circuit reference'], fxRows) : '')
}

export function weightSummary(p: Project, a: Analysis, user: SpeakerType[]) {
  const groups: Record<string, number> = {}
  const add = (k: string, v: number) => (groups[k] = (groups[k] ?? 0) + v)
  for (const o of p.objects) {
    if (o.kind === 'truss') add('Truss (incl. allowances)', a.trusses[o.id]?.selfKg ?? 0)
    if (o.kind === 'fixture' && !o.effectFixtureFor) add('Lighting fixtures (incl. clamps & cable)', (p.fixtureTypes[o.typeId]?.weightKg ?? 0) + o.clampKg + p.settings.cableKgPerFixture)
    if (o.kind === 'speaker' && !o.stack) add('Flown PA', arrayGeometry(o, user).totalKg)
    if (o.kind === 'hoist') add('Hoists & chain', (a.hoists[o.id]?.buildingKg ?? 0) - (a.hoists[o.id]?.loadKg ?? 0))
    if (o.kind === 'box' && o.role === 'load') add('Other loads', o.weightKg)
  }
  const mounts = p.objects.flatMap((o) => {
    const mount = a.directMounts?.[o.id]
    return mount ? [[`<span>${esc(o.name)}</span>`, mount.surface, `<span>${esc(mount.reference ?? '—')}</span>`, kg(mount.kg), mount.limitKg ? kg(mount.limitKg) : 'Review']] : []
  })
  return table(['Group', 'Weight kg'], Object.entries(groups).map(([k, v]) => [k, kg(v)]), ['Total to structure', kg(a.totals.flownKg)]) +
    `<p class="note">Ground-supported weight: ${kg(a.totals.groundKg)} kg.</p>` +
    (mounts.length ? '<h3>Direct mounts</h3>' + table(['Object', 'Surface', 'Mount reference', 'Installed kg', 'Vertical limit kg'], mounts) : '')
}

export function powerSummary(p: Project) {
  const by = new Map<string, { n: number; w: number }>()
  for (const f of p.objects) {
    if (f.kind !== 'fixture') continue
    const ft = p.fixtureTypes[f.typeId]
    const k = `${ft?.manufacturer ?? ''} ${ft?.shortName || ft?.name || ''}`
    const e = by.get(k) ?? { n: 0, w: 0 }
    e.n++
    const effect = f.effectFixtureFor && p.objects.find((o) => o.id === f.effectFixtureFor)
    e.w += typeof effect === 'object' ? effect.powerW ?? 0 : f.powerW ?? ft?.powerW ?? 0
    by.set(k, e)
  }
  const total = [...by.values()].reduce((s, e) => s + e.w, 0)
  return table(['Type', 'Qty', 'Power W'], [...by.entries()].map(([k, e]) => [k, e.n, e.w || '—']), ['Total', '', `${total} W (${(total / 230).toFixed(1)} A @ 230 V single phase, ${(total / (400 * 1.732)).toFixed(1)} A/phase @ 400 V 3-phase)`]) +
    '<p class="note">Power figures only where known from the fixture data.</p>'
}

/** Full power plan: supplies, phase loading, every circuit and what it feeds. */
export function powerPlanReport(p: Project, hidden: ReadonlySet<string> = new Set()) {
  const plan = planPower(p)
  const visibleLoad = (load: { id: string }) => !hidden.has(load.id)
  const s = plan.settings
  const PH: Record<string, string> = { L1: '#8a5a2b', L2: '#222', L3: '#888' }
  const parts: string[] = []
  parts.push(`<p class="note">${s.voltage} V, power factor ${s.pf}, circuits ${s.circuitA} A, loads limited to ${Math.round(s.derate * 100)}% of rating, LED walls at ${s.ledBasis === 'max' ? 'maximum' : 'average'} draw. Outlets are listed by phase and retain their physical numbers when a reviewed map is set. Match the plan to the distro’s actual labels and phase layout. Supply: ${[s.houseOn && 'house circuits', s.distroOn && `3-phase distros${plan.distros.length ? ` (${[...new Set(plan.distros.map((d) => d.supplyA))].join(' / ')} A)` : ''}`].filter(Boolean).join(' then ') || 'none selected'}.</p>`)
  parts.push(table(['Total load', 'Single-phase equivalent', 'L1', 'L2', 'L3', 'Distros', 'House circuits used'], [[`${(plan.totals.watts / 1000).toFixed(2)} kW`, `${plan.totals.amps.toFixed(1)} A`, `${plan.totals.phaseA.L1.toFixed(1)} A`, `${plan.totals.phaseA.L2.toFixed(1)} A`, `${plan.totals.phaseA.L3.toFixed(1)} A`, plan.distros.length, plan.house.filter((h) => h.loads.length).length]]))
  // one-line schematic
  if (plan.distros.length) {
    const rowH = 18
    const maxC = Math.max(...plan.distros.map((d) => d.circuits.length))
    const H = 30 + plan.distros.length * (Math.max(maxC, 5) * rowH + 24)
    let y = 20
    const g: string[] = [`<text x="10" y="14" font-size="11" font-weight="600">Supply</text>`]
    for (const d of plan.distros) {
      const h = Math.max(d.circuits.length, 5) * rowH
      g.push(`<line x1="40" y1="${y + h / 2}" x2="110" y2="${y + h / 2}" stroke="#111" stroke-width="2"/><rect x="110" y="${y}" width="150" height="${h}" fill="#f4f4f4" stroke="#111"/><text x="118" y="${y + 16}" font-size="11" font-weight="600">${esc(d.name)}</text><text x="118" y="${y + 30}" font-size="9.5">${d.supplyA} A 3-phase · ${d.circuits.length}/${d.ways} ways</text>`)
      ;(['L1', 'L2', 'L3'] as const).forEach((ph, i) => g.push(`<text x="118" y="${y + 46 + i * 12}" font-size="9.5" fill="${PH[ph]}">${ph}: ${d.phaseA[ph].toFixed(1)} A (${Math.round((d.phaseA[ph] / d.supplyA) * 100)}%)</text>`))
      d.circuits.forEach((c, i) => {
        const cy = y + i * rowH + rowH / 2
        g.push(`<line x1="260" y1="${cy}" x2="300" y2="${cy}" stroke="${PH[c.phase]}" stroke-width="1.5"/><text x="304" y="${cy + 3.5}" font-size="9.5">${c.outlet} · ${c.phase} · ${c.breakerA} A · ${c.amps.toFixed(1)} A · ${esc(c.loads.find(visibleLoad)?.group ?? '')} (${c.loads.length})</text>`)
      })
      y += h + 24
    }
    g.push(`<line x1="40" y1="20" x2="40" y2="${y - 24 - 0}" stroke="#111" stroke-width="2"/>`)
    parts.push(`<svg viewBox="0 0 760 ${H}" style="width:100%;max-height:420px;margin:8px 0">${g.join('')}</svg>`)
  }
  const rows: (string | number)[][] = []
  plan.house.forEach((h) => h.loads.length && rows.push(['House', esc(h.name), h.phase, `${h.amps} A`, h.used.toFixed(2), Math.round(h.loads.reduce((a, l) => a + l.watts, 0)), esc(h.loads.filter(visibleLoad).map((l) => l.name).join(', ') || 'Omitted from PDF')]))
  plan.distros.forEach((d) => d.outlets.forEach((c) => rows.push([esc(d.name), c.outlet, c.phase, `${c.breakerA} A`, c.amps.toFixed(2), Math.round(c.watts), c.loads.length ? esc(c.loads.filter(visibleLoad).map((l) => l.part ? `${l.name} (${l.part})` : l.name).join(', ') || 'Omitted from PDF') : 'Spare'])))
  plan.unassigned.filter(visibleLoad).forEach((l) => rows.push(['<span class="bad">Not powered</span>', '', '', '', l.amps.toFixed(2), Math.round(l.watts), esc(l.name)]))
  parts.push(table(['Supply', 'Circuit', 'Phase', 'Breaker', 'Load A', 'W', 'Feeds'], rows))
  if (plan.unknown.some(visibleLoad)) parts.push(`<p class="note">No power figure: ${esc(plan.unknown.filter(visibleLoad).map((u) => u.name).join(', '))}.</p>`)
  if (plan.warnings.length && !hidden.size) parts.push(`<ul class="note">${plan.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`)
  parts.push('<p class="note">Planning estimate only. Final distribution, cabling, earthing and RCD protection must be designed and checked by a qualified electrician to local regulations.</p>')
  return parts.join('')
}

export function warningsReport(a: Analysis) {
  if (!a.warnings.length) return '<p>No warnings.</p>'
  return table(['Level', 'Message'], a.warnings.map((w) => [`<span class="${w.level === 'error' ? 'bad' : w.level === 'warn' ? 'warn' : ''}">${w.level.toUpperCase()}</span>`, w.text]))
}

// ---------------- title block ----------------
export const TITLE_FIELDS: { key: TitleField; label: string }[] = [
  { key: 'show', label: 'Production / show' },
  { key: 'production', label: 'Production company' },
  { key: 'venue', label: 'Venue' },
  { key: 'address', label: 'Venue address' },
  { key: 'client', label: 'Client' },
  { key: 'company', label: 'Your company' },
  { key: 'contact', label: 'Contact (phone / email)' },
  { key: 'designer', label: 'Lighting / production designer' },
  { key: 'productionManager', label: 'Production manager' },
  { key: 'riggingSupervisor', label: 'Head rigger / supervisor' },
  { key: 'drawnBy', label: 'Drawn by' },
  { key: 'checkedBy', label: 'Checked by' },
  { key: 'date', label: 'Date' },
  { key: 'loadInDate', label: 'Load-in date' },
  { key: 'revision', label: 'Revision' },
  { key: 'drawingNo', label: 'Drawing number' },
  { key: 'scale', label: 'Scale' },
  { key: 'notes', label: 'Notes' }
]

export function titleBlockHtml(tb: TitleBlock, pageTitle: string, sheet: string) {
  const v = (k: TitleField) => (k === 'pageTitle' ? pageTitle : k === 'sheet' ? sheet : tb.values[k] ?? '')
  const logo = tb.logo ? `<img src="${tb.logo}" alt="logo"/>` : `<div class="nologo">${esc(tb.values.company ?? '')}</div>`
  const cell = (label: string, val: string, extra = '') => `<div class="tb-c ${extra}"><span class="tb-l">${esc(label)}</span><span class="tb-v">${esc(val)}</span></div>`
  if (tb.template === 'custom') {
    const c = tb.custom
    return `<div class="tb tb-custom tb-${c.placement}" style="grid-template-columns:repeat(${c.cols},1fr);grid-template-rows:repeat(${c.rows},auto);--accent:${tb.accent}">${c.cells
      .map((x) => {
        const style = `grid-column:${x.col}/span ${x.colSpan};grid-row:${x.row}/span ${x.rowSpan};font-size:${x.size}pt;${x.bold ? 'font-weight:700;' : ''}`
        if (x.field === 'logo') return `<div class="tb-c tb-logo" style="${style}">${logo}</div>`
        const val = x.field === 'text' ? x.text ?? '' : x.field ? v(x.field as TitleField) : ''
        return `<div class="tb-c" style="${style}"><span class="tb-l">${esc(x.label)}</span><span class="tb-v">${esc(val)}</span></div>`
      })
      .join('')}</div>`
  }
  if (tb.template === 'sidebar') {
    return `<div class="tb tb-sidebar" style="--accent:${tb.accent}"><div class="tb-logo">${logo}</div>${cell('Production', v('show'), 'big')}${cell('Drawing', pageTitle, 'big')}${cell('Venue', v('venue'))}${cell('Address', v('address'))}${cell('Client', v('client'))}${cell('Designer', v('designer'))}${cell('Production manager', v('productionManager'))}${cell('Head rigger', v('riggingSupervisor'))}${cell('Drawn', v('drawnBy'))}${cell('Checked', v('checkedBy'))}${cell('Date', v('date'))}${cell('Load-in', v('loadInDate'))}${cell('Scale', v('scale'))}${cell('Rev', v('revision'))}${cell('Dwg no', v('drawingNo'))}${cell('Sheet', sheet, 'big')}${cell('Notes', v('notes'), 'notes')}<div class="tb-c"><span class="tb-v small">${esc(v('company'))} ${esc(v('contact'))}</span></div></div>`
  }
  if (tb.template === 'strip') {
    return `<div class="tb tb-strip" style="--accent:${tb.accent}"><div class="tb-logo">${logo}</div>${cell('Production', v('show'), 'big')}${cell('Drawing', pageTitle, 'big')}${cell('Venue', v('venue'))}${cell('Designer', v('designer'))}${cell('Date', v('date'))}${cell('Rev', v('revision'))}${cell('Scale', v('scale'))}${cell('Sheet', sheet)}</div>`
  }
  // standard
  return `<div class="tb tb-standard" style="--accent:${tb.accent}">
    <div class="tb-logo">${logo}</div>
    ${cell('Production', v('show'), 'big span2')}${cell('Drawing', pageTitle, 'big span2')}${cell('Sheet', sheet, 'big')}
    ${cell('Venue', v('venue'), 'span2')}${cell('Client', v('client'), 'span2')}${cell('Rev', v('revision'))}
    ${cell('Designer', v('designer'))}${cell('Drawn', v('drawnBy'))}${cell('Checked', v('checkedBy'))}${cell('Date', v('date'))}${cell('Scale', v('scale'))}
    ${cell('Company', `${v('company')} ${v('contact')}`.trim(), 'span3')}${cell('Dwg no', v('drawingNo'))}${cell('Notes', v('notes'))}
  </div>`
}

export const PRINT_CSS = `
@page { size: A3 landscape; margin: 8mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; color: #111; font-size: 9pt; }
.page { width: 100%; height: 277mm; display: flex; flex-direction: column; page-break-after: always; border: 0.6pt solid #111; }
.page:last-child { page-break-after: auto; }
.page.side { flex-direction: row; }
.page-body { flex: 1; overflow: hidden; padding: 4mm; display: flex; flex-direction: column; min-height: 0; }
.page-body h1 { font-size: 13pt; margin: 0 0 3mm; letter-spacing: 0.02em; }
.sheet-bg { fill: #fff; } .page-body .sheet-exact { flex: none; margin: auto; } .page-body .sheet-exact svg { max-width: none; max-height: none; }
.page-body .drawing { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.page-body .drawing svg, .page-body .drawing img { max-width: 100%; max-height: 100%; }
table.rep { border-collapse: collapse; width: 100%; font-size: 8pt; }
table.rep th { text-align: left; background: #ececec; border-bottom: 0.8pt solid #111; padding: 1.2mm 1.5mm; font-weight: 600; }
table.rep td { border-bottom: 0.3pt solid #ccc; padding: 1mm 1.5mm; font-variant-numeric: tabular-nums; }
table.hardware-schedule { table-layout: fixed; overflow-wrap: anywhere; }
table.rep tfoot td { border-top: 0.8pt solid #111; font-weight: 600; }
.bad { color: #b00020; font-weight: 700; } .warn { color: #a66300; font-weight: 600; }
.note { font-size: 7.5pt; color: #444; margin-top: 2mm; } .sub { font-size: 7.5pt; margin-top: 1mm; }
.tb { border-top: 0.8pt solid #111; display: grid; font-size: 7.5pt; }
.tb-c { border-left: 0.4pt solid #111; border-top: 0.4pt solid #111; padding: 1mm 1.5mm; display: flex; flex-direction: column; min-height: 9mm; overflow: hidden; }
.tb-l { font-size: 6pt; text-transform: uppercase; color: #555; letter-spacing: 0.04em; }
.tb-v { font-size: 8.5pt; } .tb-c.big .tb-v { font-size: 11pt; font-weight: 700; } .tb-v.small { font-size: 7pt; }
.tb-logo { display: flex; align-items: center; justify-content: center; padding: 1.5mm; border-top: 0.4pt solid #111; }
.tb-logo img { max-width: 100%; max-height: 22mm; object-fit: contain; } .nologo { font-weight: 700; font-size: 11pt; }
.tb-standard { grid-template-columns: 38mm repeat(5, 1fr); grid-template-rows: auto auto auto auto; }
.tb-standard .tb-logo { grid-row: 1 / span 4; }
.span2 { grid-column: span 2; } .span3 { grid-column: span 3; }
.tb-strip { grid-template-columns: 30mm 2fr 2fr 1.4fr 1.2fr 1fr 0.6fr 0.8fr 0.8fr; }
.tb-sidebar { width: 62mm; border-top: none; border-left: 0.8pt solid #111; grid-template-columns: 1fr; align-content: start; }
.tb-sidebar .notes { min-height: 30mm; }
.tb-custom { --accent: #111; } .tb-custom.tb-right { width: 70mm; border-top: none; border-left: 0.8pt solid #111; }
`
