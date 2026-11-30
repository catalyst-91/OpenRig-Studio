export interface StageBoxModel {
  id: string; name: string; inputs: number; outputs: number; transport: string; source?: string
}

export const STAGE_BOXES: StageBoxModel[] = [
  { id: 'rio3224-d2', name: 'Yamaha Rio3224-D2', inputs: 32, outputs: 16, transport: 'Dante',
    source: 'https://uk.yamaha.com/en/business/audio/products/interfaces/r-series-adda-2/specs.html' },
  { id: 'rio1608-d2', name: 'Yamaha Rio1608-D2', inputs: 16, outputs: 8, transport: 'Dante',
    source: 'https://uk.yamaha.com/en/business/audio/products/interfaces/r-series-adda-2/specs.html' },
  { id: 'dx168', name: 'Allen & Heath DX168', inputs: 16, outputs: 8, transport: 'DX',
    source: 'https://www.allen-heath.com/hardware/everything-i-o/dx168/' },
  { id: 'ar2412', name: 'Allen & Heath AR2412', inputs: 24, outputs: 12, transport: 'dSNAKE',
    source: 'https://support.allen-heath.com/hc/en-gb/articles/40221439994385-AR2412-Getting-Started-Guide' },
  { id: 'gx4816', name: 'Allen & Heath GX4816', inputs: 48, outputs: 16, transport: 'GX',
    source: 'https://support.allen-heath.com/hc/en-gb/articles/48830893970193-DX-GX-System-Guide' },
  { id: 'dl32', name: 'Midas DL32', inputs: 32, outputs: 16, transport: 'AES50',
    source: 'https://midasconsoles.com/en/products/0606-ACR' },
  { id: 's16', name: 'Behringer S16', inputs: 16, outputs: 8, transport: 'AES50',
    source: 'https://www.behringer.com/de/products/0606-ABC' },
  { id: 'medusa-24-4', name: 'Whirlwind Medusa 24 × 4', inputs: 24, outputs: 4, transport: 'Analogue multicore',
    source: 'https://www.whirlwindusa.com/products/snakes-splitters-and-multiwiring-systems-snakes-medusa-elite' },
  { id: 'analog-16-4', name: 'Generic analogue 16 × 4', inputs: 16, outputs: 4, transport: 'Analogue multicore' },
  { id: 'analog-24-8', name: 'Generic analogue 24 × 8', inputs: 24, outputs: 8, transport: 'Analogue multicore' },
  { id: 'console', name: 'Console local outputs', inputs: 0, outputs: 8, transport: 'Console' }
]

export const stageBoxFor = (id: string) => STAGE_BOXES.find((model) => model.id === id)
