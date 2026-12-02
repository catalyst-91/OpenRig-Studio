import { describe, expect, it } from 'vitest'
import { detectRoom, eraseDiscs, polygonArea, regionAround, simplifyClosed, surroundingSpaces, type InkMask } from '../src/renderer/src/engine/roomOutline'
import { outlineAt, squareRoom } from '../src/renderer/src/library/roomDetect'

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

describe('clicked outlines on a plan (10 px per metre)', () => {
  const sheet = { widthM: 40, heightM: 30 }
  const local = (x: number, y: number) => ({ x: x / 10 - 20, y: 15 - y / 10 })
  // a 2 x 4 block of 1 x 2 m deck panels at (60..80, 80..160); the top-right panel is open on its right side
  const deck = () => {
    const c = canvas(400, 300)
    c.rect(5, 5, 394, 294) // sheet border
    c.rect(40, 40, 360, 260, 2) // room walls
    for (let col = 0; col < 2; col++) for (let row = 0; row < 4; row++) c.rect(60 + col * 10, 80 + row * 20, 70 + col * 10, 100 + row * 20)
    c.clear(80, 82, 80, 98)
    return c
  }

  it('traces the whole deck from any panel, including one left open on a side', () => {
    const c = deck()
    for (const [x, y] of [[65, 90], [75, 130], [75, 90], [65, 150]]) {
      const o = outlineAt(c.mask, sheet, local(x, y), 'stage')
      expect(o, `click at ${x},${y}`).toBeDefined()
      expect(o!.outline).toHaveLength(4)
      const xs = o!.outline.map((p) => p.x), ys = o!.outline.map((p) => p.y)
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2, 0)
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(8, 0)
    }
  })

  it('squares a ragged room trace to the wall lines, not the sheet border', () => {
    const c = canvas(400, 300)
    c.rect(5, 5, 394, 294) // sheet border
    c.rect(40, 40, 360, 260, 2) // walls: inner faces at 42 and 358, 42 and 258
    // the trace: the room less a stage bay on the left, plus a door swing poking out of the top wall
    const fill = new Uint8Array(400 * 300)
    for (let y = 42; y <= 258; y++) for (let x = 42; x <= 358; x++) if (!(x < 90 && y > 100 && y < 200)) fill[y * 400 + x] = 1
    for (let y = 30; y < 42; y++) for (let x = 150; x <= 170; x++) fill[y * 400 + x] = 1
    let area = 0
    for (const v of fill) area += v
    const r = squareRoom(c.mask, { outline: [], areaPx: area, fill, seed: { x: 200, y: 150 }, bbox: { x0: 42, y0: 30, x1: 358, y1: 258 } }, 10)
    expect(r.outline).toHaveLength(4)
    expect(Math.abs(r.bbox.x0 - 42)).toBeLessThan(3)
    expect(Math.abs(r.bbox.x1 - 358)).toBeLessThan(3)
    expect(Math.abs(r.bbox.y0 - 42)).toBeLessThan(3)
    expect(Math.abs(r.bbox.y1 - 258)).toBeLessThan(3)
  })

  it('keeps long wall lines when clearing furniture', () => {
    const c = canvas(200, 100)
    c.fill(10, 50, 190, 51) // a wall
    c.fill(95, 40, 105, 45) // a chair
    const out = eraseDiscs(c.mask, [{ x: 100, y: 47 }], 8, 40)
    expect(out.data[50 * 200 + 100]).toBe(1)
    expect(out.data[42 * 200 + 100]).toBe(0)
  })
})
