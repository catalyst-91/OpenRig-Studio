import type { FixtureType } from '../lib/types'

export function fixtureControls(type: FixtureType | undefined, modeName: string) {
  const mode = type?.modes.find((entry) => entry.name === modeName)
  const channels = [...(mode?.channels ?? []), ...(mode?.pixels ?? []).flatMap((pixel) => pixel.channels.map((channel) => channel.attribute))]
    .map((name) => name.toLowerCase().replace(/^pixel\s+\d+\s+/, '').replace(/[^a-z0-9]/g, ''))
  const documented = channels.some((name) => name && !/^(ch(?:annel)?\d+|reserved|unused)$/.test(name))
  const has = (pattern: RegExp) => channels.some((name) => pattern.test(name))
  const generic = type?.source === 'generic'
  const moving = !documented && type?.cls === 'moving'
  const profile = !documented && generic && type?.cls === 'profile'
  const spot = !documented && generic && ['generic:spot', 'generic:beam'].includes(type.id)
  return {
    pan: has(/^pan(?:fine|\d+)?$/) || moving,
    tilt: has(/^tilt(?:fine|\d+)?$/) || moving,
    zoom: has(/^zoom/) || (!documented && generic && (moving || type.cls === 'fresnel')),
    gobo: has(/^gobo/) || spot || profile,
    goboSpin: has(/^gobo.*(?:rot|spin|pos)/) || spot,
    iris: has(/^iris/) || profile || spot,
    focus: has(/^focus/) || profile || spot,
    shutters: has(/^(?:blade|framing|shutterblade)/) || profile,
    dimmer: has(/^(?:dimmer|intensity)/) || !documented,
    colourWheel: has(/^(?:colorwheel|colourwheel|color\d)/),
    rgb: has(/^(?:coloradd[rgb]|colorrgb(?:red|green|blue)|red$|green$|blue$)/) || (!documented && generic),
    cmy: has(/^(?:colorsub[cmy]|colorcmy|cyan$|magenta$|yellow$)/) || spot,
  }
}
