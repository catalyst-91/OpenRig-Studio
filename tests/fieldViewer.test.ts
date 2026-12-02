import { request } from 'node:http'
import { describe, expect, it } from 'vitest'
import { FieldServer } from '../src/main/fieldServer'
import { fieldData, fieldViewerHtml } from '../src/renderer/src/export/fieldViewer'
import { makeFixture, makeHoist, newProject } from '../src/renderer/src/lib/store'

const get = (url: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
  request(url, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body: b })) }).on('error', reject).end()
})

describe('field viewer', () => {
  it('lists fixtures and hoists, and escapes the show name', () => {
    const p = newProject()
    p.name = 'Tour </script><b>x'
    const type = Object.keys(p.fixtureTypes)[0]
    p.objects.push(makeFixture(p, type, { x: 0, y: 2, z: 7 }, { fid: 101 }), makeHoist('h500', { x: 0, y: 2, z: 8 }, 'H1'))
    const d = fieldData(p)
    expect(d.fixtures[0].fid).toBe('101')
    expect(d.hoists[0].name).toBe('H1')
    const html = fieldViewerHtml(p, [], true)
    expect(html).not.toContain('</script><b>')
    expect(html).toContain("fetch('v'")
  })
  it('serves the page only behind its token, and the version changes with the page', async () => {
    const s = new FieldServer()
    const { urls } = await s.start('<p>one</p>', 18765)
    try {
      const u = urls[0].replace(/http:\/\/[^:]+/, 'http://127.0.0.1')
      expect((await get(u)).body).toBe('<p>one</p>')
      const v1 = (await get(u + 'v')).body
      s.update('<p>two</p>')
      expect((await get(u + 'v')).body).not.toBe(v1)
      expect((await get(u.replace(/\/[0-9a-f]+\/$/, '/'))).status).toBe(404)
    } finally { s.stop() }
  })
})
