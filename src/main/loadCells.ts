// Load-cell input: hook loads from wireless load-cell systems, by any of the routes their software offers.
// - UDP text lines: "H1 812", "H1,812.5", "H1;0.81 t", or JSON {"id":"H1","kg":812} / {"cells":[...]}
// - OSC over UDP: /loadcell/<id> <kg> (also /load/<id>, or /loadcell <id> <kg>)
// - A CSV log the vendor software writes, followed as it grows: long (id, value) or wide (one column per cell)
// Values are kilograms unless a unit follows: t, kN, N, lb, kgf.
import dgram from 'node:dgram'
import { promises as fs, watch, type FSWatcher } from 'node:fs'
import type { BrowserWindow } from 'electron'
import { oscDecode } from './protocols'

export interface CellReading { id: string; kg: number; t: number }

const UNIT: Record<string, number> = { kg: 1, kgf: 1, t: 1000, tonne: 1000, kn: 101.97, n: 0.10197, lb: 0.45359, lbs: 0.45359, daN: 1.0197 }
export function toKg(value: string): number | undefined {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*([a-zA-Z]*)\s*$/.exec(value)
  if (!m) return undefined
  const n = Number(m[1].replace(',', '.'))
  const u = m[2] ? UNIT[m[2]] ?? UNIT[m[2].toLowerCase()] : 1
  return u === undefined ? undefined : n * u
}

/** One UDP datagram or text chunk into readings. */
export function parseCellText(text: string, t = Date.now()): CellReading[] {
  const s = text.trim()
  if (!s) return []
  if (s.startsWith('{') || s.startsWith('[')) {
    try {
      const j = JSON.parse(s)
      const list: unknown[] = Array.isArray(j) ? j : Array.isArray(j.cells) ? j.cells : [j]
      return list.flatMap((c) => {
        const o = c as Record<string, unknown>
        const id = o.id ?? o.tag ?? o.name ?? o.cell
        const raw = o.kg ?? o.load ?? o.value ?? o.weight
        const kg = typeof raw === 'number' ? raw : typeof raw === 'string' ? toKg(raw) : undefined
        const unit = typeof o.unit === 'string' ? UNIT[o.unit] ?? UNIT[o.unit.toLowerCase()] ?? 1 : 1
        return id !== undefined && kg !== undefined && Number.isFinite(kg) ? [{ id: String(id), kg: kg * (typeof raw === 'number' ? unit : 1), t }] : []
      })
    } catch { return [] }
  }
  const out: CellReading[] = []
  for (const line of s.split(/\r?\n/)) {
    const m = /^\s*"?([^",;\t ]+)"?\s*[,;\t ]\s*(.+?)\s*$/.exec(line)
    if (!m) continue
    const kg = toKg(m[2])
    if (kg !== undefined && Number.isFinite(kg)) out.push({ id: m[1], kg, t })
  }
  return out
}

export function parseCellPacket(b: Buffer, t = Date.now()): CellReading[] {
  if (b[0] === 0x2f || (b.length >= 8 && b.toString('ascii', 0, 7) === '#bundle')) {
    try {
      return oscDecode(b).flatMap((m) => {
        const mm = /^\/(?:loadcell|load|cell)s?(?:\/(.+))?$/i.exec(m.address)
        if (!mm) return []
        const args = m.args
        const id = mm[1] ?? (args.length > 1 ? String(args[0]) : undefined)
        const v = mm[1] ? args[0] : args[1]
        const kg = typeof v === 'number' ? v : typeof v === 'string' ? toKg(v) : undefined
        return id !== undefined && kg !== undefined ? [{ id, kg, t }] : []
      })
    } catch { return [] }
  }
  return parseCellText(b.toString('utf8'), t)
}

/** CSV log rows into readings. Remembers the header between calls. */
export class CsvFollower {
  private header?: string[]
  private idCol = -1
  private valCol = -1
  private sep = ','
  feed(chunk: string, t = Date.now()): CellReading[] {
    const out: CellReading[] = []
    for (const raw of chunk.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      if (!this.header) {
        this.sep = [',', ';', '\t'].reduce((a, c) => (line.split(c).length > line.split(a).length ? c : a), ',')
        const cells = line.split(this.sep).map((c) => c.replace(/"/g, '').trim())
        // a header has no numeric cells at all
        if (cells.every((c) => toKg(c) === undefined)) {
          this.header = cells
          this.idCol = cells.findIndex((c) => /^(id|tag|cell|name|channel|sensor)$/i.test(c))
          this.valCol = cells.findIndex((c) => /^(kg|load|value|weight|reading|kn|t)( ?\(.*\))?$/i.test(c))
          continue
        }
        this.header = []
      }
      const cells = line.split(this.sep).map((c) => c.replace(/"/g, '').trim())
      if (this.idCol >= 0 && this.valCol >= 0) {
        const unit = /\((kn|t|lb)\)|^(kn|t)$/i.exec(this.header[this.valCol] ?? '')
        const kg = toKg(cells[this.valCol] + (unit ? ' ' + (unit[1] ?? unit[2]) : ''))
        if (kg !== undefined) out.push({ id: cells[this.idCol], kg, t })
      } else if (this.header.length > 1) {
        // wide: one column per cell; skip time/date columns
        this.header.forEach((h, i) => {
          if (/time|date|stamp/i.test(h)) return
          const kg = toKg(cells[i] ?? '')
          if (kg !== undefined && h) out.push({ id: h, kg, t })
        })
      } else out.push(...parseCellText(line, t))
    }
    return out
  }
}

export class LoadCellInput {
  private udp?: dgram.Socket
  private watcher?: FSWatcher
  private file?: { path: string; pos: number; csv: CsvFollower }
  private last = 0
  port = 0
  constructor(private win: () => BrowserWindow | null) {}
  private emit(r: CellReading[]) { if (r.length) { this.last = Date.now(); this.win()?.webContents.send('loadcells:data', r) } }

  async startUdp(port = 9300) {
    this.stopUdp()
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    s.on('message', (b) => this.emit(parseCellPacket(b)))
    await new Promise<void>((res, rej) => { s.once('error', rej); s.bind(port, () => res()) })
    this.udp = s; this.port = port
    return { port }
  }
  stopUdp() { this.udp?.close(); this.udp = undefined; this.port = 0 }

  async followFile(path: string) {
    this.stopFile()
    const st = await fs.stat(path)
    const csv = new CsvFollower()
    // read the header (first 4 kB) so a log that is already running parses from its current end
    const fh = await fs.open(path, 'r')
    try { const b = Buffer.alloc(Math.min(4096, st.size)); await fh.read(b, 0, b.length, 0); csv.feed(b.toString('utf8').split(/\r?\n/)[0] ?? '') } finally { await fh.close() }
    this.file = { path, pos: st.size, csv }
    const read = async () => {
      const f = this.file
      if (!f) return
      try {
        const s2 = await fs.stat(f.path)
        if (s2.size < f.pos) f.pos = 0 // file rotated or rewritten
        if (s2.size === f.pos) return
        const h = await fs.open(f.path, 'r')
        try {
          const b = Buffer.alloc(Math.min(s2.size - f.pos, 1 << 20))
          await h.read(b, 0, b.length, f.pos)
          const text = b.toString('utf8')
          const cut = text.lastIndexOf('\n') + 1 // only whole lines
          f.pos += Buffer.byteLength(text.slice(0, cut))
          this.emit(f.csv.feed(text.slice(0, cut)))
        } finally { await h.close() }
      } catch { /* file busy: next change */ }
    }
    this.watcher = watch(path, () => void read())
    const poll = setInterval(() => (this.file ? void read() : clearInterval(poll)), 1000) // some loggers don't raise change events
    return { path }
  }
  stopFile() { this.watcher?.close(); this.watcher = undefined; this.file = undefined }

  status() { return { udpPort: this.port, file: this.file?.path, lastAgeS: this.last ? (Date.now() - this.last) / 1000 : undefined } }
  stopAll() { this.stopUdp(); this.stopFile() }
}
