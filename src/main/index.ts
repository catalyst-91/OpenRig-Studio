import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, safeStorage, session, shell, systemPreferences } from 'electron'
import { autoUpdater } from 'electron-updater'
import { DmxEngine } from './dmx'
import { join, basename, extname } from 'node:path'
import { promises as fs, existsSync } from 'node:fs'
import os from 'node:os'

const GDTF_API = 'https://gdtf-share.com/apis/public'
let win: BrowserWindow | null = null
let gdtfCookie = ''
const dmx = new DmxEngine(() => win)

const userDir = (...p: string[]) => join(app.getPath('userData'), ...p)

function defaultRigFrameDir(): string {
  if (process.platform === 'win32') return join(process.env.APPDATA || join(os.homedir(), 'AppData', 'Roaming'), 'RigFrame')
  if (process.platform === 'darwin') return join(os.homedir(), 'Library', 'Application Support', 'RigFrame')
  return join(os.homedir(), '.local', 'share', 'RigFrame')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1600,
    height: 980,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#14171c',
    title: 'OpenRig Studio',
    show: !process.env.OPENRIG_SMOKE,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url) // spec-sheet searches, docs; nothing else leaves the app
    return { action: 'deny' }
  })
  if (process.env.OPENRIG_SMOKE) smokeTest(win)
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

// ---------- system info for auto-optimise ----------
// ---------- help ----------
let helpWin: BrowserWindow | null = null
function helpFile(): string {
  // packaged: copied to resources/docs by electron-builder (extraResources); dev: the repo's docs folder
  const packaged = join(process.resourcesPath, 'docs', 'help', 'index.html')
  return app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), 'docs', 'help', 'index.html')
}
ipcMain.handle('help:open', async (_e, section?: string) => {
  const file = helpFile()
  if (!existsSync(file)) return false
  const hash = section && /^[a-z-]+$/.test(section) ? section : undefined
  if (helpWin && !helpWin.isDestroyed()) {
    await helpWin.loadFile(file, { hash })
    helpWin.focus()
    return true
  }
  helpWin = new BrowserWindow({ width: 1240, height: 860, minWidth: 600, minHeight: 500, title: 'OpenRig Studio Help', backgroundColor: '#111418', parent: win ?? undefined, webPreferences: { sandbox: true, contextIsolation: true } })
  helpWin.setMenuBarVisibility(false)
  helpWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  helpWin.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault()
      if (/^https:\/\//i.test(url)) shell.openExternal(url)
    }
  })
  helpWin.on('closed', () => (helpWin = null))
  await helpWin.loadFile(file, { hash })
  return true
})

ipcMain.handle('sys:info', async () => {
  let gpu: unknown = null
  try {
    gpu = await app.getGPUInfo('basic')
  } catch {
    gpu = null
  }
  return {
    platform: process.platform,
    arch: process.arch,
    cpuModel: os.cpus()[0]?.model ?? 'unknown',
    cpuCores: os.cpus().length,
    totalMemGB: os.totalmem() / 1024 ** 3,
    freeMemGB: os.freemem() / 1024 ** 3,
    gpu
  }
})

// ---------- generic file IO ----------
ipcMain.handle('file:open', async (_e, opts: { filters: Electron.FileFilter[]; multi?: boolean }) => {
  const r = await dialog.showOpenDialog(win!, {
    filters: opts.filters,
    properties: opts.multi ? ['openFile', 'multiSelections'] : ['openFile']
  })
  if (r.canceled) return []
  return Promise.all(
    r.filePaths.map(async (p) => ({ path: p, name: basename(p), data: new Uint8Array(await fs.readFile(p)) }))
  )
})

ipcMain.handle('file:save', async (_e, opts: { defaultName: string; filters: Electron.FileFilter[]; data: Uint8Array | string }) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: opts.defaultName, filters: opts.filters })
  if (r.canceled || !r.filePath) return null
  await fs.writeFile(r.filePath, typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data))
  return r.filePath
})

ipcMain.handle('file:pdf', async (_e, opts: { defaultName: string; html: string; landscape?: boolean; pageSize?: string }) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: opts.defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
  if (r.canceled || !r.filePath) return null
  const tempDir = await fs.mkdtemp(join(app.getPath('temp'), 'openrig-pdf-'))
  const htmlPath = join(tempDir, 'drawings.html')
  let printWindow: BrowserWindow | undefined
  try {
    await fs.writeFile(htmlPath, opts.html, 'utf8')
    printWindow = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false }
    })
    await printWindow.loadFile(htmlPath)
    const pdf = await printWindow.webContents.printToPDF({
      landscape: opts.landscape ?? true,
      pageSize: opts.pageSize === 'A4' ? 'A4' : 'A3',
      printBackground: true,
      preferCSSPageSize: true
    })
    await fs.writeFile(r.filePath, pdf)
    return r.filePath
  } finally {
    printWindow?.destroy()
    await fs.rm(tempDir, { recursive: true, force: true }).catch(console.warn)
  }
})

// ---------- RigFrame local library (read-only, open JSON catalogue + any .gdtf files) ----------
async function walk(dir: string, exts: string[], out: string[] = [], depth = 0): Promise<string[]> {
  if (depth > 6) return out
  let entries: import('node:fs').Dirent[] = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory() && !e.name.startsWith('.')) await walk(p, exts, out, depth + 1)
    else if (exts.includes(extname(e.name).toLowerCase())) out.push(p)
  }
  return out
}

ipcMain.handle('rigframe:defaultDir', () => defaultRigFrameDir())

ipcMain.handle('rigframe:scan', async (_e, dir?: string) => {
  const root = dir || defaultRigFrameDir()
  if (!existsSync(root)) return { root, found: false, catalogues: [], gdtfFiles: [], sealedCount: 0 }
  const rflibs = await walk(root, ['.rflib'])
  const catalogues: { file: string; loads: unknown[] }[] = []
  for (const f of rflibs) {
    try {
      const j = JSON.parse(await fs.readFile(f, 'utf8'))
      catalogues.push({ file: f, loads: Array.isArray(j.loads) ? j.loads : [] })
    } catch {
      /* not a JSON catalogue */
    }
  }
  const gdtfFiles = await walk(root, ['.gdtf'])
  const sealed = await walk(root, ['.rffix'])
  return { root, found: true, catalogues, gdtfFiles, sealedCount: sealed.length }
})

// ---------- autosave (rolling backups in userData/autosave) ----------
ipcMain.handle('autosave:write', async (_e, name: string, data: string) => {
  const dir = userDir('autosave')
  await fs.mkdir(dir, { recursive: true })
  const safe = (name || 'Untitled').replace(/[^\w\- ]+/g, '_').slice(0, 60)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(dir, `${safe}__${stamp}.orig`)
  await fs.writeFile(file, data)
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.orig')).sort()
  for (const f of files.slice(0, Math.max(0, files.length - 10))) await fs.unlink(join(dir, f)).catch(() => undefined)
  await fs.writeFile(userDir('session.lock'), 'open')
  return file
})
ipcMain.handle('autosave:latest', async () => {
  const dir = userDir('autosave')
  const crashed = existsSync(userDir('session.lock'))
  if (!existsSync(dir)) return { crashed, file: null }
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.orig')).sort()
  const last = files[files.length - 1]
  if (!last) return { crashed, file: null }
  const st = await fs.stat(join(dir, last))
  return { crashed, file: join(dir, last), name: last.split('__')[0], time: st.mtimeMs }
})
ipcMain.handle('autosave:clean', async () => {
  if (existsSync(userDir('session.lock'))) await fs.unlink(userDir('session.lock'))
  return true
})
ipcMain.handle('autosave:openFolder', () => shell.openPath(userDir('autosave')))
app.on('before-quit', () => {
  try {
    require('node:fs').rmSync(userDir('session.lock'), { force: true })
  } catch {
    /* ignore */
  }
})

ipcMain.handle('fs:writeFile', async (_e, p: string, data: Uint8Array | string) => {
  await fs.writeFile(p, typeof data === 'string' ? data : Buffer.from(data))
  return p
})
ipcMain.handle('fs:readFile', async (_e, p: string) => new Uint8Array(await fs.readFile(p)))

// ---------- GDTF Share ----------
async function credsPath() {
  await fs.mkdir(userDir(), { recursive: true })
  return userDir('gdtf-share.cred')
}

ipcMain.handle('gdtf:hasCreds', async () => existsSync(await credsPath()))

ipcMain.handle('gdtf:login', async (_e, c?: { user: string; password: string; remember: boolean }) => {
  let creds = c
  if (!creds) {
    const p = await credsPath()
    if (!existsSync(p)) return { ok: false, error: 'No saved login' }
    const buf = await fs.readFile(p)
    const txt = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8')
    creds = { ...JSON.parse(txt), remember: true }
  }
  const res = await fetch(`${GDTF_API}/login.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: creds!.user, password: creds!.password })
  })
  const setCookie = res.headers.getSetCookie?.() ?? []
  gdtfCookie = setCookie.map((s) => s.split(';')[0]).join('; ')
  let body: { result?: boolean; error?: string } = {}
  try {
    body = await res.json()
  } catch {
    /* ignore */
  }
  if (!res.ok || body.result === false) return { ok: false, error: body.error || `Login failed (${res.status})` }
  if (c?.remember) {
    const txt = JSON.stringify({ user: c.user, password: c.password })
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(txt) : Buffer.from(txt)
    await fs.writeFile(await credsPath(), data)
  }
  return { ok: true }
})

ipcMain.handle('gdtf:logout', async () => {
  gdtfCookie = ''
  const p = await credsPath()
  if (existsSync(p)) await fs.unlink(p)
  return true
})

ipcMain.handle('gdtf:list', async (_e, refresh: boolean) => {
  const cache = userDir('gdtf-share-list.json')
  if (!refresh && existsSync(cache)) return JSON.parse(await fs.readFile(cache, 'utf8'))
  if (!gdtfCookie) return { result: false, error: 'Not logged in to GDTF Share' }
  const res = await fetch(`${GDTF_API}/getList.php`, { headers: { Cookie: gdtfCookie } })
  const j = await res.json()
  if (j.result) await fs.writeFile(cache, JSON.stringify(j))
  return j
})

ipcMain.handle('gdtf:download', async (_e, rid: number, fileName: string) => {
  const dir = userDir('gdtf-cache')
  await fs.mkdir(dir, { recursive: true })
  const safe = fileName.replace(/[^\w.@\-() ]+/g, '_')
  const target = join(dir, `${rid}_${safe}`.replace(/\.gdtf$/i, '') + '.gdtf')
  if (existsSync(target)) return { path: target, data: new Uint8Array(await fs.readFile(target)) }
  if (!gdtfCookie) throw new Error('Not logged in to GDTF Share')
  const res = await fetch(`${GDTF_API}/downloadFile.php?rid=${rid}`, { headers: { Cookie: gdtfCookie } })
  if (!res.ok) throw new Error(`Download failed (${res.status})`)
  const buf = Buffer.from(await res.arrayBuffer())
  await fs.writeFile(target, buf)
  return { path: target, data: new Uint8Array(buf) }
})

ipcMain.handle('gdtf:cached', async () => {
  const dir = userDir('gdtf-cache')
  if (!existsSync(dir)) return []
  return (await fs.readdir(dir)).filter((f) => f.endsWith('.gdtf')).map((f) => join(dir, f))
})

// ---------- user library storage (speakers, trusses, custom data) ----------
ipcMain.handle('lib:load', async (_e, name: string) => {
  const p = userDir('library', `${name}.json`)
  if (!existsSync(p)) return null
  return JSON.parse(await fs.readFile(p, 'utf8'))
})
ipcMain.handle('lib:save', async (_e, name: string, data: unknown) => {
  await fs.mkdir(userDir('library'), { recursive: true })
  await fs.writeFile(userDir('library', `${name}.json`), JSON.stringify(data, null, 2))
  return true
})

// ---------- DMX ----------
ipcMain.handle('dmx:start', (_e, opts) => {
  dmx.start(opts)
  return true
})
ipcMain.handle('dmx:stop', () => {
  dmx.stop()
  return true
})
ipcMain.handle('dmx:status', () => dmx.getStatus())
ipcMain.handle('dmx:joinSacn', (_e, u: number) => dmx.joinSacn(u))
ipcMain.on('dmx:local', (_e, u: number, values: { ch: number; v: number }[]) => dmx.setLocal(u, values))
ipcMain.on('dmx:sendArtnet', (_e, target: string, u: number, values: Uint8Array) => dmx.sendArtnet(target, u, values))

// ---------- media capture (screens: window capture, virtual webcams for NDI / Syphon) ----------
ipcMain.handle('media:sources', async () => {
  const s = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 160, height: 90 } })
  return s.map((x) => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL() }))
})
ipcMain.handle('media:askCamera', async () => {
  if (process.platform === 'darwin') return systemPreferences.askForMediaAccess('camera')
  return true
})

// ---------- auto update (GitHub Releases) ----------
function hasUpdateConfig(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'))
}
function setupUpdater() {
  if (!hasUpdateConfig()) return
  autoUpdater.autoDownload = true
  autoUpdater.on('update-available', (i) => win?.webContents.send('update:status', { state: 'available', version: i.version }))
  autoUpdater.on('download-progress', (p) => win?.webContents.send('update:status', { state: 'downloading', percent: p.percent }))
  autoUpdater.on('update-downloaded', (i) => win?.webContents.send('update:status', { state: 'ready', version: i.version }))
  autoUpdater.on('error', (e) => win?.webContents.send('update:status', { state: 'error', message: String(e?.message ?? e) }))
  autoUpdater.checkForUpdates().catch(() => undefined)
  setInterval(() => autoUpdater.checkForUpdates().catch(() => undefined), 4 * 60 * 60 * 1000)
}
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) return { state: 'dev' }
  if (!hasUpdateConfig()) return { state: 'unconfigured' }
  const r = await autoUpdater.checkForUpdates().catch((e) => ({ error: String(e) }))
  return r && 'error' in r ? { state: 'error', message: r.error } : { state: 'checked' }
})
ipcMain.handle('update:install', () => autoUpdater.quitAndInstall())
ipcMain.handle('app:version', () => app.getVersion())

app.whenReady().then(() => {
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((s) => cb({ video: s[0] }))
  })
  createWindow()
  setupUpdater()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})
app.on('window-all-closed', () => {
  dmx.stop()
  if (process.platform !== 'darwin') app.quit()
})

// ---------- smoke test (dev only): OPENRIG_SMOKE=<out dir> runs scripted steps and saves screenshots ----------
function smokeTest(w: BrowserWindow) {
  const out = process.env.OPENRIG_SMOKE!
  const logFile = join(out, 'smoke.log')
  const log = (...a: unknown[]) => {
    require('node:fs').mkdirSync(out, { recursive: true })
    require('node:fs').appendFileSync(logFile, a.map(String).join(' ') + '\n')
  }
  w.webContents.on('console-message', (e) => {
    const { level, message } = e as unknown as { level: string; message: string }
    if (level === 'error' || level === 'warning') log(`[renderer ${level}] ${message}`)
  })
  w.webContents.on('render-process-gone', (_e, d) => log('[renderer gone]', d.reason))
  w.webContents.once('did-finish-load', async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const shot = async (name: string) => {
      const img = await w.webContents.capturePage()
      await fs.writeFile(join(out, `${name}.png`), img.toPNG())
      log('[smoke] saved', name)
    }
    try {
      await fs.mkdir(out, { recursive: true })
      await wait(2500)
      await shot('01-empty')
      const steps = (process.env.OPENRIG_SMOKE_STEPS || '').split('|').filter(Boolean)
      let i = 2
      for (const js of steps) {
        const r = await w.webContents.executeJavaScript(js).catch((err) => `ERR ${err}`)
        if (r !== undefined) log('[smoke] result', JSON.stringify(r).slice(0, 600))
        await wait(1800)
        await shot(String(i++).padStart(2, '0') + '-step')
      }
    } catch (err) {
      log('[smoke] failed', err)
    }
    app.quit()
  })
}
