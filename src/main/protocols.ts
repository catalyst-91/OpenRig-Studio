// Wire formats for the console link: OSC 1.0, PosiStageNet v2 and CITP/PINF peer location.
// Pure functions on Buffers so they can be tested without sockets.

// ---------- OSC ----------
export type OscArg = number | string | { f: number }
const pad4 = (n: number) => (n + 3) & ~3

function oscString(s: string) {
  const raw = Buffer.from(s + '\0', 'utf8')
  const out = Buffer.alloc(pad4(raw.length))
  raw.copy(out)
  return out
}

/** Encode one OSC message. Integers go as int32, { f } as float32, strings as strings. */
export function oscEncode(address: string, args: OscArg[] = []) {
  const tags = ',' + args.map((a) => (typeof a === 'string' ? 's' : typeof a === 'number' ? 'i' : 'f')).join('')
  const parts = [oscString(address), oscString(tags)]
  for (const a of args) {
    if (typeof a === 'string') parts.push(oscString(a))
    else { const b = Buffer.alloc(4); if (typeof a === 'number') b.writeInt32BE(a | 0); else b.writeFloatBE(a.f); parts.push(b) }
  }
  return Buffer.concat(parts)
}

export interface OscMessage { address: string; args: (number | string | boolean | null)[] }

function readStr(b: Buffer, o: number): [string, number] {
  let e = o
  while (e < b.length && b[e] !== 0) e++
  return [b.toString('utf8', o, e), pad4(e + 1)]
}

/** Decode an OSC packet (message or bundle) into messages. */
export function oscDecode(b: Buffer): OscMessage[] {
  if (b.length >= 8 && b.toString('ascii', 0, 7) === '#bundle') {
    const out: OscMessage[] = []
    let o = 16
    while (o + 4 <= b.length) {
      const n = b.readInt32BE(o); o += 4
      out.push(...oscDecode(b.subarray(o, o + n))); o += n
    }
    return out
  }
  const [address, o1] = readStr(b, 0)
  if (!address.startsWith('/')) return []
  let o = o1
  const args: OscMessage['args'] = []
  if (o < b.length && b[o] === 0x2c) {
    const [tags, o2] = readStr(b, o); o = o2
    for (const t of tags.slice(1)) {
      if (t === 'i') { args.push(b.readInt32BE(o)); o += 4 }
      else if (t === 'f') { args.push(b.readFloatBE(o)); o += 4 }
      else if (t === 'h') { args.push(Number(b.readBigInt64BE(o))); o += 8 }
      else if (t === 'd') { args.push(b.readDoubleBE(o)); o += 8 }
      else if (t === 's' || t === 'S') { const [s, o3] = readStr(b, o); args.push(s); o = o3 }
      else if (t === 'b') { const n = b.readInt32BE(o); o = pad4(o + 4 + n); args.push(null) }
      else if (t === 'T') args.push(true)
      else if (t === 'F') args.push(false)
      else if (t === 'N') args.push(null)
    }
  }
  return [{ address, args }]
}

/** One fixture from Eos's "/eos/out/get/patch/<chan>/<part>/list/<index>/<count>" reply. */
export interface EosPatchEntry { channel: number; part: number; label: string; manufacturer: string; model: string; address: number }
export function eosPatchEntry(m: OscMessage): EosPatchEntry | undefined {
  const r = /^\/eos\/out\/get\/patch\/(\d+)\/(\d+)\/list\/\d+\/\d+$/.exec(m.address)
  if (!r) return undefined
  // args: index, uid, label, manufacturer, model, address, intensity address, level, gel, text1…
  const [, , label, manufacturer, model, address] = m.args
  return { channel: Number(r[1]), part: Number(r[2]), label: String(label ?? ''), manufacturer: String(manufacturer ?? ''), model: String(model ?? ''), address: Number(address ?? 0) }
}

// ---------- PosiStageNet v2 ----------
export const PSN_GROUP = '236.10.10.10'
export const PSN_PORT = 56565
export interface PsnTracker { id: number; name?: string; pos: [number, number, number]; speed?: [number, number, number]; ori?: [number, number, number] }

function chunk(id: number, data: Buffer, sub: boolean) {
  const h = Buffer.alloc(4)
  h.writeUInt32LE(((id & 0xffff) | ((data.length & 0x7fff) << 16) | (sub ? 0x80000000 : 0)) >>> 0)
  return Buffer.concat([h, data])
}
const floats = (v: number[]) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b }
function psnHeader(timestampUs: bigint, frame: number) {
  const b = Buffer.alloc(12)
  b.writeBigUInt64LE(timestampUs, 0); b.writeUInt8(2, 8); b.writeUInt8(3, 9); b.writeUInt8(frame & 0xff, 10); b.writeUInt8(1, 11)
  return chunk(0x0000, b, false)
}

export function psnData(trackers: PsnTracker[], timestampUs: bigint, frame: number) {
  const list = trackers.map((t) => chunk(t.id, Buffer.concat([
    chunk(0x0000, floats(t.pos), false),
    ...(t.speed ? [chunk(0x0001, floats(t.speed), false)] : []),
    ...(t.ori ? [chunk(0x0002, floats(t.ori), false)] : [])
  ]), true))
  return chunk(0x6755, Buffer.concat([psnHeader(timestampUs, frame), chunk(0x0001, Buffer.concat(list), true)]), true)
}

export function psnInfo(system: string, trackers: PsnTracker[], timestampUs: bigint, frame: number) {
  const list = trackers.map((t) => chunk(t.id, chunk(0x0000, Buffer.from(t.name ?? `Tracker ${t.id}`, 'utf8'), false), true))
  return chunk(0x6756, Buffer.concat([psnHeader(timestampUs, frame), chunk(0x0001, Buffer.from(system, 'utf8'), false), chunk(0x0002, Buffer.concat(list), true)]), true)
}

interface Chunk { id: number; data: Buffer; sub: boolean }
function chunks(b: Buffer): Chunk[] {
  const out: Chunk[] = []
  let o = 0
  while (o + 4 <= b.length) {
    const h = b.readUInt32LE(o)
    const id = h & 0xffff, len = (h >>> 16) & 0x7fff, sub = (h & 0x80000000) !== 0
    out.push({ id, data: b.subarray(o + 4, o + 4 + len), sub })
    o += 4 + len
  }
  return out
}

/** Decode a PSN packet: data packets give positions, info packets give names. */
export function psnDecode(b: Buffer): { kind: 'data' | 'info'; system?: string; trackers: PsnTracker[] } | undefined {
  const [top] = chunks(b)
  if (!top || (top.id !== 0x6755 && top.id !== 0x6756)) return undefined
  const kind = top.id === 0x6755 ? 'data' : 'info'
  const trackers: PsnTracker[] = []
  let system: string | undefined
  for (const c of chunks(top.data)) {
    if (kind === 'info' && c.id === 0x0001) system = c.data.toString('utf8')
    const listId = kind === 'data' ? 0x0001 : 0x0002
    if (c.id !== listId) continue
    for (const t of chunks(c.data)) {
      const tr: PsnTracker = { id: t.id, pos: [0, 0, 0] }
      for (const f of chunks(t.data)) {
        if (kind === 'info' && f.id === 0x0000) tr.name = f.data.toString('utf8')
        if (kind === 'data' && f.data.length >= 12) {
          const v: [number, number, number] = [f.data.readFloatLE(0), f.data.readFloatLE(4), f.data.readFloatLE(8)]
          if (f.id === 0x0000) tr.pos = v
          else if (f.id === 0x0001) tr.speed = v
          else if (f.id === 0x0002) tr.ori = v
        }
      }
      trackers.push(tr)
    }
  }
  return { kind, system, trackers }
}

/** Stage frame (x stage left, y upstage, z up) to PSN's (x, y up, z towards the audience). */
export const toPsn = (x: number, y: number, z: number): [number, number, number] => [x, z, -y]
export const fromPsn = (v: [number, number, number]) => ({ x: v[0], y: -v[2], z: v[1] })

// ---------- CITP / PINF ----------
export const CITP_GROUP = '224.0.0.180'
export const CITP_PORT = 4809
const ucs1 = (s: string) => Buffer.from(s + '\0', 'latin1')

/** A CITP PINF/PLoc peer-location message announcing this program. */
export function citpPLoc(name: string, type = 'Visualizer', state = 'Running', tcpPort = 0) {
  const body = Buffer.concat([Buffer.from('PLoc', 'ascii'), (() => { const b = Buffer.alloc(2); b.writeUInt16LE(tcpPort); return b })(), ucs1(type), ucs1(name), ucs1(state)])
  const head = Buffer.alloc(20)
  head.write('CITP', 0, 'ascii'); head.writeUInt8(1, 4); head.writeUInt8(0, 5); head.writeUInt16LE(0, 6)
  head.writeUInt32LE(20 + body.length, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(0, 14); head.write('PINF', 16, 'ascii')
  return Buffer.concat([head, body])
}

export interface CitpPeer { name: string; type: string; state: string; tcpPort: number }
export function citpDecode(b: Buffer): CitpPeer | undefined {
  if (b.length < 26 || b.toString('ascii', 0, 4) !== 'CITP' || b.toString('ascii', 16, 20) !== 'PINF') return undefined
  const kind = b.toString('ascii', 20, 24)
  const str = (o: number): [string, number] => { let e = o; while (e < b.length && b[e] !== 0) e++; return [b.toString('latin1', o, e), e + 1] }
  if (kind === 'PLoc') {
    const tcpPort = b.readUInt16LE(24)
    const [type, o1] = str(26), [name, o2] = str(o1), [state] = str(o2)
    return { name, type, state, tcpPort }
  }
  if (kind === 'PNam') { const [name] = str(24); return { name, type: '', state: '', tcpPort: 0 } }
  return undefined
}
