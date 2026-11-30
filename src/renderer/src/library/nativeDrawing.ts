export type NativeDrawingKind = 'vwx' | 'vvn'

export function identifyNativeDrawing(name: string, data: Uint8Array): NativeDrawingKind | undefined {
  const extension = name.split('.').at(-1)?.toLowerCase()
  const header = new TextDecoder('latin1').decode(data.subarray(0, 4096))
  if (extension === 'vwx' && /VectorWorks\s+\d{2,}/i.test(header.slice(0, 256))) return 'vwx'
  if (extension === 'vvn' && header.slice(0, 160).includes('CAST Common Header') && /Vivien/i.test(header)) return 'vvn'
}

export const nativeDrawingSources = {
  vwx: { app: 'Vectorworks', name: 'Vectorworks drawing', guide: 'https://app-help.vectorworks.net/2025/eng/VW2025_Guide/DXFDWG/DXF_DWG_and_DWF_export_procedure.htm' },
  vvn: { app: 'CAST Vivien', name: 'Vivien project', guide: 'https://cast-soft.com/wp-content/uploads/2025/07/Vivien-2025-Release-Notes.pdf' }
} as const
