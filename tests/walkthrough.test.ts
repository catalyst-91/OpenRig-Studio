import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bakeScene, toUsdz, viewerTransform, viewpoints } from '../src/renderer/src/export/walkthrough'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import type { AudioSettings } from '../src/renderer/src/lib/types'

describe('walk-through', () => {
  it('bakes plain meshes on the floor at the origin, scaled, and skips shader effects and lines', () => {
    const root = new THREE.Group(); root.position.set(10, 2, -5)
    root.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 6), new THREE.MeshStandardMaterial({ color: 'red' })))
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 3)
    for (let i = 0; i < 3; i++) inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 2, 0, 0))
    root.add(inst)
    root.add(new THREE.Mesh(new THREE.ConeGeometry(1, 5), new THREE.ShaderMaterial()))
    root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(100, 0, 0)]), new THREE.LineBasicMaterial()))
    const { scene, meshes, size } = bakeScene(root, 0.5)
    expect(meshes).toBe(4)
    const box = new THREE.Box3().setFromObject(scene)
    expect(box.min.y).toBeCloseTo(0)
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0)
    expect(size.y).toBeCloseTo(1)
  })
  it('writes a USDZ (a zip) for AR Quick Look', async () => {
    const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    const data = await toUsdz(bakeScene(root).scene)
    expect(data[0]).toBe(0x50); expect(data[1]).toBe(0x4b) // "PK"
  })
  it('offers front row, back, stage and FOH viewpoints facing the right way', () => {
    const p = newProject()
    p.settings.audio = { audience: { x0: -10, x1: 10, y0: -30, y1: -5 } } as AudioSettings
    p.objects.push(makeBox('Stage', { x: 0, y: 4, z: 0.75 }, { x: 12, y: 8, z: 1.5 }, 'deck'), makeBox('FOH', { x: 0, y: -20, z: 0.3 }, { x: 4, y: 3, z: 0.6 }, 'set'))
    const v = viewpoints(p)
    expect(v.map((x) => x.id)).toEqual(['front', 'foh', 'back', 'stage'])
    expect(v[3].z).toBeCloseTo(1.5)
    // from the front row, looking upstage (+Y) is −Z in three: yaw 0
    expect(viewerTransform(v[0]).yaw).toBeCloseTo(0)
    expect(Math.abs(viewerTransform(v[3]).yaw)).toBeCloseTo(Math.PI)
  })
})
