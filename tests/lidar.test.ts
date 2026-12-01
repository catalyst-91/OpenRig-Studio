import { describe, expect, it } from 'vitest'
import { readPointScan, readRoomPlan } from '../src/renderer/src/engine/lidar'

describe('LiDAR import', () => {
  it('preserves spans in metres while aligning Y-up points to the venue floor', () => {
    const scan = readPointScan('1000 2000 3000\n5000 5000 11000', 'xyz', .001, 'y')
    expect(scan.size).toEqual({ x: 4, y: 8, z: 3 })
    expect(scan.points).toEqual([-2, 4, 0, 2, -4, 3])
  })

  it('reads reordered ASCII PLY properties and stops before mesh faces', () => {
    const scan = readPointScan('ply\nformat ascii 1.0\nelement vertex 2\nproperty float z\nproperty float x\nproperty float y\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 1 2\n3 5 8\n3 0 1 2', 'ply', 1, 'z')
    expect(scan.count).toBe(2)
    expect(scan.size).toEqual({ x: 4, y: 6, z: 3 })
  })

  it('converts RoomPlan wall dimensions and transforms into venue coordinates', () => {
    const scan = readRoomPlan(JSON.stringify({ walls: [{ dimensions: [6, 3, 0], transform: [
      [0, 0, -1, 0], [0, 1, 0, 0], [1, 0, 0, 0], [10, 4, 20, 1]
    ] }] }))
    expect(scan.walls).toEqual([{ position: { x: 0, y: 0, z: 1.5 }, height: 3, length: 6, angle: 90 }])
    expect(scan.size.y).toBe(6)
  })
})
