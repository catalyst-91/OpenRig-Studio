import { describe, expect, it } from 'vitest'
import { newProject, makeBox } from '../src/renderer/src/lib/store'
import { generateDesign, defaultDesign, infrastructureDraft, objectSignature } from '../src/renderer/src/engine/autoDesign'
import { addDesignAlternatives, emptyInventory, importStockCsv, interpretRefinement, refineProduction, rebuildProduction, reserveStock, smartDefaults, stockFor } from '../src/renderer/src/engine/smartProduction'
import { GENERIC_FIXTURES, SPEAKER_TYPES, TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { LED_PANELS } from '../src/renderer/src/library/power'
import { ledCanvas } from '../src/renderer/src/engine/ledCanvas'
import { pinEquipment } from '../src/renderer/src/engine/specReview'
import { pickList } from '../src/renderer/src/engine/production'
const catalog={trusses:TRUSS_TYPES,fixtures:GENERIC_FIXTURES,speakers:SPEAKER_TYPES,ledPanels:LED_PANELS}
let n=0
const id=()=> 'smart-test-'+(++n)
describe('offline smart production',()=>{
  it('parses supported instructions and rejects unknown instructions',()=>{
    expect(interpretRefinement('Make it asymmetrical!')?.style).toBe('asymmetric')
    expect(interpretRefinement('link LED walls')?.video).toBe(true)
    expect(interpretRefinement('install an unverified roof')).toBeUndefined()
  })
  it('never mutates source, locked objects or support geometry; creates camera views',()=>{
    const input={...defaultDesign(),truss:[{typeId:TRUSS_TYPES[0].id,length:4,quantity:4}],fixtures:[{typeId:GENERIC_FIXTURES[0].id,quantity:4,purpose:'front wash' as const}]}
    const p=generateDesign(newProject(),input,catalog)
    const locked=p.objects.find(o=>o.kind==='fixture')!;locked.locked=true
    const original=structuredClone(p)
    const refined=refineProduction(p,{...smartDefaults(),style:'asymmetric'},[],id)
    expect(p).toEqual(original)
    expect(refined.project.objects.find(o=>o.id===locked.id)).toEqual(locked)
    expect(refined.project.objects.filter(o=>o.kind==='truss')).toEqual(p.objects.filter(o=>o.kind==='truss'))
    expect(refined.project.preview?.shots).toHaveLength(3)
    addDesignAlternatives(p,[{name:'Creative',project:refined.project}],id)
    expect(p.variants).toHaveLength(2)
    expect(p.objects).toEqual(original.objects)
  })
  it('combines fresh LED walls into a non-overlapping native raster without altering cabinets',()=>{
    const panel=LED_PANELS.find(p=>p.w===.5&&p.h===.5&&p.type!=='floor')!
    const p=generateDesign(newProject(),{...defaultDesign(),structure:'house',creativeLed:true,ledStyle:'wings',ledInventory:[{panelId:panel.id,quantity:24,maxRows:4}]},catalog)
    const r=refineProduction(p,{...smartDefaults(),video:true},[],id).project
    const walls=r.objects.filter(o=>o.kind==='box'&&o.led)
    expect(walls).toHaveLength(2)
    const canvas=ledCanvas(r,walls[0].id)!
    expect(canvas.mapping).toHaveLength(2)
    expect(canvas.mapping[1].x).toBeGreaterThanOrEqual(canvas.mapping[0].x+canvas.mapping[0].w)
    expect(refineProduction(r,{...smartDefaults(),video:true},[],id).project.objects).toEqual(r.objects)
  })
  it('imports quoted stock CSV; reservations reduce availability and unknown remains unknown',()=>{
    const items=importStockCsv('group,name,available,spare,unitCost\r\nLighting,"Model, A",12,2,30\r\nSpeakers,B,,0,')
    const inv={...emptyInventory(),items,reservations:{JobA:{'Lighting:Model, A':7}}}
    expect(stockFor(inv,'JobB')['Lighting:Model, A'].available).toBe(5)
    expect(stockFor(inv,'JobA')['Lighting:Model, A'].available).toBe(12)
    expect(stockFor(inv,'JobB')['Speakers:B'].available).toBeUndefined()
    expect(()=>importStockCsv('id,available\nLighting:Bad,-1')).toThrow()
    expect(()=>importStockCsv('id,available\nLighting:Bad,1\nLighting:Bad,2')).toThrow()
  })
  it('reserves only if all required lines are known and available',()=>{
    const p=generateDesign(newProject(),{...defaultDesign(),truss:[{typeId:TRUSS_TYPES[0].id,length:4,quantity:4}]},catalog)
    const lines=pickList(p,[])
    expect(lines.length).toBeGreaterThan(0)
    const inv={...emptyInventory(),items:Object.fromEntries(lines.map(l=>[l.id,{available:l.count}]))}
    const r=reserveStock(inv,p,[],'Job 1')
    expect(Object.keys(r.reservations['Job 1'])).toHaveLength(lines.length)
    expect(()=>reserveStock(r,p,[],'Job 2')).toThrow()
  })
  it('generates routes from explicit network and fibre endpoints without duplicates',()=>{
    const p=newProject()
    const a=makeBox('Switch A',{x:0,y:0,z:0},{x:.5,y:.5,z:.5},'set')
    const b=makeBox('Switch B',{x:20,y:0,z:0},{x:.5,y:.5,z:.5},'set')
    p.objects.push(a,b)
    p.preview={signals:[{id:'link',kind:'Fibre',from:a.id,to:b.id,output:'SFP 1',input:'SFP 2',backup:false}]}
    const opts={...smartDefaults(),infrastructure:true,power:false}
    const r=refineProduction(p,opts,[],id).project
    expect(r.production?.routes).toHaveLength(1)
    expect(r.production?.routes?.[0].type).toBe('fibre')
    const again=refineProduction(r,opts,[],id).project
    expect(again.production?.routes).toHaveLength(1)
  })
  it('creates only explicitly supplied infrastructure and validates physical port reuse',()=>{
    const a={id:'a',name:'FOH switch',kind:'switch' as const,watts:25,x:0,y:-8,ports:'SFP 1; RJ45 1',channels:0}
    const b={id:'b',name:'Stage switch',kind:'switch' as const,watts:0,x:2,y:8,ports:'SFP 1; RJ45 1',channels:0}
    const l={id:'l',kind:'Fibre' as const,from:'a',to:'b',output:'SFP 1',input:'SFP 1',backup:false}
    expect(()=>infrastructureDraft([a,b],[l,{...l,id:'l2'}])).toThrow()
    expect(()=>infrastructureDraft([a,b],[{...l,input:'nonexistent'}])).toThrow()
    const p=generateDesign(newProject(),{...defaultDesign(),structure:'house',devices:[a,b],signals:[l]},catalog)
    expect(p.objects.filter(o=>o.kind==='box'&&o.patchEquipment?.preset.startsWith('smart-'))).toHaveLength(2)
    const r=refineProduction(p,{...smartDefaults(),infrastructure:true},[],id).project
    expect(r.production?.routes?.filter(o=>o.type==='fibre')).toHaveLength(1)
    expect(pickList(r,[]).filter(l=>l.group==='Infrastructure')).toHaveLength(2)
  })
  it('plans a delayed pair only from supplied speaker stock and preserves physical cabinet count',()=>{
    const speaker=SPEAKER_TYPES.find(s=>s.kind==='point-source')!
    const d={...defaultDesign(),structure:'house' as const,width:30,depth:40,speakers:[{typeId:speaker.id,quantity:4}],smart:{...smartDefaults(),delays:true}}
    const p=generateDesign(newProject(),d,catalog)
    const r=refineProduction(p,d.smart,[],id).project
    const speakers=r.objects.filter(o=>o.kind==='speaker')
    expect(speakers.reduce((n,o)=>n+o.count,0)).toBe(4)
    expect(speakers.filter(o=>o.role==='delay')).toHaveLength(2)
    expect(speakers.filter(o=>o.role==='delay').every(o=>!!o.delayRefId&&Number.isFinite(o.delayMs))).toBe(true)
  })
  it('rebuilds saved inventory in main-editor alternatives without removing manual or locked geometry',()=>{
    const d={...defaultDesign(),truss:[{typeId:TRUSS_TYPES[0].id,length:4,quantity:4}],fixtures:[{typeId:GENERIC_FIXTURES[0].id,quantity:4,purpose:'front wash' as const}]}
    const p=generateDesign(newProject(),d,catalog)
    const bar=p.objects.find(o=>o.kind==='truss')!;bar.locked=true
    const f=p.objects.find(o=>o.kind==='fixture')!;f.name='Manually edited fixture'
    const before=structuredClone(p)
    const result=rebuildProduction(p,{...smartDefaults(),style:'asymmetric'},catalog,[],id)
    expect(p).toEqual(before)
    expect(result.project.objects.find(o=>o.id===bar.id)).toEqual(bar)
    expect(result.project.objects.find(o=>o.id===f.id)).toEqual(f)
    expect(result.project.autoDesign?.input.smart?.style).toBe('asymmetric')
  })
  it('rebuilds a native loaded production with revision-pinned truss, PA and LED catalogue references',()=>{
    const panel=LED_PANELS.find(p=>p.w===.5&&p.h===.5&&p.type!=='floor')!
    const d={...defaultDesign(),structure:'ground-support' as const,trim:6,height:7,truss:[{typeId:TRUSS_TYPES[0].id,length:2,quantity:26}],fixtures:[{typeId:GENERIC_FIXTURES[0].id,quantity:12,purpose:'front wash' as const}],speakers:[{typeId:SPEAKER_TYPES[0].id,quantity:2}],creativeLed:true,ledInventory:[{panelId:panel.id,quantity:32,maxRows:4}]}
    const p=generateDesign(newProject(),d,catalog)
    pinEquipment(p,[],true)
    const bars=p.objects.filter(o=>o.kind==='truss')
    expect(bars).toHaveLength(26)
    expect(bars[0].typeId).not.toBe(d.truss[0].typeId)
    for(const o of p.objects.filter(o=>!!o.equipmentSpec))expect(objectSignature(o)).toBe(p.autoDesign!.generated[o.id].signature)
    bars[0].locked=true
    const f=p.objects.find(o=>o.kind==='fixture')!
    f.name='QA manual fixture'
    const before=structuredClone(p)
    const result=rebuildProduction(p,{...smartDefaults(),style:'asymmetric'},catalog,[],id).project
    expect(p).toEqual(before)
    expect(result.objects.find(o=>o.id===bars[0].id)).toEqual(bars[0])
    expect(result.objects.find(o=>o.id===f.id)).toEqual(f)
    expect(result.objects.filter(o=>o.kind==='truss')).toHaveLength(26)
    expect(result.objects.filter(o=>o.kind==='fixture')).toHaveLength(12)
    const walls=result.objects.filter(o=>o.kind==='box'&&o.led)
    expect(walls).toHaveLength(3) // asymmetric rebuild now uses the multi-plane depth composition
    expect(walls.reduce((n,o)=>n+Math.round(o.size.x/(o.led!.panelW??.5))*Math.round(o.size.z/(o.led!.panelH??.5)),0)).toBeLessThanOrEqual(32)
  })
  it('uses confirmed wizard stagebox and amplifier channel counts for native audio patch',()=>{
    const devices=[{id:'box',name:'Stagebox',kind:'stagebox' as const,watts:50,x:0,y:5,ports:'Out 1; Out 2',channels:2},{id:'amp',name:'Rack',kind:'amp' as const,watts:500,x:1,y:5,ports:'In 1; In 2',channels:2}]
    const p=generateDesign(newProject(),{...defaultDesign(),structure:'house',devices},catalog)
    const r=refineProduction(p,{...smartDefaults(),infrastructure:true,audioSource:'auto-design-device-box'},[],id).project
    expect(r.production?.audioOuts).toHaveLength(2)
    expect(r.production?.routes?.filter(r=>r.type==='audio')).toHaveLength(2)
  })
})
