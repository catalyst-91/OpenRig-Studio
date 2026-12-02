import { describe, expect, it } from 'vitest'
import { classifyHoles } from '../src/renderer/src/engine/seatDetect'

describe('furniture read from enclosed spaces', () => {
  it('does not read a block of stage deck panels as tables', () => {
    const ppm = 20, w = 300, h = 300, ink = new Uint8Array(w * h)
    const rect = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x - x0 < 2 || x1 - x < 2 || y - y0 < 2 || y1 - y < 2) ink[y * w + x] = 1
    }
    // 2 x 4 panels of 1 x 2 m, sharing their edges
    for (let c = 0; c < 2; c++) for (let r = 0; r < 4; r++) rect(60 + c * 20, 40 + r * 40, 80 + c * 20, 80 + r * 40)
    expect(classifyHoles(ink, w, h, ppm).filter((o) => o.kind === 'table')).toHaveLength(0)
  })
})
