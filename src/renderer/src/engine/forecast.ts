// Weather forecast for an outdoor show: hourly wind, gusts, direction and rain for the site and date,
// checked against the wind management plan, and the worst hour carried into the wind load cases.
import type { Weather } from './weather'

export interface ForecastHour { time: string; hour: number; windMs: number; gustMs: number; fromDeg: number; rainMm: number; tempC: number }
export interface ForecastDay {
  hours: ForecastHour[]
  window: ForecastHour[]
  worst?: ForecastHour
  status: 'ok' | 'operate' | 'stop'
  rows: (ForecastHour & { status: 'ok' | 'operate' | 'stop'; stageFrom: number })[]
}

/** Open-Meteo's hourly JSON into hours. */
export function parseForecast(json: unknown): ForecastHour[] {
  const h = (json as { hourly?: Record<string, (number | string | null)[]> })?.hourly
  if (!h?.time) return []
  return h.time.map((t, i) => ({
    time: String(t), hour: Number(String(t).slice(11, 13)) + Number(String(t).slice(14, 16)) / 60,
    windMs: Number(h.wind_speed_10m?.[i] ?? 0), gustMs: Number(h.wind_gusts_10m?.[i] ?? 0), fromDeg: Number(h.wind_direction_10m?.[i] ?? 0),
    rainMm: Number(h.precipitation?.[i] ?? 0), tempC: Number(h.temperature_2m?.[i] ?? NaN)
  }))
}

/** A compass bearing the wind comes from, in the stage frame (0 = from upstage, 90 = from stage left). */
export function stageFrom(compassFrom: number, audienceBearing = 180) {
  const upstage = (audienceBearing + 180) % 360
  return (((compassFrom - upstage) % 360) + 360) % 360
}

export function forecastDay(hours: ForecastHour[], w: Pick<Weather, 'operateLimitMs' | 'stopLimitMs' | 'audienceBearing' | 'date'>, fromHour: number, toHour: number): ForecastDay {
  const day = w.date ? hours.filter((h) => h.time.startsWith(w.date!)) : hours
  const inWin = (h: ForecastHour) => (fromHour <= toHour ? h.hour >= fromHour && h.hour <= toHour : h.hour >= fromHour || h.hour <= toHour)
  const window = day.filter(inWin)
  const op = w.operateLimitMs ?? 15, stop = w.stopLimitMs ?? 20
  const st = (h: ForecastHour) => (h.gustMs >= stop ? 'stop' : h.gustMs >= op ? 'operate' : 'ok') as 'ok' | 'operate' | 'stop'
  const rows = day.map((h) => ({ ...h, status: st(h), stageFrom: stageFrom(h.fromDeg, w.audienceBearing) }))
  const worst = window.reduce<ForecastHour | undefined>((a, h) => (!a || h.gustMs > a.gustMs ? h : a), undefined)
  const status = window.some((h) => st(h) === 'stop') ? 'stop' : window.some((h) => st(h) === 'operate') ? 'operate' : 'ok'
  return { hours: day, window, worst, status, rows }
}

/** Carry the worst hour of the show window into the weather used by the wind cases. */
export function applyWorst(w: Weather, d: ForecastDay): Weather {
  if (!d.worst) return w
  return { ...w, on: true, windMs: Math.round(d.worst.windMs * 10) / 10, gustMs: Math.round(d.worst.gustMs * 10) / 10, windFrom: Math.round(stageFrom(d.worst.fromDeg, w.audienceBearing)), rain: Math.min(1, d.worst.rainMm / 8) }
}
