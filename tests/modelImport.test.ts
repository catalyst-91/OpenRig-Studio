import { describe, expect, it } from 'vitest'
import { DOMParser } from '@xmldom/xmldom'
import { importModel } from '../src/renderer/src/library/customModels'

// the COLLADA reader uses the browser's XML parser
;(globalThis as { DOMParser?: unknown }).DOMParser ??= DOMParser

const enc = (s: string) => new TextEncoder().encode(s)
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-3)

// a 2 × 1 × 0.5 box as triangles
const V = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0], [0, 0, .5], [2, 0, .5], [2, 1, .5], [0, 1, .5]]
const F = [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 3, 7], [0, 7, 4]]

describe('3D model import', () => {
  it('reads STL in millimetres, Z up', async () => {
    const mm = (v: number[]) => v.map((x) => x * 1000).join(' ')
    const stl = 'solid box\n' + F.map((f) => `facet normal 0 0 1\nouter loop\n${f.map((i) => 'vertex ' + mm(V[i])).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid box\n'
    const a = await importModel({ name: 'box.stl', data: enc(stl) }, 's1')
    near(a.size.x, 2); near(a.size.y, 1); near(a.size.z, 0.5)
    expect(a.format).toBe('stl')
  })
  it('reads COLLADA with its unit and Y-up axis', async () => {
    // drawn in centimetres, Y up: 200 wide, 50 tall, 100 deep
    const pts = V.map(([x, y, z]) => [x * 100, z * 100, y * 100]).flat().join(' ')
    const idx = F.flat().join(' ')
    const dae = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit meter="0.01" name="centimeter"/><up_axis>Y_UP</up_axis></asset>
<library_geometries><geometry id="g"><mesh>
<source id="p"><float_array id="pa" count="24">${pts}</float_array><technique_common><accessor source="#pa" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
<triangles count="12"><input semantic="VERTEX" source="#v" offset="0"/><p>${idx}</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="s"><node id="n"><instance_geometry url="#g"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#s"/></scene></COLLADA>`
    const a = await importModel({ name: 'box.dae', data: enc(dae) }, 'd1')
    near(a.size.x, 2); near(a.size.y, 1); near(a.size.z, 0.5)
  })
  it('rejects unknown formats', async () => {
    await expect(importModel({ name: 'a.skp', data: enc('x') }, 'x')).rejects.toThrow(/GLB, OBJ, FBX/)
  })
})
