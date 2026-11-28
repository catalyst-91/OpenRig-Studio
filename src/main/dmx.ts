// Art-Net (UDP 6454) and sACN / E1.31 (UDP 5568, multicast) input, Art-Net output.
import dgram from 'node:dgram'
import os from 'node:os'
import type { BrowserWindow } from 'electron'

type Universes = Map<number, Uint8Array> // 1-based "console" universe numbers

export class DmxEngine {
  private artnet?: dgram.Socket
  private sacn?: dgram.Socket
  private out?: dgram.Socket
  private data: Universes = new Map()
  private dirty = new Set<number>()
  private timer?: NodeJS.Timeout
  private seq = 0
  private sacnJoined = new Set<number>()
  status = { artnet: false, sacn: false, packets: 0, sources: new Set<string>(), error: '' }
  artnetUniverseOffset = 1 // Art-Net universe 0 = console universe 1

  constructor(private win: () => BrowserWindow | null) {}

  start(opts: { artnet: boolean; sacn: boolean; sacnUniverses: number[]; bind?: string }) {
    this.stop()
    this.status = { artnet: false, sacn: false, packets: 0, sources: new Set(), error: '' }
    if (opts.artnet) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      s.on('message', (msg, rinfo) => this.onArtnet(msg, rinfo.address))
      s.on('error', (e) => (this.status.error = `Art-Net: ${e.message}`))
      s.bind(6454, opts.bind || '0.0.0.0', () => {
        s.setBroadcast(true)
        this.status.artnet = true
      })
      this.artnet = s
    }
    if (opts.sacn) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      s.on('message', (msg, rinfo) => this.onSacn(msg, rinfo.address))
      s.on('error', (e) => (this.status.error = `sACN: ${e.message}`))
      s.bind(5568, () => {
        this.status.sacn = true
        for (const u of opts.sacnUniverses) this.joinSacn(u)
      })
      this.sacn = s
    }
    this.timer = setInterval(() => this.flush(), 33) // ~30 Hz to the renderer
  }

  joinSacn(u: number) {
    if (!this.sacn || this.sacnJoined.has(u)) return
    const addr = `239.255.${(u >> 8) & 0xff}.${u & 0xff}`
    for (const ifc of localIPv4()) {
      try {
        this.sacn.addMembership(addr, ifc)
      } catch {
        /* interface may not support multicast */
      }
    }
    this.sacnJoined.add(u)
  }

  stop() {
    this.artnet?.close()
    this.sacn?.close()
    this.artnet = this.sacn = undefined
    this.sacnJoined.clear()
    if (this.timer) clearInterval(this.timer)
  }

  private uni(u: number) {
    let d = this.data.get(u)
    if (!d) this.data.set(u, (d = new Uint8Array(512)))
    return d
  }

  private onArtnet(msg: Buffer, from: string) {
    if (msg.length < 18 || msg.toString('ascii', 0, 7) !== 'Art-Net') return
    const op = msg.readUInt16LE(8)
    if (op !== 0x5000) return
    const portAddr = msg.readUInt16LE(14) // SubUni + Net
    const len = msg.readUInt16BE(16)
    const u = portAddr + this.artnetUniverseOffset
    this.uni(u).set(msg.subarray(18, 18 + Math.min(512, len)))
    this.dirty.add(u)
    this.status.packets++
    this.status.sources.add(from)
  }

  private onSacn(msg: Buffer, from: string) {
    if (msg.length < 126) return
    if (msg.toString('ascii', 4, 13) !== 'ASC-E1.17') return
    const u = msg.readUInt16BE(113)
    const start = msg[125]
    if (start !== 0) return // only null start code
    const count = msg.readUInt16BE(123) - 1
    this.uni(u).set(msg.subarray(126, 126 + Math.min(512, count)))
    this.dirty.add(u)
    this.status.packets++
    this.status.sources.add(from)
  }

  /** local controller input (faders) – also mirrored to output if enabled */
  setLocal(u: number, values: { ch: number; v: number }[]) {
    const d = this.uni(u)
    for (const { ch, v } of values) if (ch >= 1 && ch <= 512) d[ch - 1] = v
    this.dirty.add(u)
  }

  private flush() {
    if (!this.dirty.size) return
    const w = this.win()
    const payload: Record<number, number[]> = {}
    for (const u of this.dirty) payload[u] = Array.from(this.data.get(u)!)
    this.dirty.clear()
    w?.webContents.send('dmx:frame', payload)
  }

  // ---------- Art-Net output ----------
  sendArtnet(target: string, universe: number, values: Uint8Array) {
    if (!this.out) {
      this.out = dgram.createSocket('udp4')
      this.out.bind(() => this.out!.setBroadcast(true))
    }
    const port = universe - this.artnetUniverseOffset
    const buf = Buffer.alloc(18 + 512)
    buf.write('Art-Net\0', 0, 'ascii')
    buf.writeUInt16LE(0x5000, 8)
    buf.writeUInt16BE(14, 10) // protocol version
    buf[12] = (this.seq = (this.seq + 1) % 255 || 1)
    buf[13] = 0
    buf.writeUInt16LE(port & 0x7fff, 14)
    buf.writeUInt16BE(512, 16)
    Buffer.from(values).copy(buf, 18, 0, 512)
    this.out.send(buf, 6454, target)
  }

  getStatus() {
    return { ...this.status, sources: [...this.status.sources], interfaces: localIPv4() }
  }
}

function localIPv4() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfo => !!i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address)
}
