interface MainsReading { watts?: number; amps?: number }
export interface AmplifierType {
  id: string
  name: string
  channels: number
  basis: string
  source: string
  mains?: MainsReading
  lowVoltage?: MainsReading
}

const yamahaSource = 'https://data.yamaha.com/files/download/other_assets/6/792726/px10_en_ts_c0.pdf'
export const AMPLIFIERS: AmplifierType[] = [
  { id: 'db-d40', name: 'd&b D40', channels: 4, basis: 'Rated mains current, 208–240 V or 100–127 V', source: 'https://www.dbaudio.com/assets/products/downloads/ti/dbaudio-technical-information-ti-426-1.1-en.pdf', mains: { amps: 13 }, lowVoltage: { amps: 20 } },
  { id: 'db-d90', name: 'd&b D90', channels: 4, basis: 'Rated mains current, 208–240 V or 100–127 V', source: 'https://www.dbaudio.com/assets/products/downloads/manuals-documentation/electronics/dbaudio-datasheet-d90-1.2-en.pdf', mains: { amps: 16 }, lowVoltage: { amps: 30 } },
  { id: 'db-40d', name: 'd&b 40D', channels: 4, basis: 'Rated mains current, 208–240 V or 100–127 V', source: 'https://www.dbaudio.com/assets/products/downloads/manuals-documentation/electronics/dbaudio-reference-manual-40d-1.3-en.pdf', mains: { amps: 13 }, lowVoltage: { amps: 20 } },
  { id: 'la-la4x', name: 'L-Acoustics LA4X', channels: 4, basis: 'Enter the mains figure from the controller manual for your configuration.', source: 'https://www.l-acoustics.com/products/la4x/' },
  { id: 'la-la12x', name: 'L-Acoustics LA12X', channels: 4, basis: 'Enter the mains figure from the controller manual for your configuration.', source: 'https://www.l-acoustics.com/products/la12x/' },
  { id: 'powersoft-t604', name: 'Powersoft T604', channels: 4, basis: '1/8 output power, 4 Ω. Verify the expected mains draw for your program.', source: 'https://www.powersoft.com/en/products/touring-amps/t604', mains: { watts: 1027, amps: 5.2 }, lowVoltage: { watts: 1054, amps: 9.5 } },
  ...([
    ['px10', 310], ['px8', 280], ['px5', 230], ['px3', 160]
  ] as const).map(([id, watts]) => ({
    id: `yamaha-${id}`, name: `Yamaha ${id.toUpperCase()}`, channels: 2,
    basis: '1/8 maximum output, 4 Ω, pink noise on both channels.', source: yamahaSource,
    mains: { watts }
  }))
]

export function amplifierMains(amp: AmplifierType | undefined, voltage: number): MainsReading {
  if (!amp) return {}
  if (voltage < 160) return amp.lowVoltage ?? (amp.mains?.amps ? {} : amp.mains) ?? {}
  return amp.mains ?? {}
}

export const DISTRO_PROFILES = [
  { id: 'ce32', label: '32 A 3-phase IEC', amps: 32, ways: 12 },
  { id: 'ce63', label: '63 A 3-phase IEC', amps: 63, ways: 18 },
  { id: 'ce125', label: '125 A 3-phase IEC', amps: 125, ways: 24 },
  { id: 'lock200', label: '200 A Powerlock feed', amps: 200, ways: 36 },
  { id: 'lock400', label: '400 A Powerlock feed', amps: 400, ways: 48 },
  { id: 'lock630', label: '630 A Powerlock feed', amps: 630, ways: 60 }
] as const

export type DistroProfileId = (typeof DISTRO_PROFILES)[number]['id']
