import qrcode from 'qrcode-generator'

export function shortKey(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36).toUpperCase()
}

export function labelQr(code: string, text: string) {
  const readable = text.normalize('NFKD').replace(/[^\x20-\x7e]/g, ' ').replace(/ +/g, ' ').slice(0, 78)
  const qr = qrcode(0, 'M')
  qr.addData('OPENRIG ' + code + ';\n' + readable)
  qr.make()
  return qr.createSvgTag({ cellSize: 2, margin: 8, scalable: true })
}
