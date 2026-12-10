import type { Analysis } from '../engine/analysis'
import { drawingDimension, SHEET_SIZE, type DrawingSheet, type SheetItem } from '../engine/drawingSheets'
import { anchorPosition, cutOutlines, dimensionValue, scaleText, sectionRange, viewFrame, type ViewFrame, type ViewMark } from '../engine/viewports'
import { buildWorksheet, fieldLabel, labelsFor, LINE, sheetContext, tableSlice, tagLines, worksheetLines, type SheetContext, type SheetLine } from '../engine/worksheets'
import type { Project, SpeakerType } from '../lib/types'
import { escField as e } from './fieldReports'
import { plotSvg } from './plot'
import { positionSvg } from './positionSheet'

const INK = '#162637', MARK = '#1d4f7a', BAD = '#b32138'
const n = (v: number) => v.toFixed(2)
const halo = 'stroke="white" stroke-width="3" paint-order="stroke"'
const tick = (x: number, y: number) => `<path d="M${n(x - 3)} ${n(y + 3)}L${n(x + 3)} ${n(y - 3)}" stroke="${MARK}" stroke-width="1.3"/>`

function dimensionSvg(p: Project, frame: ViewFrame, mark: ViewMark) {
  const value = dimensionValue(p, mark, frame.plane)
  const [ax, ay] = frame.toSheet(anchorPosition(p, mark.from)!), [bx, by] = frame.toSheet(anchorPosition(p, mark.to)!)
  let nx = 0, ny = -1
  if (mark.axis === 'vertical') [nx, ny] = [-1, 0]
  else if (mark.axis !== 'horizontal') {
    const length = Math.hypot(bx - ax, by - ay) || 1
    ;[nx, ny] = [(by - ay) / length, -(bx - ax) / length]
    if (ny > 1e-6 || (Math.abs(ny) <= 1e-6 && nx > 0)) [nx, ny] = [-nx, -ny]
  }
  // both ends land on one line, offset outwards from whichever point lies further that way
  const base = (mark.offset < 0 ? Math.min : Math.max)(ax * nx + ay * ny, bx * nx + by * ny) + mark.offset
  const at = (x: number, y: number) => { const move = base - (x * nx + y * ny); return [x + nx * move, y + ny * move] }
  const [x0, y0] = at(ax, ay), [x1, y1] = at(bx, by), mx = (x0 + x1) / 2, my = (y0 + y1) / 2
  let angle = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI
  if (angle > 89.99) angle -= 180
  else if (angle < -90.01) angle += 180
  return `<g><path d="M${n(ax)} ${n(ay)}L${n(x0)} ${n(y0)}M${n(bx)} ${n(by)}L${n(x1)} ${n(y1)}" stroke="${MARK}" stroke-width=".5" stroke-dasharray="3 2" fill="none"/>
    <path d="M${n(x0)} ${n(y0)}L${n(x1)} ${n(y1)}" stroke="${MARK}" stroke-width=".8"/>${tick(x0, y0)}${tick(x1, y1)}
    <text x="${n(mx)}" y="${n(my - 3)}" transform="rotate(${n(angle)} ${n(mx)} ${n(my)})" text-anchor="middle" font-size="9" fill="${MARK}" ${halo}>${value!.toLocaleString('en-GB')}${mark.text ? ' ' + e(mark.text) : ''}</text></g>`
}

function markSvg(c: SheetContext, frame: ViewFrame, mark: ViewMark, missing: number) {
  const p = c.project
  const from = anchorPosition(p, mark.from), ok = from && (mark.kind !== 'dimension' || anchorPosition(p, mark.to))
  if (!ok) return `<text data-mark="${e(mark.id)}" x="6" y="${frame.top + 12 + missing * 11}" font-size="9" fill="${BAD}" ${halo}>${mark.kind === 'dimension' ? 'Dimension' : 'Label'} has lost its object</text>`
  if (mark.kind === 'dimension') return `<g data-mark="${e(mark.id)}">${dimensionSvg(p, frame, mark)}</g>`
  const [x, y] = frame.toSheet(from), tx = x + (mark.dx ?? 24), ty = y + (mark.dy ?? -24), right = tx >= x
  const object = p.objects.find((o) => o.id === mark.from.objectId), name = object?.name ?? 'Stage datum'
  const tag = mark.kind === 'tag' && object ? tagLines(c, object, mark.fields ?? []) : []
  const lines = tag.length ? tag : (mark.text?.trim() || name).split('\n').slice(0, 6)
  return `<g data-mark="${e(mark.id)}"><path d="M${n(x)} ${n(y)}L${n(tx)} ${n(ty)}h${right ? 8 : -8}" stroke="${MARK}" stroke-width=".8" fill="none"/><circle cx="${n(x)}" cy="${n(y)}" r="1.8" fill="${MARK}"/>
    ${lines.map((line, i) => `<text x="${n(tx + (right ? 11 : -11))}" y="${n(ty + 3 + i * 11)}" text-anchor="${right ? 'start' : 'end'}" font-size="9" fill="${MARK}" ${halo}>${e(line)}</text>`).join('')}</g>`
}

/** Section lines drawn across the views that look along the cut. Arrows point the way the section looks. */
function sectionLines(p: Project, frame: ViewFrame, own?: string) {
  const { left, top, plotW, plotH } = frame
  return (p.drafting?.sections ?? []).flatMap((s) => {
    if (s.id === own) return []
    const alongX = frame.plane === 'plan' ? s.axis === 'y' : s.axis === 'z'
    const alongY = frame.plane === 'plan' ? s.axis === 'x' : frame.plane === 'front' ? s.axis === 'x' : s.axis === 'y'
    if (!alongX && !alongY) return []
    const [lo] = sectionRange(s), positive = lo === s.at
    const [x, y] = frame.viewToSheet(alongX ? [frame.cx, s.at] : [s.at, frame.cy])
    if (alongX ? y < top || y > top + plotH : x < left || x > left + plotW) return []
    const look = alongX ? [0, positive ? -1 : 1] : [(positive ? 1 : -1) * (frame.flip ? -1 : 1), 0]
    const ends = alongX ? [[left + 12, y], [left + plotW - 12, y]] : [[x, top + 12], [x, top + plotH - 12]]
    return [`<g><path d="M${n(ends[0][0])} ${n(ends[0][1])}L${n(ends[1][0])} ${n(ends[1][1])}" stroke="${BAD}" stroke-width="1" stroke-dasharray="14 4 3 4"/>${ends.map(([ex, ey]) =>
      `<path d="M${n(ex + look[0] * 15)} ${n(ey + look[1] * 15)}L${n(ex + look[1] * 8)} ${n(ey + look[0] * 8)}L${n(ex - look[1] * 8)} ${n(ey - look[0] * 8)}Z" fill="${BAD}"/><circle cx="${n(ex)}" cy="${n(ey)}" r="8" fill="white" stroke="${BAD}"/><text x="${n(ex)}" y="${n(ey + 3)}" text-anchor="middle" font-size="9" font-weight="600" fill="${BAD}">${e(s.name.slice(0, 3))}</text>`).join('')}</g>`]
  }).join('')
}

/** Column widths: what the text needs, taking space from the widest columns first when there is not enough. */
export function columnWidths(need: number[], room: number) {
  if (need.reduce((a, b) => a + b, 0) <= room) { const spare = (room - need.reduce((a, b) => a + b, 0)) / need.length; return need.map((w) => w + spare) }
  let cap = room, left = room, open = [...need].sort((a, b) => a - b)
  while (open.length) { cap = left / open.length; if (open[0] > cap) break; left -= open.shift()! }
  return need.map((w) => Math.min(w, cap))
}
const CHAR = 4.9
export function tableSvg(heads: string[], lines: SheetLine[], shown: SheetLine[], w: number, top: number) {
  const widths = columnWidths(heads.map((h, i) => Math.max(h.length, ...lines.map((l) => l.kind === 'group' ? 0 : l.cells[i].length)) * CHAR + 10), w - 16)
  const xs = widths.map((_, i) => 8 + widths.slice(0, i).reduce((a, b) => a + b, 0))
  const cut = (s: string, i: number) => { const max = Math.max(1, Math.floor((widths[i] - 6) / CHAR)); return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s }
  const row = (cells: string[], y: number, bold = false) => cells.map((s, i) => s && `<text x="${n(xs[i] + 3)}" y="${n(y + 9.5)}" font-size="9" fill="${INK}"${bold ? ' font-weight="600"' : ''}>${e(cut(s, i))}</text>`).join('')
  return `${row(heads, top, true)}<path d="M8 ${n(top + LINE)}H${w - 8}" stroke="${INK}" stroke-width=".9"/>` + shown.map((l, i) => {
    const y = top + LINE * (i + 1)
    return (l.kind === 'group' ? `<rect x="8" y="${n(y)}" width="${w - 16}" height="${LINE}" fill="#e8eef3"/><text x="11" y="${n(y + 9.5)}" font-size="9" font-weight="600" fill="${INK}">${e(l.text)}</text>` : row(l.cells, y, l.kind === 'total')) +
      `<path d="M8 ${n(y + LINE)}H${w - 8}" stroke="#d5dee5" stroke-width=".5"/>`
  }).join('')
}
function worksheetSvg(c: SheetContext, item: SheetItem) {
  const p = c.project, w = p.drafting?.worksheets?.find((x) => x.id === item.worksheetId)
  if (!w) return `<text x="9" y="32" font-size="10" fill="${BAD}">This worksheet was removed.</text>`
  const built = buildWorksheet(c, w), lines = worksheetLines(built, w), slice = tableSlice(p.drafting?.sheets ?? [], item, lines.length)
  const foot = slice.next ? 'Continues in the next table' : slice.left ? slice.left + (slice.left === 1 ? ' row is' : ' rows are') + ' not shown. Make the table taller or add continuation sheets.' : lines.length ? '' : 'No records match this worksheet.'
  return tableSvg(built.columns.map(fieldLabel), lines, lines.slice(slice.start, slice.end), item.w, 18) +
    (foot ? `<text x="${item.w - 8}" y="${item.h - 4}" text-anchor="end" font-size="8.5" fill="${slice.left && !slice.next ? BAD : INK}">${foot}</text>` : '')
}
/** "Motor schedule, part 2" when a table runs over several frames */
function tableTitle(p: Project, item: SheetItem) {
  const name = item.title || p.drafting?.worksheets?.find((x) => x.id === item.worksheetId)?.name || 'Table'
  const part = tableSlice(p.drafting?.sheets ?? [], item, Infinity).part
  return name + (part > 1 ? ', part ' + part : '')
}

function viewSvg(c: SheetContext, item: SheetItem) {
  const { project: p, analysis, speakers } = c, legends = (p.drafting?.legends ?? []).filter((l) => item.legendIds?.includes(l.id))
  const frame = viewFrame(p, item, speakers), { section, left, top, plotW, plotH, legend } = frame
  const plot = plotSvg(frame.project, analysis, { kind: frame.kind, width: plotW + legend, height: plotH, labels: item.labels ?? true, legend: !!legend, spl: false,
    objectLabels: legends.length ? (o) => labelsFor(c, legends, o) : undefined, underlays: item.references, view: { cx: frame.cx, cy: frame.cy, scale: frame.scale, flip: frame.flip } }, speakers)
  const cuts = section ? frame.project.objects.flatMap((o) => cutOutlines(o, section, speakers)).map((outline) =>
    `<polygon points="${outline.map((q) => frame.viewToSheet(q).map(n).join(',')).join(' ')}" fill="${INK}" fill-opacity=".14" stroke="${INK}" stroke-width="1.8"/>`).join('') : ''
  let missing = 0
  const marks = (item.marks ?? []).map((mark) => markSvg(c, frame, mark, anchorPosition(p, mark.from) && (mark.kind !== 'dimension' || anchorPosition(p, mark.to)) ? 0 : missing++)).join('')
  return `<g transform="translate(${n(left)} ${n(top)})">${plot}</g>${frame.area ? `<rect x="${n(left)}" y="${n(top)}" width="${n(plotW)}" height="${n(plotH)}" fill="none" stroke="#8fa3b5" stroke-width=".8"/>` : ''}${cuts}${item.sectionMarks === false ? '' : sectionLines(p, frame, item.sectionId)}${marks}
  ${frame.clipped ? `<text x="${item.w - 8}" y="${item.h - 6}" text-anchor="end" font-size="9" fill="${BAD}" ${halo}>Drawing continues outside this frame</text>` : ''}`
}

export function drawingSheetSvg(project: Project, analysis: Analysis, sheet: DrawingSheet, speakers: SpeakerType[], full = project) {
  const context = sheetContext(project, analysis, speakers, full)
  const render = (item: SheetItem) => {
    const w = Math.max(30, item.w), h = Math.max(24, item.h)
    let contents = ''
    if (item.kind === 'view') contents = viewSvg(context, item)
    else if (item.kind === 'worksheet') contents = worksheetSvg(context, item)
    else if (item.kind === 'position') contents = positionSvg(context, item)
    else {
      const text = (item.kind === 'dimension' ? drawingDimension(project, item) : item.text || item.title || '').slice(0, 350)
      const step = Math.max(10, Math.floor((w - 14) / 6.4))
      const lines = text.match(new RegExp('.{1,' + step + '}(?:\\s|$)|.{1,' + step + '}', 'g')) ?? []
      const y = item.kind === 'dimension' ? 27 : 17
      contents = (item.kind === 'dimension' ? `<path d="M8 16H${w - 8}M8 11v10M${w - 8} 11v10" fill="none" stroke="#33485e"/>`
        : item.kind === 'callout' ? '<path d="M6 26l15 -9h14" stroke="#33485e" fill="none"/>' : '') +
        lines.map((line, i) => `<text x="${item.kind === 'callout' ? 39 : 8}" y="${y + i * 13}" font-size="11" fill="${INK}">${e(line)}</text>`).join('')
    }
    return `<svg data-sheet-item="${e(item.id)}" x="${item.x}" y="${item.y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="cursor:move;overflow:hidden">
    <rect width="${w}" height="${h}" fill="white" stroke="#cad6df"/>
    ${contents}${item.kind === 'worksheet' ? `<text x="9" y="13" fill="${INK}" font-weight="600">${e(tableTitle(project, item))}</text>` : ''}${item.kind === 'view' || item.kind === 'position' ? `<rect width="${w}" height="17.5" fill="white"/><text x="9" y="13" fill="${INK}" font-weight="600">${e(item.title ?? '')}</text><text x="${w - 8}" y="13" text-anchor="end" font-size="10" fill="${INK}">${e(scaleText(project, item))}</text>` : ''}</svg>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_SIZE.w} ${SHEET_SIZE.h}" style="display:block;width:100%;background:white;touch-action:none" role="img" aria-label="${e(sheet.name)}" font-family="system-ui,sans-serif" font-size="11">
  <rect class="sheet-bg" width="100%" height="100%" fill="#edf2f6"/>${sheet.items.map(render).join('')}</svg>`
}
