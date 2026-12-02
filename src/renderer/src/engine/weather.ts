// Outdoor weather for previz: time of day, cloud, rain, fog and wind, plus checks against the
// wind limits in the event's wind management plan.
export interface Weather {
  on: boolean
  hour: number // 0–24 local solar time
  cloud: number // 0–1
  rain: number // 0–1 (0 dry, 0.3 light, 0.7 heavy, 1 storm)
  fog: number // 0–1
  windMs: number // mean wind, m/s
  gustMs?: number
  windFrom: number // degrees, direction the wind comes FROM (0 = +Y / upstage, 90 = +X)
  /** wind management plan: start securing / stop the show and lower or evacuate */
  operateLimitMs?: number
  stopLimitMs?: number
}
export const WEATHER_DEFAULT: Weather = { on: true, hour: 15, cloud: 0.2, rain: 0, fog: 0, windMs: 4, gustMs: 7, windFrom: 270 }
export const WEATHER_PRESETS: Record<string, Partial<Weather>> = {
  'Clear afternoon': { hour: 15, cloud: 0.1, rain: 0, fog: 0, windMs: 3, gustMs: 5 },
  'Golden hour': { hour: 18.6, cloud: 0.25, rain: 0, fog: 0.05, windMs: 2, gustMs: 4 },
  'Blue hour / show start': { hour: 19.6, cloud: 0.2, rain: 0, fog: 0.1, windMs: 2, gustMs: 4 },
  'Night show': { hour: 22, cloud: 0.3, rain: 0, fog: 0.1, windMs: 3, gustMs: 5 },
  'Overcast': { hour: 13, cloud: 0.9, rain: 0, fog: 0.1, windMs: 5, gustMs: 8 },
  'Light rain': { hour: 14, cloud: 0.85, rain: 0.3, fog: 0.15, windMs: 6, gustMs: 10 },
  'Heavy rain, gusty': { hour: 16, cloud: 1, rain: 0.8, fog: 0.25, windMs: 11, gustMs: 18 },
  'Morning fog': { hour: 7, cloud: 0.5, rain: 0, fog: 0.75, windMs: 1, gustMs: 2 }
}

/** Sun direction (stage frame, Z up) and elevation for an hour of a mid-latitude equinox day; south is −Y. */
export function sunAt(hour: number) {
  const h = ((hour - 12) / 12) * Math.PI // −π at midnight, 0 at noon
  const elevation = Math.asin(Math.max(-1, Math.min(1, Math.cos(h) * 0.72))) // ~46° at noon
  const azimuth = h // east in the morning (+X… mirrored), west in the evening
  return { x: -Math.sin(azimuth) * Math.cos(elevation), y: -Math.cos(azimuth) * Math.cos(elevation) * 0.6, z: Math.sin(elevation), elevationDeg: elevation * 180 / Math.PI }
}

export const beaufort = (ms: number) => {
  const scale: [number, string][] = [[0.5, 'calm'], [1.6, 'light air'], [3.4, 'light breeze'], [5.5, 'gentle breeze'], [8, 'moderate breeze'], [10.8, 'fresh breeze'], [13.9, 'strong breeze'], [17.2, 'near gale'], [20.8, 'gale'], [24.5, 'strong gale'], [Infinity, 'storm']]
  const i = scale.findIndex(([v]) => ms < v)
  return { force: i, name: scale[i][1] }
}

export function weatherChecks(w: Weather): { level: 'error' | 'warn' | 'info'; text: string }[] {
  if (!w.on) return []
  const out: { level: 'error' | 'warn' | 'info'; text: string }[] = []
  const gust = w.gustMs ?? w.windMs
  if (!w.operateLimitMs || !w.stopLimitMs) out.push({ level: 'info', text: 'Enter the wind limits from the structure supplier\'s wind management plan to check the forecast against them.' })
  if (w.stopLimitMs && gust >= w.stopLimitMs) out.push({ level: 'error', text: `Gusts of ${gust.toFixed(0)} m/s reach the stop limit (${w.stopLimitMs} m/s): lower or remove wind-sensitive items and clear the area as the plan says.` })
  else if (w.operateLimitMs && gust >= w.operateLimitMs) out.push({ level: 'warn', text: `Gusts of ${gust.toFixed(0)} m/s pass the operating limit (${w.operateLimitMs} m/s): take the plan's actions (remove banners and scrims, lower flown screens).` })
  if (w.rain > 0.2) out.push({ level: 'warn', text: 'Rain: check the IP rating of every fixture, connector and distro exposed to weather, and cover or move what is not rated.' })
  if (w.rain > 0.6) out.push({ level: 'warn', text: 'Heavy rain: water on decks and cable runs is a slip and electrical hazard. Plan drainage, matting and RCD protection.' })
  if (w.fog > 0.5) out.push({ level: 'info', text: 'Dense fog scatters beams heavily and hides lasers\' beam paths from spotters.' })
  return out
}
