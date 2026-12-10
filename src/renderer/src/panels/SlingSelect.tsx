// Pick a sling from the sourced catalogue. Its straight-pull rating fills the WLL.
import type { CatalogueItem } from '../engine/structuralCatalogue'
import { cataloguePart, partsFor, publishedWll } from '../library/structuralDb'
import type { SlingMaterial } from '../lib/types'
import { SourceLink } from './StructuralCatalogue'
import { Field } from './ui'

const slings = partsFor('sling').sort((a, b) => publishedWll(a)!.liftingKg! - publishedWll(b)!.liftingKg!)
export interface SlingChoice { partId?: string; wllKg?: number; material?: SlingMaterial }
const choice = (part?: CatalogueItem): SlingChoice => part ? { partId: part.id, wllKg: publishedWll(part)!.liftingKg, material: 'roundsling' } : { partId: undefined }

export function SlingSelect({ value, onChange }: { value?: string; onChange: (next: SlingChoice) => void }) {
  const source = publishedWll(cataloguePart(value))?.source
  return <><Field label="Sling"><select value={value ?? ''} onChange={(e) => onChange(choice(cataloguePart(e.target.value)))}>
    <option value="">Enter rating yourself</option>
    {slings.map((s) => <option key={s.id} value={s.id}>{s.maker} {s.sku} · {publishedWll(s)!.liftingKg} kg</option>)}
  </select></Field>{source && <p className="hint">Straight-pull rating from <SourceLink source={source} />. Check it against the tag on the sling.</p>}</>
}
