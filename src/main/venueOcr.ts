import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const vision = `
ObjC.import('Foundation');
ObjC.import('Vision');
function run(argv) {
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = argv[1] === 'accurate' ? 0 : 1;
  request.usesLanguageCorrection = false;
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(argv[0]), $({}));
  const error = Ref();
  if (!handler.performRequestsError($([request]), error)) throw Error('Text recognition did not complete.');
  const results = request.results;
  const rows = [];
  for (let i = 0; i < results.count; i++) {
    const row = results.objectAtIndex(i);
    const text = ObjC.unwrap(row.topCandidates(1).firstObject.string);
    const b = row.boundingBox;
    rows.push({ text, x: b.origin.x, y: 1 - b.origin.y - b.size.height, w: b.size.width, h: b.size.height });
  }
  return JSON.stringify(rows);
}
`

export async function recogniseDrawingText(image: unknown, accurate = false) {
  if (process.platform !== 'darwin') throw new Error('Local image text recognition is available on macOS. Use a searchable PDF for automatic table reading on this platform.')
  if (typeof image !== 'string' || image.length > 18_000_000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(image))
    throw new Error('Choose a rendered PDF sheet for text recognition.')
  const dir = await fs.mkdtemp(join(tmpdir(), 'openrig-drawing-'))
  try {
    const script = join(dir, 'recognise.js')
    const file = join(dir, image.startsWith('data:image/png') ? 'sheet.png' : 'sheet.jpg')
    await Promise.all([fs.writeFile(script, vision), fs.writeFile(file, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))])
    const { stdout } = await execute('/usr/bin/osascript', ['-l', 'JavaScript', script, file, accurate ? 'accurate' : 'fast'], { timeout: 60000, maxBuffer: 3_000_000 })
    return JSON.parse(stdout)
  } catch {
    throw new Error('macOS could not read text from this sheet. Try a searchable PDF or check the source drawing manually.')
  } finally { await fs.rm(dir, { recursive: true, force: true }) }
}
