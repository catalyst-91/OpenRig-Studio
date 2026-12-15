import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { unpackDropboxProject } from '../src/main/unpackProject'
import { resolveHandoverPaths } from '../src/renderer/src/engine/handoverPaths'
import { makeDropboxPackage } from '../src/renderer/src/export/projectPackage'
import { makeBox, makeFixture, newProject } from '../src/renderer/src/lib/store'

it('restores linked media, drawing sources and fixture profiles beside the portable show', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'openrig-package-test-'))
  try {
    const project = newProject()
    const pos = { x: 0, y: 0, z: 0 }
    const screen = makeBox('Screen', pos, { x: 2, y: 1, z: 1 }, 'screen', '#222222', 'Video')
    const video = join(root, 'video.mp4')
    const gdtf = join(root, 'fixture.gdtf')
    const drawing = join(root, 'drawing.dxf')
    screen.media = { kind: 'video', path: video }
    const type = Object.values(project.fixtureTypes)[0]
    type.gdtfPath = gdtf
    project.objects.push(screen, makeFixture(project, type.id, pos))
    project.underlays.push({
      id: 'drawing', name: 'Drawing', kind: 'dxf', offset: { x: 0, y: 0 }, rotation: 0, z: 0,
      link: { path: drawing, name: 'Drawing', hash: 'hash', readAt: '2026-12-15' },
    })
    const source = new Map([[video, 'video bytes'], [gdtf, 'GDTF bytes'], [drawing, 'DXF bytes']])
    const readAsset = async (path: string) => {
      const data = source.get(path)
      if (!data) throw new Error('Missing asset')
      return new TextEncoder().encode(data)
    }
    const packageBytes = await makeDropboxPackage(project, [], readAsset)
    const target = await unpackDropboxProject(packageBytes, root)
    const restored = JSON.parse(new TextDecoder().decode(target.bytes)) as typeof project
    resolveHandoverPaths(restored, target.path)
    const restoredScreen = restored.objects.find((o) => o.id === screen.id)
    expect(restoredScreen?.kind).toBe('box')
    if (restoredScreen?.kind !== 'box') throw new Error('Missing screen')
    expect(await fs.readFile(restoredScreen.media!.path!, 'utf8')).toBe('video bytes')
    expect(await fs.readFile(restored.fixtureTypes[type.id].gdtfPath!, 'utf8')).toBe('GDTF bytes')
    expect(await fs.readFile(restored.underlays[0].link!.path, 'utf8')).toBe('DXF bytes')
    expect(screen.media?.path).toBe(video)
    source.delete(video)
    await expect(makeDropboxPackage(project, [], readAsset)).rejects.toThrow('video.mp4')
    const archive = await JSZip.loadAsync(packageBytes)
    archive.file('../escape.txt', 'outside')
    await expect(unpackDropboxProject(await archive.generateAsync({ type: 'uint8array' }), root)).rejects.toThrow('project package')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
