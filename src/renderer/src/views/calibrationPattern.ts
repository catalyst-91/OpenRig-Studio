import type { ProjectionConfig } from '../engine/projection'

type Pattern = NonNullable<ProjectionConfig['calibrationPattern']>

export function drawCalibrationPattern(ctx: CanvasRenderingContext2D, number: number, width: number, height: number, pattern: Pattern = 'grid', horizontal = 0, vertical = 0) {
  const unit = Math.min(width, height)
  ctx.fillStyle = '#101925'
  ctx.fillRect(0, 0, width, height)
  if (pattern === 'blend') {
    const bands = [[width * horizontal, 'x'], [height * vertical, 'y']] as const
    for (const [length, axis] of bands) {
      if (!length) continue
      const max = axis === 'x' ? width : height
      for (const side of [0, 1]) {
        const a = side ? max - length : 0
        const gradient = axis === 'x' ? ctx.createLinearGradient(a, 0, a + length, 0) : ctx.createLinearGradient(0, a, 0, a + length)
        gradient.addColorStop(side, '#e8f1ff'); gradient.addColorStop(1 - side, '#264a73')
        ctx.fillStyle = gradient
        if (axis === 'x') ctx.fillRect(a, 0, length, height)
        else ctx.fillRect(0, a, width, length)
      }
    }
  }
  ctx.strokeStyle = '#43b4fd'
  ctx.lineWidth = Math.max(1, unit / 240)
  ctx.beginPath()
  for (let i = pattern === 'crosshair' ? 5 : 1; i < 10; i += pattern === 'crosshair' ? 10 : 1) {
    ctx.moveTo(i * width / 10, 0)
    ctx.lineTo(i * width / 10, height)
    ctx.moveTo(0, i * height / 10)
    ctx.lineTo(width, i * height / 10)
  }
  ctx.stroke()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(2, unit / 100)
  ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, width - 2 * ctx.lineWidth, height - 2 * ctx.lineWidth)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(width, height)
  ctx.moveTo(width, 0)
  ctx.lineTo(0, height)
  ctx.stroke()
  ctx.fillStyle = '#101925'
  ctx.fillRect(width / 2 - unit * 0.22, height / 2 - unit * 0.14, unit * 0.44, unit * 0.28)
  ctx.font = 'bold ' + Math.round(unit * 0.19) + 'px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffffff'
  ctx.fillText('P' + number, width / 2, height / 2)
}

export function calibrationAtlas(columns: number, rows: number, pattern?: Pattern, horizontal = 0, vertical = 0) {
  const canvas = document.createElement('canvas')
  const w = 192, h = 108
  canvas.width = w * columns
  canvas.height = h * rows
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < columns * rows; i++) {
    ctx.save()
    ctx.translate((i % columns) * w, Math.floor(i / columns) * h)
    drawCalibrationPattern(ctx, i + 1, w, h, pattern, horizontal, vertical)
    ctx.restore()
  }
  return canvas
}
