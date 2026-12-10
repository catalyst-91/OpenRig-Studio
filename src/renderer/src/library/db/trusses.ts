import type { TrussType } from '../../lib/types'

type Shape = TrussType['shape']

// Section geometry for plotting. SKU-specific engineering remains in the linked catalogues.
function layout(id: string, maker: string, model: string, shape: Shape, depth: number, chordD: number,
  chordT: number, braceD: number, sourceUrl: string, weightPerM = 0, width = depth): TrussType {
  return {
    id, maker, model, shape, depth, width, chordSpacing: (shape === 'tri' ? width : depth) - chordD, chordD, chordT, braceD,
    weightPerM, sourceUrl, allowMoment: 0, allowShear: 0, layoutOnly: true
  }
}

const global = 'Global Truss'
const deco = 'https://globaltruss.de/en/Products/TRUSSING/Deco-truss/'
const main = 'https://globaltruss.de/en/Products/TRUSSING/'
const cls = 'CLS'
const clsBox = 'https://www.clsa.com.au/box-truss'
const clsFlat = 'https://www.clsa.com.au/flat-truss'

// CLS catalogue section sizes with indicative tubes for display. The manufacturer's
// CAD/engineering documents remain the source for exact tube sizes and weights.
export const DB_TRUSSES: TrussType[] = [
  layout('global-f14', global, 'F14 (100 mm box)', 'box', .1, .02, .002, .005, deco + 'F14/', 2),
  layout('global-f22', global, 'F22 (220 mm ladder)', 'ladder', .22, .035, .0016, .008, 'https://globaltruss.de/en/F22-300cm/F22300', 1.33),
  layout('global-f23', global, 'F23 (220 mm triangle)', 'tri', .195, .035, .0016, .008, deco + 'F23/', 2.75, .22),
  layout('global-f24', global, 'F24 (220 mm box)', 'box', .22, .035, .0016, .008, deco + 'F24/', 3.05),
  layout('global-f34p', global, 'F34P (290 mm box)', 'box', .29, .05, .003, .02, main + 'Trussing-F3X/F34P/', 7),
  layout('global-f42', global, 'F42 (400 mm ladder)', 'ladder', .4, .05, .002, .025, 'https://globaltruss.de/en/F42-200cm/F42200', 2.3),
  layout('global-f43', global, 'F43 (400 mm triangle)', 'tri', .353, .05, .002, .025, 'https://globaltruss.de/en/F43-250cm/F43250', 6, .4),
  layout('global-f44p', global, 'F44P (400 mm box)', 'box', .4, .05, .003, .025, 'https://globaltruss.de/en/F44-P-100cm-stage-black/F44100P-B', 7.9),
  layout('cls-200-box', cls, '200 mm Box', 'box', .2, .05, .003, .02, clsBox),
  layout('cls-300-element', cls, '300 mm Element Box', 'box', .3, .05, .003, .025, clsBox),
  layout('cls-300-hd', cls, '300 mm Heavy Duty Box', 'box', .3, .05, .004, .025, clsBox),
  layout('cls-400-element', cls, '400 mm Element Box', 'box', .4, .05, .003, .025, clsBox),
  layout('cls-400-hd', cls, '400 mm Heavy Duty Box', 'box', .4, .05, .004, .025, clsBox),
  layout('cls-500-hd', cls, '500 mm Heavy Duty Box', 'box', .5, .05, .004, .025, clsBox),
  layout('cls-750x500-hd', cls, '750 × 500 mm Heavy Duty Box', 'box', .75, .05, .004, .025, clsBox, 0, .5),
  layout('cls-300-tri', cls, '300 mm Tri-Truss', 'tri', .3, .05, .003, .025, 'https://www.clsa.com.au/tri-truss'),
  layout('cls-300-flat', cls, '300 mm Flat Standard Duty', 'ladder', .35, .05, .003, .025, clsFlat),
  layout('cls-300-flat-hd', cls, '300 mm Flat Heavy Duty', 'ladder', .3484, .0484, .00445, .025, clsFlat)
]
