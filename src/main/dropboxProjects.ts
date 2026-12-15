import { app, ipcMain, safeStorage, shell, type BrowserWindow } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { MAX_DROPBOX_PROJECT_BYTES as maxBytes, isDropboxProjectName } from '../shared/projectPackage'
import { unpackDropboxProject } from './unpackProject'
import { DROPBOX_REDIRECT_URI, receiveDropboxCode } from './dropboxCallback'

type Connection = { key: string; refreshToken: string }
type Token = { access_token: string; expires_in: number; refresh_token?: string }
export type DropboxEntry = { kind: 'folder' | 'file'; name: string; path: string }
export type DropboxListing = { entries: DropboxEntry[]; cursor?: string }
const scopes = 'files.metadata.read files.content.read files.content.write sharing.read sharing.write'
const credentialFile = () => join(app.getPath('userData'), 'dropbox-projects.enc')
let connection: Connection | undefined
let access: { value: string; expiry: number } | undefined
let hydration: Promise<void> | undefined
let refresh: Promise<string> | undefined
let authenticating: AbortController | undefined

function secureStorage() {
  return safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
}

function loadConnection() {
  return hydration ??= (async () => {
    if (!secureStorage()) return
    let encrypted: Buffer
    try { encrypted = await fs.readFile(credentialFile()) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    try {
      const value = JSON.parse(safeStorage.decryptString(encrypted)) as Partial<Connection>
      if (value.key && value.refreshToken) connection = { key: value.key, refreshToken: value.refreshToken }
    } catch {
      // An OS keychain reset requires reconnecting this installation.
    }
  })()
}

async function exchange(fields: Record<string, string>, cancelled?: AbortSignal): Promise<Token> {
  const timeout = AbortSignal.timeout(30_000)
  const response = await fetch('https://api.dropbox.com/oauth2/token', {
    method: 'POST', body: new URLSearchParams(fields), redirect: 'error',
    signal: cancelled ? AbortSignal.any([cancelled, timeout]) : timeout,
  })
  if (!response.ok) throw new Error('Dropbox could not authorize this session. Reconnect and try again.')
  return await response.json() as Token
}

function getAccessToken() {
  const current = connection
  if (!current) throw new Error('Connect Dropbox first.')
  if (access && access.expiry > Date.now() + 60_000) return Promise.resolve(access.value)
  return refresh ??= exchange({ grant_type: 'refresh_token', client_id: current.key, refresh_token: current.refreshToken })
    .then((token) => {
      if (connection !== current) throw new Error('The Dropbox connection changed. Try again.')
      access = { value: token.access_token, expiry: Date.now() + token.expires_in * 1_000 }
      return access.value
    }).finally(() => { refresh = undefined })
}

function pathTo(value: unknown, root = false) {
  if (root && value === '') return ''
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 2048 ||
    value.slice(1).split('/').some((part) => !part || part === '.' || part === '..' || /[\\\u0000-\u001f]/.test(part))) {
    throw new Error('Select a Dropbox file or folder.')
  }
  return value
}

function projectPath(value: unknown) {
  const path = pathTo(value)
  if (!isDropboxProjectName(path)) throw new Error('Select an OpenRig .orig project or .openrig.zip package.')
  return path
}

async function request(route: string, args: object, content?: 'upload' | 'download', upload?: Buffer<ArrayBuffer>) {
  const headers: Record<string, string> = { Authorization: `Bearer ${await getAccessToken()}` }
  if (content) {
    headers['Dropbox-API-Arg'] = JSON.stringify(args).replace(/[^\x20-\x7e]/g, (char) =>
      '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
    if (upload) headers['Content-Type'] = 'application/octet-stream'
  } else headers['Content-Type'] = 'application/json'
  return fetch(`https://${content ? 'content' : 'api'}.dropboxapi.com/2/${route}`, {
    method: 'POST', headers, body: content ? upload : JSON.stringify(args),
    redirect: 'error', signal: AbortSignal.timeout(content ? 180_000 : 30_000),
  })
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`Dropbox request failed (${response.status}). Check the file, connection and app permissions.`)
  return await response.json() as T
}

export function registerDropboxProjects(mainWindow: () => BrowserWindow | null) {
  function handle<T extends unknown[], R>(name: string, run: (...args: T) => Promise<R>) {
    ipcMain.handle(`dropbox:${name}`, async (event, ...args: T) => {
      if (event.sender !== mainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Dropbox is only available from the project window.')
      await loadConnection()
      return run(...args)
    })
  }
  handle('status', async () => ({ connected: !!connection, remembered: secureStorage(), configured: !!process.env.OPENRIG_DROPBOX_APP_KEY }))
  handle('sign-in', async (input: unknown) => {
    if (authenticating) throw new Error('Dropbox is already connecting.')
    const key = (typeof input === 'string' ? input.trim() : '') || process.env.OPENRIG_DROPBOX_APP_KEY || ''
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(key)) throw new Error('Enter the Dropbox app key from the Dropbox App Console.')
    const verifier = randomBytes(48).toString('base64url')
    const state = randomBytes(32).toString('base64url')
    const url = new URL('https://www.dropbox.com/oauth2/authorize')
    url.search = new URLSearchParams({
      client_id: key, response_type: 'code', token_access_type: 'offline', scope: scopes,
      state, redirect_uri: DROPBOX_REDIRECT_URI,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString()
    const attempt = new AbortController()
    authenticating = attempt
    try {
      const code = await receiveDropboxCode(state, () => shell.openExternal(url.href), attempt.signal)
      const token = await exchange({ grant_type: 'authorization_code', code, client_id: key, code_verifier: verifier,
        redirect_uri: DROPBOX_REDIRECT_URI }, attempt.signal)
      attempt.signal.throwIfAborted()
      if (!token.refresh_token) throw new Error('Dropbox did not grant offline access. Start authorization again.')
      const next = { key, refreshToken: token.refresh_token }
      if (secureStorage()) {
        const file = credentialFile()
        const temp = file + '.' + randomBytes(8).toString('hex') + '.tmp'
        try {
          await fs.writeFile(temp, safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600, flush: true })
          await fs.rename(temp, file)
        } finally { await fs.rm(temp, { force: true }).catch(() => undefined) }
      }
      connection = next
      access = { value: token.access_token, expiry: Date.now() + token.expires_in * 1_000 }
      const window = mainWindow()
      if (window && !window.isDestroyed()) window.focus()
    } catch (error) {
      if (attempt.signal.aborted) throw new Error('Dropbox sign-in cancelled.')
      throw error
    } finally { authenticating = undefined }
  })
  handle('cancel-sign-in', async () => { authenticating?.abort() })
  handle('disconnect', async () => {
    if (authenticating) throw new Error('Wait for Dropbox to finish connecting.')
    await fs.rm(credentialFile(), { force: true })
    connection = access = undefined
  })
  handle('list', async (folder: unknown, cursor: unknown): Promise<DropboxListing> => {
    const continuation = typeof cursor === 'string' && cursor.length > 0 && cursor.length <= 8192
    const result = await json<{ entries: { '.tag': string; name: string; path_lower?: string }[]; cursor: string; has_more: boolean }>(
      await request(continuation ? 'files/list_folder/continue' : 'files/list_folder',
        continuation ? { cursor } : { path: pathTo(folder, true), limit: 100 }))
    const entries: DropboxEntry[] = result.entries.flatMap((entry) => {
      if (!entry.path_lower) return []
      const kind = entry['.tag']
      if (kind !== 'folder' && !(kind === 'file' && isDropboxProjectName(entry.name))) return []
      return [{ kind, name: entry.name, path: entry.path_lower }]
    })
    return { entries, cursor: result.has_more ? result.cursor : undefined }
  })
  handle('read-asset', async (path: unknown, remaining: unknown) => {
    if (typeof path !== 'string' || !isAbsolute(path) || typeof remaining !== 'number' ||
      !Number.isSafeInteger(remaining) || remaining < 0 || remaining > maxBytes) throw new Error('Invalid package asset.')
    const file = await fs.open(path, 'r')
    try {
      const info = await file.stat()
      if (!info.isFile() || info.size > remaining) throw new Error('The asset exceeds the package size limit.')
      const data = new Uint8Array(info.size + 1)
      let read = 0
      while (read < data.length) {
        const { bytesRead } = await file.read(data, read, data.length - read, read)
        if (!bytesRead) break
        read += bytesRead
      }
      if (read !== info.size) throw new Error('The asset changed while it was being packaged.')
      return data.subarray(0, read)
    } finally { await file.close() }
  })
  handle('upload', async (folder: unknown, name: unknown, bytes: unknown) => {
    if (typeof name !== 'string' || !name.trim() || !(bytes instanceof Uint8Array)) throw new Error('Select a project package to upload.')
    const filename = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/(?:\.orig|\.openrig\.zip)$/i, '').slice(0, 170) + '.openrig.zip'
    if (!bytes.byteLength || bytes.byteLength > maxBytes) throw new Error('Dropbox uploads in OpenRig support packages up to 150 MB.')
    const result = await json<{ name: string; path_lower: string }>(await request('files/upload', {
      path: pathTo(folder, true) + '/' + filename, mode: 'add', autorename: true, mute: true,
    }, 'upload', Buffer.from(bytes)))
    return { kind: 'file' as const, name: result.name, path: result.path_lower }
  })
  handle('download', async (input: unknown) => {
    const path = projectPath(input)
    const metadata = await json<{ name: string; size: number; rev: string }>(await request('files/get_metadata', { path }))
    if (metadata.size > maxBytes) throw new Error('Dropbox downloads in OpenRig support projects up to 150 MB.')
    const response = await request('files/download', { path: 'rev:' + metadata.rev }, 'download')
    if (!response.ok) throw new Error(`Dropbox could not download the project (${response.status}).`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > maxBytes) throw new Error('This Dropbox project exceeds 150 MB.')
    return { name: metadata.name, bytes }
  })
  handle('unpack', async (bytes: unknown) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Invalid OpenRig package.')
    return unpackDropboxProject(bytes, join(app.getPath('userData'), 'dropbox-projects'))
  })
  handle('share', async (input: unknown) => {
    const path = projectPath(input)
    const listed = await json<{ links: { url: string }[] }>(await request('sharing/list_shared_links', { path, direct_only: true }))
    const link = listed.links[0] ?? await json<{ url: string }>(await request('sharing/create_shared_link_with_settings', {
      path, settings: { access: { '.tag': 'viewer' } },
    }))
    return link.url
  })
}
