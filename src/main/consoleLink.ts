// Two-way link with lighting consoles and tracking systems:
//   ETC Eos over OSC (UDP): pull the patch, send command lines
//   grandMA3 over OSC (UDP): send command lines
//   PosiStageNet: send performer / tracker positions, receive trackers from a tracking system
//   CITP: announce this program and list the CITP peers (consoles, media servers) on the network
import dgram from 'node:dgram'
import type { BrowserWindow } from 'electron'
import { CITP_GROUP, CITP_PORT, citpDecode, citpPLoc, eosPatchEntry, oscDecode, oscEncode, PSN_GROUP, PSN_PORT, psnData, psnDecode, psnInfo, type CitpPeer, type EosPatchEntry, type PsnTracker } from './protocols'

export class ConsoleLink {
  private eos?: dgram.Socket
  private eosTarget?: { host: string; port: number }
  private patch: EosPatchEntry[] = []
  private patchWait?: { count: number; done: (p: EosPatchEntry[]) => void; timer: NodeJS.Timeout }
  private lastEos = 0
  private psnOut?: dgram.Socket
  private psnIn?: dgram.Socket
  private psnFrame = 0
  private psnNames: PsnTracker[] = []
  private psnInfoTimer?: NodeJS.Timeout
  private citp?: dgram.Socket
  private citpTimer?: NodeJS.Timeout
  private peers = new Map<string, CitpPeer & { host: string; seen: number }>()
  private start = process.hrtime.bigint()

  constructor(private win: () => BrowserWindow | null) {}

  // ---------- Eos / MA3 over OSC ----------
  async eosConnect(host: string, txPort = 8000, rxPort = 8001) {
    this.eos?.close()
    this.eosTarget = { host, port: txPort }
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    s.on('message', (msg) => {
      this.lastEos = Date.now()
      for (const m of oscDecode(msg)) this.onEos(m)
    })
    await new Promise<void>((res, rej) => { s.once('error', rej); s.bind(rxPort, () => res()) })
    this.eos = s
    this.send('/eos/ping', ['openrig'])
    return true
  }

  private send(address: string, args: (string | number)[] = []) {
    if (!this.eos || !this.eosTarget) throw new Error('Not connected to the console.')
    this.eos.send(oscEncode(address, args), this.eosTarget.port, this.eosTarget.host)
  }

  private onEos(m: ReturnType<typeof oscDecode>[number]) {
    if (m.address === '/eos/out/get/patch/count' && this.patchWait) {
      this.patchWait.count = Number(m.args[0] ?? 0)
      if (!this.patchWait.count) this.finishPatch()
      for (let i = 0; i < this.patchWait.count; i++) this.send(`/eos/get/patch/index/${i}`)
      return
    }
    const e = eosPatchEntry(m)
    if (e && this.patchWait) {
      if (!this.patch.some((p) => p.channel === e.channel && p.part === e.part)) this.patch.push(e)
      if (this.patch.length >= this.patchWait.count) this.finishPatch()
    }
  }

  private finishPatch() {
    if (!this.patchWait) return
    clearTimeout(this.patchWait.timer)
    const done = this.patchWait.done
    this.patchWait = undefined
    done([...this.patch].sort((a, b) => a.channel - b.channel || a.part - b.part))
  }

  eosPullPatch(timeoutMs = 8000): Promise<EosPatchEntry[]> {
    this.patch = []
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        const got = this.patch.length
        this.patchWait = undefined
        if (got) res([...this.patch]); else rej(new Error('No reply from the console. Check its OSC UDP ports (receive ' + this.eosTarget?.port + ') and that OSC RX/TX are on.'))
      }, timeoutMs)
      this.patchWait = { count: Infinity, done: res, timer }
      this.send('/eos/get/patch/count')
    })
  }

  /** Command lines to the console. Eos: /eos/cmd; grandMA3: /<prefix>/cmd. */
  sendCommands(kind: 'eos' | 'ma3', lines: string[], host?: string, port?: number, prefix = 'gma3') {
    const sock = this.eos ?? dgram.createSocket('udp4')
    const target = host ? { host, port: port ?? (kind === 'eos' ? 8000 : 8000) } : this.eosTarget
    if (!target) throw new Error('Not connected to the console.')
    let n = 0
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || line.startsWith('//')) continue
      const addr = kind === 'eos' ? '/eos/newcmd' : `/${prefix}/cmd`
      const text = kind === 'eos' && !/enter\s*$/i.test(line) ? line : line.replace(/\s*enter\s*$/i, kind === 'eos' ? '#' : '')
      sock.send(oscEncode(addr, [text]), target.port, target.host)
      n++
    }
    if (!this.eos) setTimeout(() => sock.close(), 500)
    return n
  }

  // ---------- PosiStageNet ----------
  psnStart(opts: { send: boolean; receive: boolean; iface?: string; system?: string }) {
    this.psnStop()
    if (opts.send) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      s.bind(() => { try { s.setMulticastTTL(2); if (opts.iface) s.setMulticastInterface(opts.iface) } catch { /* default interface */ } })
      this.psnOut = s
      this.psnInfoTimer = setInterval(() => this.psnOut?.send(psnInfo(opts.system ?? 'OpenRig Studio', this.psnNames, this.ts(), this.psnFrame), PSN_PORT, PSN_GROUP), 1000)
    }
    if (opts.receive) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      const names = new Map<number, string>()
      s.on('message', (msg) => {
        const d = psnDecode(msg)
        if (!d) return
        if (d.kind === 'info') { for (const t of d.trackers) if (t.name) names.set(t.id, t.name); return }
        this.win()?.webContents.send('psn:trackers', d.trackers.map((t) => ({ ...t, name: names.get(t.id) ?? t.name })))
      })
      s.bind(PSN_PORT, () => { try { s.addMembership(PSN_GROUP, opts.iface) } catch { /* no multicast on this interface */ } })
      this.psnIn = s
    }
    return true
  }

  private ts() { return (process.hrtime.bigint() - this.start) / 1000n }

  psnSend(trackers: PsnTracker[]) {
    if (!this.psnOut) return
    this.psnNames = trackers
    this.psnFrame = (this.psnFrame + 1) & 0xff
    this.psnOut.send(psnData(trackers, this.ts(), this.psnFrame), PSN_PORT, PSN_GROUP)
  }

  psnStop() {
    this.psnOut?.close(); this.psnIn?.close()
    this.psnOut = this.psnIn = undefined
    if (this.psnInfoTimer) clearInterval(this.psnInfoTimer)
  }

  // ---------- CITP ----------
  citpStart(name = 'OpenRig Studio') {
    this.citpStop()
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    s.on('message', (msg, r) => {
      const peer = citpDecode(msg)
      if (peer && peer.name !== name) this.peers.set(r.address + peer.name, { ...peer, host: r.address, seen: Date.now() })
    })
    s.bind(CITP_PORT, () => {
      try { s.addMembership(CITP_GROUP) } catch { /* no multicast */ }
      const announce = () => s.send(citpPLoc(name), CITP_PORT, CITP_GROUP)
      announce()
      this.citpTimer = setInterval(announce, 1000)
    })
    this.citp = s
    return true
  }

  citpStop() {
    this.citp?.close(); this.citp = undefined
    if (this.citpTimer) clearInterval(this.citpTimer)
  }

  status() {
    const now = Date.now()
    return {
      eos: !!this.eos, eosHost: this.eosTarget?.host, eosReplying: now - this.lastEos < 10000,
      psnSending: !!this.psnOut, psnReceiving: !!this.psnIn, citp: !!this.citp,
      peers: [...this.peers.values()].filter((p) => now - p.seen < 10000).map(({ seen, ...p }) => ({ ...p, ageS: Math.round((now - seen) / 1000) }))
    }
  }

  stopAll() { this.eos?.close(); this.eos = undefined; this.psnStop(); this.citpStop() }
}
