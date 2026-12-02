import { describe, expect, it } from 'vitest'
import { detectRoom, polygonArea, regionAround, simplifyClosed, surroundingSpaces, type InkMask } from '../src/renderer/src/engine/roomOutline'

function canvas(w: number, h: number) {
  const data = new Uint8Array(w * h)
  const rect = (x0: number, y0: number, x1: number, y1: number, t = 1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (x - x0 < t || x1 - x < t || y - y0 < t || y1 - y < t) data[y * w + x] = 1
    }
  }
  const fill = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * w + x] = 1 }
  const clear = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * w + x] = 0 }
  return { mask: { w, h, data } as InkMask, rect, fill, clear }
}

describe('room outline', () => {
  it('finds a walled room inside the sheet border, bridging a door and ignoring seats', () => {
    const c = canvas(400, 300)
    c.rect(5, 5, 394, 294) // sheet border
    c.rect(100, 60, 300, 240, 4) // room walls
    c.clear(190, 236, 210, 240) // a door in the bottom wall
    for (let r = 0; r < 6; r++) for (let s = 0; s < 10; s++) c.fill(130 + s * 14, 120 + r * 16, 138 + s * 14, 126 + r * 16) // seats
    const seats = [{ x: 200, y: 160 }]
    const room = detectRoom(c.mask, [{ x: 200, y: 100 }, { x: 50, y: 50 }], seats, { closePx: 8 })
    expect(room).not.toBeNull()
    const { x0, y0, x1, y1 } = room!.bbox
    expect(Math.abs(x0 - 104)).toBeLessThan(4)
    expect(Math.abs(x1 - 296)).toBeLessThan(4)
    expect(Math.abs(y0 - 64)).toBeLessThan(4)
    expect(Math.abs(y1 - 236)).toBeLessThan(14) // the bridged door bulges slightly
    expect(room!.outline.length).toBeLessThan(16) // a near-rectangle, not a staircase
    expect(Math.abs(polygonArea(room!.outline))).toBeGreaterThan(192 * 172 * 0.92)
  })

  it('rejects regions that leak to the edge of the page', () => {
    const c = canvas(200, 160)
    c.rect(40, 40, 160, 120, 2)
    c.clear(90, 118, 130, 120) // a 40 px opening: too wide to bridge with an 8 px radius
    expect(regionAround(c.mask, { x: 100, y: 80 }, { closePx: 8 })).toBeNull()
  })

  it('traces a stage platform with a small closing radius', () => {
    const c = canvas(300, 200)
    c.rect(20, 20, 280, 180, 2)
    c.rect(100, 30, 200, 80, 1) // stage outline inside the room
    const stage = regionAround(c.mask, { x: 150, y: 50 }, { closePx: 2 })
    expect(stage).not.toBeNull()
    expect(Math.abs(stage!.bbox.x1 - stage!.bbox.x0 - 98)).toBeLessThan(4)
    expect(Math.abs(stage!.bbox.y1 - stage!.bbox.y0 - 48)).toBeLessThan(4)
  })

  it('simplifies a closed staircase to its corners', () => {
    const pts = [] as { x: number; y: number }[]
    for (let x = 0; x < 50; x++) pts.push({ x, y: 0 })
    for (let y = 0; y < 30; y++) pts.push({ x: 50, y })
    for (let x = 50; x > 0; x--) pts.push({ x, y: 30 })
    for (let y = 30; y > 0; y--) pts.push({ x: 0, y })
    expect(simplifyClosed(pts, 1).length).toBe(4)
  })

  it('finds the corridor ring around a room even where it opens onto a foyer', () => {
    const c = canvas(400, 300)
    c.rect(100, 80, 300, 220, 3) // hall
    c.rect(70, 50, 330, 250, 3) // outer building wall, corridor 27 px wide
    c.clear(192, 247, 208, 250) // an entrance in the outer wall (double doors)
    const room = regionAround(c.mask, { x: 200, y: 150 }, { closePx: 4 })!
    const spaces = surroundingSpaces(c.mask, [room.fill!], room.bbox, { outsidePx: 10, insidePx: 3, marginPx: 60, minAreaPx: 400, tolerancePx: 2 })
    expect(spaces.length).toBe(1)
    const s = spaces[0]
    expect(s.bbox.x0).toBeLessThan(80)
    expect(s.bbox.x1).toBeGreaterThan(320)
    expect(s.areaPx).toBeGreaterThan(260 * 200 - 200 * 140 - 3000)
  })
})
