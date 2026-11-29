export type ScreenKind = 'frame' | 'motorised'

export const SCREEN_ATTACHMENTS = {
  legs: { label: 'Ground legs / frame stands', kind: 'ground' },
  easyfly32: { label: 'AV Stumpfl EasyFly · 32 × 32', kind: 'flown' },
  easyfly64: { label: 'AV Stumpfl EasyFly · 64 × 32', kind: 'flown' },
  ratedEyes: { label: 'Rated frame eyes / pick plates', kind: 'flown' },
  casingBrackets: { label: 'Ceiling / truss casing brackets', kind: 'flown' },
  wallBrackets: { label: 'Wall brackets', kind: 'wall' }
} as const

export type ScreenAttachment = keyof typeof SCREEN_ATTACHMENTS
export interface ScreenMount { kind: ScreenKind; attachment: ScreenAttachment; count: number }

export function defaultScreenMount(kind: ScreenKind): ScreenMount {
  return { kind, attachment: kind === 'frame' ? 'legs' : 'casingBrackets', count: 2 }
}

export const EASYFLY_SOURCE = 'https://avstumpfl.com/us/projection-screens/mobile-projection-screens/monoblox/accessories/'
