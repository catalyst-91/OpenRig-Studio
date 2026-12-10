import { flattenPosition, MARGIN, positionLayout, type Position, type PositionItem } from '../engine/rigPosition'
import type { SheetItem } from '../engine/drawingSheets'
import { sheetUnitMm, VIEW_HEAD } from '../engine/viewports'
import { labelsFor, LINE, type SheetContext, type SheetLine } from '../engine/worksheets'
import { findTruss } from '../library/builtin'
import { tableSvg } from './drawingSheet'
import { escField as e } from './fieldReports'
import { fixtureSymbol } from './plot'

const INK = '#162637', MARK = '#1d4f7a', BAD = '#b32138'
const n = (v: number) => v.toFixed(2), mm = (m: number) => Math.round(m * 1000).toLocaleString('en-GB')
const halo = 'stroke="white" stroke-width="3" paint-order="stroke"'

/** Put each label on the first level where it has room. */
function levels(labels: { x: number; w: number }[]) {
  const ends: number[] = []
  return labels.map(({ x, w }) => { let l = ends.findIndex((end) => x - w / 2 >= end + 3); if (l < 0) l = ends.length; ends[l] = x + w / 2; return l })
}
function string(stops: number[], X: (m: number) => number, y: number) {
  const points = [...new Set(stops.map((s) => Math.round(s * 1000)))].sort((a, b) => a - b).map((v) => v / 1000)
  if (points.length < 2) return ''
  return `<path d="M${n(X(points[0]))} ${n(y)}H${n(X(points.at(-1)!))}" stroke="${MARK}" stroke-width=".8"/>` + points.map((s, i) => {
    const x = X(s), tick = `<path d="M${n(x - 3)} ${n(y + 3)}L${n(x + 3)} ${n(y - 3)}" stroke="${MARK}" stroke-width="1.2"/>`
    if (!i) return tick
    const text = mm(s - points[i - 1]), mid = (x + X(points[i - 1])) / 2, room = x - X(points[i - 1])
    return tick + (room > text.length * 4.6 + 4 ? `<text x="${n(mid)}" y="${n(y - 3)}" text-anchor="middle" font-size="8.5" fill="${MARK}" ${halo}>${text}</text>`
      : `<text x="${n(mid + 3)}" y="${n(y + 5)}" text-anchor="end" font-size="7.5" fill="${MARK}" ${halo} transform="rotate(-90 ${n(mid + 3)} ${n(y + 5)})">${text}</text>`)
  }).join('')
}

function strip(c: SheetContext, item: SheetItem, pos: Position, perM: number) {
  const p = c.project, X = (m: number) => MARGIN + m * perM, flagged = new Set(pos.warnings.filter((w) => w.level === 'error').map((w) => w.id))
  const legends = (p.drafting?.legends ?? []).filter((l) => item.legendIds?.includes(l.id))
  const lines = (i: PositionItem): string[] => {
    const own = i.object && legends.length ? labelsFor(c, legends, i.object) : undefined
    if (own) return own.map((l) => l.text)
    const kg = i.kg === undefined ? 'load not calculated' : (Math.round(i.kg * 10) / 10).toLocaleString('en-GB') + ' kg'
    if (i.object?.kind === 'fixture') return ['Unit ' + i.object.unit, '#' + i.object.fid, kg]
    return [i.label, kg]
  }
  const supports = pos.items.filter((i) => i.support), loads = pos.items.filter((i) => !i.support)
  const make = (list: PositionItem[]) => { const rows = list.map((i) => { const text = lines(i); return { i, text, x: X(i.at), w: Math.max(8, ...text.map((t) => t.length * 4.3)) } }); const level = levels(rows); return rows.map((r, k) => ({ ...r, level: level[k] })) }
  const up = make(supports), down = make(loads), BLOCK = 9
  const tall = (rows: typeof up) => [...Array(Math.max(0, ...rows.map((r) => r.level + 1)))].map((_, l) => Math.max(0, ...rows.filter((r) => r.level === l).map((r) => r.text.length)) * BLOCK + 4)
  const upH = tall(up), downH = tall(down), sum = (v: number[], k = v.length) => v.slice(0, k).reduce((a, b) => a + b, 0)
  const dimTop = 12 + sum(upH), hook = dimTop + 34, top = hook + 13
  const depths = pos.runs.map((r) => findTruss(r.truss.typeId).depth * perM), deep = Math.max(6, ...depths), bottom = top + deep
  const symbol = bottom + 13, labelTop = symbol + 16, dimLow = labelTop + sum(downH) + 14, overall = dimLow + 26
  const out: string[] = []
  const names = pos.runs.map((r) => {
    const type = findTruss(r.truss.typeId), text = r.truss.name + ' · ' + type.maker + ' ' + type.model + ' · ' + mm(r.length) + ' mm · ' + (r.truss.piece === 'ring' ? 'ring unrolled' : 'at ' + mm(r.truss.pos.z) + ' mm'), w = text.length * 5
    return { text, w, x: Math.max(MARGIN + w / 2, Math.min(X(pos.length) - w / 2, X(r.from + r.length / 2))) }
  }), nameLevel = levels(names), height = overall + 26 + Math.max(0, ...nameLevel) * 11
  names.forEach((c, k) => out.push(`<text x="${n(c.x)}" y="${n(overall + 18 + nameLevel[k] * 11)}" text-anchor="middle" font-size="9" font-weight="600" fill="${INK}" ${halo}>${e(c.text)}</text>`))
  pos.runs.forEach((r, k) => {
    const d = Math.max(6, depths[k]), x0 = X(r.from), w = r.length * perM, bays = Math.max(1, Math.round(r.length / .5)), colour = flagged.has(r.truss.id) ? BAD : INK
    out.push(`<rect data-truss="${e(r.truss.id)}" x="${n(x0)}" y="${n(top)}" width="${n(w)}" height="${n(d)}" fill="white" stroke="${colour}" stroke-width="1.3"/><path d="${[...Array(bays)].map((_, i) => `M${n(x0 + w * i / bays)} ${n(i % 2 ? top : top + d)}L${n(x0 + w * (i + 1) / bays)} ${n(i % 2 ? top + d : top)}`).join('')}" stroke="${colour}" stroke-width=".5" fill="none"/>`)
    const zero = r.reversed ? x0 + w : x0
    out.push(`<path d="M${n(zero)} ${n(top)}l${r.reversed ? -7 : 7} -6h${r.reversed ? 7 : -7}z" fill="${MARK}"/><text x="${n(zero + (r.reversed ? -10 : 10))}" y="${n(top - 1.5)}" text-anchor="${r.reversed ? 'end' : 'start'}" font-size="7.5" fill="${MARK}" ${halo}>0</text>`)
  })
  for (const j of pos.corners) {
    const x = X(j.at), w = j.width * perM
    if (w) out.push(`<rect x="${n(x)}" y="${n(top)}" width="${n(w)}" height="${n(deep)}" fill="#e8eef3" stroke="${INK}"/><path d="M${n(x)} ${n(top)}l${n(w)} ${n(deep)}m0 ${n(-deep)}l${n(-w)} ${n(deep)}" stroke="${INK}" stroke-width=".6"/>`)
    else out.push(`<path d="M${n(x)} ${n(top - 5)}V${n(bottom + 5)}" stroke="${INK}" stroke-width="2"/>`)
    if (j.angle) out.push(`<text x="${n(x + w / 2)}" y="${n(top - 9)}" text-anchor="middle" font-size="8" fill="${INK}" ${halo}>${j.angle}° turn</text>`)
  }
  for (const l of pos.lines) out.push(`<path d="M${n(X(l.from))} ${n(bottom + 3)}H${n(X(l.to))}" stroke="#b07a10" stroke-width="3"/><text x="${n((X(l.from) + X(l.to)) / 2)}" y="${n(top + deep / 2 + 3)}" text-anchor="middle" font-size="8" fill="#805a0c" ${halo}>${e(l.text)}</text>`)
  if (pos.centre !== undefined) out.push(`<path d="M${n(X(pos.centre))} ${n(dimTop + 8)}V${n(overall)}" stroke="${BAD}" stroke-width=".7" stroke-dasharray="12 3 3 3"/><text x="${n(X(pos.centre) + 3)}" y="${n(overall - 4)}" font-size="8" fill="${BAD}" ${halo}>CL</text>`)
  for (const r of up) {
    const colour = flagged.has(r.i.id) ? BAD : INK, y = 8 + sum(upH, r.level)
    out.push(`<path d="M${n(r.x)} ${n(y + r.text.length * BLOCK)}V${n(top)}" stroke="${colour}" stroke-width=".6" stroke-dasharray="3 2"/>` + (r.i.object?.kind === 'hoist' || !r.i.object
      ? `<circle cx="${n(r.x)}" cy="${n(hook)}" r="6.5" fill="white" stroke="${colour}" stroke-width="1.3"/><path d="M${n(r.x - 4.5)} ${n(hook - 4.5)}l9 9m0 -9l-9 9" stroke="${colour}"/>` : `<rect x="${n(r.x - 6)}" y="${n(hook - 6)}" width="12" height="12" fill="white" stroke="${colour}"/>`) +
      r.text.map((t, k) => `<text x="${n(r.x)}" y="${n(y + 7 + k * BLOCK)}" text-anchor="middle" font-size="8" fill="${colour}"${k ? '' : ' font-weight="600"'} ${halo}>${e(t)}</text>`).join(''))
  }
  for (const r of down) {
    const o = r.i.object, colour = flagged.has(r.i.id) ? BAD : INK, y = labelTop + sum(downH, r.level), above = /^Top/.test(r.i.tube ?? '') && o?.trussMount?.side === 'top'
    const size = o?.kind === 'fixture' ? Math.max(10, Math.min(22, (p.fixtureTypes[o.typeId]?.dims.w ?? .35) * perM)) : 10
    out.push(`<path d="M${n(r.x)} ${n(above ? top - 8 : symbol)}V${n(y)}" stroke="${colour}" stroke-width=".5"/><g transform="translate(${n(r.x)} ${n(above ? top - 8 : symbol)})">${o?.kind === 'fixture' ? fixtureSymbol(p.fixtureTypes[o.typeId]?.cls ?? 'other', size, '#fff', colour) : `<rect x="-5" y="-5" width="10" height="10" fill="#e6e6e6" stroke="${colour}"/>`}</g>` +
      r.text.map((t, k) => `<text x="${n(r.x)}" y="${n(y + 8 + k * BLOCK)}" text-anchor="middle" font-size="8" fill="${colour}"${k ? '' : ' font-weight="600"'} ${halo}>${e(t)}</text>`).join(''))
  }
  if (up.length) out.push(string([0, ...supports.map((i) => i.at), pos.length], X, dimTop + 12))
  if (down.length) out.push(string([0, ...loads.map((i) => i.at), pos.length], X, dimLow))
  out.push(string([0, pos.length], X, overall))
  return { body: out.join(''), height }
}

/** Rows of the station list. Stations are the model's own, measured from each truss's 0 end. */
export function stationLines(c: SheetContext, pos: Position): SheetLine[] {
  return pos.runs.flatMap((r): SheetLine[] => {
    const own = pos.items.filter((i) => i.truss.id === r.truss.id).sort((a, b) => a.station - b.station)
    return own.length ? [{ kind: 'group', text: r.truss.name }, ...own.map((i): SheetLine => {
      const f = i.object?.kind === 'fixture' ? i.object : undefined, type = f && c.project.fixtureTypes[f.typeId]
      return { kind: 'row', cells: [mm(i.station), f ? f.unit + '' : '', f ? '#' + f.fid + ' ' + (type?.name ?? f.name) : i.label, i.support ? 'Support' : i.tube ?? 'Not clamped to a tube', i.kg === undefined ? 'Not calculated' : String(Math.round(i.kg * 10) / 10)] }
    })] : []
  })
}

export function positionSvg(c: SheetContext, item: SheetItem) {
  const p = c.project, red = (text: string, y: number) => `<text x="9" y="${n(y)}" font-size="9" fill="${BAD}" ${halo}>${e(text)}</text>`
  const pos = item.trussId ? flattenPosition(p, c.analysis, item.trussId, !item.single) : undefined
  if (!pos) return red('This truss was removed or is left out of the paperwork.', 32)
  const layout = positionLayout(item, pos.length, sheetUnitMm(p)), { body, height } = strip(c, item, pos, layout.perM)
  let y = VIEW_HEAD
  const id = 'pos-' + item.id, out = [...Array(layout.rows)].map((_, i) => {
    const x = i * layout.step * layout.perM, top = y
    y += height + 4
    return `<svg x="0" y="${n(top)}" width="${item.w}" height="${n(height)}" viewBox="${n(x)} 0 ${item.w} ${n(height)}" overflow="hidden">${i ? '' : `<defs><g id="${e(id)}">${body}</g></defs>`}<use href="#${e(id)}"/></svg>` + (layout.rows > 1 ? `<text x="${item.w - 8}" y="${n(top + 8)}" text-anchor="end" font-size="8" fill="${INK}">Row ${i + 1} of ${layout.rows}</text>` : '')
  })
  const notes = [...(pos.closed ? ['This truss is a closed loop. It is drawn cut open at one corner.'] : []), ...(pos.branches.length ? ['Also joined here, drawn separately: ' + pos.branches.join(', ') + '.'] : [])]
  const bad = [...new Set([...pos.warnings].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error')).map((w) => w.text))], show = bad.length > 4 ? 3 : bad.length, width = Math.floor((item.w - 18) / 4.6)
  for (const text of notes) { y += 11; out.push(`<text x="9" y="${n(y)}" font-size="9" fill="${INK}">${e(text)}</text>`) }
  for (const text of [...bad.slice(0, show), ...(bad.length > show ? ['And ' + (bad.length - show) + ' more under Checks.'] : [])]) { y += 11; out.push(red(text.length > width ? text.slice(0, width - 1) + '…' : text, y)) }
  if (item.schedule !== false) {
    const lines = stationLines(c, pos), fits = Math.max(0, Math.floor((item.h - y - 8 - LINE - 12) / LINE)), left = lines.length - fits
    if (fits) out.push(tableSvg(['From 0 end mm', 'Unit', 'Item', 'Tube', 'Load kg'], lines, lines.slice(0, fits), item.w, y + 6))
    if (left > 0) out.push(`<text x="${item.w - 8}" y="${item.h - 4}" text-anchor="end" font-size="8.5" fill="${BAD}">${left} ${left === 1 ? 'line' : 'lines'} of the station list not shown. Make the frame taller.</text>`)
  }
  if (y > item.h) out.push(`<text x="${item.w - 8}" y="${item.h - 14}" text-anchor="end" font-size="9" fill="${BAD}" ${halo}>Drawing continues outside this frame</text>`)
  return out.join('')
}
/** Frame height that shows the whole drawing and its station list. */
export function positionHeight(c: SheetContext, item: SheetItem) {
  const pos = item.trussId ? flattenPosition(c.project, c.analysis, item.trussId, !item.single) : undefined
  if (!pos) return undefined
  const layout = positionLayout(item, pos.length, sheetUnitMm(c.project)), { height } = strip(c, item, pos, layout.perM)
  const bad = new Set(pos.warnings.map((w) => w.text)).size, notes = Number(pos.closed) + Number(!!pos.branches.length) + Math.min(4, bad)
  const drawing = VIEW_HEAD + layout.rows * (height + 4) + notes * 11
  return { drawing: Math.ceil(drawing), full: Math.ceil(drawing + (item.schedule === false ? 4 : 8 + LINE * (stationLines(c, pos).length + 1) + 14)) }
}
