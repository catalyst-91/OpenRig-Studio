import type { Project, SpeakerType } from '../lib/types'
import type { Analysis } from '../engine/analysis'
import { plotSvg } from './plot'
import { projectionReport } from './projectionReport'
import { ledBuildReport, ledCablingReport } from './ledReports'
import {
  PRINT_CSS, bridleReport, hoistReport, powerPlanReport, rigHardwareReport, instrumentSchedule, patchReport, speakerReport, titleBlockHtml, trussReport, warningsReport, weightSummary
} from './reports'

export type PageId =
  | 'lighting' | 'rigging' | 'audio' | 'front' | 'side'
  | '3d-current' | '3d-iso' | '3d-front' | '3d-top'
  | 'schedule' | 'hoists' | 'rigstack' | 'truss' | 'bridles' | 'speakers' | 'patch' | 'weights' | 'power' | 'led-build' | 'led-data' | 'led-power' | 'projection' | 'warnings'

export const PAGES: { id: PageId; title: string; group: 'Drawings' | '3D views' | 'Paperwork'; needs?: 'led' | 'projection' }[] = [
  { id: 'lighting', title: 'Lighting Plot', group: 'Drawings' },
  { id: 'rigging', title: 'Rigging Plot', group: 'Drawings' },
  { id: 'audio', title: 'Audio / PA Plan', group: 'Drawings' },
  { id: 'front', title: 'Front Elevation', group: 'Drawings' },
  { id: 'side', title: 'Side Elevation', group: 'Drawings' },
  { id: '3d-current', title: '3D View – Current Camera', group: '3D views' },
  { id: '3d-iso', title: '3D View – Isometric', group: '3D views' },
  { id: '3d-front', title: '3D View – Front', group: '3D views' },
  { id: '3d-top', title: '3D View – Top', group: '3D views' },
  { id: 'schedule', title: 'Instrument Schedule', group: 'Paperwork' },
  { id: 'hoists', title: 'Hoist & Rig Point Report', group: 'Paperwork' },
  { id: 'rigstack', title: 'Motors, Chain & Attachments', group: 'Paperwork' },
  { id: 'truss', title: 'Truss Structural Report', group: 'Paperwork' },
  { id: 'bridles', title: 'Bridle & Steel Report', group: 'Paperwork' },
  { id: 'speakers', title: 'Speaker Array Report', group: 'Paperwork' },
  { id: 'patch', title: 'DMX Patch', group: 'Paperwork' },
  { id: 'weights', title: 'Weight Summary', group: 'Paperwork' },
  { id: 'power', title: 'Power Plan', group: 'Paperwork' },
  { id: 'led-build', title: 'LED Wall Build & Rigging', group: 'Paperwork', needs: 'led' },
  { id: 'led-data', title: 'LED Data Cabling', group: 'Paperwork', needs: 'led' },
  { id: 'led-power', title: 'LED Power Cabling', group: 'Paperwork', needs: 'led' },
  { id: 'projection', title: 'Projection Plan', group: 'Paperwork', needs: 'projection' },
  { id: 'warnings', title: 'Checks & Warnings', group: 'Paperwork' }
]

/** images: dataURLs for 3D pages, captured by the caller. */
export function buildPdfHtml(p: Project, a: Analysis, pages: PageId[], images: Partial<Record<PageId, string>>, user: SpeakerType[]) {
  const side = p.titleBlock.template === 'sidebar' || (p.titleBlock.template === 'custom' && p.titleBlock.custom.placement === 'right')
  const W = side ? 1280 : 1500, H = side ? 980 : 830
  const body = (id: PageId): string => {
    switch (id) {
      case 'lighting':
      case 'rigging':
      case 'audio':
      case 'front':
      case 'side':
        return `<div class="drawing">${plotSvg(p, a, { kind: id, width: W, height: H, labels: true, legend: true }, user)}</div>`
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
      case 'power':
        return powerPlanReport(p)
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
      case 'warnings':
        return warningsReport(a)
    }
  }
  const html = pages
    .map((id, i) => {
      const meta = PAGES.find((x) => x.id === id)!
      const tb = titleBlockHtml(p.titleBlock, meta.title, `${i + 1} of ${pages.length}`)
      const isTable = meta.group === 'Paperwork'
      return `<section class="page${side ? ' side' : ''}"><div class="page-body">${isTable ? `<h1>${meta.title}</h1>` : ''}${body(id)}</div>${tb}</section>`
    })
    .join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${p.name}</title><style>${PRINT_CSS}</style></head><body>${html}</body></html>`
}
