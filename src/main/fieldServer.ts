// Serves the phone field viewer on the local network. Read-only: one page and its version, behind a random
// path token so only someone with the QR code or link can open it. Nothing leaves the local network.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'

export class FieldServer {
  private server?: Server
  private html = ''
  private version = ''
  private token = ''
  port = 0

  update(html: string) {
    this.html = html
    this.version = createHash('sha1').update(html).digest('hex').slice(0, 12)
  }

  async start(html: string, port = 8765): Promise<{ urls: string[]; port: number }> {
    this.update(html)
    if (!this.server) {
      this.token = randomBytes(6).toString('hex')
      const server = createServer((req, res) => {
        const path = (req.url ?? '/').split('?')[0]
        const base = '/' + this.token + '/'
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        if (path === base || path === base + 'index.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'" })
          res.end(this.html)
        } else if (path === base + 'v') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(this.version) }
        else if (path === '/' + this.token) { res.writeHead(302, { Location: base }); res.end() }
        else { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found. Scan the QR code in OpenRig Studio again.') }
      })
      await new Promise<void>((resolve, reject) => {
        let p = port
        server.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EADDRINUSE' && p < port + 20) server.listen(++p, '0.0.0.0'); else reject(e) })
        server.on('listening', () => resolve())
        server.listen(p, '0.0.0.0')
      })
      this.server = server
      const addr = server.address()
      this.port = typeof addr === 'object' && addr ? addr.port : port
    }
    return { urls: this.urls(), port: this.port }
  }

  urls() {
    if (!this.server) return []
    const out: string[] = []
    for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${this.port}/${this.token}/`)
    }
    return out.length ? out : [`http://127.0.0.1:${this.port}/${this.token}/`]
  }

  stop() { this.server?.close(); this.server = undefined; this.token = '' }
  get running() { return !!this.server }
}
