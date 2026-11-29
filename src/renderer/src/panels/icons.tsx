// Domain glyphs drawn for OpenRig (fixtures, truss, hoists, speakers) + the category colour code.
// Generic UI actions use lucide-react; these cover what a general icon set doesn't.
import type { CSSProperties, ReactNode } from 'react'
import type { FixtureClass, SceneObj } from '../lib/types'

/** Colour code used everywhere: steps, list tiles, tags, 3D labels, plots. */
export const CAT = {
  projection: '#6fa5e8',
  venue: '#8f9aa8',
  rigging: '#e8762b',
  truss: '#b9c2ce',
  lighting: '#f2b632',
  audio: '#3fb0dc',
  led: '#a88ae1',
  structural: '#e25555',
  patch: '#4cb782',
  visualise: '#a283e6',
  plot: '#d5d9df',
  export: '#5aa0e8'
} as const
export type Cat = keyof typeof CAT

export const kindCat = (k: SceneObj['kind']): Cat =>
  ({ truss: 'truss', hoist: 'rigging', fixture: 'lighting', speaker: 'audio', focus: 'lighting', box: 'venue' } as const)[k]

const Svg = ({ children, size = 16, style }: { children: ReactNode; size?: number; style?: CSSProperties }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
    {children}
  </svg>
)

export const Glyph = {
  truss: (p: { size?: number }) => (
    <Svg {...p}><path d="M2 8h20M2 16h20" /><path d="M2 8l4 8 4-8 4 8 4-8 4 8" /></Svg>
  ),
  upright: (p: { size?: number }) => (
    <Svg {...p}><path d="M8 2v20M16 2v20" /><path d="M8 2l8 4-8 4 8 4-8 4 8 4" /></Svg>
  ),
  cube: (p: { size?: number }) => (
    <Svg {...p}><rect x="5" y="5" width="14" height="14" /><path d="M5 5l14 14M19 5L5 19" /></Svg>
  ),
  hoist: (p: { size?: number }) => (
    <Svg {...p}><path d="M12 1v4" /><rect x="7" y="5" width="10" height="8" rx="1.5" /><path d="M12 13v5" /><path d="M12 18a2.5 2.5 0 1 0 2.5 2.5" /></Svg>
  ),
  bridle: (p: { size?: number }) => (
    <Svg {...p}><path d="M2 3h6M16 3h6" /><path d="M5 3l7 9 7-9" /><path d="M12 12v4" /><rect x="9" y="16" width="6" height="5" rx="1" /></Svg>
  ),
  ground: (p: { size?: number }) => (
    <Svg {...p}><path d="M9 3h6v15H9z" /><path d="M9 6l6 3M9 12l6 3" /><path d="M4 21h16" /></Svg>
  ),
  speaker: (p: { size?: number }) => (
    <Svg {...p}><rect x="5" y="2" width="14" height="20" rx="1.5" /><circle cx="12" cy="14.5" r="3.5" /><circle cx="12" cy="6.5" r="1.5" /></Svg>
  ),
  array: (p: { size?: number }) => (
    <Svg {...p}><path d="M4 2h12" /><path d="M5 4h11l-.5 4H5.5z" /><path d="M5.6 9h10l-1 4H6.8z" /><path d="M7 14h8.4l-2 4H9z" /></Svg>
  ),
  sub: (p: { size?: number }) => (
    <Svg {...p}><rect x="3" y="5" width="18" height="14" rx="1.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.2" /></Svg>
  ),
  focus: (p: { size?: number }) => (
    <Svg {...p}><circle cx="12" cy="12" r="7" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></Svg>
  ),
  deck: (p: { size?: number }) => (
    <Svg {...p}><path d="M2 10l10-5 10 5-10 5z" /><path d="M2 10v4l10 5 10-5v-4" /></Svg>
  ),
  // fixtures
  moving: (p: { size?: number }) => (
    <Svg {...p}><path d="M6 21h12" /><path d="M8 21v-3h8v3" /><path d="M6 18V9M18 18V9" /><rect x="8" y="5" width="8" height="10" rx="4" /><path d="M10.5 15.5l-1.5 2.5M13.5 15.5l1.5 2.5" /></Svg>
  ),
  par: (p: { size?: number }) => (
    <Svg {...p}><path d="M4 7h3M17 7h3" /><path d="M7 4h10l-1 13H8z" /><path d="M9 17h6v3H9z" /></Svg>
  ),
  profile: (p: { size?: number }) => (
    <Svg {...p}><path d="M3 9h6v6H3z" /><path d="M9 10h7l5-2v8l-5-2H9" /><path d="M12 10v4" /></Svg>
  ),
  fresnel: (p: { size?: number }) => (
    <Svg {...p}><rect x="3" y="7" width="12" height="10" rx="1.5" /><path d="M15 6l5-1v14l-5-1z" /><path d="M17.5 8v8" /></Svg>
  ),
  bar: (p: { size?: number }) => (
    <Svg {...p}><rect x="2" y="9" width="20" height="6" rx="1" /><circle cx="6" cy="12" r="1.3" /><circle cx="10" cy="12" r="1.3" /><circle cx="14" cy="12" r="1.3" /><circle cx="18" cy="12" r="1.3" /></Svg>
  ),
  blinder: (p: { size?: number }) => (
    <Svg {...p}><rect x="3" y="3" width="18" height="18" rx="1.5" /><circle cx="8.5" cy="8.5" r="3" /><circle cx="15.5" cy="8.5" r="3" /><circle cx="8.5" cy="15.5" r="3" /><circle cx="15.5" cy="15.5" r="3" /></Svg>
  ),
  strobe: (p: { size?: number }) => (
    <Svg {...p}><rect x="2" y="7" width="20" height="10" rx="1.5" /><path d="M13 8.5l-3 4h4l-3 4" /></Svg>
  ),
  other: (p: { size?: number }) => (
    <Svg {...p}><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></Svg>
  )
}

export function fixtureGlyph(c: FixtureClass | string | undefined) {
  switch (c) {
    case 'moving':
    case 'beam':
    case 'spot':
    case 'wash':
      return Glyph.moving
    case 'par':
      return Glyph.par
    case 'profile':
      return Glyph.profile
    case 'fresnel':
      return Glyph.fresnel
    case 'bar':
    case 'batten':
      return Glyph.bar
    case 'blinder':
      return Glyph.blinder
    case 'strobe':
      return Glyph.strobe
    default:
      return Glyph.other
  }
}

/** Coloured square tile holding a glyph – used at the left of library and list rows. */
export function Tile({ cat, children, size = 26 }: { cat: Cat; children: ReactNode; size?: number }) {
  const c = CAT[cat]
  return (
    <span className="tile" style={{ width: size, height: size, color: c, background: `${c}1f`, borderColor: `${c}40` }}>
      {children}
    </span>
  )
}

/** Ring gauge (0..1+, colour by utilisation). */
export function Ring({ u, size = 34, label }: { u: number; size?: number; label?: string }) {
  const r = (size - 5) / 2
  const C = 2 * Math.PI * r
  const col = u > 1 ? 'var(--bad)' : u > 0.85 ? 'var(--warn)' : 'var(--ok)'
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="ring" aria-label={label ?? `${Math.round(u * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--line)" strokeWidth={4} fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={col} strokeWidth={4} fill="none" strokeDasharray={`${Math.min(1, u) * C} ${C}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeLinecap="butt" />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size < 30 ? 8 : 9.5} fill="var(--text)">{label ?? Math.round(u * 100)}</text>
    </svg>
  )
}
