import { app, crashReporter, ipcMain, shell, type BrowserWindow } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

function directory() { return join(app.getPath('userData'), 'diagnostics') }

export function recordFault(origin: string, detail: string) {
  try {
    const folder = directory()
    mkdirSync(folder, { recursive: true })
    const file = join(folder, 'crash.log')
    if (existsSync(file) && statSync(file).size >= 512 * 1024) renameSync(file, join(folder, 'crash.previous.log'))
    appendFileSync(file, `[${new Date().toISOString()}] ${app.getVersion()} ${origin} ${detail.slice(0, 8000)}\n`)
  } catch { /* A diagnostics failure must never interrupt the app. */ }
}

export function startDiagnostics(mainWindow: () => BrowserWindow | null) {
  try {
    const folder = join(directory(), 'dumps')
    mkdirSync(folder, { recursive: true })
    app.setPath('crashDumps', folder)
    crashReporter.start({ uploadToServer: false })
  } catch (error) { recordFault('crash reporter', String(error)) }
  process.on('uncaughtExceptionMonitor', (error) => recordFault('main', error.stack ?? error.message))
  app.on('render-process-gone', (_, __, details) => recordFault('renderer exit', JSON.stringify(details)))
  app.on('child-process-gone', (_, details) => recordFault('child exit', JSON.stringify(details)))
  ipcMain.on('diagnostics:error', (event, message: unknown) => {
    if (event.sender === mainWindow()?.webContents && typeof message === 'string') recordFault('renderer', message)
  })
  ipcMain.handle('diagnostics:open', (event) => {
    if (event.sender !== mainWindow()?.webContents) return 'Diagnostics are only available from the main window.'
    mkdirSync(directory(), { recursive: true })
    return shell.openPath(directory())
  })
}
