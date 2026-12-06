export type EquipmentKind = 'floor' | 'distro' | 'node'
export type PortKind = 'audio' | 'dmx' | 'power' | 'data'
export interface EquipmentPort { label: string; kind: PortKind; connector: string; assignment?: string }
export interface PatchEquipment { kind: EquipmentKind; preset: string; ports: EquipmentPort[]; distroName?: string }

export const EQUIPMENT_PRESETS = {
  floor: [
    { id: 'floor-mixed', name: 'Floor patch box', ports: [
      { label: 'A1', kind: 'audio', connector: 'XLR 3' }, { label: 'DMX 1', kind: 'dmx', connector: 'XLR 5' },
      { label: 'P1', kind: 'power', connector: 'Mains outlet' }, { label: 'D1', kind: 'data', connector: 'RJ45' }
    ] }
  ],
  node: [
    ...['Art-Net', 'sACN', 'MA-Net'].map((name) => ({ id: name, name: name + ' network node', ports: [
      { label: 'Network', kind: 'data' as const, connector: 'etherCON', assignment: name },
      ...Array.from({ length: 4 }, (_, i) => ({ label: 'DMX ' + (i + 1), kind: 'dmx' as const, connector: 'XLR 5', assignment: 'Universe ' + (i + 1) }))
    ] }))
  ]
} satisfies Record<'floor' | 'node', { id: string; name: string; ports: EquipmentPort[] }[]>
