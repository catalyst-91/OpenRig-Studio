import { describe, expect, it } from 'vitest'
import { defaultDesign, generateDesign, takeSpan } from '../src/renderer/src/engine/autoDesign'
import { GENERIC_FIXTURES, TRUSS_TYPES, SPEAKER_TYPES } from '../src/renderer/src/library/builtin'
import { newProject } from '../src/renderer/src/lib/store'
import { planPower } from '../src/renderer/src/engine/power'
const catalog = { trusses: TRUSS_TYPES, fixtures: GENERIC_FIXTURES, speakers: SPEAKER_TYPES }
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
  it('fails a requested layout that exceeds the venue',()=>{
    expect(()=>generateDesign(newProject(),{...defaultDesign(),stageWidth:100},catalog)).toThrow()
  })
})
