import { SCREEN_ATTACHMENTS } from '../engine/projectionMount'
import { projectionPlan, projectionSurface } from '../engine/projection'
import type { Project, BoxObj } from '../lib/types'

export const projectionScreens = (p: Project) =>
  p.objects.filter((o): o is BoxObj => o.kind === 'box' && !!o.projection)

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const m = (n: number) => n.toFixed(3) + ' m'

export function projectionReport(project: Project) {
  const headings = ['Target', 'Projector / lens', 'Throw / range', 'Image per projector', 'Blend H / V', 'Lens spacing H / V', 'Canvas']
  const rows = projectionScreens(project).map((screen) => {
    const config = screen.projection!
    const surface = projectionSurface(screen.size, config)
    const plan = projectionPlan(surface.width, surface.height, config)
    if (!plan) return '<tr><td>' + escapeHtml(screen.name) + '</td><td colspan="6">Invalid projection dimensions or lens range</td></tr>'
    const cells = [
      screen.name + ' · ' + (surface.overhead ? 'Overhead' : config.rear && !config.surface ? 'Rear' : 'Front') +
        (config.screenMount && !config.surface ? ' · ' + config.screenMount.kind + ' · ' + config.screenMount.count + ' × ' + SCREEN_ATTACHMENTS[config.screenMount.attachment].label : ''),
      plan.tiles.length + ' × ' + plan.name + ' / ' + plan.selected.name,
      m(config.distanceM) + ' / ' + m(plan.near) + '–' + m(plan.far) + (plan.fits ? '' : ' · Out of range'),
      m(plan.tileW) + ' × ' + m(plan.tileH),
      m(plan.overlapX) + ' (' + plan.blendPxX + ' px) / ' + m(plan.overlapY) + ' (' + plan.blendPxY + ' px)',
      (config.columns > 1 ? m(plan.pitchX) : '—') + ' / ' + (config.rows > 1 ? m(plan.pitchY) : '—'),
      plan.rasterWidth + ' × ' + plan.rasterHeight + ' px before crop'
    ]
    return '<tr>' + cells.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>'
  })
  return '<p>Planning geometry for centred, perpendicular lenses. Check focus and lens distance against the manufacturer’s data.</p><table class="rep"><thead><tr>' +
    headings.map((head) => '<th>' + head + '</th>').join('') +
    '</tr></thead><tbody>' + rows.join('') + '</tbody></table>'
}
