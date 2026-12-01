import type { Vec3 } from '../lib/types'

export type ScanWall = { position: Vec3; length: number; height: number; angle: number }
export type Scan = { points: number[]; count: number; walls: ScanWall[]; size: Vec3 }

const empty = (): Scan => ({ points: [], count: 0, walls: [], size: { x: 0, y: 0, z: 0 } })
const MAX_POINTS = 90_000

export function readPointScan(text: string, format: 'xyz' | 'ply', unit: number, up: 'y' | 'z'): Scan {
  const lines = text.split(/\r?\n/)
  let start = 0, end = lines.length, columns = [0, 1, 2]
  if (format === 'ply') {
    const headerEnd = lines.findIndex((line) => line.trim() === 'end_header')
    if (lines[0]?.trim() !== 'ply' || headerEnd < 0 || !lines.slice(0, headerEnd).some((line) => /^format ascii 1\.0\s*$/.test(line)))
      throw new Error('Export the point cloud as ASCII PLY or XYZ.')
    const header = lines.slice(0, headerEnd)
    const element = header.findIndex((line) => /^element vertex \d+\s*$/.test(line))
    if (element < 0 || header.slice(0, element).some((line) => /^element /.test(line))) throw new Error('The PLY must list its vertices first.')
    const fields = header.slice(element + 1).join('\n').split(/\nelement /)[0].split('\n')
      .map((line) => /^property \S+ (\S+)$/.exec(line.trim())?.[1]).filter(Boolean)
    columns = ['x', 'y', 'z'].map((axis) => fields.indexOf(axis))
    if (columns.includes(-1)) throw new Error('The PLY vertex list needs x, y and z properties.')
    start = headerEnd + 1
    end = start + Number(header[element].trim().split(/\s+/).at(-1))
    if (end > lines.length) throw new Error('The PLY vertex list is incomplete.')
  }
  const scan = empty()
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  const stride = Math.max(1, Math.ceil((end - start) / MAX_POINTS))
  for (let i = start; i < end; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const fields = line.split(/[\s,]+/)
    const [a, b, c] = columns.map((column) => Number(fields[column]) * unit)
    if (![a, b, c].every(Number.isFinite)) {
      if (format === 'ply') throw new Error('The PLY contains an invalid vertex.')
      continue
    }
    const point = up === 'y' ? [a, -c, b] : [a, b, c]
    point.forEach((value, j) => { min[j] = Math.min(min[j], value); max[j] = Math.max(max[j], value) })
    if (scan.count % stride === 0) scan.points.push(...point)
    scan.count++
  }
  if (scan.count < 2) throw new Error('The scan needs at least two XYZ points.')
  const origin = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]]
  scan.points = scan.points.map((value, i) => value - origin[i % 3])
  scan.size = { x: max[0] - min[0], y: max[1] - min[1], z: max[2] - min[2] }
  return scan
}

export function readRoomPlan(text: string): Scan {
  const data = JSON.parse(text)
  const source = Array.isArray(data?.walls) ? data.walls : Array.isArray(data?.rooms) ? data.rooms.flatMap((room: { walls?: unknown[] }) => room?.walls ?? []) : []
  const scan = empty()
  let floor = Infinity
  for (const wall of source) {
    const dimensions = Array.isArray(wall?.dimensions) ? wall.dimensions : []
    const matrix = Array.isArray(wall?.transform) ? wall.transform.flat() : []
    const [length, height] = dimensions
    if (matrix.length !== 16 || !matrix.every(Number.isFinite) || !Number.isFinite(length) || !Number.isFinite(height) || length <= 0 || height <= 0 ||
      Math.hypot(matrix[0], matrix[2]) < .9 || Math.abs(matrix[1]) > .1) continue
    const position = { x: matrix[12], y: -matrix[14], z: matrix[13] }
    floor = Math.min(floor, position.z - height / 2)
    scan.walls.push({ position, length, height, angle: Math.atan2(-matrix[2], matrix[0]) * 180 / Math.PI })
  }
  if (!scan.walls.length) throw new Error('No usable walls found. Export RoomPlan CapturedRoom or CapturedStructure as JSON.')
  const xs: number[] = [], ys: number[] = []
  for (const wall of scan.walls) {
    const angle = wall.angle * Math.PI / 180
    const dx = Math.cos(angle) * wall.length / 2, dy = Math.sin(angle) * wall.length / 2
    xs.push(wall.position.x - dx, wall.position.x + dx)
    ys.push(wall.position.y - dy, wall.position.y + dy)
    wall.position.z -= floor
  }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  for (const wall of scan.walls) {
    wall.position.x -= (x0 + x1) / 2
    wall.position.y -= (y0 + y1) / 2
  }
  scan.size = { x: x1 - x0, y: y1 - y0, z: Math.max(...scan.walls.map((w) => w.position.z + w.height / 2)) }
  return scan
}
