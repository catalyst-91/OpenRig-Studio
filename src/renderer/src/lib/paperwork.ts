export interface PaperworkAttachment { id: string; name: string; pages: string[] }
export interface PaperworkPage { id: string; name: string; image: string; page: number; total: number }

export function attachmentPages(attachments: PaperworkAttachment[] = []): PaperworkPage[] {
  return attachments.flatMap((file) => file.pages.map((image, i) => ({
    id: file.id + '-' + (i + 1), name: file.name, image, page: i + 1, total: file.pages.length
  })))
}
