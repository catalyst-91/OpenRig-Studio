import { createServer } from 'node:http'

export const DROPBOX_REDIRECT_URI = 'http://localhost:53682/dropbox/callback'

export async function receiveDropboxCode(
  state: string, openBrowser: () => Promise<void>, cancelled: AbortSignal,
) {
  const redirect = new URL(DROPBOX_REDIRECT_URI)
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(180_000)])
  const server = createServer()
  let complete = false
  const code = new Promise<string>((resolve, reject) => {
    server.on('request', (request, response) => {
      const url = new URL(redirect.origin + (request.url?.startsWith('/') ? request.url : '/'))
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store')
      if (request.method !== 'GET' || request.headers.host !== redirect.host ||
          url.pathname !== redirect.pathname || url.searchParams.get('state') !== state || complete) {
        response.writeHead(400).end('This Dropbox authorization request is invalid.')
        return
      }
      complete = true
      const value = url.searchParams.get('code')
      if (!value || value.length > 2048 || url.searchParams.has('error')) {
        response.end('Dropbox sign-in was not completed. Return to OpenRig Studio to try again.')
        reject(new Error('Dropbox sign-in was declined or cancelled.'))
        return
      }
      response.end('Authorization returned to OpenRig Studio. You can close this tab.')
      resolve(value)
    })
    signal.addEventListener('abort', () => reject(new Error(cancelled.aborted
      ? 'Dropbox sign-in cancelled.' : 'Dropbox sign-in timed out. Try again.')), { once: true })
  })
  // A browser can return before launch completes, or while the app is cancelling.
  void code.catch(() => undefined)
  try {
    signal.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(Number(redirect.port), '127.0.0.1', () => resolve())
    }).catch(() => { throw new Error('The Dropbox callback port is busy. Close other OpenRig windows and try again.') })
    signal.throwIfAborted()
    await openBrowser()
    return await code
  } finally {
    server.close()
    server.closeIdleConnections()
  }
}
