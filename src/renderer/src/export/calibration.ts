import JSZip from 'jszip'
import { projectorAlignment, type ProjectionConfig, type ProjectionPlan } from '../engine/projection'
import { drawCalibrationPattern } from '../views/calibrationPattern'

export async function calibrationPackage(config: ProjectionConfig, plan: ProjectionPlan, name: string) {
  const zip = new JSZip()
  const canvas = document.createElement('canvas')
  canvas.width = plan.widthPx
  canvas.height = plan.heightPx
  const pixels = canvas.width * canvas.height * plan.tiles.length
  if (!Number.isFinite(pixels) || pixels > 160_000_000) throw new Error('The calibration set is too large. Reduce the projector count or custom raster size.')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create the calibration raster.')
  const rows = ['Projector,Column,Row,Horizontal image offset (mm),Vertical image offset (mm),Mask left (%),Mask right (%),Mask top (%),Mask bottom (%)']
  for (let i = 0; i < plan.tiles.length; i++) {
    drawCalibrationPattern(ctx, i + 1, canvas.width, canvas.height, config.calibrationPattern, config.overlapX / 100, config.overlapY / 100)
    const pattern = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode the test pattern.'))))
    zip.file('P' + (i + 1) + '.png', await pattern.arrayBuffer())
    const a = projectorAlignment(config, i)
    rows.push([i + 1, i % plan.columns + 1, Math.floor(i / plan.columns) + 1,
      Math.round(a.x * 1000), Math.round(a.v * 1000), a.left * 100, a.right * 100, a.top * 100, a.bottom * 100].join(','))
  }
  zip.file('Alignment.csv', rows.join('\n'))
  zip.file('README.txt', name + '\n' + plan.name + ' / ' + plan.selected.name + '\n' +
    'Output each full-raster PNG to the matching projector, numbered from top left, across each row.\n' +
    'Alignment.csv documents planned offsets and masks. Apply these adjustments on the projector or media server.\n')
  return zip.generateAsync({ type: 'uint8array' })
}
