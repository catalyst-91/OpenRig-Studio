import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

export async function convertRodeoDrawing(cli: string, source: string) {
  const extension = extname(source)
  const name = basename(source, extension) + '.dxf'
  const directory = await fs.mkdtemp(join(tmpdir(), 'openrig-rodeo-'))
  try {
    const path = join(directory, 'drawing.dxf')
    // Run the user-installed Node entry point directly, including on Windows where npm uses a shell shim.
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' }
    try {
      await execute(process.execPath, [cli, 'convert', source, path, '--dxf-layers', 'layers'], {
        env, timeout: 120_000, maxBuffer: 512_000, windowsHide: true
      })
    } catch {
      throw new Error('Rodeo could not convert this drawing. Check your Rodeo installation and drawing version, or choose a companion DXF, PDF or MVR export.')
    }
    const stat = await fs.stat(path).catch(() => null)
    if (!stat?.isFile() || stat.size === 0 || stat.size > 100 * 1024 ** 2)
      throw new Error('Rodeo did not produce a usable DXF under 100 MB.')
    return { name, path: source, data: new Uint8Array(await fs.readFile(path)) }
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
}
