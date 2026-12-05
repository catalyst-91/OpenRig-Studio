export interface BeatLock { bpm: number; at: number }

/** Find the recurring pulse from recent onsets. Times are in seconds. */
export function beatLock(onsets: readonly number[], now: number): BeatLock | undefined {
  const recent = onsets.filter((time) => time >= now - 10)
  const at = recent.at(-1)
  if (at == null || now - at > 2 || recent.length < 5) return
  const intervals = recent.slice(1).map((time, i) => time - recent[i])
    .filter((interval) => interval >= .25 && interval <= 1.25)
  const best = intervals.map((interval) => intervals.filter((other) => Math.abs(other - interval) < interval * .09))
    .sort((a, b) => b.length - a.length)[0]
  if (!best || best.length < 4 || best.length < (recent.length - 1) * .5) return
  let bpm = 60 * best.length / best.reduce((sum, interval) => sum + interval, 0)
  while (bpm > 180) bpm /= 2
  while (bpm < 60) bpm *= 2
  return { bpm, at }
}
