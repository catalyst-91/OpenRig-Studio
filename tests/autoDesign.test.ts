import { describe, expect, it } from 'vitest'
import { defaultDesign, generateDesign, takeSpan, fitGeneratedPower } from '../src/renderer/src/engine/autoDesign'
import { GENERIC_FIXTURES, TRUSS_TYPES, SPEAKER_TYPES } from '../src/renderer/src/library/builtin'
import { newProject } from '../src/renderer/src/lib/store'
import { LED_PANELS } from '../src/renderer/src/library/power'
import { ledGrid } from '../src/renderer/src/engine/led'
import { planPower } from '../src/renderer/src/engine/power'
const catalog = { trusses: TRUSS_TYPES, fixtures: GENERIC_FIXTURES, speakers: SPEAKER_TYPES, ledPanels: LED_PANELS }
const truss = TRUSS_TYPES[0].id, light = GENERIC_FIXTURES[0].id
describe('offline automatic design', () => {
  it('uses only exact-length compatible inventory and never consumes a failed span', () => {
    const r = [{typeId:'a',length:3,quantity:2},{typeId:'b',length:2,quantity:1}]
    expect(takeSpan(r,8)).toBeUndefined()
    expect(r[0].quantity).toBe(2)
    expect(takeSpan(r,6)).toHaveLength(2)
    expect(r[0].quantity).toBe(0)
  })
  it('produces an editable native project and retains locked/manual fixtures across regeneration', () => {
    const input={...defaultDesign(),truss:[{typeId:truss,length:4,quantity:4}],fixtures:[{typeId:light,quantity:8,purpose:'front wash' as const}],layout:'theatre' as const,guests:30}
    const p=generateDesign(newProject(),input,catalog)
    expect(p.format).toBe('openrig-project')
    expect(p.objects.filter(o=>o.kind==='truss')).toHaveLength(4)
    expect(p.objects.filter(o=>o.kind==='fixture')).toHaveLength(8)
    expect(p.objects.filter(o=>o.kind==='box'&&o.venueModel?.kind==='banquet-chair')).toHaveLength(30)
    const f=p.objects.find(o=>o.kind==='fixture')!
    f.locked=true
    const n=generateDesign(p,input,catalog,'lighting')
    expect(n.objects.find(o=>o.id===f.id)).toEqual(f)
    expect(n.objects.filter(o=>o.kind==='fixture')).toHaveLength(8)
  })
  it('retains site supply constraints even when no outlet is entered',()=>{
    const input={...defaultDesign(),truss:[{typeId:truss,length:4,quantity:4}],fixtures:[{typeId:light,quantity:8,purpose:'front wash' as const}]}
    const p=generateDesign(newProject(),input,catalog)
    const power=planPower(p)
    expect(power.distros).toHaveLength(0)
    expect(power.unassigned.length).toBeGreaterThan(0)
  })
  it('never invents a third distro for two confirmed 32 A feeds',()=>{
    const p=newProject()
    p.power={siteFeeds:[{name:'Feed A',amps:32,phase:'three',connector:'iec',x:0,y:0,distroProfileId:'ce32'},{name:'Feed B',amps:32,phase:'three',connector:'iec',x:2,y:0,distroProfileId:'ce32'}],extraLoads:[{id:'load',name:'Demand',group:'Test',quantity:200,watts:2000}]}
    const plan=planPower(p)
    expect(plan.distros).toHaveLength(2)
    expect(plan.unassigned.length).toBeGreaterThan(0)
    for(const d of plan.distros) for(const a of Object.values(d.phaseA)) expect(a).toBeLessThanOrEqual(d.capA+1e-7)
    p.power.siteFeeds![1].distroProfileId='ce63'
    expect(planPower(p).distros).toHaveLength(1)
  })
  it('uses real LED cabinet inventory for conventional and creative native walls',()=>{
    const panel=LED_PANELS.find(p=>p.w===.5&&p.h===.5&&p.type!=='floor')!
    expect(panel).toBeDefined()
    const input={...defaultDesign(),structure:'house' as const,ledInventory:[{panelId:panel.id,quantity:24,maxRows:4}]}
    const standard=generateDesign(newProject(),input,catalog)
    const creative=generateDesign(newProject(),{...input,creativeLed:true,ledStyle:'wings'},catalog)
    const walls=(p:typeof standard)=>p.objects.filter(o=>o.kind==='box'&&!!o.led).flatMap(o=>o.kind==='box'?[o]:[])
    expect(walls(standard)).toHaveLength(1)
    expect(walls(creative)).toHaveLength(2)
    expect(walls(creative).map(w=>w.rot.z)).toEqual([15,-15])
    const count=(p:typeof standard)=>walls(p).reduce((n,o)=>{const g=ledGrid(o);return n+g.cols*g.rows},0)
    expect(count(standard)).toBeLessThanOrEqual(24)
    expect(count(creative)).toBeLessThanOrEqual(24)
  })
  it('fits new generated loads to a confirmed constrained feed without silently modifying a locked object',()=>{
    const input={...defaultDesign(),truss:[{typeId:truss,length:4,quantity:4}],fixtures:[{typeId:light,quantity:8,purpose:'front wash' as const}],feeds:[{name:'Small outlet',amps:10,phase:'L1' as const,connector:'outlet' as const,x:0,y:0}],fitPower:true}
    const p=generateDesign(newProject(),input,catalog)
    const f=p.objects.find(o=>o.kind==='fixture')!;f.locked=true
    const fitted=fitGeneratedPower(p,planPower)
    expect(p.objects.some(o=>o.id===f.id)).toBe(true)
    expect(p.objects.filter(o=>o.kind==='fixture').length).toBeLessThan(8)
    expect(fitted.distros).toHaveLength(0)
    expect(p.autoDesign?.warnings.some(w=>w.includes('fit the known site power budget'))).toBe(true)
  })
  it('creates standing crowd and classroom layouts with native editable furniture',()=>{
    const standing=generateDesign(newProject(),{...defaultDesign(),layout:'standing',guests:12},catalog)
    expect(standing.objects.filter(o=>o.kind==='box'&&o.venueModel?.kind==='presenter')).toHaveLength(12)
    const classroom=generateDesign(newProject(),{...defaultDesign(),layout:'classroom',guests:12,tables:4},catalog)
    expect(classroom.objects.filter(o=>o.kind==='box'&&o.venueModel?.kind==='trestle-table')).toHaveLength(4)
    expect(classroom.objects.filter(o=>o.kind==='box'&&o.venueModel?.kind==='banquet-chair')).toHaveLength(12)
  })
  it('fails a requested layout that exceeds the venue',()=>{
    expect(()=>generateDesign(newProject(),{...defaultDesign(),stageWidth:100},catalog)).toThrow()
  })
})

describe('adaptive structure, light and PA feedback',()=>{
  it('fits a shorter joined suspended span instead of omitting entered stock',()=>{
    const d={...defaultDesign(),truss:[{typeId:truss,length:3,quantity:4}],fixtures:[{typeId:light,quantity:6,purpose:'front wash' as const}]}
    const p=generateDesign(newProject(),d,catalog)
    const bars=p.objects.filter(o=>o.kind==='truss')
    expect(bars).toHaveLength(4)
    expect(bars.every(o=>o.length===3)).toBe(true)
    expect(bars[0].pos.x+bars[0].length).toBeCloseTo(bars[1].pos.x)
    expect(p.objects.filter(o=>o.kind==='fixture')).toHaveLength(6)
    expect(p.autoDesign?.warnings.some(w=>w.includes('adapted'))).toBe(true)
  })
  it('shows incompatible outdoor inventory unassembled and places only unmounted lighting concepts',()=>{
    const d={...defaultDesign(),environment:'outdoor' as const,structure:'ground-support' as const,truss:[{typeId:truss,length:2,quantity:2}],fixtures:[{typeId:light,quantity:6,purpose:'front wash' as const}]}
    const p=generateDesign(newProject(),d,catalog)
    const bars=p.objects.filter(o=>o.kind==='truss')
    expect(bars).toHaveLength(2)
    expect(bars.every(o=>o.id.includes('stock-truss'))).toBe(true)
    const lights=p.objects.filter(o=>o.kind==='fixture')
    expect(lights).toHaveLength(6)
    expect(lights.every(o=>!o.trussMount&&o.position==='Unmounted stage concept')).toBe(true)
  })
  it('keeps visible equipment unpowered when a distro is missing',()=>{
    const d={...defaultDesign(),structure:'house' as const,fixtures:[{typeId:light,quantity:4,purpose:'front wash' as const}],feeds:[{name:'32 A',amps:32,phase:'three' as const,connector:'iec' as const,x:0,y:0}]}
    const p=generateDesign(newProject(),d,catalog)
    const plan=fitGeneratedPower(p,planPower)
    expect(p.objects.filter(o=>o.kind==='fixture')).toHaveLength(4)
    expect(plan.unassigned.length).toBeGreaterThan(0)
    expect(p.autoDesign?.warnings.some(w=>w.includes('Power fit deferred'))).toBe(true)
  })
  it('creates flown line arrays from confirmed frames and exact cabinet stock; rejects unsupported flight',()=>{
    const t=SPEAKER_TYPES.find(s=>s.kind==='line-array'&&s.bumperId)!
    const d={...defaultDesign(),height:9,trim:7,width:24,depth:36,speakers:[{typeId:t.id,quantity:6,mount:'flown' as const,frameId:t.bumperId,frameQuantity:2,trim:7}]}
    const p=generateDesign(newProject(),d,catalog)
    const pa=p.objects.filter(o=>o.kind==='speaker')
    expect(pa).toHaveLength(2)
    expect(pa.reduce((n,o)=>n+o.count,0)).toBe(6)
    expect(pa.every(o=>!o.stack&&o.pos.z===7&&o.bumperId===t.bumperId&&o.splays.length===o.count-1)).toBe(true)
    expect(p.settings.audio?.audience.x1).toBeGreaterThan(10)
    expect(p.settings.audio?.audience.y0).toBeLessThan(-15)
    const rejected=generateDesign(newProject(),{...d,speakers:[{...d.speakers[0],frameQuantity:0}]},catalog)
    expect(rejected.objects.filter(o=>o.kind==='speaker')).toHaveLength(0)
    expect(rejected.autoDesign?.warnings.some(w=>w.includes('frame inventory'))).toBe(true)
  })
  it('positions sub cabinets across available stage front without claiming phase optimisation',()=>{
    const sub=SPEAKER_TYPES.find(s=>s.kind==='sub')!
    const d={...defaultDesign(),width:24,depth:36,speakers:[{typeId:sub.id,quantity:4}]}
    const p=generateDesign(newProject(),d,catalog)
    const subs=p.objects.filter(o=>o.kind==='speaker')
    expect(subs).toHaveLength(4)
    expect(subs.every(o=>o.role==='sub'&&o.stack&&o.pos.z===0)).toBe(true)
    expect(new Set(subs.map(o=>o.pos.x)).size).toBe(4)
    expect(p.autoDesign?.warnings.some(w=>w.includes('no phase'))).toBe(true)
  })
  it('generates multi-plane creative LED compositions without exceeding inventory',()=>{
    const panel=LED_PANELS.find(p=>p.w===.5&&p.h===.5&&p.type!=='floor')!
    for(const style of ['columns','steps','fan','depth','auto'] as const){
      const p=generateDesign(newProject(),{...defaultDesign(),structure:'house',creativeLed:true,ledStyle:style,ledInventory:[{panelId:panel.id,quantity:40,maxRows:5}]},catalog)
      const walls=p.objects.filter(o=>o.kind==='box'&&!!o.led)
      expect(walls.length).toBeGreaterThanOrEqual(3)
      expect(walls.reduce((n,o)=>{const g=ledGrid(o);return n+g.cols*g.rows},0)).toBeLessThanOrEqual(40)
    }
  })
})
