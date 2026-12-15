import { contextBridge, ipcRenderer } from 'electron'

type Filter = { name: string; extensions: string[] }

const api = {
  dropboxStatus: (): Promise<{ connected: boolean; remembered: boolean; configured: boolean }> => ipcRenderer.invoke('dropbox:status'),
  dropboxAuthorize: (key: string): Promise<void> => ipcRenderer.invoke('dropbox:authorize', key),
  dropboxConnect: (code: string): Promise<void> => ipcRenderer.invoke('dropbox:connect', code),
  dropboxDisconnect: (): Promise<void> => ipcRenderer.invoke('dropbox:disconnect'),
  dropboxList: (folder: string, cursor?: string): Promise<import('../main/dropboxProjects').DropboxListing> =>
    ipcRenderer.invoke('dropbox:list', folder, cursor),
  dropboxReadAsset: (path: string, remaining: number): Promise<Uint8Array> => ipcRenderer.invoke('dropbox:read-asset', path, remaining),
  dropboxUpload: (folder: string, name: string, data: Uint8Array): Promise<import('../main/dropboxProjects').DropboxEntry> =>
    ipcRenderer.invoke('dropbox:upload', folder, name, data),
  dropboxDownload: (path: string): Promise<{ name: string; bytes: Uint8Array }> => ipcRenderer.invoke('dropbox:download', path),
  dropboxUnpack: (bytes: Uint8Array): Promise<{ path: string; bytes: Uint8Array }> => ipcRenderer.invoke('dropbox:unpack', bytes),
  dropboxShare: (path: string): Promise<string> => ipcRenderer.invoke('dropbox:share', path),
  cpuTimes: (): Promise<{ idle: number; total: number }> => ipcRenderer.invoke('sys:cpu-times'),
  openDiagnostics: () => ipcRenderer.invoke('diagnostics:open') as Promise<string>,
  logRendererFault: (message: string) => ipcRenderer.send('diagnostics:error', message),
  sysInfo: () => ipcRenderer.invoke('sys:info'),
  pickVideo: (): Promise<{ path: string; name: string } | null> => ipcRenderer.invoke('media:pick-video'),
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
  projectDirty: (dirty: boolean) => ipcRenderer.send('app:dirty', dirty),
  cancelClose: () => ipcRenderer.send('app:close-cancelled'),
  confirmClose: () => ipcRenderer.send('app:close-approved'),
  onConfirmClose: (callback: () => void) => {
    ipcRenderer.on('app:confirm-close', callback)
    return () => { ipcRenderer.removeListener('app:confirm-close', callback) }
  },
  readFile: (p: string) => ipcRenderer.invoke('fs:readFile', p),
  writeFile: (p: string, data: Uint8Array | string) => ipcRenderer.invoke('fs:writeFile', p, data),
  gdtfHasCreds: () => ipcRenderer.invoke('gdtf:hasCreds'),
  gdtfLogin: (c?: { user: string; password: string; remember: boolean }) => ipcRenderer.invoke('gdtf:login', c),
  gdtfLogout: () => ipcRenderer.invoke('gdtf:logout'),
  gdtfList: (refresh = false) => ipcRenderer.invoke('gdtf:list', refresh),
  gdtfDownload: (rid: number, fileName: string) => ipcRenderer.invoke('gdtf:download', rid, fileName),
  gdtfLocal: (): Promise<string[]> => ipcRenderer.invoke('gdtf:local'),
  /** Manufacturer spec pages for a product: identifiers only. */
  specLookup: (maker: string, model: string, sku?: string): Promise<import('../main/specFetch').LookupResult> => ipcRenderer.invoke('spec:lookup', maker, model, sku),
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
  linkEosConnect: (host: string, tx: number, rx: number): Promise<boolean> => ipcRenderer.invoke('link:eosConnect', host, tx, rx),
  linkEosPatch: (): Promise<{ channel: number; part: number; label: string; manufacturer: string; model: string; address: number }[]> => ipcRenderer.invoke('link:eosPatch'),
  linkCommands: (kind: 'eos' | 'ma3', lines: string[], host?: string, port?: number, prefix?: string): Promise<number> => ipcRenderer.invoke('link:commands', kind, lines, host, port, prefix),
  linkPsnStart: (opts: { send: boolean; receive: boolean; iface?: string; system?: string }) => ipcRenderer.invoke('link:psnStart', opts),
  linkPsnStop: () => ipcRenderer.invoke('link:psnStop'),
  linkPsnSend: (trackers: { id: number; name?: string; pos: [number, number, number]; speed?: [number, number, number] }[]) => ipcRenderer.send('link:psnSend', trackers),
  linkCitpStart: () => ipcRenderer.invoke('link:citpStart'),
  linkCitpStop: () => ipcRenderer.invoke('link:citpStop'),
  cellsUdp: (port: number): Promise<{ port: number }> => ipcRenderer.invoke('cells:udp', port),
  cellsUdpStop: (): Promise<void> => ipcRenderer.invoke('cells:udpStop'),
  cellsFile: (): Promise<{ path: string } | null> => ipcRenderer.invoke('cells:file'),
  cellsFileStop: (): Promise<void> => ipcRenderer.invoke('cells:fileStop'),
  cellsStatus: (): Promise<{ udpPort: number; file?: string; lastAgeS?: number }> => ipcRenderer.invoke('cells:status'),
  onCells: (cb: (r: { id: string; kg: number; t: number }[]) => void) => {
    const h = (_e: unknown, r: { id: string; kg: number; t: number }[]) => cb(r)
    ipcRenderer.on('loadcells:data', h)
    return () => { ipcRenderer.removeListener('loadcells:data', h) }
  },
  fieldStart: (html: string): Promise<{ urls: string[]; port: number }> => ipcRenderer.invoke('field:start', html),
  fieldUpdate: (html: string): Promise<void> => ipcRenderer.invoke('field:update', html),
  fieldStop: (): Promise<void> => ipcRenderer.invoke('field:stop'),
  fieldStatus: (): Promise<{ running: boolean; urls: string[] }> => ipcRenderer.invoke('field:status'),
  linkStatus: (): Promise<{ eos: boolean; eosHost?: string; eosReplying: boolean; psnSending: boolean; psnReceiving: boolean; citp: boolean; peers: { name: string; type: string; state: string; host: string; tcpPort: number; ageS: number }[] }> => ipcRenderer.invoke('link:status'),
  onPsnTrackers: (cb: (t: { id: number; name?: string; pos: [number, number, number] }[]) => void) => {
    const h = (_e: unknown, t: { id: number; name?: string; pos: [number, number, number] }[]) => cb(t)
    ipcRenderer.on('psn:trackers', h)
    return () => { ipcRenderer.removeListener('psn:trackers', h) }
  },
  weatherForecast: (lat: number, lon: number, start: string, end: string): Promise<unknown> => ipcRenderer.invoke('weather:forecast', lat, lon, start, end),
  mediaSources: () => ipcRenderer.invoke('media:sources'),
  askCamera: () => ipcRenderer.invoke('media:askCamera'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  installProductionModelsPack: (url?: string | true): Promise<boolean> => ipcRenderer.invoke('production-models:install', url),
  productionModelsStatus: (): Promise<boolean> => ipcRenderer.invoke('production-models:status'),
  revealProductionModelsPack: (): Promise<boolean> => ipcRenderer.invoke('production-models:reveal'),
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
