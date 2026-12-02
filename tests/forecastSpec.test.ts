import { describe, expect, it } from 'vitest'
import { applyWorst, forecastDay, parseForecast, stageFrom } from '../src/renderer/src/engine/forecast'
import { checkRider, equipmentList, parseRider } from '../src/renderer/src/engine/techSpec'
import { WEATHER_DEFAULT } from '../src/renderer/src/engine/weather'
import { makeFixture, makeHoist, newProject } from '../src/renderer/src/lib/store'

const json = { hourly: {
  time: Array.from({ length: 24 }, (_, h) => `2026-12-20T${String(h).padStart(2, '0')}:00`),
  wind_speed_10m: Array.from({ length: 24 }, (_, h) => (h === 20 ? 11 : 5)),
  wind_gusts_10m: Array.from({ length: 24 }, (_, h) => (h === 20 ? 17 : h === 3 ? 25 : 8)),
  wind_direction_10m: Array.from({ length: 24 }, () => 270),
  precipitation: Array.from({ length: 24 }, () => 0),
  temperature_2m: Array.from({ length: 24 }, () => 22)
} }

describe('forecast', () => {
  it('finds the worst show hour, ignoring gusts outside the show', () => {
    const h = parseForecast(json)
    expect(h).toHaveLength(24)
    const d = forecastDay(h, { date: '2026-12-20', operateLimitMs: 15, stopLimitMs: 20, audienceBearing: 180 }, 14, 23)
    expect(d.worst!.hour).toBe(20)
    expect(d.status).toBe('operate')
  })
  it('turns a compass bearing into the stage frame', () => {
    // audience faces south: upstage is north; wind from the west (270) comes from stage right… west is on the left looking north, i.e. −X
    expect(stageFrom(0, 180)).toBe(0)
    expect(stageFrom(270, 180)).toBe(270)
    expect(stageFrom(90, 0)).toBe(270) // audience faces north: upstage is south, east wind is from −X
    const w = applyWorst({ ...WEATHER_DEFAULT, audienceBearing: 180 }, forecastDay(parseForecast(json), { date: '2026-12-20' }, 14, 23))
    expect(w.gustMs).toBe(17); expect(w.windFrom).toBe(270)
  })
})

describe('tech spec and rider', () => {
  it('lists the rig and checks a rider', () => {
    const p = newProject()
    const type = Object.keys(p.fixtureTypes)[0]
    for (let i = 0; i < 6; i++) p.objects.push(makeFixture(p, type, { x: i, y: 0, z: 6 }, { fid: i + 1 }))
    p.objects.push(makeHoist('h1000-d8p', { x: 0, y: 0, z: 8 }, 'M1'), makeHoist('h1000-d8p', { x: 4, y: 0, z: 8 }, 'M2'))
    const items = equipmentList(p)
    const fx = items.find((i) => i.category === 'Lighting')!
    expect(fx.qty).toBe(6)
    const rider = parseRider(`LIGHTING\n8 x ${fx.name}\n- 2 off 1000 kg chain hoist D8+\nHazer x 2\nNotes: all fixtures with safeties`)
    expect(rider.map((r) => r.qty)).toEqual([8, 2, 2])
    const r = checkRider(rider, items)
    expect(r[0].state).toBe('short'); expect(r[0].have).toBe(6)
    expect(r[1].state).toBe('ok')
    expect(r[2].state).toBe('missing')
  })
})
