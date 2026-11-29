export const SPL_BANDS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const
export type SplBand = 'broadband' | 'sub' | '1k' | '4k' | `${number}`

export interface AcousticBand {
  hz: number
  spl: number
  horizontal?: number
  vertical?: number
}

export const frequencyOf = (band: SplBand) => band === '1k' ? 1000 : band === '4k' ? 4000 : Number(band)
export const frequencyLabel = (hz: number) => hz >= 1000 ? hz / 1000 + ' kHz' : hz + ' Hz'
export function splBandLabel(band: SplBand) {
  return band === 'broadband' ? 'Broadband' : band === 'sub' ? 'Subwoofers' : frequencyLabel(frequencyOf(band)) + ' octave'
}

export function acousticBands(text: string) {
  const entries = new Map<number, AcousticBand>()
  for (const raw of text.trim().split(/\r?\n/)) {
    if (!raw.trim() || /^hz[,\t]/i.test(raw.trim())) continue
    const [freq, level, h, v, ...rest] = raw.split(/[,\t]/).map((x) => x.trim())
    const hz = Number(freq), spl = Number(level)
    const horizontal = h ? Number(h) : undefined, vertical = v ? Number(v) : undefined
    if (!freq || !level || rest.length || !(SPL_BANDS as readonly number[]).includes(hz) || !Number.isFinite(spl) || spl < 0 || spl > 180 ||
      [horizontal, vertical].some((angle) => angle !== undefined && (!Number.isFinite(angle) || angle <= 0 || angle > 360))) {
      throw new Error('Use Hz, dB at 1 m, optional horizontal degrees, optional vertical degrees. Enter a listed octave centre.')
    }
    if (entries.has(hz)) throw new Error('Use one row per frequency.')
    entries.set(hz, { hz, spl, horizontal, vertical })
  }
  return [...entries.values()].sort((a, b) => a.hz - b.hz)
}
