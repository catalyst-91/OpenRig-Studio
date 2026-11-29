import { describe, expect, it } from 'vitest'
import { defaultAudio, splGrid } from '../src/renderer/src/engine/acoustics'
import { acousticBands } from '../src/renderer/src/engine/splBands'
import { analyse } from '../src/renderer/src/engine/analysis'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { SPEAKER_TYPES } from '../src/renderer/src/library/builtin'
import { makeArray, newProject } from '../src/renderer/src/lib/store'

describe('audience frequency mapping', () => {
  const arranged = () => {
    const project = newProject()
    const type = SPEAKER_TYPES.find((speaker) => speaker.kind === 'point-source' && speaker.maxSpl)!
    const speaker = makeArray(type.id, { x: 0, y: 0, z: 0 }, 1, 0, 'Front fill')
    speaker.stack = true
    speaker.acousticBands = acousticBands('hz,spl,horizontal,vertical\n1000,115,160,100\n4000,95,55,35')
    project.objects.push(speaker)
    project.settings.audio = { ...defaultAudio(), audience: { x0: -4, x1: 5.3, y0: -14, y1: -2.2 }, splFreq: '1k', splReferenceDb: 110 }
    return { project, speaker }
  }

  it('uses the selected band response and a fixed comparison scale', () => {
    const { project } = arranged()
    const one = splGrid(project, [], 2)
    project.settings.audio!.splFreq = '4000'
    const four = splGrid(project, [], 2)
    expect(one).toMatchObject({ supplied: 1, estimated: 0, band: '1 kHz octave', reference: 110, x1: 5.3, y1: -2.2 })
    expect(four).toMatchObject({ supplied: 1, estimated: 0, band: '4 kHz octave', reference: 110 })
    expect(one.max - four.max).toBeGreaterThan(18)
  })

  it('validates entered band data and identifies estimated data in the map', () => {
    expect(() => acousticBands('333,100')).toThrow()
    expect(() => acousticBands('1000,100\n1000,101')).toThrow()
    const { project } = arranged()
    project.settings.audio!.splFreq = '2000'
    expect(splGrid(project, [])).toMatchObject({ supplied: 0, estimated: 1 })
  })

  it('embeds the map and frequency in the titled PDF sheet', () => {
    const { project } = arranged()
    const pdf = buildPdfHtml(project, analyse(project, []), ['audio-spl'], {}, [])
    expect(pdf).toContain('Audience SPL Map · 1 kHz octave')
    expect(pdf).toContain('aria-label="Audience SPL heat map"')
    expect(pdf).toContain('Cabinets with band data: 1')
  })
})
