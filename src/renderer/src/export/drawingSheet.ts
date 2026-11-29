import type { Analysis } from '../engine/analysis'
import { drawingDimension, SHEET_SIZE, type DrawingSheet, type SheetItem } from '../engine/drawingSheets'
import type { Project, SpeakerType } from '../lib/types'
import { escField as e } from './fieldReports'
import { plotSvg } from './plot'

export function drawingSheetSvg(project: Project, analysis: Analysis, sheet: DrawingSheet, speakers: SpeakerType[]) {
  const render = (item: SheetItem) => {
    const w = Math.max(30, item.w), h = Math.max(24, item.h)
    let contents = ''
    if (item.kind === 'view') {
      const drawing = item.detail?.length ? { ...project, objects: project.objects.filter((o) => item.detail!.includes(o.id)) } : project
      contents = `<g transform="translate(0 18)">${plotSvg(drawing, analysis, { kind: item.plot ?? 'rigging', width: Math.round(w),
        height: Math.round(Math.max(1, h - 19)), labels: item.labels ?? true, legend: item.legend && w >= 250, spl: false }, speakers)}</g>`
    } else {
      const text = (item.kind === 'dimension' ? drawingDimension(project, item) : item.text || item.title || '').slice(0, 350)
      const step = Math.max(10, Math.floor((w - 14) / 6.4))
      const lines = text.match(new RegExp('.{1,' + step + '}(?:\\s|$)|.{1,' + step + '}', 'g')) ?? []
      const y = item.kind === 'dimension' ? 27 : 17
      contents = (item.kind === 'dimension' ? `<path d="M8 16H${w - 8}M8 11v10M${w - 8} 11v10" fill="none" stroke="#33485e"/>`
        : item.kind === 'callout' ? '<path d="M6 26l15 -9h14" stroke="#33485e" fill="none"/>' : '') +
        lines.map((line, i) => `<text x="${item.kind === 'callout' ? 39 : 8}" y="${y + i * 13}" font-size="11" fill="#162637">${e(line)}</text>`).join('')
    }
    return `<svg data-sheet-item="${e(item.id)}" x="${item.x}" y="${item.y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="cursor:move;overflow:hidden">
    <rect width="${w}" height="${h}" fill="white" stroke="#cad6df"/>${item.kind === 'view' ? `<text x="9" y="13" fill="#162637" font-weight="600">${e(item.title ?? '')}</text>` : ''}
    ${contents}</svg>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_SIZE.w} ${SHEET_SIZE.h}" style="display:block;width:100%;background:white;touch-action:none" role="img" aria-label="${e(sheet.name)}" font-family="system-ui,sans-serif" font-size="11">
  <rect width="100%" height="100%" fill="#edf2f6"/>${sheet.items.map(render).join('')}</svg>`
}
