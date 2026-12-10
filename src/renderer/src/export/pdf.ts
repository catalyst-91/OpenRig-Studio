import { hiddenPaperworkObjects, paperworkProject } from './paperworkVisibility'
import { hardwareSchedule } from '../engine/hardwareSchedule'
import { hardwareScheduleSheets } from './hardwareSchedule'
import { connectionDetailPages } from './connectionDetails'
import { stageBoxPages } from './stageBoxPatch'
import { drawingSheetSvg } from './drawingSheet'
import { SHEET_SIZE } from '../engine/drawingSheets'
import { sheetPaper, sheetScaleText, sheetUnitMm, type Paper } from '../engine/viewports'
import { editedSchematicReport } from './schematicPage'
import { signalReport } from './signalReport'
import { powerLinePage, table } from './fieldReports'
import { splBandLabel } from '../engine/splBands'
import type { PaperworkPage } from '../lib/paperwork'
import type { Project, SpeakerType } from '../lib/types'
import type { Analysis } from '../engine/analysis'
import { plotSvg } from './plot'
import { projectionReport } from './projectionReport'
import { ledBuildReport, ledCablingReport } from './ledReports'
import {
  PRINT_CSS, bridleReport, hoistReport, powerPlanReport, rigHardwareReport, instrumentSchedule, patchReport, speakerReport, titleBlockHtml, trussReport, warningsReport, weightSummary
} from './reports'

export type PageId =
  | 'lighting' | 'rigging' | 'audio' | 'audio-spl' | 'front' | 'side'
  | '3d-current' | '3d-iso' | '3d-front' | '3d-top'
  | 'schedule' | 'hoists' | 'rigstack' | 'hardware-schedule' | 'truss' | 'bridles' | 'speakers' | 'patch' | 'weights' | 'power' | 'led-build' | 'led-data' | 'led-power' | 'projection' | 'warnings' | 'power-line' | 'data-sources' | 'signal-schematic' | 'stagebox-outs' | 'connection-details' | 'camera' | 'custom-drawings'

export const PAGES: { id: PageId; title: string; group: 'Drawings' | '3D views' | 'Paperwork'; needs?: 'led' | 'projection' | 'speaker' | 'custom-drawings' | 'stagebox' | 'connections' | 'hardware' }[] = [
  { id: 'custom-drawings', title: 'Custom Drawing Sheets', group: 'Drawings', needs: 'custom-drawings' },
  { id: 'lighting', title: 'Lighting Plot', group: 'Drawings' },
  { id: 'rigging', title: 'Rigging Plot', group: 'Drawings' },
  { id: 'audio', title: 'Audio / PA Plan', group: 'Drawings' },
  { id: 'camera', title: 'Broadcast Camera Plan', group: 'Drawings' },
  { id: 'audio-spl', title: 'Audience SPL Map', group: 'Drawings', needs: 'speaker' },
  { id: 'front', title: 'Front Elevation', group: 'Drawings' },
  { id: 'side', title: 'Side Elevation', group: 'Drawings' },
  { id: '3d-current', title: '3D View – Current Camera', group: '3D views' },
  { id: '3d-iso', title: '3D View – Isometric', group: '3D views' },
  { id: '3d-front', title: '3D View – Front', group: '3D views' },
  { id: '3d-top', title: '3D View – Top', group: '3D views' },
  { id: 'schedule', title: 'Instrument Schedule', group: 'Paperwork' },
  { id: 'hoists', title: 'Hoist & Rig Point Report', group: 'Paperwork' },
  { id: 'rigstack', title: 'Motors, Chain & Attachments', group: 'Paperwork' },
  { id: 'hardware-schedule', title: 'Rigging Hardware Schedule', group: 'Paperwork', needs: 'hardware' },
  { id: 'connection-details', title: 'Connection Detail Sheets', group: 'Paperwork', needs: 'connections' },
  { id: 'truss', title: 'Truss Structural Report', group: 'Paperwork' },
  { id: 'bridles', title: 'Bridle & Steel Report', group: 'Paperwork' },
  { id: 'speakers', title: 'Speaker Array Report', group: 'Paperwork' },
  { id: 'patch', title: 'DMX Patch', group: 'Paperwork' },
  { id: 'weights', title: 'Weight Summary', group: 'Paperwork' },
  { id: 'power-line', title: 'Power Single-Line Schedule', group: 'Paperwork' },
  { id: 'stagebox-outs', title: 'Stagebox Patch Outs', group: 'Paperwork', needs: 'stagebox' },
  { id: 'signal-schematic', title: 'Signal Schematic', group: 'Paperwork' },
  { id: 'data-sources', title: 'Equipment Data Sources', group: 'Paperwork' },
  { id: 'power', title: 'Power Plan', group: 'Paperwork' },
  { id: 'led-build', title: 'LED Wall Build & Rigging', group: 'Paperwork', needs: 'led' },
  { id: 'led-data', title: 'LED Data Cabling', group: 'Paperwork', needs: 'led' },
  { id: 'led-power', title: 'LED Power Cabling', group: 'Paperwork', needs: 'led' },
  { id: 'projection', title: 'Projection Plan', group: 'Paperwork', needs: 'projection' },
  { id: 'warnings', title: 'Checks & Warnings', group: 'Paperwork' }
]

/** images: dataURLs for 3D pages, captured by the caller. */
export function buildPdfHtml(project: Project, analysis: Analysis, pages: PageId[], images: Partial<Record<PageId, string>>, user: SpeakerType[], attachments: PaperworkPage[] = [], paper: Paper = 'A3') {
  const hidden = hiddenPaperworkObjects(project)
  const p = paperworkProject(project, hidden)
  const a = hidden.size ? { ...analysis, warnings: analysis.warnings.filter((warning) => !warning.id || !hidden.has(warning.id)) } : analysis
  const side = p.titleBlock.template === 'sidebar' || (p.titleBlock.template === 'custom' && p.titleBlock.custom.placement === 'right')
  const W = side ? 1280 : 1500, H = side ? 980 : 830
  const body = (id: PageId): string => {
    switch (id) {
      case 'audio-spl':
        return `<div class="drawing">${plotSvg(p, a, { kind: 'audio', width: W, height: H, labels: true, legend: true, spl: true }, user)}</div>`
      case 'lighting':
      case 'rigging':
      case 'camera':
      case 'audio':
      case 'front':
      case 'side':
        return `<div class="drawing">${plotSvg(p, a, { kind: id, width: W, height: H, labels: true, legend: true, spl: false }, user)}</div>`
      case '3d-current':
      case '3d-iso':
      case '3d-front':
      case '3d-top':
        return images[id] ? `<div class="drawing"><img src="${images[id]}"/></div>` : '<p>3D view unavailable.</p>'
      case 'schedule':
        return instrumentSchedule(p)
      case 'hoists':
        return hoistReport(p, a)
      case 'truss':
        return trussReport(p, a)
      case 'bridles':
        return bridleReport(p, a)
      case 'speakers':
        return speakerReport(p, user)
      case 'patch':
        return patchReport(p)
      case 'weights':
        return weightSummary(p, a, user)
      case 'signal-schematic':
        return signalReport(p)
      case 'power-line':
        return powerLinePage(project).body
      case 'data-sources':
        return table(['Object', 'Document', 'Revision', 'Review'], p.objects.filter((o) => o.kind !== 'focus').map((o) => {
          const record = p.fieldWork?.sources?.[o.id]
          const attachment = p.paperwork?.find((file) => file.id === record?.attachmentId)
          return [o.name, [record?.url, attachment?.name].filter(Boolean).join(' · '), record?.revision,
            record?.verified && (attachment || record.url) ? 'Verified for project' : 'Unverified']
        }))
      case 'power':
        return powerPlanReport(project, hidden)
      case 'rigstack':
        return rigHardwareReport(p, a)
      case 'projection':
        return projectionReport(p)
      case 'led-build':
        return ledBuildReport(p)
      case 'led-data':
        return ledCablingReport(p, 'data')
      case 'led-power':
        return ledCablingReport(p, 'power')
      case 'hardware-schedule':
      case 'connection-details':
      case 'stagebox-outs':
      case 'custom-drawings':
        return ''
      case 'warnings':
        return warningsReport(a)
    }
  }
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const sheets = pages.flatMap((id): { title: string; heading: string; contents: string; isTable: boolean; scale?: string }[] => {
    const meta = PAGES.find((x) => x.id === id)!
    if (id === 'custom-drawings') return (p.drafting?.sheets ?? []).map((sheet) => ({
      title: sheet.name, heading: escape(sheet.name), isTable: false, scale: sheetScaleText(p, sheet),
      // on its own paper size a sheet prints at a fixed size, so its scales hold
      contents: paper === sheetPaper(p) ? '<div class="sheet-exact" style="width:' + (sheetUnitMm(p) * SHEET_SIZE.w).toFixed(2) + 'mm">' + drawingSheetSvg(p, a, sheet, user, project) + '</div>'
        : '<div class="drawing">' + drawingSheetSvg(p, a, sheet, user, project) + '</div>'
    }))
    if (id === 'connection-details') return connectionDetailPages(p, a).map((page) => ({
      title: page.title, heading: escape(page.title), contents: page.body, isTable: true
    }))
    if (id === 'hardware-schedule') return hardwareScheduleSheets(hardwareSchedule(p, a)).map((page) => ({
      title: page.title, heading: escape(page.title), contents: page.body, isTable: true
    }))
    if (id === 'stagebox-outs') return stageBoxPages(p).map((page) => ({ title: page.title, heading: escape(page.title), contents: page.body, isTable: true }))
    const layouts = p.preview?.schematics ?? []
    if (id === 'signal-schematic' && layouts.length) return layouts.map((page) => ({
      title: page.title, heading: escape(page.title), contents: editedSchematicReport(p, page), isTable: true
    }))
    const title = id === 'audio-spl' ? meta.title + ' · ' + splBandLabel(p.settings.audio?.splFreq ?? 'broadband') : meta.title
    return [{ title, heading: meta.title, contents: body(id), isTable: meta.group === 'Paperwork' }]
  })
  const total = sheets.length + attachments.length
  const html = sheets.map(({ title, heading, contents, isTable, scale }, i) => {
    const tb = titleBlockHtml(scale ? { ...p.titleBlock, values: { ...p.titleBlock.values, scale } } : p.titleBlock, title, `${i + 1} of ${total}`)
    return `<section class="page${side ? ' side' : ''}"><div class="page-body">${isTable ? '<h1>' + heading + '</h1>' : ''}${contents}${hidden.size && isTable ? '<p class="note">Some objects are omitted from this PDF. Structural and electrical totals include their loads.</p>' : ''}</div>${tb}</section>`
  }).join('')
  const imported = attachments.map((item, index) => {
    const block = titleBlockHtml(p.titleBlock, item.name, (sheets.length + index + 1) + ' of ' + total)
    const image = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(item.image) ? item.image : ''
    const caption = '<div style="font-size:9pt">' + escape(item.name) +
      (item.total > 1 ? ' · source page ' + item.page + ' of ' + item.total : '') + '</div>'
    return `<section class="page${side ? ' side' : ''}"><div class="page-body">${caption}<div class="drawing"><img src="${image}" alt="Imported drawing"/></div></div>${block}</section>`
  }).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(p.name)}</title><style>${paper === 'A4' ? PRINT_CSS.replace('size: A3 landscape', 'size: A4 landscape').replace('height: 277mm', 'height: 190mm') : PRINT_CSS}</style></head><body>${html}${imported}</body></html>`
}
