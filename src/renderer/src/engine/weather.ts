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
  /** real sun position: site latitude/longitude (degrees), date (YYYY-MM-DD), UTC offset (hours)
   *  and which way the stage faces (compass bearing of the audience, from the stage) */
  lat?: number
  lon?: number
  date?: string
  utcOffset?: number
  audienceBearing?: number
  /** surroundings: procedural sky or an HDRI/panorama image, and terrain beyond a flat site */
  sky?: 'procedural' | 'image'
  skyImage?: string
  skyName?: string
  skyRotation?: number
  terrain?: { on: boolean; flatRadius: number; relief: number; size: number; ground: 'grass' | 'sand' | 'tarmac' | 'snow'; seed: number }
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

/** Solar azimuth (degrees clockwise from north) and elevation (degrees) — NOAA's simplified algorithm,
 *  good to a fraction of a degree between about 1950 and 2050. */
export function solarPosition(date: string, hour: number, lat: number, lon: number, utcOffset: number) {
  const [y, m, d] = date.split('-').map(Number)
  const day0 = Date.UTC(y, (m || 1) - 1, d || 1) / 86400000
  const jd = day0 + 2440587.5 + (hour - utcOffset) / 24
  const T = (jd - 2451545) / 36525
  const R = Math.PI / 180
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const C = Math.sin(M * R) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * R) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * R) * 0.000289
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * R)
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * Math.cos((125.04 - 1934.136 * T) * R)
  const decl = Math.asin(Math.sin(eps * R) * Math.sin(lambda * R))
  const yy = Math.tan(eps * R / 2) ** 2
  const eqTime = 4 / R * (yy * Math.sin(2 * L0 * R) - 2 * e * Math.sin(M * R) + 4 * e * yy * Math.sin(M * R) * Math.cos(2 * L0 * R) - 0.5 * yy * yy * Math.sin(4 * L0 * R) - 1.25 * e * e * Math.sin(2 * M * R))
  const trueSolar = ((hour - utcOffset) * 60 + eqTime + 4 * lon + 1440) % 1440
  const ha = (trueSolar / 4 < 0 ? trueSolar / 4 + 180 : trueSolar / 4 - 180) * R
  const zen = Math.acos(Math.max(-1, Math.min(1, Math.sin(lat * R) * Math.sin(decl) + Math.cos(lat * R) * Math.cos(decl) * Math.cos(ha))))
  let az = Math.acos(Math.max(-1, Math.min(1, (Math.sin(lat * R) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat * R) * Math.sin(zen) || 1e-9)))) / R
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360
  return { azimuth: az, elevation: 90 - zen / R }
}

/** Sun direction in the stage frame (Z up). With a site set, the real sun for the date and place;
 *  otherwise a mid-latitude equinox day with south towards the audience (−Y). */
export function sunAt(hour: number, w?: Partial<Weather>) {
  if (w?.lat != null && w.lon != null) {
    const { azimuth, elevation } = solarPosition(w.date ?? new Date().toISOString().slice(0, 10), hour, w.lat, w.lon, w.utcOffset ?? Math.round(w.lon / 15))
    // the audience (−Y) lies at audienceBearing; +Y (upstage) is the opposite bearing
    const rel = (azimuth - ((w.audienceBearing ?? 180) + 180)) * Math.PI / 180
    const el = elevation * Math.PI / 180
    return { x: Math.sin(rel) * Math.cos(el), y: Math.cos(rel) * Math.cos(el), z: Math.sin(el), elevationDeg: elevation, azimuthDeg: azimuth }
  }
  const h = ((hour - 12) / 12) * Math.PI // −π at midnight, 0 at noon
  const elevation = Math.asin(Math.max(-1, Math.min(1, Math.cos(h) * 0.72))) // ~46° at noon
  const azimuth = h // east in the morning (+X… mirrored), west in the evening
  return { x: -Math.sin(azimuth) * Math.cos(elevation), y: -Math.cos(azimuth) * Math.cos(elevation) * 0.6, z: Math.sin(elevation), elevationDeg: elevation * 180 / Math.PI, azimuthDeg: undefined as number | undefined }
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
