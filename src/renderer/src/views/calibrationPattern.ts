export function drawCalibrationPattern(ctx: CanvasRenderingContext2D, number: number, width: number, height: number) {
  const unit = Math.min(width, height)
  ctx.fillStyle = '#101925'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#43b4fd'
  ctx.lineWidth = Math.max(1, unit / 240)
  ctx.beginPath()
  for (let i = 1; i < 10; i++) {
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

export function calibrationAtlas(columns: number, rows: number) {
  const canvas = document.createElement('canvas')
  const w = 192, h = 108
  canvas.width = w * columns
  canvas.height = h * rows
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < columns * rows; i++) {
    ctx.save()
    ctx.translate((i % columns) * w, Math.floor(i / columns) * h)
    drawCalibrationPattern(ctx, i + 1, w, h)
    ctx.restore()
  }
  return canvas
}
