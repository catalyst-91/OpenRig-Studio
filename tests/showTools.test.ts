import { afterEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import { preflight } from '../src/renderer/src/engine/preflight'
import { DEFAULT_PROJECTION, projectorAlignment } from '../src/renderer/src/engine/projection'
import { compareRevision, takeRevision } from '../src/renderer/src/engine/revisions'
import { resolveHandoverPaths } from '../src/renderer/src/engine/handoverPaths'
import { makeHandover } from '../src/renderer/src/export/handover'

afterEach(() => vi.unstubAllGlobals())

const screen = () => makeBox('Screen', { x: 0, y: 0, z: 2 }, { x: 6, y: 0.1, z: 3.75 }, 'screen')

describe('show tools', () => {
  it('links file and lens findings to the affected target', () => {
    const project = newProject()
    const target = screen()
    target.projection = { ...DEFAULT_PROJECTION, distanceM: 2 }
    target.media = { kind: 'video', path: '/missing.mp4', brightness: 1 }
    project.objects.push(target)
    const findings = preflight(project, [], new Set(['/missing.mp4']))
    expect(findings.filter((item) => item.id === target.id && item.step === 'projection').map((item) => item.text))
      .toEqual(expect.arrayContaining([expect.stringContaining('outside the throw range'), expect.stringContaining('could not be read')]))
  })

  it('keeps revisions independent of the working project and detects added and removed objects', () => {
    const project = newProject()
    const first = screen(), second = screen()
    project.objects.push(first, second)
    const fixture = { id: 'fixture-a', name: 'Fixture', kind: 'fixture', mode: 'Mode', fid: 1, universe: 1, address: 1 } as typeof project.objects[number]
    project.objects.push(fixture)
    const revision = takeRevision(project, 'r1', 'Initial')
    first.pos.z += 1
    project.objects.splice(1, 1)
    project.objects.push(screen())
    if (fixture.kind === 'fixture') fixture.address = 20
    const diffs = compareRevision(revision, project)
    expect(diffs.find((o) => o.id === first.id)?.changes).toContain('Moved X 0, Y 0, Z 1000 mm')
    expect(diffs.find((o) => o.id === second.id)?.changes).toEqual(['Removed'])
    expect(diffs.find((o) => o.id === fixture.id)?.changes[0]).toContain('1.20')
    expect(diffs.filter((o) => o.changes.includes('Added'))).toHaveLength(1)
  })

  it('packages PDFs and shared media once and resolves asset paths after extraction', async () => {
    const project = newProject()
    const first = screen(), second = screen()
    first.media = second.media = { kind: 'video', path: '/production/art.mov', brightness: 1 }
    project.objects.push(first, second)
    const readFile = vi.fn(async () => Uint8Array.of(9, 5))
    const renderPdf = vi.fn(async () => Uint8Array.of(37, 80, 68, 70))
    vi.stubGlobal('window', { api: { readFile, renderPdf } })
    const archive = await JSZip.loadAsync(await makeHandover(project, []))
    expect(readFile).toHaveBeenCalledTimes(1)
    expect(renderPdf).toHaveBeenCalledWith(expect.stringContaining('Instrument Schedule'))
    expect(await archive.file('assets/1.mov')?.async('uint8array')).toEqual(Uint8Array.of(9, 5))
    expect(archive.file('Show paperwork.pdf')).toBeTruthy()
    const copied = JSON.parse((await archive.file('Show.orig')?.async('string'))!)
    resolveHandoverPaths(copied, '/recipient/Show.orig')
    expect(copied.objects.map((o: typeof first) => o.media?.path)).toEqual(['/recipient/assets/1.mov', '/recipient/assets/1.mov'])
    expect(first.media.path).toBe('/production/art.mov')
  })

  it('uses bounded masks and safe offsets per projector', () => {
    const a = projectorAlignment({ alignment: { 2: { left: 20, right: 90, top: -1, x: 0.125, v: NaN } } }, 2)
    expect(a).toEqual({ left: 0.2, right: 0.49, top: 0, bottom: 0, x: 0.125, v: 0 })
  })
})
