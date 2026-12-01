// Stage object library: furniture, walls, backline, foldback, barriers, effects, decor and people.
// Each object is built from normalised parts (see FurniturePart) so it scales with its size.
import type { Vec3 } from '../lib/types'
import type { ClassId } from '../engine/classes'
import { CONTROL_EQUIPMENT, FURNITURE, type FurniturePart, type PartShape } from './furniture'

export interface StageObject {
  id: string
  name: string
  cat: StageCategory
  size: Vec3 // metres
  color: string
  parts: FurniturePart[]
  kg: number
  cls: ClassId
  tags?: string
}
export type StageCategory = 'Tables' | 'Seating' | 'Walls & architecture' | 'Backline' | 'Foldback & monitors' | 'Control & FOH' | 'Barriers & access' | 'Effects' | 'Cameras & video' | 'Decor' | 'People'
export const STAGE_CATEGORIES: StageCategory[] = ['Tables', 'Seating', 'Walls & architecture', 'Backline', 'Foldback & monitors', 'Control & FOH', 'Barriers & access', 'Effects', 'Cameras & video', 'Decor', 'People']

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
/** part(cx, cy, cz, w, d, h, shape?, color?) in normalised object space */
const p = (x: number, y: number, z: number, w: number, d: number, h: number, shape?: PartShape, color?: string): FurniturePart =>
  ({ pos: v(x, y, z), size: v(w, d, h), ...(shape && shape !== 'box' ? { shape } : {}), ...(color ? { color } : {}) })

// colours
const BLACK = '#1c1d20', METAL = '#8d939b', CHROME = '#c9ced4', WOOD = '#8a6440', CLOTH = '#e9e6df', GREY = '#4b4f56', GRILLE = '#2a2c30'
const SKIN = '#c9a07e', DENIM = '#3b4e6b', SHELL = '#7a1f22', CYMBAL = '#c9a548', GREEN = '#3f7a3a', TERRA = '#9b5a3c', IVORY = '#f2efe6'

const fourLegs = (h: number, inset = 0.42, t = 0.06, color?: string) =>
  [-inset, inset].flatMap((x) => [-inset, inset].map((y) => p(x, y, -0.5 + h / 2, t, t, h, 'box', color)))

// ---------- reusable builders ----------
const roundTable = (topColor: string, legColor: string, standing = false): FurniturePart[] => [
  p(0, 0, 0.47, 1, 1, 0.06, 'cyl', topColor), p(0, 0, -0.02, 0.07, 0.07, 0.94, 'cyl', legColor), p(0, 0, -0.48, standing ? 0.55 : 0.6, standing ? 0.55 : 0.6, 0.04, 'cyl', legColor)
]
const clothedRound = (cloth: string): FurniturePart[] => [p(0, 0, 0, 1, 1, 1, 'cyl', cloth), p(0, 0, 0.49, 1.02, 1.02, 0.02, 'cyl', cloth)]
const rectTable = (top: string, leg: string): FurniturePart[] => [p(0, 0, 0.46, 1, 1, 0.08, 'box', top), ...fourLegs(0.92, 0.46, 0.04, leg)]
const chairParts = (seat: string, frame: string): FurniturePart[] => [p(0, -0.04, 0.02, 0.96, 0.84, 0.08, 'box', seat), p(0, 0.42, 0.28, 0.96, 0.1, 0.5, 'box', seat), ...fourLegs(0.5, 0.42, 0.07, frame)]
const stool = (seat: string, frame: string): FurniturePart[] => [p(0, 0, 0.46, 1, 1, 0.08, 'cyl', seat), p(0, 0, -0.04, 0.12, 0.12, 0.92, 'cyl', frame), p(0, 0, -0.18, 0.8, 0.8, 0.03, 'cyl', frame), p(0, 0, -0.48, 0.85, 0.85, 0.04, 'cyl', frame)]
const micStand = (boom: boolean): FurniturePart[] => [
  p(0, 0, -0.48, 0.5, 0.5, 0.04, 'cyl', BLACK), p(0, 0, boom ? -0.08 : 0, 0.05, 0.05, boom ? 0.8 : 0.96, 'cyl', BLACK),
  ...(boom ? [p(0, -0.25, 0.34, 0.04, 0.6, 0.04, 'cyly', BLACK), p(0, -0.52, 0.34, 0.07, 0.12, 0.07, 'cyly', METAL)] : [p(0, 0, 0.48, 0.07, 0.12, 0.05, 'cyly', METAL)])
]
const wedge = (face = GRILLE): FurniturePart[] => [p(0, 0, 0, 1, 1, 1, 'wedge', BLACK), p(0, 0.15, 0.17, 0.86, 0.66, 0.04, 'box', face)]
const cabinet = (h: number, z: number, face = GRILLE): FurniturePart[] => [p(0, 0, z, 1, 1, h, 'box', BLACK), p(0, -0.505, z, 0.9, 0.02, h * 0.9, 'box', face)]
const speakerOnPole = (): FurniturePart[] => [p(0, 0, -0.18, 1, 1, 0.64, 'box', BLACK), p(0, -0.505, -0.18, 0.88, 0.02, 0.58, 'box', GRILLE), p(0, 0, 0.27, 0.06, 0.06, 0.26, 'cyl', METAL), ...cabinet(0.18, 0.41)]
const person = (shirt: string, seated = false): FurniturePart[] => seated
  ? [p(0, 0, 0.36, 0.38, 0.4, 0.22, 'sph', SKIN), p(0, 0.05, 0.05, 0.8, 0.5, 0.42, 'box', shirt), p(0, -0.25, -0.2, 0.7, 0.6, 0.14, 'box', DENIM), p(-0.17, -0.5, -0.38, 0.22, 0.2, 0.26, 'box', DENIM), p(0.17, -0.5, -0.38, 0.22, 0.2, 0.26, 'box', DENIM)]
  : [p(0, 0, 0.44, 0.42, 0.62, 0.12, 'sph', SKIN), p(0, 0, 0.17, 0.95, 0.8, 0.38, 'box', shirt), p(-0.24, 0, -0.27, 0.36, 0.7, 0.48, 'box', DENIM), p(0.24, 0, -0.27, 0.36, 0.7, 0.48, 'box', DENIM), p(-0.55, 0, 0.12, 0.16, 0.4, 0.34, 'box', shirt), p(0.55, 0, 0.12, 0.16, 0.4, 0.34, 'box', shirt)]
const rackCase = (color = BLACK): FurniturePart[] => [p(0, 0, 0, 1, 1, 1, 'box', color), p(0, -0.505, 0.05, 0.84, 0.02, 0.8, 'box', GREY), ...[-0.3, -0.1, 0.1, 0.3].map((z) => p(0, -0.52, z, 0.76, 0.02, 0.07, 'box', '#2d6fb0'))]
const roadcase = (color = BLACK): FurniturePart[] => [p(0, 0, 0.03, 1, 1, 0.94, 'box', color), p(0, 0, 0.5, 1.01, 1.01, 0.03, 'box', METAL), p(0, 0, -0.44, 1.01, 1.01, 0.03, 'box', METAL),
  ...[-0.38, 0.38].flatMap((x) => [-0.38, 0.38].map((y) => p(x, y, -0.48, 0.1, 0.1, 0.06, 'cyl', GREY)))]
const plant = (h: number): FurniturePart[] => [p(0, 0, -0.5 + h / 2, 0.6, 0.6, h, 'cyl', TERRA), p(0, 0, h / 2 + 0.02, 1, 1, 1 - h + 0.04, 'sph', GREEN)]

const drumKit: FurniturePart[] = [
  p(0, -0.05, -0.27, 0.32, 0.25, 0.46, 'cyly', SHELL), // kick
  p(-0.18, -0.16, -0.05, 0.13, 0.13, 0.1, 'cyl', SHELL), p(0.02, -0.12, 0.06, 0.13, 0.13, 0.12, 'cyl', SHELL), p(0.14, -0.12, 0.06, 0.15, 0.15, 0.13, 'cyl', SHELL), // snare + racks
  p(0.3, 0.02, -0.18, 0.2, 0.2, 0.3, 'cyl', SHELL), // floor tom
  p(-0.36, -0.14, 0.22, 0.24, 0.24, 0.015, 'cyl', CYMBAL), p(-0.36, -0.14, -0.13, 0.02, 0.02, 0.7, 'cyl', CHROME), // hi-hat
  p(-0.24, -0.32, 0.38, 0.3, 0.3, 0.015, 'cyl', CYMBAL), p(-0.24, -0.32, -0.06, 0.02, 0.02, 0.86, 'cyl', CHROME), // crash
  p(0.4, -0.22, 0.32, 0.36, 0.36, 0.015, 'cyl', CYMBAL), p(0.4, -0.22, -0.09, 0.02, 0.02, 0.8, 'cyl', CHROME), // ride
  p(0.02, 0.28, -0.3, 0.2, 0.2, 0.06, 'cyl', BLACK), p(0.02, 0.28, -0.42, 0.04, 0.04, 0.18, 'cyl', CHROME) // throne
]
const grandPiano: FurniturePart[] = [
  p(0, 0.08, 0.1, 1, 0.84, 0.32, 'box', BLACK), p(0.1, -0.26, 0.12, 0.6, 0.6, 0.28, 'cyl', BLACK), p(0, -0.42, 0.02, 1, 0.14, 0.08, 'box', IVORY),
  p(0.04, 0.12, 0.48, 0.92, 0.78, 0.02, 'box', BLACK), ...[[-0.42, -0.36], [0.42, -0.36], [0.1, 0.42]].map(([x, y]) => p(x, y, -0.27, 0.07, 0.05, 0.46, 'box', BLACK))
]
const keyboardStand = (tiers: 1 | 2): FurniturePart[] => [
  p(0, 0, tiers === 2 ? -0.05 : 0.38, 1, 0.9, tiers === 2 ? 0.1 : 0.2, 'box', BLACK), p(0, -0.3, tiers === 2 ? -0.02 : 0.47, 0.88, 0.3, 0.03, 'box', IVORY),
  ...(tiers === 2 ? [p(0, 0.15, 0.38, 1, 0.6, 0.2, 'box', BLACK), p(0, 0, 0.46, 0.86, 0.25, 0.03, 'box', IVORY)] : []),
  p(-0.3, 0, -0.25, 0.04, 0.6, 0.5, 'box', METAL), p(0.3, 0, -0.25, 0.04, 0.6, 0.5, 'box', METAL)
]
const djBooth: FurniturePart[] = [p(0, 0, -0.08, 1, 1, 0.84, 'box', BLACK), p(0, -0.505, -0.08, 0.96, 0.02, 0.78, 'box', '#d8dbe0'), p(0, 0, 0.36, 1.02, 1.02, 0.04, 'box', BLACK),
  p(-0.3, 0.05, 0.42, 0.22, 0.55, 0.08, 'box', GREY), p(0.3, 0.05, 0.42, 0.22, 0.55, 0.08, 'box', GREY), p(0, 0.05, 0.42, 0.2, 0.55, 0.08, 'box', '#3a3f47')]
const barrier: FurniturePart[] = [p(0, -0.28, 0, 1, 0.08, 1, 'box', METAL), p(0, 0.15, -0.47, 1, 0.75, 0.06, 'box', METAL), p(0, -0.05, -0.2, 0.98, 0.04, 0.5, 'wedge', METAL), p(0, -0.28, 0.5, 1, 0.12, 0.06, 'box', CHROME)]
const pedBarrier: FurniturePart[] = [p(0, 0, 0.47, 1, 0.08, 0.06, 'cylx', CHROME), p(0, 0, -0.38, 1, 0.08, 0.06, 'cylx', CHROME), ...[-0.48, 0.48].map((x) => p(x, 0, 0.04, 0.04, 0.06, 0.92, 'cyl', CHROME)), ...Array.from({ length: 9 }, (_, i) => p(-0.4 + i * 0.1, 0, 0.04, 0.012, 0.03, 0.84, 'cyl', METAL)), ...[-0.45, 0.45].map((x) => p(x, 0, -0.49, 0.06, 1, 0.02, 'box', METAL))]

const make = (cat: StageCategory, cls: ClassId, list: [string, Vec3, number, FurniturePart[], string?, string?][]): StageObject[] =>
  list.map(([name, size, kg, parts, color, tags]) => ({ id: (cat + '-' + name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, cat, size, color: color ?? GREY, parts, kg, cls, tags }))

export const STAGE_OBJECTS: StageObject[] = [
  ...make('Tables', 'staging', [
    ['Banquet table 6 ft', v(1.83, 0.76, 0.74), 18, rectTable('#d8d4ca', METAL)],
    ['Trestle table 8 ft', v(2.44, 0.76, 0.74), 22, rectTable(WOOD, METAL)],
    ['Round table 1.5 m', v(1.52, 1.52, 0.74), 25, roundTable(WOOD, METAL)],
    ['Round table 1.8 m clothed', v(1.83, 1.83, 0.76), 32, clothedRound(CLOTH), CLOTH, 'gala dinner banquet'],
    ['Cocktail / poseur table', v(0.7, 0.7, 1.1), 12, roundTable(CLOTH, CHROME, true), undefined, 'high bar'],
    ['Café table', v(0.6, 0.6, 0.74), 8, roundTable(WOOD, BLACK)],
    ['Lectern', v(0.6, 0.48, 1.18), 22, [p(0, 0.05, -0.02, 0.9, 0.85, 0.92, 'box', WOOD), p(0, -0.05, 0.47, 1, 1, 0.06, 'wedge', WOOD), p(0, -0.3, 0.55, 0.05, 0.05, 0.25, 'cyl', BLACK)], undefined, 'podium speech'],
    ['Panel desk 3 m', v(3, 0.75, 0.74), 40, [p(0, 0, 0.46, 1, 1, 0.08, 'box', CLOTH), p(0, -0.45, -0.04, 1, 0.08, 0.92, 'box', CLOTH)], CLOTH, 'conference'],
    ['Registration counter', v(2, 0.6, 1.05), 45, [p(0, 0, -0.03, 1, 1, 0.94, 'box', '#2c3c55'), p(0, 0.05, 0.49, 1.02, 1.1, 0.04, 'box', IVORY)]]
  ]),
  ...make('Seating', 'staging', [
    ['Stacking chair', v(0.46, 0.52, 0.84), 5, chairParts('#2f4a6b', CHROME)],
    ['Banquet chair (gold)', v(0.44, 0.5, 0.92), 4, chairParts('#c9a24d', '#c9a24d')],
    ['Folding chair', v(0.45, 0.48, 0.8), 4, chairParts(BLACK, METAL)],
    ['Bar stool', v(0.4, 0.4, 0.76), 6, stool(BLACK, CHROME)],
    ['Drum throne', v(0.36, 0.36, 0.55), 5, stool(BLACK, CHROME)],
    ['Piano bench', v(0.76, 0.38, 0.5), 10, [p(0, 0, 0.4, 1, 1, 0.2, 'box', BLACK), ...fourLegs(0.8, 0.44, 0.07, BLACK)]],
    ["Director's chair", v(0.56, 0.5, 0.9), 6, [p(0, 0, -0.05, 0.9, 0.9, 0.06, 'box', '#20252b'), p(0, 0.42, 0.25, 0.9, 0.04, 0.3, 'box', '#20252b'), ...fourLegs(0.5, 0.44, 0.06, WOOD), p(-0.46, 0, 0.12, 0.06, 0.9, 0.04, 'box', WOOD), p(0.46, 0, 0.12, 0.06, 0.9, 0.04, 'box', WOOD)]],
    ['Sofa 3-seat', v(2.05, 0.86, 0.84), 55, [p(0, 0, -0.13, 0.88, 0.77, 0.34, 'box', '#3d3a44'), p(0, 0.36, 0.16, 1, 0.23, 0.68, 'box', '#3d3a44'), ...[-0.46, 0.46].map((x) => p(x, 0, 0.01, 0.08, 0.9, 0.55, 'box', '#3d3a44'))]],
    ['Armchair', v(0.9, 0.86, 0.84), 25, [p(0, 0, -0.13, 0.88, 0.77, 0.34, 'box', '#5b4a3a'), p(0, 0.36, 0.16, 1, 0.23, 0.68, 'box', '#5b4a3a'), ...[-0.46, 0.46].map((x) => p(x, 0, 0.01, 0.08, 0.9, 0.55, 'box', '#5b4a3a'))]],
    ['Bleacher row (4 m)', v(4, 0.8, 0.45), 60, [p(0, 0.1, 0.4, 1, 0.6, 0.2, 'box', '#3d4b5c'), p(0, -0.1, -0.1, 1, 1, 0.8, 'box', METAL)], undefined, 'grandstand tier']
  ]),
  ...make('Walls & architecture', 'venue', [
    ['Wall 1 m', v(1, 0.15, 3), 120, [p(0, 0, 0, 1, 1, 1, 'box', '#bdb8ae')], '#bdb8ae'],
    ['Wall 4 m', v(4, 0.15, 3), 480, [p(0, 0, 0, 1, 1, 1, 'box', '#bdb8ae')], '#bdb8ae'],
    ['Wall with door', v(2, 0.15, 3), 220, [p(-0.38, 0, 0, 0.24, 1, 1, 'box', '#bdb8ae'), p(0.38, 0, 0, 0.24, 1, 1, 'box', '#bdb8ae'), p(0, 0, 0.36, 0.52, 1, 0.28, 'box', '#bdb8ae'), p(0, 0.3, -0.14, 0.5, 0.25, 0.71, 'box', WOOD)]],
    ['Wall with window', v(2, 0.15, 3), 200, [p(0, 0, -0.33, 1, 1, 0.34, 'box', '#bdb8ae'), p(0, 0, 0.4, 1, 1, 0.2, 'box', '#bdb8ae'), p(-0.42, 0, 0.07, 0.16, 1, 0.46, 'box', '#bdb8ae'), p(0.42, 0, 0.07, 0.16, 1, 0.46, 'box', '#bdb8ae'), p(0, 0, 0.07, 0.68, 0.2, 0.46, 'box', '#9fc3d6')]],
    ['Round column', v(0.5, 0.5, 4), 900, [p(0, 0, 0, 1, 1, 1, 'cyl', '#c7c2b8'), p(0, 0, -0.48, 1.2, 1.2, 0.04, 'box', '#c7c2b8'), p(0, 0, 0.48, 1.2, 1.2, 0.04, 'box', '#c7c2b8')]],
    ['Square pillar', v(0.6, 0.6, 4), 1400, [p(0, 0, 0, 1, 1, 1, 'box', '#c7c2b8')]],
    ['Doorway frame (fire exit)', v(1.2, 0.2, 2.4), 60, [p(-0.46, 0, 0, 0.08, 1, 1, 'box', '#2f7d4a'), p(0.46, 0, 0, 0.08, 1, 1, 'box', '#2f7d4a'), p(0, 0, 0.46, 1, 1, 0.08, 'box', '#2f7d4a'), p(0, 0, 0.56, 0.4, 0.5, 0.06, 'box', '#3bd16f')], undefined, 'exit egress'],
    ['Balcony front 4 m', v(4, 0.3, 1.1), 300, [p(0, 0, 0, 1, 1, 1, 'box', '#6d5c4d'), p(0, -0.4, 0.45, 1, 0.3, 0.1, 'box', WOOD)]],
    ['Proscenium leg', v(1.2, 0.6, 7), 2000, [p(0, 0, 0, 1, 1, 1, 'box', '#2a2526')]]
  ]),
  ...make('Backline', 'staging', [
    ['Drum kit (5-piece)', v(1.7, 1.5, 1.4), 60, drumKit, SHELL, 'drums'],
    ['Electronic drum kit', v(1.3, 1.2, 1.3), 30, [p(0, 0, -0.1, 0.9, 0.06, 0.04, 'cylx', CHROME), ...[-0.3, -0.1, 0.1, 0.3].map((x) => p(x, -0.1, 0.05, 0.16, 0.16, 0.04, 'cyl', BLACK)), p(-0.36, -0.2, 0.25, 0.22, 0.22, 0.02, 'cyl', BLACK), p(0.36, -0.2, 0.25, 0.26, 0.26, 0.02, 'cyl', BLACK), p(0, -0.1, -0.35, 0.22, 0.2, 0.3, 'cyly', BLACK), ...[-0.42, 0.42].map((x) => p(x, 0, -0.27, 0.04, 0.04, 0.46, 'cyl', CHROME)), p(0, 0.35, -0.3, 0.26, 0.26, 0.06, 'cyl', BLACK)]],
    ['Drum riser 2.4 × 2.4 m', v(2.44, 2.44, 0.4), 160, [p(0, 0, 0.1, 1, 1, 0.8, 'box', BLACK), p(0, -0.505, 0, 1, 0.01, 1, 'box', '#111111')], undefined, 'rolling riser'],
    ['Grand piano', v(1.55, 2.1, 1.02), 400, grandPiano, BLACK],
    ['Upright piano', v(1.5, 0.6, 1.25), 230, [p(0, 0.1, 0.05, 1, 0.75, 0.9, 'box', BLACK), p(0, -0.3, -0.12, 1, 0.3, 0.06, 'box', IVORY), p(0, -0.25, -0.1, 1, 0.4, 0.1, 'box', BLACK), ...[-0.46, 0.46].map((x) => p(x, -0.35, -0.3, 0.06, 0.25, 0.4, 'box', BLACK))]],
    ['Keyboard on stand', v(1.35, 0.5, 0.95), 25, keyboardStand(1)],
    ['Keyboard rig 2-tier', v(1.4, 0.7, 1.15), 45, keyboardStand(2)],
    ['Guitar combo amp', v(0.6, 0.27, 0.48), 25, [...cabinet(1, 0), p(0, -0.52, 0.42, 0.9, 0.04, 0.12, 'box', GREY)]],
    ['Guitar half stack', v(0.76, 0.36, 1.45), 55, [...cabinet(0.7, -0.15), p(0, 0, 0.36, 0.98, 0.95, 0.26, 'box', BLACK), p(0, -0.49, 0.36, 0.9, 0.04, 0.1, 'box', GREY)]],
    ['Bass rig 8×10', v(0.6, 0.4, 1.5), 75, [...cabinet(0.82, -0.09), p(0, 0, 0.42, 0.98, 0.95, 0.15, 'box', BLACK), p(0, -0.49, 0.42, 0.9, 0.04, 0.08, 'box', GREY)]],
    ['Guitar on stand', v(0.4, 0.4, 1.05), 4, [p(0, 0.05, -0.08, 0.9, 0.22, 0.45, 'sph', '#b0461c'), p(0, 0.05, 0.3, 0.12, 0.08, 0.4, 'box', WOOD), p(0, 0.1, -0.4, 0.7, 0.8, 0.04, 'box', BLACK), p(0, 0.25, -0.2, 0.04, 0.04, 0.4, 'cyl', BLACK)]],
    ['Bass on stand', v(0.42, 0.4, 1.2), 5, [p(0, 0.05, -0.12, 0.9, 0.22, 0.4, 'sph', '#2b3a5c'), p(0, 0.05, 0.28, 0.1, 0.08, 0.46, 'box', WOOD), p(0, 0.1, -0.44, 0.7, 0.8, 0.04, 'box', BLACK)]],
    ['Mic on boom stand', v(0.6, 0.9, 1.6), 4, micStand(true), BLACK, 'vocal microphone'],
    ['Mic on straight stand', v(0.32, 0.32, 1.6), 3, micStand(false), BLACK, 'vocal microphone'],
    ['Music stand', v(0.5, 0.4, 1.2), 2, [p(0, 0, 0.38, 1, 0.1, 0.4, 'box', BLACK), p(0, 0, -0.1, 0.05, 0.05, 0.8, 'cyl', BLACK), p(0, 0, -0.48, 0.7, 0.8, 0.04, 'cyl', BLACK)]],
    ['DJ booth', v(1.8, 0.8, 1.1), 70, djBooth, BLACK, 'decks cdj mixer'],
    ['Congas pair', v(0.8, 0.5, 0.95), 18, [p(-0.25, 0, 0, 0.5, 0.75, 1, 'cyl', WOOD), p(0.25, 0, -0.03, 0.46, 0.7, 0.94, 'cyl', WOOD)]],
    ['Timpani', v(0.8, 0.8, 0.9), 45, [p(0, 0, 0.1, 1, 1, 0.6, 'sph', '#b5813a'), p(0, 0, 0.36, 1, 1, 0.04, 'cyl', IVORY), ...[-0.3, 0.3].map((x) => p(x, 0, -0.3, 0.06, 0.06, 0.4, 'cyl', BLACK))]],
    ['Orchestra chair + stand', v(0.6, 0.9, 1.2), 7, [p(0, 0.2, -0.22, 0.75, 0.42, 0.06, 'box', BLACK), p(0, 0.42, -0.02, 0.75, 0.06, 0.38, 'box', BLACK), ...[-0.3, 0.3].flatMap((x) => [0.02, 0.38].map((y) => p(x, y, -0.37, 0.04, 0.04, 0.27, 'box', METAL))), p(0, -0.35, 0.36, 0.8, 0.05, 0.28, 'box', BLACK), p(0, -0.35, -0.08, 0.04, 0.04, 0.82, 'cyl', BLACK)]],
    ['Backline road case', v(1.2, 0.6, 0.8), 70, roadcase(), BLACK]
  ]),
  ...make('Foldback & monitors', 'audio', [
    ['Wedge 12" (generic)', v(0.55, 0.42, 0.33), 18, wedge(), BLACK, 'monitor foldback'],
    ['Wedge 15" (generic)', v(0.62, 0.5, 0.38), 25, wedge(), BLACK, 'monitor foldback'],
    ['d&b M4 wedge', v(0.66, 0.53, 0.36), 31, wedge('#3a3c40'), BLACK, 'monitor foldback dandb'],
    ['L-Acoustics X15 HiQ', v(0.56, 0.47, 0.33), 21, wedge('#3a3c40'), BLACK, 'monitor foldback lacoustics'],
    ['Low-profile wedge', v(0.7, 0.45, 0.22), 20, wedge(), BLACK, 'monitor foldback'],
    ['Drum fill (sub + top)', v(0.6, 0.65, 1.3), 95, [...cabinet(0.48, -0.26), ...cabinet(0.46, 0.24)], BLACK, 'monitor'],
    ['Side fill stack', v(0.75, 0.8, 2.1), 160, [...cabinet(0.36, -0.32), ...cabinet(0.3, 0.02), ...cabinet(0.3, 0.33)], BLACK, 'monitor sidefill'],
    ['Speaker on pole', v(0.4, 0.38, 1.9), 30, speakerOnPole(), BLACK, 'sub top'],
    ['Stage sub 18"', v(0.6, 0.75, 0.55), 60, cabinet(1, 0), BLACK],
    ['IEM rack', v(0.55, 0.6, 0.7), 35, rackCase(), BLACK, 'in-ear wireless'],
    ['Wireless mic rack', v(0.55, 0.6, 0.55), 28, rackCase(), BLACK, 'radio mics receivers'],
    ['Stage box 32/16', v(0.48, 0.34, 0.25), 15, rackCase('#3a3f47'), undefined, 'stagebox snake'],
    ['Monitor mixing position', v(1.4, 0.9, 1.05), 60, [p(0, 0, -0.2, 1, 1, 0.6, 'box', BLACK), p(0, 0.05, 0.25, 0.94, 0.8, 0.26, 'wedge', GREY), p(0, 0.38, 0.44, 0.74, 0.12, 0.12, 'box', '#2d6fb0')]]
  ]),
  ...make('Control & FOH', 'audio', [
    ...CONTROL_EQUIPMENT.map((c): [string, Vec3, number, FurniturePart[], string?] => [c.name, c.size, 40, c.parts, c.color]),
    ['FOH riser 3 × 2.4 m', v(3, 2.44, 1.4), 220, [p(0, 0, -0.36, 1, 1, 0.28, 'box', BLACK), p(0, 0.48, 0.14, 1, 0.04, 0.72, 'box', CHROME), p(0.48, 0, 0.14, 0.04, 1, 0.72, 'box', CHROME)], undefined, 'mix position'],
    ['FOH tent 3 × 3 m', v(3, 3, 2.6), 60, [p(0, 0, 0.42, 1, 1, 0.16, 'box', '#e5e5e5'), ...[-0.48, 0.48].flatMap((x) => [-0.48, 0.48].map((y) => p(x, y, -0.08, 0.02, 0.02, 0.84, 'box', METAL)))]]
  ]).map((o) => (/camera|switcher|multiview|video processor|media server/i.test(o.name) ? { ...o, cls: 'video' as ClassId } : /lighting console/i.test(o.name) ? { ...o, cls: 'lighting' as ClassId } : o)),
  ...make('Barriers & access', 'staging', [
    ['Crowd barrier 1 m', v(1, 1.1, 1.2), 50, barrier, METAL, 'front of house pit mojo'],
    ['Crowd barrier corner', v(1.1, 1.1, 1.2), 55, [...barrier.map((q) => ({ ...q, size: { ...q.size, x: q.size.x * 0.5 }, pos: { ...q.pos, x: q.pos.x * 0.5 - 0.25 } }))], METAL],
    ['Pedestrian barrier 2.3 m', v(2.3, 0.5, 1.1), 15, pedBarrier, METAL, 'bike rack'],
    ['Cable ramp 5-channel 0.9 m', v(0.9, 0.5, 0.08), 18, [p(0, 0, 0, 1, 0.5, 1, 'box', '#e0b62c'), p(0, -0.36, -0.1, 1, 0.24, 0.8, 'wedge', '#2b2b2b'), p(0, 0.36, -0.1, 1, 0.24, 0.8, 'box', '#2b2b2b')], '#e0b62c', 'cable protector'],
    ['Cable ramp 2-channel', v(0.9, 0.3, 0.05), 6, [p(0, 0, 0, 1, 1, 1, 'box', '#2b2b2b'), p(0, 0, 0.45, 1, 0.3, 0.1, 'box', '#e0b62c')]],
    ['Stage stairs 3-tread', v(1.2, 0.9, 0.6), 40, [p(0, 0.33, 0, 1, 0.34, 1, 'box', BLACK), p(0, 0, -0.17, 1, 0.33, 0.66, 'box', BLACK), p(0, -0.33, -0.33, 1, 0.34, 0.34, 'box', BLACK), p(0.48, 0, 0.6, 0.03, 1, 0.2, 'box', CHROME)]],
    ['A-frame ladder 2.4 m', v(0.6, 1.2, 2.4), 14, [-0.3, 0.3].flatMap((y) => [p(-0.45, y, 0, 0.06, 0.04, 1, 'box', '#c8c3a0'), p(0.45, y, 0, 0.06, 0.04, 1, 'box', '#c8c3a0')]).concat(Array.from({ length: 6 }, (_, i) => p(0, -0.3 + (i % 2) * 0.6, -0.4 + i * 0.15, 0.9, 0.04, 0.02, 'box', '#c8c3a0')))],
    ['Wheelchair platform', v(2.4, 1.5, 0.6), 200, [p(0, 0, 0, 1, 1, 1, 'box', '#3a3f47'), p(0.48, 0, 0.9, 0.02, 1, 0.8, 'box', CHROME)], undefined, 'accessible viewing'],
    ['Road case 1200', v(1.2, 0.6, 0.75), 55, roadcase(), BLACK, 'flight case'],
    ['Road case 600', v(0.6, 0.6, 0.75), 30, roadcase(), BLACK, 'flight case'],
    ['Truss dolly stack', v(3, 0.8, 0.9), 80, [p(0, 0, -0.35, 1, 1, 0.1, 'box', METAL), p(0, 0, 0.1, 1, 0.8, 0.7, 'box', '#bfc4cb'), ...[-0.4, 0.4].flatMap((x) => [-0.4, 0.4].map((y) => p(x, y, -0.45, 0.05, 0.12, 0.1, 'cyl', GREY)))]]
  ]),
  ...make('Effects', 'lighting', [
    ['Hazer', v(0.45, 0.3, 0.25), 12, [p(0, 0, 0, 1, 1, 1, 'box', BLACK), p(0, -0.52, 0.1, 0.18, 0.04, 0.3, 'cyly', METAL)], BLACK, 'haze atmosphere'],
    ['Fog machine', v(0.6, 0.3, 0.25), 15, [p(0, 0, 0, 1, 1, 1, 'box', BLACK), p(0, -0.55, 0, 0.12, 0.1, 0.3, 'cyly', METAL)], BLACK, 'smoke'],
    ['Low fog machine', v(0.7, 0.5, 0.55), 40, [p(0, 0, 0, 1, 1, 1, 'box', '#d0d4d8'), p(0, -0.55, -0.25, 0.6, 0.1, 0.25, 'box', BLACK)], undefined, 'dry ice'],
    ['Fan (effects)', v(0.6, 0.35, 0.65), 15, [p(0, 0, 0.1, 1, 0.5, 0.9, 'cyly', BLACK), p(0, 0, -0.45, 0.7, 0.9, 0.1, 'box', BLACK)]],
    ['Follow spot on stand', v(0.6, 1.3, 1.9), 60, [p(0, -0.1, 0.32, 0.5, 0.9, 0.22, 'cyly', BLACK), p(0, 0, -0.08, 0.06, 0.06, 0.6, 'cyl', METAL), ...[0, 120, 240].map((a) => p(Math.cos(a * Math.PI / 180) * 0.35, Math.sin(a * Math.PI / 180) * 0.2, -0.43, 0.08, 0.1, 0.14, 'box', METAL))], BLACK, 'followspot'],
    ['Confetti cannon', v(0.25, 0.25, 0.8), 6, [p(0, 0, 0.1, 1, 1, 0.8, 'cyl', '#c43a5a'), p(0, 0, -0.42, 1.2, 1.2, 0.16, 'box', BLACK)]],
    ['Flame unit', v(0.5, 0.5, 0.5), 35, [p(0, 0, 0, 1, 1, 1, 'box', '#3a3a3a'), p(0, 0, 0.52, 0.2, 0.2, 0.06, 'cyl', METAL)], undefined, 'pyro'],
    ['Spark machine', v(0.3, 0.3, 0.35), 8, [p(0, 0, 0, 1, 1, 1, 'box', BLACK), p(0, 0, 0.52, 0.4, 0.4, 0.06, 'cyl', METAL)], undefined, 'cold spark sparkular'],
    ['Bubble machine', v(0.35, 0.3, 0.3), 5, [p(0, 0, 0, 1, 1, 1, 'box', '#3366aa'), p(0, -0.52, 0.2, 0.6, 0.06, 0.6, 'cyly', '#c0c8d0')]]
  ]),
  ...make('Cameras & video', 'video', [
    ['Camera platform 2 × 2 m', v(2, 2, 1.2), 220, [p(0, 0, 0.45, 1, 1, 0.1, 'box', BLACK), ...fourLegs(0.9, 0.46, 0.05, METAL), p(0, 0.48, 0.9, 1, 0.04, 0.8, 'box', CHROME)], undefined, 'riser tower'],
    ['Camera tower 4 m', v(1.5, 1.5, 4), 400, [p(0, 0, 0.47, 1, 1, 0.05, 'box', BLACK), ...[-0.45, 0.45].flatMap((x) => [-0.45, 0.45].map((y) => p(x, y, 0, 0.05, 0.05, 1, 'box', METAL))), p(0, 0, 0.1, 1, 0.04, 0.04, 'box', METAL), p(0, 0, -0.25, 0.04, 1, 0.04, 'box', METAL)], undefined, 'scaffold'],
    ['Jib / crane', v(1, 4, 2.2), 180, [p(0, 0.3, -0.42, 0.8, 0.25, 0.16, 'box', BLACK), p(0, 0.3, -0.05, 0.08, 0.08, 0.6, 'cyl', METAL), p(0, -0.05, 0.3, 0.06, 1, 0.05, 'cyly', METAL), p(0, -0.5, 0.25, 0.3, 0.08, 0.15, 'box', BLACK)]],
    ['Camera dolly track 3 m', v(0.7, 3, 0.15), 50, [p(-0.4, 0, 0, 0.06, 1, 0.3, 'box', METAL), p(0.4, 0, 0, 0.06, 1, 0.3, 'box', METAL), ...Array.from({ length: 7 }, (_, i) => p(0, -0.45 + i * 0.15, -0.3, 1, 0.03, 0.3, 'box', WOOD))]],
    ['Confidence monitor', v(0.75, 0.5, 0.5), 15, [p(0, 0.1, 0, 1, 0.3, 0.9, 'wedge', BLACK), p(0, -0.15, 0.1, 0.92, 0.04, 0.6, 'box', '#2f4f7a')], undefined, 'prompter'],
    ['TV on stand 65"', v(1.5, 0.6, 1.9), 55, [p(0, 0, 0.27, 1, 0.08, 0.45, 'box', BLACK), p(0, -0.05, 0.27, 0.96, 0.02, 0.42, 'box', '#2f4f7a'), p(0, 0, -0.18, 0.06, 0.06, 0.6, 'box', METAL), p(0, 0, -0.48, 0.6, 1, 0.04, 'box', METAL)]],
    ['Autocue / teleprompter', v(0.5, 0.6, 1.5), 20, [p(0, 0, 0.35, 0.9, 0.5, 0.3, 'box', BLACK), p(0, -0.3, 0.38, 0.85, 0.05, 0.3, 'box', '#8fb3d9'), p(0, 0, -0.1, 0.06, 0.06, 0.6, 'cyl', METAL), ...[0, 120, 240].map((a) => p(Math.cos(a * Math.PI / 180) * 0.35, Math.sin(a * Math.PI / 180) * 0.3, -0.45, 0.08, 0.08, 0.1, 'box', METAL))]]
  ]),
  ...make('Decor', 'staging', [
    ['Potted plant (small)', v(0.5, 0.5, 0.9), 15, plant(0.4)],
    ['Potted tree', v(0.9, 0.9, 2.2), 40, [p(0, 0, -0.4, 0.5, 0.5, 0.2, 'cyl', TERRA), p(0, 0, -0.1, 0.06, 0.06, 0.4, 'cyl', WOOD), p(0, 0, 0.25, 1, 1, 0.5, 'sph', GREEN)]],
    ['Flower arrangement', v(0.6, 0.6, 0.7), 8, [p(0, 0, -0.3, 0.4, 0.4, 0.4, 'cyl', IVORY), p(0, 0, 0.2, 1, 1, 0.6, 'sph', '#c45b8a')]],
    ['Planter box 1.2 m', v(1.2, 0.4, 0.9), 60, [p(0, 0, -0.25, 1, 1, 0.5, 'box', '#2f2f2f'), p(0, 0, 0.25, 1, 1, 0.5, 'sph', GREEN)]],
    ['Pipe & drape bay 3 m', v(3, 0.2, 2.4), 20, [p(-0.49, 0, 0, 0.02, 0.2, 1, 'cyl', CHROME), p(0.49, 0, 0, 0.02, 0.2, 1, 'cyl', CHROME), p(0, 0, 0.49, 1, 0.1, 0.02, 'cylx', CHROME), p(0, 0, 0.02, 0.96, 0.4, 0.92, 'box', BLACK), ...[-0.49, 0.49].map((x) => p(x, 0, -0.49, 0.12, 2, 0.02, 'box', METAL))], BLACK],
    ['Christmas tree', v(1.4, 1.4, 2.6), 30, [p(0, 0, -0.45, 0.25, 0.25, 0.1, 'cyl', '#7a2020'), p(0, 0, -0.15, 1, 1, 0.5, 'sph', '#1f5a2e'), p(0, 0, 0.2, 0.7, 0.7, 0.4, 'sph', '#1f5a2e'), p(0, 0, 0.42, 0.35, 0.35, 0.2, 'sph', '#1f5a2e')]],
    ['Red carpet runner 6 m', v(1.2, 6, 0.02), 25, [p(0, 0, 0, 1, 1, 1, 'box', '#9b1a1f')]],
    ['Step & repeat wall 3 m', v(3, 0.4, 2.4), 45, [p(0, 0, 0.02, 1, 0.1, 0.96, 'box', IVORY), ...[-0.45, 0.45].map((x) => p(x, 0, -0.49, 0.1, 1, 0.02, 'box', METAL))], undefined, 'media wall backdrop']
  ]),
  ...make('People', 'staging', [
    ['Performer (standing)', v(0.5, 0.3, 1.78), 75, person('#c23b3b'), undefined, 'scale figure person'],
    ['Presenter (standing)', v(0.5, 0.3, 1.7), 70, person('#2c3e60'), undefined, 'scale figure person'],
    ['Audience member (standing)', v(0.5, 0.3, 1.72), 75, person('#557a55'), undefined, 'scale figure person crowd'],
    ['Seated person', v(0.5, 0.6, 1.25), 75, person('#8a6aa8', true), undefined, 'scale figure person']
  ])
]

/** The older built-in furniture presets, kept so existing files and imports still match. */
export const LEGACY_FURNITURE = FURNITURE
