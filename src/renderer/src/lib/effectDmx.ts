import type { BoxObj, FixtureObj, FixtureType } from './types'
import { channelValue, useDmx } from './dmx'

export function liveEffectOn(box: BoxObj, fixture: FixtureObj | undefined, type?: FixtureType, live = useDmx.getState().live) {
  const trigger = box.sfx?.triggerChannel
  if (!live || !fixture?.address || !trigger || !type?.modes.some((mode) => mode.name === fixture.mode && trigger <= mode.footprint)) return undefined
  const address = fixture.address + trigger - 1
  return address <= 512 && channelValue(fixture.universe, address) >= (box.sfx?.triggerThreshold ?? 128)
}
