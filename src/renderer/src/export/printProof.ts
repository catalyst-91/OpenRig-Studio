import type { Analysis } from '../engine/analysis'
import type { Project, SpeakerType } from '../lib/types'
import { bounds, plotSvg, type PlotKind } from './plot'
import { PRINT_CSS, titleBlockHtml } from './reports'

export function printProof(p: Project, a: Analysis, speakers: SpeakerType[], kind: PlotKind, size: 'A3' | 'A4', denominator: number) {
  const side = p.titleBlock.template === 'sidebar' || (p.titleBlock.template === 'custom' && p.titleBlock.custom.placement === 'right')
  const [pageW, pageH] = size === 'A3' ? [420, 297] : [297, 210]
  const titleHeight = p.titleBlock.template === 'custom' ? 13 * p.titleBlock.custom.rows : p.titleBlock.template === 'strip' ? 24 : 57
  const w = pageW - 24 - (side ? 74 : 0)
  const h = pageH - 46 - (side ? 0 : titleHeight)
  const area = bounds(p, kind)
  const minScale = h > 0 ? Math.ceil(Math.max((area.maxX - area.minX) * 1000 / w, (area.maxY - area.minY) * 1000 / h)) : Infinity
  if (!Number.isInteger(denominator) || denominator < 1 || denominator < minScale) return { minScale, w, h }
  const px = 96 / 25.4
  const plot = plotSvg(p, a, { kind, width: w * px, height: h * px, labels: true, legend: false, spl: false, scaleDenominator: denominator }, speakers)
  const title = kind[0].toUpperCase() + kind.slice(1) + ' plot · 1:' + denominator
  const tb = titleBlockHtml({ ...p.titleBlock, values: { ...p.titleBlock.values, scale: '1:' + denominator } }, title, '1')
  const css = `@page{size:${size} landscape;margin:8mm}.proof{display:flex;flex-direction:${side ? 'row' : 'column'};gap:2mm}.proof-main{flex:none}.scale-drawing>svg{display:block;width:${w}mm;height:${h}mm;max-width:none;max-height:none}.proof>.tb{min-width:0}.proof h1{font-size:12pt;margin:0 0 2mm}.proof p{margin:1mm 0 0}.proof .tb-v{overflow-wrap:anywhere}`
  const ruler = '<svg xmlns="http://www.w3.org/2000/svg" width="105mm" height="5mm" viewBox="0 0 105 5"><path d="M2 0v5m0-2.5h100m0-2.5v5" stroke="black" stroke-width=".3" fill="none"/></svg>'
  return { minScale, w, h, html: `<!doctype html><meta charset="utf-8"><style>${PRINT_CSS}${css}</style><section class="proof"><div class="proof-main"><h1>${title}</h1><div class="scale-drawing">${plot}</div>${ruler}<p>100 mm calibration line. Print at Actual Size / 100% and measure between the end ticks.</p></div>${tb}</section>` }
}
