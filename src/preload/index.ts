import { contextBridge, ipcRenderer } from 'electron'

type Filter = { name: string; extensions: string[] }

const api = {
  sysInfo: () => ipcRenderer.invoke('sys:info'),
  openFiles: (filters: Filter[], multi = false) => ipcRenderer.invoke('file:open', { filters, multi }),
  chooseRodeo: (): Promise<boolean> => ipcRenderer.invoke('drawing:choose-rodeo'),
  convertRodeoDrawing: (path: string): Promise<{ path: string; name: string; data: Uint8Array }> =>
    ipcRenderer.invoke('drawing:convert-rodeo', path),
  recogniseDrawingText: (image: string, accurate?: boolean): Promise<import('../renderer/src/engine/venueEvidence').EvidenceText[]> => ipcRenderer.invoke('drawing:recognise', image, accurate === true),
  openDrawingSource: (path: string): Promise<void> => ipcRenderer.invoke('drawing:open-source', path),
  findDrawingCompanions: (path: string): Promise<string[]> => ipcRenderer.invoke('drawing:find-companions', path),
  readDrawingCompanion: (path: string, name: string): Promise<{ path: string; name: string; data: Uint8Array }> =>
    ipcRenderer.invoke('drawing:read-companion', path, name),
  saveFile: (defaultName: string, filters: Filter[], data: Uint8Array | string) =>
    ipcRenderer.invoke('file:save', { defaultName, filters, data }),
  savePdf: (defaultName: string, html: string, landscape = true, pageSize = 'A3') =>
    ipcRenderer.invoke('file:pdf', { defaultName, html, landscape, pageSize }),
  renderPdf: (html: string): Promise<Uint8Array> => ipcRenderer.invoke('file:pdf-bytes', html),
  missingFiles: (paths: string[]): Promise<string[]> => ipcRenderer.invoke('file:missing', paths),
  readFile: (p: string) => ipcRenderer.invoke('fs:readFile', p),
  writeFile: (p: string, data: Uint8Array | string) => ipcRenderer.invoke('fs:writeFile', p, data),
  gdtfHasCreds: () => ipcRenderer.invoke('gdtf:hasCreds'),
  gdtfLogin: (c?: { user: string; password: string; remember: boolean }) => ipcRenderer.invoke('gdtf:login', c),
  gdtfLogout: () => ipcRenderer.invoke('gdtf:logout'),
  gdtfList: (refresh = false) => ipcRenderer.invoke('gdtf:list', refresh),
  gdtfDownload: (rid: number, fileName: string) => ipcRenderer.invoke('gdtf:download', rid, fileName),
  gdtfLocal: (): Promise<string[]> => ipcRenderer.invoke('gdtf:local'),
  gdtfImport: (name: string, data: Uint8Array): Promise<string> => ipcRenderer.invoke('gdtf:import', name, data),
  autosaveWrite: (name: string, data: string) => ipcRenderer.invoke('autosave:write', name, data),
  autosaveLatest: () => ipcRenderer.invoke('autosave:latest'),
  autosaveClean: () => ipcRenderer.invoke('autosave:clean'),
  autosaveOpenFolder: () => ipcRenderer.invoke('autosave:openFolder'),
  libLoad: (name: string) => ipcRenderer.invoke('lib:load', name),
  libSave: (name: string, data: unknown) => ipcRenderer.invoke('lib:save', name, data),
  dmxStart: (opts: { artnet: boolean; sacn: boolean; sacnUniverses: number[]; bind?: string }) => ipcRenderer.invoke('dmx:start', opts),
  dmxStop: () => ipcRenderer.invoke('dmx:stop'),
  dmxStatus: () => ipcRenderer.invoke('dmx:status'),
  dmxJoinSacn: (u: number) => ipcRenderer.invoke('dmx:joinSacn', u),
  dmxLocal: (u: number, values: { ch: number; v: number }[]) => ipcRenderer.send('dmx:local', u, values),
  dmxSendArtnet: (target: string, u: number, values: Uint8Array) => ipcRenderer.send('dmx:sendArtnet', target, u, values),
  onDmx: (cb: (frame: Record<number, number[]>) => void) => {
    const h = (_e: unknown, f: Record<number, number[]>) => cb(f)
    ipcRenderer.on('dmx:frame', h)
    return () => {
      ipcRenderer.removeListener('dmx:frame', h)
    }
  },
  mediaSources: () => ipcRenderer.invoke('media:sources'),
  askCamera: () => ipcRenderer.invoke('media:askCamera'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  appVersion: () => ipcRenderer.invoke('app:version'),
  openHelp: (section?: string): Promise<boolean> => ipcRenderer.invoke('help:open', section),
  onUpdate: (cb: (s: { state: string; version?: string; percent?: number; message?: string }) => void) => {
    const h = (_e: unknown, s: { state: string }) => cb(s)
    ipcRenderer.on('update:status', h)
    return () => {
      ipcRenderer.removeListener('update:status', h)
    }
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('api', api)
export type Api = typeof api
