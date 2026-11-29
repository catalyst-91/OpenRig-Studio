import type { PaperworkAttachment } from '../lib/paperwork'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { loadSetImage } from '../views/setMeshes'

GlobalWorkerOptions.workerSrc = workerUrl

export async function importPaperwork(file: { name: string; data: Uint8Array }, id: string): Promise<PaperworkAttachment> {
  const name = file.name
  if (!name.toLowerCase().endsWith('.pdf')) {
    return { id, name, pages: [(await loadSetImage(file.data, name, { max: 4096 })).url] }
  }
  const loading = getDocument({ data: file.data.slice() })
  try {
    const doc = await loading.promise
    const pages: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const original = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 4096 / Math.max(original.width, original.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      await page.render({ canvas, viewport, background: '#ffffff' }).promise
      pages.push(canvas.toDataURL('image/jpeg', 0.93))
      page.cleanup()
    }
    return { id, name, pages }
  } finally { await loading.destroy() }
}
