import { exportMVR, importMVR, placeholderGdtf } from '../src/renderer/src/export/console'
import { channelMap, clearProg, lookFromDmx, setProg, useDmx } from '../src/renderer/src/lib/dmx'
import { makeFixture, newProject } from '../src/renderer/src/lib/store'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { fixtureEmitters } from '../src/renderer/src/library/fixtureEmitters'
import { parseGdtf } from '../src/renderer/src/library/gdtf'

it('expands referenced GDTF beams by active mode, retaining lens spacing and direction', async () => {
  const zip = new JSZip()
  zip.file('description.xml', `
    <GDTF><FixtureType Name="Twin bar" Manufacturer="Test" FixtureTypeID="id">
      <Geometries>
        <Geometry Name="Twin"><Axis Name="Head">
          <GeometryReference Name="Left" Geometry="Pixel" Position="{1,0,0,-0.3}{0,1,0,0}{0,0,1,0}{0,0,0,1}"/>
          <GeometryReference Name="Right" Geometry="Pixel" Position="{1,0,0,0.3}{0,0,-1,0}{0,1,0,0}{0,0,0,1}"/>
        </Axis></Geometry>
        <Geometry Name="Pixel"><Beam Name="Lens" BeamRadius="0.03"/></Geometry>
        <Geometry Name="Face"><Beam Name="Surface" BeamType="Glow"/></Geometry>
      </Geometries>
      <DMXModes><DMXMode Name="Twin mode" Geometry="Twin"/><DMXMode Name="Glow mode" Geometry="Face"/></DMXModes>
    </FixtureType></GDTF>`)
  const type = await parseGdtf(await zip.generateAsync({ type: 'uint8array' }))
  const emitters = fixtureEmitters(type, 'Twin mode')
  expect(emitters.map((beam) => beam.offset.x)).toEqual([-.3, .3])
  expect(emitters[0].radius).toBe(.03)
  expect(emitters[1].direction?.y).toBe(1)
  expect(fixtureEmitters(type, 'Glow mode')).toMatchObject([{ glowOnly: true }])
})

it('shows 12 separate lenses for older SURF12X60 profiles', async () => {
  const zip = new JSZip()
  zip.file('description.xml', '<GDTF><FixtureType Name="SURF12X60" Manufacturer="Event Lighting"/></GDTF>')
  const { emitterGeometry: _, ...oldProfile } = await parseGdtf(await zip.generateAsync({ type: 'uint8array' }))
  const lenses = fixtureEmitters(oldProfile, 'Default')
  expect(lenses).toHaveLength(12)
  expect(new Set(lenses.map((lens) => lens.offset.x)).size).toBe(12)
  expect(fixtureEmitters({ ...oldProfile, name: 'Single', shortName: 'Single' }, 'Default')).toHaveLength(1)
})

it('maps repeated geometry references to separate pixel channels and preserves them in MVR', async () => {
  const zip = new JSZip()
  zip.file('description.xml', `<GDTF><FixtureType Name="Twin" Manufacturer="Test" FixtureTypeID="F">
    <Geometries><Geometry Name="Body">
      <GeometryReference Name="L" Geometry="Cell"><Break DMXBreak="1" DMXOffset="2"/></GeometryReference>
      <GeometryReference Name="R" Geometry="Cell"><Break DMXBreak="1" DMXOffset="5"/></GeometryReference>
    </Geometry><Beam Name="Cell"/></Geometries>
    <DMXModes><DMXMode Name="Pixels" Geometry="Body"><DMXChannels>
      <DMXChannel DMXBreak="1" Offset="1" Geometry="Body"><LogicalChannel Attribute="Dimmer"/></DMXChannel>
      <DMXChannel DMXBreak="Overwrite" Offset="1" Geometry="Cell"><LogicalChannel Attribute="ColorAdd_R"/></DMXChannel>
      <DMXChannel DMXBreak="Overwrite" Offset="2" Geometry="Cell"><LogicalChannel Attribute="ColorAdd_G"/></DMXChannel>
      <DMXChannel DMXBreak="Overwrite" Offset="3" Geometry="Cell"><LogicalChannel Attribute="ColorAdd_B"/></DMXChannel>
    </DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`)
  const type = await parseGdtf(await zip.generateAsync({ type: 'uint8array' }))
  const map = channelMap(type, 'Pixels')
  expect(map.footprint).toBe(7)
  expect(map.roles).toEqual({ dimmer: 0 })
  expect(map.pixels.map(({ roles }) => roles)).toEqual([{ red: 1, green: 2, blue: 3 }, { red: 4, green: 5, blue: 6 }])

  const p = newProject()
  p.fixtureTypes[type.id] = type
  const f = makeFixture(p, type.id, { x: 0, y: 0, z: 1 }, { address: 10 })
  p.objects.push(f)
  useDmx.setState({ input: { 1: new Uint8Array(512) } })
  setProg(1, 10, 255)
  setProg(1, 11, 255)
  setProg(1, 16, 128)
  expect(lookFromDmx(f, type)?.pixels).toEqual([
    { color: '#ff0000', intensity: 1 }, { color: '#0000ff', intensity: 128 / 255 },
  ])
  clearProg()
  const output = await exportMVR(p, [], 'hog4')
  const imported = await importMVR(output.data, newProject())
  expect(imported.objects[0]).toMatchObject({ kind: 'fixture', address: 10, mode: 'Pixels' })
  expect(channelMap(imported.types[0], 'Pixels').pixels.map(({ roles }) => roles)).toEqual(map.pixels.map(({ roles }) => roles))
})

it('keeps all 12 RGBW addresses in the SURF12X60 56-channel mode', async () => {
  const zip = new JSZip()
  zip.file('description.xml', '<GDTF><FixtureType Name="SURF12X60" Manufacturer="Event Lighting"/></GDTF>')
  const type = await parseGdtf(await zip.generateAsync({ type: 'uint8array' }))
  type.modes = [{ name: '56CH', footprint: 56 }, { name: '18CH', footprint: 18 }]
  expect(channelMap(type, '18CH').pixels).toHaveLength(0)
  const map = channelMap(type, '56CH')
  expect(map.pixels).toHaveLength(12)
  expect(map.pixels[0].roles).toEqual({ red: 8, green: 9, blue: 10, white: 11 })
  expect(map.pixels[11].roles).toEqual({ red: 52, green: 53, blue: 54, white: 55 })
  const exported = await parseGdtf(await placeholderGdtf(type))
  expect(channelMap(exported, '56CH').pixels.map(({ roles }) => roles)).toEqual(map.pixels.map(({ roles }) => roles))
})

it('embeds the original profile bytes when exporting a fixture imported from MVR', async () => {
  const typeZip = new JSZip()
  typeZip.file('description.xml', '<GDTF><FixtureType Name="Original" Manufacturer="Test"/></GDTF>')
  typeZip.file('manufacturer-data.txt', 'retain original resources')
  const original = await typeZip.generateAsync({ type: 'uint8array' })
  const project = newProject()
  const type = await parseGdtf(original)
  project.fixtureTypes[type.id] = type
  project.objects.push(makeFixture(project, type.id, { x: 0, y: 0, z: 1 }))
  const scene = await exportMVR(project, [], 'ma3')
  const source = await JSZip.loadAsync(scene.data)
  source.file(Object.keys(source.files).find((name) => name.endsWith('.gdtf'))!, original)
  vi.stubGlobal('window', { api: {
    gdtfImport: async (_name: string, data: Uint8Array) => {
      expect(data).toEqual(original)
      return 'original.gdtf'
    },
    readFile: async () => original,
  } })
  try {
    const imported = await importMVR(await source.generateAsync({ type: 'uint8array' }), newProject())
    expect(imported.types[0].gdtfPath).toBe('original.gdtf')
    const again = newProject()
    again.objects = imported.objects
    again.fixtureTypes[imported.types[0].id] = imported.types[0]
    const exported = await JSZip.loadAsync((await exportMVR(again, [], 'ma3')).data)
    const embedded = exported.file(Object.keys(exported.files).find((name) => name.endsWith('.gdtf'))!)!
    expect(await embedded.async('uint8array')).toEqual(original)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('loads embedded fixture geometry with independent pan, tilt and beam origin', async () => {
  const { loadModel, fixtureRenderModel } = await import('../src/renderer/src/library/customModels')
  const zip = new JSZip()
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3',
      min: [0, 0, 0], max: [1, 1, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }]
  })
  const chunk = json.padEnd(Math.ceil(json.length / 4) * 4, ' ')
  const glb = Buffer.alloc(28 + chunk.length + 36)
  glb.write('glTF')
  glb.writeUInt32LE(2, 4)
  glb.writeUInt32LE(glb.length, 8)
  glb.writeUInt32LE(chunk.length, 12)
  glb.write('JSON', 16)
  glb.write(chunk, 20)
  glb.writeUInt32LE(36, 20 + chunk.length)
  glb.writeUInt32LE(0x004e4942, 24 + chunk.length)
  ;[0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => glb.writeFloatLE(value, 28 + chunk.length + index * 4))
  zip.file('models/gltf/body.glb', glb)
  zip.file('description.xml', '<GDTF><FixtureType Name="Geometry Test" Manufacturer="Test"><Models><Model Name="Body" File="body"/></Models>' +
    '<Geometries><Geometry Name="Base" Model="Body"><Axis Name="Yoke"><Axis Name="MovingHead" Model="Body">' +
    '<Beam Name="Light" Position="{1,0,0,0}{0,1,0,0}{0,0,1,-0.1}{0,0,0,1}"/></Axis></Axis></Geometry></Geometries>' +
    '<DMXModes><DMXMode Name="Main" Geometry="Base"><DMXChannels><DMXChannel Geometry="Yoke" Offset="1"><LogicalChannel Attribute="Pan"/></DMXChannel>' +
    '<DMXChannel Geometry="MovingHead" Offset="2"><LogicalChannel Attribute="Tilt"/></DMXChannel></DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>')
  const fixture = await parseGdtf(await zip.generateAsync({ type: 'uint8array' }))
  const asset = fixtureRenderModel(fixture)
  expect(asset?.embedded).toBeDefined()
  expect(fixtureRenderModel(fixture, true)).toBeUndefined()
  const { model } = await loadModel(asset!)
  expect(model.getObjectByName('Pan')?.getObjectByName('Tilt')?.getObjectByName('BeamOrigin')?.position.z).toBeCloseTo(-.1)
})
