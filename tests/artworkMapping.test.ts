import { describe, expect, it } from 'vitest'
import { artworkMapping, imageFitSize } from '../src/renderer/src/engine/artworkMapping'
import { makeBox } from '../src/renderer/src/lib/store'

describe('surface artwork mapping', () => {
  it('retains the gap and vertical offset between linked walls', () => {
    const a = makeBox('A', { x: 0, y: 0, z: 2 }, { x: 2, y: .1, z: 2 }, 'screen')
    const b = makeBox('B', { x: 4, y: 0, z: 3 }, { x: 2, y: .1, z: 2 }, 'screen')
    a.media = { kind: 'image', imageData: 'example', brightness: 1 }
    b.artworkSourceId = a.id
    expect(artworkMapping(a, [a, b])).toMatchObject({ size: [6, 3], centre: [-2, -.5] })
    expect(artworkMapping(b, [a, b])).toMatchObject({ size: [6, 3], centre: [2, .5], media: a.media })
  })

  it('fits or crops the image without changing its aspect ratio', () => {
    expect(imageFitSize(6, 3, 1, 'contain')).toEqual([3, 3])
    expect(imageFitSize(6, 3, 1, 'cover')).toEqual([6, 6])
    expect(imageFitSize(6, 3, 1, 'stretch')).toEqual([6, 3])
  })
})
