import { afterEach, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  return { handlers, openExternal: vi.fn() }
})
vi.mock('electron', () => ({
  app: { getPath: () => '' },
  ipcMain: { handle: (name: string, fn: never) => electron.handlers.set(name, fn) },
  safeStorage: { isEncryptionAvailable: () => false },
  shell: { openExternal: electron.openExternal },
}))

afterEach(() => vi.unstubAllGlobals())

it('authorizes with PKCE, browses projects, uploads a new copy and downloads the same revision', async () => {
  const senders = { mainFrame: {} }
  const event = { sender: senders, senderFrame: senders.mainFrame }
  const api = (route: string, ...args: unknown[]) => electron.handlers.get('dropbox:' + route)!(event, ...args)
  const project = JSON.stringify({ format: 'openrig-project', name: 'Café' })
  const localFetch = globalThis.fetch
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    const path = new URL(url).pathname
    if (path === '/oauth2/token') {
      expect(options.body).toBeInstanceOf(URLSearchParams)
      expect((options.body as URLSearchParams).get('code_verifier')).toMatch(/^[\w-]{43,128}$/)
      expect((options.body as URLSearchParams).get('redirect_uri')).toBe('http://localhost:53682/dropbox/callback')
      return Response.json({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 })
    }
    const headers = new Headers(options.headers)
    expect(headers.get('authorization')).toBe('Bearer test-access')
    if (path.endsWith('/list_folder')) return Response.json({ has_more: true, cursor: 'page2', entries: [
      { '.tag': 'folder', name: 'Shared', path_lower: '/shared' },
      { '.tag': 'file', name: 'Old.orig', path_lower: '/old.orig' },
      { '.tag': 'file', name: 'Other.pdf', path_lower: '/other.pdf' },
    ] })
    if (path.endsWith('/list_folder/continue')) return Response.json({ has_more: false, entries: [] })
    if (path.endsWith('/upload')) {
      expect(JSON.parse(headers.get('dropbox-api-arg')!)).toMatchObject({ path: '/shared/Café.openrig.zip', mode: 'add', autorename: true })
      expect(String(options.body)).toBe(project)
      return Response.json({ name: 'Café.openrig (1).zip', path_lower: '/shared/café.openrig (1).zip' })
    }
    if (path.endsWith('/get_metadata')) return Response.json({ name: 'Café.openrig (1).zip', size: 50, rev: '123456789' })
    if (path.endsWith('/download')) {
      expect(JSON.parse(headers.get('dropbox-api-arg')!)).toEqual({ path: 'rev:123456789' })
      return new Response(project)
    }
    if (path.endsWith('/list_shared_links')) return Response.json({ links: [] })
    if (path.endsWith('/create_shared_link_with_settings')) return Response.json({ url: 'https://www.dropbox.com/s/example' })
    throw new Error('Unexpected endpoint ' + path)
  })
  vi.stubGlobal('fetch', fetch)
  const { registerDropboxProjects } = await import('../src/main/dropboxProjects')
  registerDropboxProjects(() => ({ webContents: senders, isDestroyed: () => false, focus: vi.fn() }) as never)
  await expect(electron.handlers.get('dropbox:status')!({ sender: senders, senderFrame: {} })).rejects.toThrow('project window')
  electron.openExternal.mockImplementation(async (href: string) => {
    const auth = new URL(href)
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256')
    expect(auth.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/)
    const callback = new URL(auth.searchParams.get('redirect_uri')!)
    callback.search = new URLSearchParams({ code: 'test-code', state: 'wrong' }).toString()
    expect((await localFetch(callback)).status).toBe(400)
    callback.searchParams.set('state', auth.searchParams.get('state')!)
    expect((await localFetch(callback)).status).toBe(200)
  })
  await api('sign-in', 'test-app-key')
  expect(await api('list', '')).toEqual({ cursor: 'page2', entries: [
    { kind: 'folder', name: 'Shared', path: '/shared' },
    { kind: 'file', name: 'Old.orig', path: '/old.orig' },
  ] })
  expect(await api('list', '', 'page2')).toMatchObject({ entries: [] })
  const file = '/shared/café.openrig (1).zip'
  expect(await api('upload', '/shared', 'Café', new TextEncoder().encode(project))).toMatchObject({ path: file })
  const result = await api('download', file) as { bytes: Uint8Array }
  expect(new TextDecoder().decode(result.bytes)).toBe(project)
  expect(await api('share', file)).toEqual('https://www.dropbox.com/s/example')
  await expect(api('download', '/shared/other.pdf')).rejects.toThrow('.orig')
})
