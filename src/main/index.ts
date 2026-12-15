import { installProductionModelsPack, revealProductionModelsPack, productionModelsStatus } from './productionModelsPack'
import { startDiagnostics } from './diagnostics'
import { registerDropboxProjects } from './dropboxProjects'
import { recogniseDrawingText } from './venueOcr'
import { convertRodeoDrawing } from './rodeo'
import { app, autoUpdater as nativeUpdater, BrowserWindow, desktopCapturer, dialog, ipcMain, safeStorage, session, shell, systemPreferences } from 'electron'
import { autoUpdater } from 'electron-updater'
import { DmxEngine } from './dmx'
import { FieldServer } from './fieldServer'
import { LoadCellInput } from './loadCells'
import { ConsoleLink } from './consoleLink'
import { SpecFetcher } from './specFetch'
import { join, basename, extname, dirname } from 'node:path'
import { promises as fs, constants, existsSync } from 'node:fs'
import os from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const GDTF_API = 'https://gdtf-share.com/apis/public'
let win: BrowserWindow | null = null
registerDropboxProjects(() => win)
let projectDirty = false
let closeApproved = false
let quitRequested = false
ipcMain.on('app:dirty', (event, dirty: boolean) => {
  if (event.sender === win?.webContents) projectDirty = dirty === true
})
ipcMain.on('app:close-approved', (event) => {
  if (event.sender !== win?.webContents) return
  closeApproved = true
  if (quitRequested) app.quit()
  else win?.close()
})
ipcMain.on('app:close-cancelled', (event) => {
  if (event.sender === win?.webContents) quitRequested = false
})
let gdtfCookie = ''
const dmx = new DmxEngine(() => win)
const link = new ConsoleLink(() => win)
const cells = new LoadCellInput(() => win)

const userDir = (...p: string[]) => join(app.getPath('userData'), ...p)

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
  const main = win
  let memoryRestarts = 0
  main.webContents.on('render-process-gone', async (_event, details) => {
    if (details.reason !== 'oom' || main.isDestroyed() || memoryRestarts >= 2) return
    memoryRestarts++
    projectDirty = false
    pauseImportedModels = true
    await fs.writeFile(userDir('session.lock'), 'oom').catch(() => undefined)
    if (!main.isDestroyed()) main.webContents.reload()
  })
  main.on('close', (event) => {
    if (process.env.OPENRIG_SMOKE || !projectDirty || closeApproved) return
    event.preventDefault()
    main.webContents.send('app:confirm-close')
  })
  main.on('closed', () => { projectDirty = false; closeApproved = false; if (win === main) win = null })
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

function cpuTimes() {
  return os.cpus().reduce(({ idle, total }, { times }) => ({
    idle: idle + times.idle,
    total: total + times.user + times.nice + times.sys + times.idle + times.irq
  }), { idle: 0, total: 0 })
}
ipcMain.handle('sys:cpu-times', cpuTimes)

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
const recentNativeDrawings = new Set<string>()
ipcMain.handle('media:pick-video', async (event) => {
  if (!win || event.sender !== win.webContents) return null
  const result = await dialog.showOpenDialog(win, {
    filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'm4v'] }], properties: ['openFile']
  })
  const path = result.filePaths[0]
  return !result.canceled && path ? { path, name: basename(path) } : null
})

ipcMain.handle('production-models:install', (event, url?: unknown) => {
  if (!win || event.sender !== win.webContents) throw new Error('Pack installation is unavailable.')
  return installProductionModelsPack(win, url)
})
ipcMain.handle('production-models:status', () => productionModelsStatus())
ipcMain.handle('production-models:reveal', () => revealProductionModelsPack())

const nativeExtensions = new Set(['.vwx', '.vvn'])
const companionExtensions = new Set(['.pdf', '.dxf', '.mvr'])
ipcMain.handle('file:open', async (_e, opts: { filters: Electron.FileFilter[]; multi?: boolean }) => {
  const r = await dialog.showOpenDialog(win!, {
    filters: opts.filters,
    properties: opts.multi ? ['openFile', 'multiSelections'] : ['openFile']
  })
  if (r.canceled) return []
  for (const path of r.filePaths) {
    if (!nativeExtensions.has(extname(path).toLowerCase())) continue
    recentNativeDrawings.add(path)
    if (recentNativeDrawings.size > 32) recentNativeDrawings.delete(recentNativeDrawings.values().next().value!)
  }
  return Promise.all(
    r.filePaths.map(async (p) => ({ path: p, name: basename(p), data: new Uint8Array(await fs.readFile(p)) }))
  )
})

const rodeoPreference = () => userDir('rodeo-path.txt')
ipcMain.handle('drawing:choose-rodeo', async () => {
  const result = await dialog.showOpenDialog(win!, {
    title: 'Choose Rodeo’s installed dist/rodeo.mjs file',
    filters: [{ name: 'Rodeo CLI module', extensions: ['mjs'] }],
    properties: ['openFile']
  })
  if (result.canceled) return false
  const path = result.filePaths[0]
  if (basename(path) !== 'rodeo.mjs') throw new Error('Select the installed Rodeo CLI file named rodeo.mjs.')
  await fs.writeFile(rodeoPreference(), path, 'utf8')
  return true
})
let rodeoBusy = false
ipcMain.handle('drawing:convert-rodeo', async (_e, path: unknown) => {
  if (typeof path !== 'string' || !recentNativeDrawings.has(path) || extname(path).toLowerCase() !== '.vwx')
    throw new Error('Choose the Vectorworks drawing again.')
  const cli = await fs.readFile(rodeoPreference(), 'utf8').catch(() => '')
  if (!cli || basename(cli) !== 'rodeo.mjs' || !(await fs.stat(cli).catch(() => null))?.isFile())
    throw new Error('Choose the installed Rodeo CLI before converting.')
  if (rodeoBusy) throw new Error('Another Rodeo conversion is running.')
  rodeoBusy = true
  try { return await convertRodeoDrawing(cli, path) }
  finally { rodeoBusy = false }
})

ipcMain.handle('drawing:recognise', (_e, image: unknown, accurate?: unknown) => recogniseDrawingText(image, accurate === true))

ipcMain.handle('drawing:open-source', async (_e, path: unknown) => {
  if (typeof path !== 'string' || !recentNativeDrawings.has(path)) throw new Error('Choose the source drawing again.')
  const error = await shell.openPath(path)
  if (error) throw new Error('No associated editor could open this drawing. Open it in the source application and export a copy.')
})

ipcMain.handle('drawing:find-companions', async (_e, path: unknown) => {
  if (typeof path !== 'string' || !recentNativeDrawings.has(path)) throw new Error('Choose the source drawing again.')
  const stem = basename(path, extname(path)).toLowerCase()
  const folder = dirname(path)
  return (await fs.readdir(folder, { withFileTypes: true })).filter((entry) =>
    entry.isFile() && companionExtensions.has(extname(entry.name).toLowerCase()) &&
    basename(entry.name, extname(entry.name)).toLowerCase() === stem).map((entry) => entry.name).sort()
})

ipcMain.handle('drawing:read-companion', async (_e, source: unknown, name: unknown) => {
  if (typeof source !== 'string' || !recentNativeDrawings.has(source) || typeof name !== 'string' ||
    name !== basename(name) || !companionExtensions.has(extname(name).toLowerCase()) ||
    basename(name, extname(name)).toLowerCase() !== basename(source, extname(source)).toLowerCase())
    throw new Error('Choose a companion export for this drawing.')
  const path = join(dirname(source), name)
  if (!(await fs.lstat(path)).isFile()) throw new Error('Choose a regular local companion file.')
  return { path, name, data: new Uint8Array(await fs.readFile(path)) }
})

ipcMain.handle('file:save', async (_e, opts: { defaultName: string; filters: Electron.FileFilter[]; data: Uint8Array | string }) => {
  // smoke tests save straight into their output folder
  const smoke = process.env.OPENRIG_SMOKE
  const r = smoke ? { canceled: false, filePath: join(smoke, basename(opts.defaultName)) } : await dialog.showSaveDialog(win!, { defaultPath: opts.defaultName, filters: opts.filters })
  if (r.canceled || !r.filePath) return null
  await fs.writeFile(r.filePath, typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data))
  return r.filePath
})

async function renderPdf(opts: { html: string; landscape?: boolean; pageSize?: string }) {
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
    return pdf
  } finally {
    printWindow?.destroy()
    await fs.rm(tempDir, { recursive: true, force: true }).catch(console.warn)
  }
}

ipcMain.handle('file:pdf', async (_e, opts: { defaultName: string; html: string; landscape?: boolean; pageSize?: string }) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: opts.defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
  if (r.canceled || !r.filePath) return null
  await fs.writeFile(r.filePath, await renderPdf(opts))
  return r.filePath
})
ipcMain.handle('file:pdf-bytes', async (_e, html: string) => new Uint8Array(await renderPdf({ html })))
ipcMain.handle('file:missing', async (_e, paths: string[]) => {
  const checks = await Promise.all(paths.map(async (path) => {
    try {
      if (!(await fs.stat(path)).isFile()) return path
      await fs.access(path, constants.R_OK)
      return null
    } catch {
      return path
    }
  }))
  return checks.filter((path): path is string => path !== null)
})

// ---------- autosave (rolling backups in userData/autosave) ----------
let pauseImportedModels = false
async function autosavesByTime(dir: string) {
  const names = (await fs.readdir(dir)).filter((name) => name.endsWith('.orig'))
  const files = await Promise.all(names.map(async (name) => {
    const file = join(dir, name)
    const info = await fs.stat(file).catch(() => undefined)
    return info?.isFile() && info.size > 2 ? { file, name: name.split('__')[0], time: info.mtimeMs } : undefined
  }))
  return files.filter((file) => file !== undefined).sort((a, b) => b.time - a.time)
}

ipcMain.handle('autosave:write', async (_e, name: string, data: string) => {
  const dir = userDir('autosave')
  await fs.mkdir(dir, { recursive: true })
  const safe = (name || 'Untitled').replace(/[^\w\- ]+/g, '_').slice(0, 60)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(dir, `${safe}__${stamp}-${randomUUID()}.orig`)
  const pending = file + '.tmp'
  try {
    await fs.writeFile(pending, data, { flush: true })
    await fs.rename(pending, file)
  } finally {
    await fs.unlink(pending).catch(() => undefined)
  }
  for (const old of (await autosavesByTime(dir)).slice(10)) await fs.unlink(old.file).catch(() => undefined)
  await fs.writeFile(userDir('session.lock'), pauseImportedModels ? 'oom' : 'open')
  return file
})
ipcMain.handle('autosave:latest', async () => {
  const dir = userDir('autosave')
  const lock = await fs.readFile(userDir('session.lock'), 'utf8').catch(() => undefined)
  const crashed = lock !== undefined
  pauseImportedModels ||= lock === 'oom'
  if (!existsSync(dir)) return { crashed, pauseImportedModels, file: null }
  const [latest] = await autosavesByTime(dir)
  return { crashed, pauseImportedModels, ...(latest ?? { file: null }) }
})
ipcMain.handle('autosave:clean', async () => {
  if (existsSync(userDir('session.lock'))) await fs.unlink(userDir('session.lock'))
  return true
})
ipcMain.handle('autosave:openFolder', () => shell.openPath(userDir('autosave')))
app.on('before-quit', (event) => {
  if (win && projectDirty && !closeApproved && !process.env.OPENRIG_SMOKE) {
    event.preventDefault()
    quitRequested = true
    win.webContents.send('app:confirm-close')
    return
  }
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

let specFetcher: SpecFetcher | undefined
ipcMain.handle('spec:lookup', async (_e, maker: unknown, model: unknown, sku?: unknown) => {
  specFetcher ??= new SpecFetcher(userDir('spec-cache'))
  try { return await specFetcher.lookup(maker, model, sku) } catch (e) { return { ok: false, docs: [], error: (e as Error).message } }
})

ipcMain.handle('gdtf:import', async (_e, name: string, data: Uint8Array) => {
  if (extname(name).toLowerCase() !== '.gdtf') throw new Error('Choose a .gdtf file.')
  const dir = userDir('gdtf-cache')
  await fs.mkdir(dir, { recursive: true })
  const key = createHash('sha256').update(data).digest('hex')
  const target = join(dir, `local-${key}.gdtf`)
  await fs.writeFile(target, data)
  return target
})

ipcMain.handle('gdtf:local', async () => {
  const downloads = app.getPath('downloads')
  const folders = [userDir('gdtf-cache'), join(downloads, 'OpenRig GDTF'), downloads]
  const groups = await Promise.all(folders.map(async (folder) => {
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => [])
    const files = await Promise.all(entries
      .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.gdtf')
      .map(async (entry) => {
        const path = join(folder, entry.name)
        return { path, mtime: (await fs.stat(path).catch(() => undefined))?.mtimeMs ?? 0 }
      }))
    return files.sort((a, b) => b.mtime - a.mtime).map((file) => file.path)
  }))
  return groups.flat()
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

// ---------- weather forecast (Open-Meteo, no key): only the site's latitude/longitude and dates are sent ----------
ipcMain.handle('weather:forecast', async (_e, lat: number, lon: number, start: string, end: string) => {
  if (![lat, lon].every(Number.isFinite) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new Error('Enter the site latitude, longitude and show date.')
  const q = new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4), hourly: 'temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m', wind_speed_unit: 'ms', timezone: 'auto', start_date: start, end_date: end })
  const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q.toString(), { headers: { 'User-Agent': 'OpenRig-Studio' } })
  if (!r.ok) throw new Error(`Forecast service: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
})

// ---------- load cells: UDP text / OSC, or a vendor CSV log followed as it grows ----------
ipcMain.handle('cells:udp', (_e, port: number) => cells.startUdp(Number(port) || 9300))
ipcMain.handle('cells:udpStop', () => cells.stopUdp())
ipcMain.handle('cells:file', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Load-cell log', extensions: ['csv', 'txt', 'log'] }] })
  return r.canceled || !r.filePaths[0] ? null : cells.followFile(r.filePaths[0])
})
ipcMain.handle('cells:fileStop', () => cells.stopFile())
ipcMain.handle('cells:status', () => cells.status())

// ---------- phone field viewer over the local network ----------
const field = new FieldServer()
ipcMain.handle('field:start', (_e, html: string) => field.start(String(html)))
ipcMain.handle('field:update', (_e, html: string) => { if (field.running) field.update(String(html)) })
ipcMain.handle('field:stop', () => field.stop())
ipcMain.handle('field:status', () => ({ running: field.running, urls: field.urls() }))

// ---------- console link: Eos / grandMA3 OSC, PosiStageNet, CITP ----------
ipcMain.handle('link:eosConnect', (_e, host: string, tx: number, rx: number) => link.eosConnect(host, tx, rx))
ipcMain.handle('link:eosPatch', () => link.eosPullPatch())
ipcMain.handle('link:commands', (_e, kind: 'eos' | 'ma3', lines: string[], host?: string, port?: number, prefix?: string) => link.sendCommands(kind, lines, host, port, prefix))
ipcMain.handle('link:psnStart', (_e, opts) => link.psnStart(opts))
ipcMain.handle('link:psnStop', () => link.psnStop())
ipcMain.on('link:psnSend', (_e, trackers) => link.psnSend(trackers))
ipcMain.handle('link:citpStart', () => link.citpStart())
ipcMain.handle('link:citpStop', () => link.citpStop())
ipcMain.handle('link:status', () => link.status())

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
let manualMacUpdate = false
let readyUpdate: string | undefined
let stagingMacUpdate: string | undefined
function sendUpdate(status: { state: string; version?: string; percent?: number; message?: string }) {
  if (win && !win.isDestroyed()) win.webContents.send('update:status', status)
}
function setupUpdater() {
  if (!hasUpdateConfig()) return
  if (process.platform === 'darwin') {
    const signature = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', app.getPath('exe')], {
      encoding: 'utf8', timeout: 5000
    })
    manualMacUpdate = signature.status !== 0 || !/^TeamIdentifier=[A-Z0-9]{10}$/m.test(signature.stderr ?? '') ||
      !/^Authority=Developer ID Application:/m.test(signature.stderr ?? '') || app.getPath('exe').startsWith('/Volumes/')
    if (!manualMacUpdate) nativeUpdater.on('update-downloaded', () => {
      if (!stagingMacUpdate) return
      readyUpdate = stagingMacUpdate
      stagingMacUpdate = undefined
      sendUpdate({ state: 'ready', version: readyUpdate })
    })
  }
  autoUpdater.autoDownload = !manualMacUpdate
  autoUpdater.autoInstallOnAppQuit = !manualMacUpdate
  autoUpdater.on('update-available', (i) => {
    if (i.version === readyUpdate) return
    sendUpdate({ state: manualMacUpdate ? 'manual' : 'available', version: i.version })
  })
  autoUpdater.on('download-progress', (p) => sendUpdate({ state: 'downloading', percent: p.percent }))
  autoUpdater.on('update-downloaded', (i) => {
    if (manualMacUpdate) return
    if (process.platform === 'darwin') {
      stagingMacUpdate = i.version
      sendUpdate({ state: 'verifying', version: i.version })
    } else {
      readyUpdate = i.version
      sendUpdate({ state: 'ready', version: readyUpdate })
    }
  })
  autoUpdater.on('error', (e) => {
    readyUpdate = undefined
    stagingMacUpdate = undefined
    sendUpdate({ state: 'error', message: String(e?.message ?? e) })
  })
  autoUpdater.checkForUpdates().catch(() => undefined)
  setInterval(() => autoUpdater.checkForUpdates().catch(() => undefined), 4 * 60 * 60 * 1000)
}
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) return { state: 'dev' }
  if (!hasUpdateConfig()) return { state: 'unconfigured' }
  if (readyUpdate) {
    sendUpdate({ state: 'ready', version: readyUpdate })
    return { state: 'ready', version: readyUpdate }
  }
  try {
    const result = await autoUpdater.checkForUpdates()
    if (!result) return { state: 'unsupported' }
    if (!result.isUpdateAvailable) return { state: 'current', version: result.updateInfo.version }
    return { state: manualMacUpdate ? 'manual' : 'available', version: result.updateInfo.version }
  } catch (e) {
    return { state: 'error', message: e instanceof Error ? e.message : String(e) }
  }
})
ipcMain.handle('update:install', () => {
  if (readyUpdate) autoUpdater.quitAndInstall()
})
ipcMain.handle('app:version', () => app.getVersion())

app.whenReady().then(() => {
  startDiagnostics(() => win)
  session.defaultSession.setDisplayMediaRequestHandler((request, cb) => {
    if (request.audioRequested && (!request.userGesture || !request.frame || request.frame !== win?.webContents.mainFrame)) {
      cb({})
      return
    }
    const types: ('screen' | 'window')[] = request.audioRequested ? ['screen'] : ['screen', 'window']
    desktopCapturer.getSources({ types, thumbnailSize: { width: 0, height: 0 } })
      .then(([video]) => cb(video ? { video, ...(request.audioRequested ? { audio: 'loopback' as const } : {}) } : {}), () => cb({}))
  })
  createWindow()
  setupUpdater()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})
app.on('window-all-closed', () => {
  dmx.stop()
  link.stopAll()
  field.stop()
  cells.stopAll()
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
      // the opening splash is in 01-empty; close it before the scripted steps
      await w.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
      await wait(400)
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
