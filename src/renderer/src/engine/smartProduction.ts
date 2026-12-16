// Offline production design, shared by the wizard and the main editor.
// Never assumes equipment stock, new connection hardware, or engineering approval.
import type { BoxObj, FixtureObj, Project, SceneObj, SpeakerArrayObj, SpeakerType, TrussObj } from '../lib/types'
import { isLocked } from './classes'
import { aimAngles } from './focusPalettes'
import { chordPosition, fixtureMountRotation, syncChordMounts } from './trussChords'
import { blockedFixture } from './fixtureClearance'
import { autoPopulate } from './patchcheck'
import { defaultAudio, delayFor } from './acoustics'
import { findSpeaker, SPEAKER_TYPES, GENERIC_FIXTURES } from '../library/builtin'
import { DB_FIXTURES } from '../library/db/fixtures'
import type { SplBand } from './splBands'
import { preflight } from './preflight'
import { generateDesign, fitGeneratedPower, objectSignature, type DesignCatalog, type LedCreativeStyle } from './autoDesign'
import { ledCanvas, ledCanvasIndex, ledSections, sharedLedTiming } from './ledCanvas'
import { ledBuild, elecOf } from './led'
import { cableDraft, audioSources } from './autoCable'
import { circuitNames, planPower } from './power'
import { interpretBrief } from './designBrief'
import { aimPA, audienceFor, subCandidates, type PAMount, type SubLayout } from './smartAudio'
import { captureDesign, pickList, variantMetrics, type StockItem } from './production'

export type DesignStyle = 'technical' | 'balanced' | 'asymmetric' | 'festival' | 'corporate'
export interface SmartOptions {
  style: DesignStyle
  lighting: boolean; audio: boolean; video: boolean; infrastructure: boolean; presentation: boolean
  delays: boolean; paMount?:PAMount; paTrim?:number; repositionPA?:boolean; subLayout?:SubLayout; ledConcept?:LedCreativeStyle; splBand?: SplBand; subModel?: 'retain'|'omni'|'cardioid'; processorCount: number; patch: boolean; power: boolean
  dmxSource: string; dmxUniverse: number; audioSource: string; slackM: number
}
export const smartDefaults = (): SmartOptions => ({ style:'technical',lighting:true,audio:true,video:false,infrastructure:false,presentation:true,delays:false,repositionPA:false,subLayout:'auto',processorCount:1,patch:true,power:true,dmxSource:'',dmxUniverse:1,audioSource:'',slackM:2 })
export const styleNames: Record<DesignStyle,string> = {technical:'Technical / focused',balanced:'Creative / balanced',asymmetric:'Creative / asymmetric',festival:'Festival / wide',corporate:'Corporate / clean'}
export function interpretRefinement(text: string): Partial<SmartOptions> | undefined {
  const result=interpretBrief(text)
  return Object.keys(result.options).length?result.options:undefined
}
const dist=(a:SceneObj['pos'],b:SceneObj['pos'])=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n))
const deckFor=(p:Project)=>p.objects.find((o):o is BoxObj=>o.kind==='box'&&o.role==='deck')
export function refineProduction(source: Project, options: SmartOptions, user: SpeakerType[], uid: () => string, ids?: string[]) {
  const p=structuredClone(source), warnings:string[]=[]
  const chosen=(o:SceneObj)=>!isLocked(p,o)&&(!ids||ids.includes(o.id))
  const fixtures=p.objects.filter((o):o is FixtureObj=>o.kind==='fixture')
  const deck=deckFor(p), centre=deck?.pos??{x:0,y:0,z:0}
  if(options.lighting){
    const groups=new Map<string,FixtureObj[]>()
    for(const f of fixtures.filter(f=>chosen(f)&&!f.effectFixtureFor)) if(f.trussMount) groups.set(f.trussMount.trussId,[...(groups.get(f.trussMount.trussId)??[]),f])
    for(const [trussId,list] of groups){
      const truss=p.objects.find((o):o is TrussObj=>o.kind==='truss'&&o.id===trussId)
      if(!truss||truss.piece||Math.abs(truss.rot.y)>1||Math.abs(truss.rot.x)>1)continue
      // Keep the existing truss, mounting chord, fixing, and focus assignments. Only adjust stations.
      if(options.style==='technical')continue
      const order=[...list].sort((a,b)=>a.trussMount!.station-b.trussMount!.station)
      const margin=Math.max(.35,...order.map(f=>Math.max(p.fixtureTypes[f.typeId]?.dims.w??.5,p.fixtureTypes[f.typeId]?.dims.d??.5)/2+.1))
      if(truss.length<=margin*2)continue
      const span=truss.length-margin*2
      const proposed=order.map((f,i)=>{
        let fraction=(i+1)/(order.length+1)
        if(options.style==='asymmetric')fraction=Math.pow(fraction,1.55)
        if(options.style==='festival')fraction=order.length===1?.5:i/(order.length-1)
        if(options.style==='corporate')fraction=.15+.7*fraction
        const mount={...f.trussMount!,station:margin+span*fraction}
        const pos=chordPosition(truss,mount,f)??f.pos
        return {...f,trussMount:mount,pos,rot:mount.followAngle?fixtureMountRotation(truss,mount):f.rot}
      })
      const others=p.objects.filter(o=>!list.some(f=>f.id===o.id))
      const test={...p,objects:[...others,...proposed]}
      if(proposed.some(f=>blockedFixture(test,f)||proposed.some(g=>g.id!==f.id&&dist(g.pos,f.pos)<margin*2)||others.some(o=>o.id!==truss.id&&o.trussMount?.trussId===truss.id&&dist(o.pos,f.pos)<margin*2))){
        warnings.push(truss.name+': retained original fixture positions because the proposed distribution has tight clearances.');continue
      }
      for(const f of proposed){const original=fixtures.find(o=>o.id===f.id)!;Object.assign(original,f)}
    }
    for(const f of fixtures.filter(f=>chosen(f)&&!f.effectFixtureFor)){
      const target=p.objects.find(o=>o.id===f.focusId&&o.kind==='focus')
      if(target)Object.assign(f,aimAngles(f,target.pos))
    }
    if(groups.size&&options.style!=='technical')warnings.push('Fixture distribution is preliminary; confirm chord loading, clamps, safety bonds, service access and fixture travel.')
  }
  if(options.audio){
    const au=p.settings.audio??defaultAudio()
    const room=p.autoDesign?.input
    // Derive a listening area from entered venue dimensions, not an arbitrary room.
    if(room&&deck){au.audience=audienceFor(room,deck.pos.y-deck.size.y/2)}
    else if(deck&&!p.settings.audio){au.audience={x0:centre.x-deck.size.x,x1:centre.x+deck.size.x,y0:centre.y-deck.size.y*4,y1:centre.y-deck.size.y/2-1}}
    au.showSpl=true;if(options.splBand)au.splFreq=options.splBand;p.settings.audio=au
    const arrays=p.objects.filter((o):o is SpeakerArrayObj=>o.kind==='speaker')
    if(options.repositionPA&&room&&deck){
      const subs=arrays.filter(a=>chosen(a)&&a.stack&&!a.trussMount&&!a.directMount&&(a.role==='sub'||findSpeaker(a.typeId,user).kind==='sub'))
      const models=new Set(subs.map(a=>a.typeId))
      for(const model of models){
        const list=subs.filter(a=>a.typeId===model&&a.count===1),t=findSpeaker(model,user)
        const blocked=(pos:SceneObj['pos'])=>arrays.some(a=>!list.includes(a)&&Math.abs(a.pos.z-pos.z)<t.dims.h+.3&&Math.abs(a.pos.x-pos.x)<(findSpeaker(a.typeId,user).dims.w+t.dims.w)/2+.15&&Math.abs(a.pos.y-pos.y)<(findSpeaker(a.typeId,user).dims.d+t.dims.d)/2+.15)
        const trial=subCandidates(room,deck.pos.y-deck.size.y/2,list.length,t.dims.w,t.dims.d,blocked,options.subLayout??'auto')
        if(trial.positions.length===list.length)list.forEach((a,i)=>{a.pos=trial.positions[i];a.rot.z=0})
        else if(list.length)warnings.push(t.model+': retained sub positions because all proposed positions did not fit.')
      }
      warnings.push('Sub position optimisation compares approximate geometric level variation, not coherent phase or room-mode behaviour.')
    }else if(options.repositionPA&&!room)warnings.push('No saved venue dimensions: use Quick Start or enter audience bounds in the native Audio tools before relocating cabinets.')
    for(const a of arrays.filter(chosen)){
      const t=findSpeaker(a.typeId,user)
      if(t.kind==='sub'||a.role==='sub'){
        if(options.subModel&&options.subModel!=='retain'){a.subPattern=options.subModel;warnings.push(a.name+': simulated '+options.subModel+' directivity only. This does not configure physical sub polarity, spacing or DSP.')}
        continue
      }
      aimPA(a,t,au,user)
      if(options.paMount==='flown'&&a.stack)warnings.push('Flown PA requested: use saved-inventory rebuild or Quick Start to enter compatible flying frames and quantity. Existing ground cabinet was not converted.')
      if(options.delays&&a.role==='delay'){
        const mains=arrays.filter(m=>m.id!==a.id&&(!m.role||m.role==='main')&&findSpeaker(m.typeId,user).kind!=='sub').sort((x,y)=>dist(a.pos,x.pos)-dist(a.pos,y.pos))
        if(!mains.length){warnings.push(a.name+': no main array available for delay reference.');continue}
        a.delayRefId=mains[0].id
        const delay=delayFor(p,a,user)
        if(delay?.negative)warnings.push(a.name+': negative alignment result; verify reference location and timing.')
        if(delay)a.delayMs=Math.round(delay.ms*100)/100
      }
    }
    if(arrays.length)warnings.push('SPL and delay results are approximate free-field predictions. Verify manufacturer array limits, sub phase/polarity, system processing, venue acoustics and alignment on site.')
  }
  if(options.video){
    const linked=ledCanvasIndex(p)
    const eligible=ledSections(p).filter(o=>chosen(o)&&!linked.has(o.id)&&!o.led!.canvasLeader&&!o.led!.portRoutes&&!o.led!.extenders?.length&&!o.led!.receiverOrigin)
    const groups=new Map<string,BoxObj[]>()
    for(const o of eligible){const k=JSON.stringify(sharedLedTiming(o));groups.set(k,[...(groups.get(k)??[]),o])}
    for(const walls of groups.values()){
      if(walls.length<2)continue
      walls.sort((a,b)=>a.pos.x-b.pos.x||a.pos.y-b.pos.y)
      const leader=walls[0],count=clamp(Math.round(options.processorCount)||1,1,32)
      let x=0
      for(const wall of walls){
        const b=ledBuild(wall,elecOf(p.power));if(!b)continue
        const rot=wall.led!.receiverRotation
        wall.led={...wall.led!,canvasLeader:wall.id===leader.id?undefined:leader.id,receiverOrigin:{x,y:0}}
        if(wall.id===leader.id)wall.led.canvasProcessorCount=count
        x+=rot===90||rot===270?b.resH:b.resW
      }
      warnings.push(...(ledCanvas(p,leader.id)?.warnings??[]),'Shared LED raster is a logical side-by-side mapping. Verify content layout and processing in the controller; existing manually mapped canvases are retained.')
    }
  }
  if(options.infrastructure){
    const patch=fixtures.filter(f=>chosen(f)&&!f.address&&p.fixtureTypes[f.typeId]?.modes.some(m=>m.name===f.mode&&m.footprint>0&&m.footprint<=512))
    if(options.patch&&patch.length)autoPopulate(p,patch.map(f=>f.id),{universe:1,address:1,order:'position',newUniversePerType:false,gap:0,keepExisting:true})
    const power=planPower(p),names=circuitNames(power)
    if(options.power&&p.power?.siteFeeds!==undefined){
      for(const o of p.objects)if(chosen(o)&&(o.kind==='fixture'||o.kind==='speaker')&&!o.circuit&&names[o.id])o.circuit=names[o.id]
      warnings.push(...power.warnings)
    }else if(options.power)warnings.push('No verified site feed list in this project. Enter available supplies and distro hardware before allocating circuits automatically.')
    const route=(mode:Parameters<typeof cableDraft>[1]['mode'],sourceId:string,distro='')=>{
      try{
        const draft=cableDraft(p,{mode,sourceId,distro,trussId:'',universe:options.dmxUniverse,side:'all',firstOut:1,slackM:options.slackM,limitM:0},uid)
        // Only add new routes. Never replace manual or previously generated routes on refinement.
        const old=p.production?.routes??[]
        const accepted=draft.routes.filter(r=>!old.some(o=>o.id===r.id||o.autoCable?.key===r.autoCable?.key))
        p.production={...p.production,routes:[...old,...accepted],...(draft.audioOuts?{audioOuts:[...(p.production?.audioOuts??[]),...draft.audioOuts.filter(r=>!(p.production?.audioOuts??[]).some(o=>o.sourceId===r.sourceId&&o.out===r.out||o.rackId===r.rackId&&o.channel===r.channel))]}:{})}
        warnings.push(...draft.warnings)
      }catch(e){warnings.push(String(e))}
    }
    // Explicit existing ports/endpoints only; no guessed switches, sockets or racks.
    if(p.preview?.signals?.length)route('signals','')
    if(options.dmxSource)route('universe',options.dmxSource)
    if(options.audioSource&&audioSources(p).some(o=>o.id===options.audioSource))route('amp-side',options.audioSource)
    if(options.power&&p.power?.siteFeeds!==undefined)for(const d of power.distros){
      const marker=p.objects.find(o=>o.id.startsWith('auto-design-feed-')&&o.name===d.name)
      if(marker)route('power',marker.id,d.name)
    }
    warnings.push('Cable lengths are estimates from drawn endpoints. Confirm routing, port compatibility and verified available power. Unconnected devices require explicit endpoints.')
  }
  if(options.presentation&&deck){
    const au=p.settings.audio??defaultAudio()
    const y=Math.min(centre.y-deck.size.y/2-1,au.audience.y0+(au.audience.y1-au.audience.y0)*.3)
    const x=centre.x, target={x,y:centre.y,z:centre.z+deck.size.z/2+1}
    const shots=[{name:'Smart design – front overview',eye:{x,y,z:1.65}},{name:'Smart design – audience left',eye:{x:x-deck.size.x*.6,y:y+1,z:1.65}},{name:'Smart design – audience right',eye:{x:x+deck.size.x*.6,y:y+1,z:1.65}}]
    const old=p.preview?.shots??[]
    p.preview={...p.preview,shots:[...old,...shots.filter(s=>!old.some(o=>o.name===s.name)).map(s=>({...s,id:uid(),target,focalMm:28,sensorMm:36,seconds:4}))]}
  }
  warnings.push(...preflight(p,user).filter(f=>f.level!=='info').map(f=>f.text))
  const changed=p.objects.filter((o,i)=>JSON.stringify(o)!==JSON.stringify(source.objects[i])).map(o=>o.id)
  return {project:p,warnings:[...new Set(warnings)],changed}
}

// Full-layout alternatives from the user's saved inventory, without replacing manually edited
// or locked scene objects. Use only on a project that actually has recorded wizard inputs.
export function rebuildProduction(source:Project,options:SmartOptions,catalog:DesignCatalog,user:SpeakerType[],uid:()=>string){
  if(!source.autoDesign)throw Error('No saved Quick Start inventory. Use Quick Start to enter the room, equipment and support constraints first.')
  const seed=structuredClone(source), d=structuredClone(source.autoDesign.input)
  d.smart=options
  if(options.ledConcept){d.creativeLed=true;d.ledStyle=options.ledConcept}
  else if(d.creativeLed)d.ledStyle=options.style==='asymmetric'?'depth':options.style==='festival'?'fan':'columns'
  if(options.paMount)d.speakers=d.speakers.map(r=>({...r,mount:r.mount??options.paMount}))
  if(source.power?.siteFeeds!==undefined){d.feeds=structuredClone(source.power.siteFeeds);d.voltage=source.power.voltage??d.voltage}
  const removed=new Set(seed.objects.filter(o=>{
    const rec=seed.autoDesign!.generated[o.id]
    return !!rec&&!isLocked(seed,o)&&objectSignature(o)===rec.signature
  }).map(o=>o.id))
  // A retained mounted object must keep its supporting geometry and focus anchor;
  // otherwise a later native sync could move the supposedly protected fixture.
  for(const o of seed.objects.filter(o=>!removed.has(o.id))){
    if(o.trussMount)removed.delete(o.trussMount.trussId)
    if(o.kind==='fixture'&&o.focusId)removed.delete(o.focusId)
  }
  seed.objects=seed.objects.filter(o=>!removed.has(o.id))
  for(const id of removed)delete seed.autoDesign!.generated[id]
  if(seed.production?.routes)seed.production.routes=seed.production.routes.filter(r=>!r.autoCable||!r.points.some(pt=>pt.objectId&&removed.has(pt.objectId)))
  const protectedIds=new Set(seed.objects.map(o=>o.id))
  let p=generateDesign(seed,d,catalog)
  syncChordMounts(p)
  // Native mount resolution should not change preserved manual objects in a preview.
  for(const o of seed.objects){const i=p.objects.findIndex(n=>n.id===o.id);if(i>=0)p.objects[i]=structuredClone(o)}
  for(const o of p.objects)if(!protectedIds.has(o.id)&&o.kind==='fixture'&&o.focusId){
    const focus=p.objects.find(f=>f.id===o.focusId&&f.kind==='focus');if(focus)Object.assign(o,aimAngles(o,focus.pos))
  }
  const planned=fitGeneratedPower(p,planPower,protectedIds),names=circuitNames(planned)
  for(const o of p.objects)if(!protectedIds.has(o.id)&&(o.kind==='fixture'||o.kind==='speaker'))o.circuit=names[o.id]
  const result=refineProduction(p,options,user,uid,p.objects.filter(o=>!protectedIds.has(o.id)).map(o=>o.id))
  p=result.project
  for(const o of p.objects)if(!protectedIds.has(o.id)&&p.autoDesign?.generated[o.id])p.autoDesign.generated[o.id].signature=objectSignature(o)
  const warnings=[...new Set([...(p.autoDesign?.warnings??[]),...result.warnings,'Rebuilt from saved inventory. Preserved manually edited and locked geometry; verify inventory totals and any retained cable anchors.'])]
  if(p.autoDesign)p.autoDesign.warnings=warnings
  return {project:p,warnings,changed:result.changed}
}

export interface CompanyInventory { items:Record<string,StockItem>; reservations:Record<string,Record<string,number>>; currency:string }
export const emptyInventory=():CompanyInventory=>({items:{},reservations:{},currency:'AUD'})
// RFC-style quoted CSV, including spreadsheet commas, CRLF and escaped quotes.
export function importStockCsv(csv:string):Record<string,StockItem>{
  const rows:string[][]=[];let row:string[]=[],field='',quoted=false
  for(let i=0;i<csv.length;i++){const c=csv[i];if(c==='"'){if(quoted&&csv[i+1]==='"'){field+='"';i++}else quoted=!quoted}else if(!quoted&&c===','){row.push(field.trim());field=''}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&csv[i+1]==='\n')i++;row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field=''}else field+=c}
  if(quoted)throw Error('Unclosed CSV quote.')
  row.push(field.trim());if(row.some(Boolean))rows.push(row)
  const head=rows.shift()?.map(s=>s.replace(/^\uFEFF/,'').toLowerCase())??[]
  if(!head.includes('available')||!head.includes('id')&&!(head.includes('group')&&head.includes('name')))throw Error('CSV requires id,available or group,name,available; optional spare,unitCost.')
  const output:Record<string,StockItem>=Object.create(null)
  for(const r of rows){
    const get=(k:string)=>r[head.indexOf(k)]??''
    const id=get('id')||(get('group')&&get('name')?get('group')+':'+get('name'):'')
    if(!id.includes(':')||Object.hasOwn(output,id))throw Error('Invalid or duplicate stock ID: '+id)
    const numeric=(k:string,integer:boolean)=>{const v=get(k);if(v==='')return undefined;const n=Number(v);if(!Number.isFinite(n)||n<0||integer&&!Number.isSafeInteger(n))throw Error('Invalid '+k+' for '+id);return n}
    output[id]={available:numeric('available',true),spare:numeric('spare',true),unitCost:numeric('unitcost',false)}
  }
  return output
}
export function stockFor(inv:CompanyInventory,production:string){
  return Object.fromEntries(Object.entries(inv.items).map(([id,item])=>[id,{...item,available:item.available===undefined?undefined:Math.max(0,item.available-Object.entries(inv.reservations).filter(([key])=>key!==production).reduce((sum,[,rows])=>sum+(rows[id]??0),0))}]))
}
export function reserveStock(inv:CompanyInventory,p:Project,user:SpeakerType[],key:string){
  if(!key.trim())throw Error('Enter a unique production reservation name.')
  const stock=stockFor(inv,key),lines=pickList({...p,production:{...p.production,stock}},user)
  const missing=lines.filter(l=>l.available===undefined||!!l.shortage)
  if(missing.length)throw Error('Cannot reserve: '+missing.length+' stock lines are unknown or short. Review the hire list first.')
  return {...inv,reservations:{...inv.reservations,[key]:Object.fromEntries(lines.map(l=>[l.id,l.total]))}}
}
export function shortageAlternatives(p:Project,user:SpeakerType[],inv:CompanyInventory,key:string){
  const stock=stockFor(inv,key),lines=pickList({...p,production:{...p.production,stock}},user)
  const fx=[...Object.values(p.fixtureTypes),...GENERIC_FIXTURES,...DB_FIXTURES], sp=[...user,...SPEAKER_TYPES]
  const fixture=(id:string)=>fx.find(f=>'Lighting:'+f.manufacturer+' '+f.name===id)
  const speaker=(id:string)=>sp.find(f=>'Speakers:'+f.maker+' '+f.model===id)
  const plausible=(a:string,b:string)=>{
    const f=fixture(a),g=fixture(b)
    if(f&&g)return f.cls===g.cls&&g.weightKg<=f.weightKg&&g.dims.w<=f.dims.w*1.1&&g.dims.h<=f.dims.h*1.1&&g.dims.d<=f.dims.d*1.1
    const s=speaker(a),t=speaker(b)
    if(s&&t)return s.kind!=='line-array'&&s.kind===t.kind&&!!s.active===!!t.active&&t.weightKg<=s.weightKg&&t.dims.w<=s.dims.w*1.1&&t.dims.h<=s.dims.h*1.1&&t.dims.d<=s.dims.d*1.1
    return false
  }
  const needed=Object.fromEntries(lines.map(l=>[l.id,l.total]))
  return lines.filter(l=>!!l.shortage).map(line=>({line,candidates:Object.entries(stock).filter(([id,item])=>id!==line.id&&plausible(line.id,id)&&(item.available??0)-(needed[id]??0)>=(line.shortage??0)).map(([id,item])=>({name:id.slice(line.group.length+1),available:(item.available??0)-(needed[id]??0)})).slice(0,8)}))
}
export function comparison(p:Project,user:SpeakerType[]){
  const rows=pickList(p,user),power=planPower(p)
  return {...variantMetrics(p,user),objects:p.objects.length,shortage:rows.reduce((n,r)=>n+(r.shortage??0),0),unknownStock:rows.filter(r=>r.available===undefined).length,unpowered:power.unassigned.length,unknownPower:power.unknown.length,routes:p.production?.routes?.length??0}
}
export function addDesignAlternatives(p:Project,variants:{name:string;project:Project}[],uid:()=>string){
  if(!p.activeVariant||!p.variants?.some(v=>v.id===p.activeVariant)){
    const id=uid();p.variants=[...(p.variants??[]),{id,name:'Original design',design:captureDesign(p)}];p.activeVariant=id
  }
  for(const v of variants)p.variants!.push({id:uid(),name:v.name,design:captureDesign(v.project)})
}
