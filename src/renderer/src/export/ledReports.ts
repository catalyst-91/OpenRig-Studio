import { ledCanvasIndex } from '../engine/ledCanvas'
// PDF pages for LED walls: data cabling, power cabling and the build/rigging sheet.
import type { BoxObj, Project } from '../lib/types'
import { cellRC, elecOf, ledBuild, runColour, type LedBuild } from '../engine/led'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const table = (head: string[], rows: (string | number)[][], markupFirst = false) =>
  `<table class="rep"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td>${markupFirst && i === 0 ? c : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`

export const ledWalls = (p: Project) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'screen' && !!o.led)
export const hasLedData = (p: Project) => ledWalls(p).length > 0

/** Print-friendly SVG of one wall with its runs drawn, viewed from the front. */
export function ledRunSvg(b: LedBuild, kind: 'data' | 'power', maxW = 1100, maxH = 520) {
  const cell = Math.max(8, Math.min(60, Math.floor(Math.min(maxW / b.cols, maxH / b.rows))))
  const gw = cell * b.cols, gh = cell * b.rows
  const runs = kind === 'data' ? b.dataRuns : b.powerRuns
  const owner = new Map<number, number>()
  runs.forEach((r, k) => r.run.cells.forEach((c) => owner.set(c, k)))
  const active = new Set(b.cells)
  const centre = (i: number) => { const { r, c } = cellRC(i, b.cols); return [c * cell + cell / 2, r * cell + cell / 2] }
  const parts: string[] = []
  for (let i = 0; i < b.cols * b.rows; i++) {
    const { r, c } = cellRC(i, b.cols)
    const k = owner.get(i)
    const col = k != null ? runColour(kind, k) : '#fff'
    parts.push(active.has(i)
      ? `<rect x="${c * cell + 1}" y="${r * cell + 1}" width="${cell - 2}" height="${cell - 2}" fill="${col}" fill-opacity="0.18" stroke="${k != null && runs[k].over ? '#c0392b' : '#777'}" stroke-width="${k != null && runs[k].over ? 2 : 0.6}"/>`
      : `<rect x="${c * cell + 1}" y="${r * cell + 1}" width="${cell - 2}" height="${cell - 2}" fill="none" stroke="#bbb" stroke-dasharray="3 3" stroke-width="0.6"/>`)
  }
  runs.forEach((rc, k) => {
    const cells = rc.run.cells
    if (!cells.length) return
    const col = runColour(kind, k)
    const pts = cells.map(centre)
    parts.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>`)
    for (let j = 1; j < pts.length; j++) {
      const [x, y] = pts[j], [px, py] = pts[j - 1]
      const a = Math.atan2(y - py, x - px), mx = (x + px) / 2, my = (y + py) / 2
      parts.push(`<path d="M${mx - 4 * Math.cos(a) + 3 * Math.sin(a)},${my - 4 * Math.sin(a) - 3 * Math.cos(a)} L${mx + 3 * Math.cos(a)},${my + 3 * Math.sin(a)} L${mx - 4 * Math.cos(a) - 3 * Math.sin(a)},${my - 4 * Math.sin(a) + 3 * Math.cos(a)}" fill="none" stroke="${col}" stroke-width="1.4"/>`)
    }
    const [sx, sy] = pts[0]
    const rr = Math.min(11, cell / 2.6)
    parts.push(`<circle cx="${sx}" cy="${sy}" r="${rr}" fill="${col}"/><text x="${sx}" y="${sy + 3.5}" text-anchor="middle" font-size="${Math.min(10, rr)}" font-weight="700" fill="#fff">${esc(rc.run.name.slice(0, 4))}</text>`)
  })
  // column / row labels
  for (let c = 0; c < b.cols; c++) if (cell >= 16) parts.push(`<text x="${c * cell + cell / 2}" y="-4" text-anchor="middle" font-size="8" fill="#666">${c + 1}</text>`)
  for (let r = 0; r < b.rows; r++) if (cell >= 16) parts.push(`<text x="-5" y="${r * cell + cell / 2 + 3}" text-anchor="end" font-size="8" fill="#666">${String.fromCharCode(65 + (r % 26))}</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-18 -14 ${gw + 24} ${gh + 20}" width="${gw + 24}" height="${gh + 20}" style="max-width:100%">${parts.join('')}</svg>`
}

const cellName = (i: number, cols: number) => { const { r, c } = cellRC(i, cols); return `${String.fromCharCode(65 + (r % 26))}${c + 1}` }

export function ledCablingReport(p: Project, kind: 'data' | 'power') {
  const elec = elecOf(p.power)
  const walls = ledWalls(p)
  if (!walls.length) return '<p>No LED walls have panel data yet.</p>'
  const canvases = kind === 'data' ? ledCanvasIndex(p) : undefined
  return walls.map((w) => {
    const shared = canvases?.get(w.id)
    const b = shared ? ledBuild({ ...w, led: { ...w.led!, processorId: shared.proc.id,
      bitDepth: shared.leader.led?.bitDepth, fps: shared.leader.led?.fps, redundant: shared.leader.led?.redundant } }, elec)! : ledBuild(w, elec)!
    const redundant = shared ? shared.leader.led?.redundant : w.led?.redundant
    const runs = kind === 'data' ? b.dataRuns : b.powerRuns
    const map = shared?.mapping.find((item) => item.id === w.id)
    const sharedNote = map && shared ? '<p>Shared canvas ' + esc(shared.leader.name) + ' · ' + shared.raster.w + ' × ' + shared.raster.h +
      ' px · section offset X ' + map.x + ', Y ' + map.y + ' px</p>' : ''
    const head = kind === 'data'
      ? `<p class="note"><b>${esc(w.name)}</b> – ${b.cols} × ${b.rows} ${esc(b.panel.maker)} ${esc(b.panel.name)}, ${b.resW} × ${b.resH} px. ${esc(b.proc.name)}, ${b.bitDepth}-bit, ${b.fps} Hz: ${b.portPx.toLocaleString('en-GB')} px per port → max ${b.dataLimit} panels per run (${esc(b.dataWhy)}). ${b.dataRuns.length} runs, ${b.ports} ports${redundant ? ' (redundant loop)' : ''}, ${b.processors} processor${b.processors > 1 ? 's' : ''}. Viewed from the front; rows A… from the top.</p>`
      : `<p class="note"><b>${esc(w.name)}</b> – ${b.n} panels at ${b.maxPer} W max / ${b.avgPer} W avg. ${elec.voltage} V, ${elec.circuitA} A circuits at ${Math.round(elec.derate * 100)} %: max ${b.powerLimit} panels per run (${esc(b.powerWhy)}). Total ${(b.maxW / 1000).toFixed(2)} kW, ${b.ampsMax.toFixed(1)} A single-phase or ${b.ampsPerPhase.toFixed(1)} A per phase balanced. Connector: ${esc(b.panel.powerConn ?? 'power link')}.</p>`
    const portLabel = (id?: string) => id ? (shared?.ports.outputs ?? b.portPlan.outputs).find((port) => port.id === id)?.label ?? `${id} · unavailable` : 'Unconnected'
    const rows = runs.map((r, k) => {
      const sw = `<span style="display:inline-block;width:10px;height:10px;background:${runColour(kind, k)};margin-right:5px"></span>`
      const from = r.run.cells.length ? cellName(r.run.cells[0], b.cols) : '–'
      const to = r.run.cells.length ? cellName(r.run.cells[r.run.cells.length - 1], b.cols) : '–'
      const route = (shared ? shared.ports.routes[w.id + ':' + r.run.id] : b.portPlan.routes[r.run.id])
      const connections = [portLabel(route?.primary), ...(redundant ? [portLabel(route?.secondary)] : [])]
      const status = r.over ? 'OVER LIMIT'
        : kind === 'data' && connections.some((connection) => connection === 'Unconnected' || connection.endsWith(' · unavailable')) ? 'CHECK PORTS'
        : r.jumps ? `${r.jumps} long jumper${r.jumps > 1 ? 's' : ''}` : 'OK'
      return kind === 'data'
        ? [`${sw}${esc(r.run.name)}`, ...connections, from, to, r.count, `${r.pixels.toLocaleString('en-GB')}`, `${Math.round(r.util * 100)}%`, status]
        : [`${sw}${esc(r.run.name)}`, from, to, r.count, `${(r.watts / 1000).toFixed(2)} kW`, `${r.amps.toFixed(1)} A`, `${Math.round(r.util * 100)}%`, status]
    })
    const t = kind === 'data'
      ? table(['Run', 'Primary output', ...(redundant ? ['Secondary output'] : []), 'First panel', 'Last panel', 'Panels', 'Pixels', 'Port load', 'Status'], rows, true)
      : table(['Run / circuit', 'First panel', 'Last panel', 'Panels', 'Load (max)', 'Current', 'Of limit', 'Status'], rows, true)
    const un = kind === 'data' ? b.unassignedData : b.unassignedPower
    return `<div class="led-sheet">${head}${sharedNote}<div class="drawing" style="text-align:center">${ledRunSvg(b, kind)}</div>${t}${kind === 'data' && (shared?.warnings ?? b.portPlan.warnings).length ? `<ul class="note">${(shared?.warnings ?? b.portPlan.warnings).map((warning) => `<li>${esc(warning)}</li>`).join('')}</ul>` : ''}${un.length ? `<p class="note" style="color:#c0392b">Not connected: ${un.map((c) => cellName(c, b.cols)).join(', ')}</p>` : ''}</div>`
  }).join('<div style="page-break-after:always"></div>')
}

export function ledBuildReport(p: Project) {
  const elec = elecOf(p.power)
  const walls = ledWalls(p)
  if (!walls.length) return '<p>No LED walls have panel data yet.</p>'
  const rows = walls.map((w) => {
    const b = ledBuild(w, elec)!
    return [w.name, `${b.panel.maker} ${b.panel.name}`, `${b.cols} × ${b.rows} (${b.n})`, `${(b.widthM).toFixed(2)} × ${(b.heightM).toFixed(2)} m`, `${b.resW} × ${b.resH}`, b.mount, b.rig?.name ?? '–', `${b.panelKg.toFixed(0)} + ${b.rigKg.toFixed(0)} + ${b.cableKg.toFixed(0)} = ${b.totalKg.toFixed(0)} kg`, `${(b.maxW / 1000).toFixed(1)} kW`]
  })
  const parts = [table(['Wall', 'Panel', 'Panels', 'Size', 'Resolution', 'Mount', 'Rigging', 'Weight (panels + rig + cable)', 'Power max'], rows)]
  for (const w of walls) {
    const b = ledBuild(w, elec)!
    if (b.mount === 'flown' && b.hang.length) {
      parts.push(`<h2>${esc(w.name)} – hanging points</h2>`)
      parts.push(table(['Point', 'Bar', 'Columns', 'Offset from centre', 'Load'], b.hang.map((h) => {
        const bar = b.bars[h.bar - 1]
        return [h.label, h.bar, `${bar.from + 1}–${bar.to + 1}`, `${Math.round(h.local * 1000)} mm`, `${h.kg.toFixed(1)} kg`]
      })))
    }
    if (b.warnings.length) parts.push(`<ul class="note">${b.warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`)
  }
  parts.push('<p class="note">Panel, processor and rigging figures are indicative. Confirm limits in the manufacturer\'s manual and processor software before building, flying or powering the wall.</p>')
  return parts.join('')
}
