// Local, deterministic preliminary design. No network, AI service, or invented inventory.
import type { BoxObj, FixtureObj, FixtureType, Project, SceneObj, SpeakerArrayObj, SpeakerType, TrussObj, TrussType, Vec3 } from '../lib/types'
import type { SiteFeed, PowerPlan } from './power'
import { isLocked } from './classes'
import type { SmartOptions } from './smartProduction'
import type { LedPanel } from '../library/db/led'
import { originalSpecId, trussSpecs } from '../library/specRegistry'
import { planAudio, type PAMount } from './smartAudio'
import { chordPosition, defaultChord } from './trussChords'
export type DesignSection = 'venue' | 'rigging' | 'focus' | 'lighting' | 'audio' | 'audience' | 'power' | 'led'
export type Regenerate = 'lighting' | 'audio' | 'audience' | 'power' | 'led'
export interface InventoryRow { typeId: string; quantity: number }
export interface TrussRow extends InventoryRow { length: number }
export interface SpeakerInventory extends InventoryRow { mount?:PAMount; trim?:number; frameId?:string; frameQuantity?:number }
export interface FixtureRow extends InventoryRow { purpose: 'front wash' | 'special' | 'backlight' | 'audience'; watts?: number }
export interface LedInventory { panelId: string; quantity: number; maxRows: number; processorId?: string }
export type LedCreativeStyle = 'portal' | 'staggered' | 'wings' | 'columns' | 'steps' | 'fan' | 'depth' | 'auto'
export const ledStyles:Record<LedCreativeStyle,string>={portal:'Split portal • central negative space',staggered:'Asymmetric offset walls',wings:'Angled side wings',columns:'Pixel skyline • separated towers',steps:'Stepped sculptural skyline',fan:'Central wall + angled satellites',depth:'Layered offset planes',auto:'Creative explorer • adapt to stock'}
export interface FocusTarget { name: string; x: number; y: number; z: number }
export interface InfrastructureDevice { id:string; name:string; kind:'switch'|'node'|'stagebox'|'amp'|'processor'|'console'; watts:number; x:number; y:number; ports:string; channels:number }
export interface InfrastructureLink { id:string; from:string; to:string; kind:'Network'|'Fibre'|'DMX'|'Audio'; output:string; input:string; backup:boolean }
export interface DesignInput {
  name: string; venue: string; environment: 'indoor' | 'outdoor'; width: number; depth: number; height: number
  roomShape: 'rectangle' | 'L'; notchWidth: number; notchDepth: number
  stageWidth: number; stageDepth: number; stageHeight: number
  structure: 'house' | 'suspended' | 'goalpost' | 'ground-support' | 'uprights' | 'roof'
  trim: number; spanWidth: number; spanDepth: number; fitTruss?:boolean; joinTruss?:boolean; floorFallback?:boolean
  truss: TrussRow[]; existing: { typeId: string; length: number; x: number; y: number; z: number }[]
  fixtures: FixtureRow[]; speakers: SpeakerInventory[]; focuses: FocusTarget[]
  layout: 'none' | 'theatre' | 'banquet' | 'cocktail' | 'standing' | 'classroom'; guests: number; tables: number; people: boolean
  ledInventory?: LedInventory[]; creativeLed?: boolean; ledStyle?: LedCreativeStyle; fitPower?: boolean
  voltage: number; feeds: SiteFeed[]; additionalWatts: number
  smart?: SmartOptions; devices?: InfrastructureDevice[]; signals?: InfrastructureLink[]; scenic?: {name:string; width:number; depth:number; height:number; quantity:number}[]
}
export interface AutoDesignRecord { input: DesignInput; generated: Record<string, { section: DesignSection; signature: string }>; warnings: string[] }
export interface DesignCatalog { trusses: TrussType[]; fixtures: FixtureType[]; speakers: SpeakerType[]; ledPanels?: LedPanel[] }
export const defaultDesign = (): DesignInput => ({
  name: 'Untitled Show', venue: '', environment: 'indoor', width: 20, depth: 30, height: 6,
  roomShape: 'rectangle', notchWidth: 4, notchDepth: 5,
  stageWidth: 8, stageDepth: 6, stageHeight: 1, structure: 'suspended', trim: 4.5, spanWidth: 8, spanDepth: 6,
  fitTruss:true,joinTruss:true,floorFallback:true,truss: [], existing: [], fixtures: [], speakers: [], focuses: [], layout: 'none', guests: 0, tables: 0, people: false,
  ledInventory: [], creativeLed: false, ledStyle: 'portal', fitPower: true,
  voltage: 230, feeds: [], additionalWatts: 0
})
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const base = (id: string, name: string, layer: string, pos: Vec3) => ({ id, name, layer, pos, rot: v(0,0,0) })
const box = (id: string, name: string, layer: string, pos: Vec3, size: Vec3, color: string, role: BoxObj['role'] = 'set'): BoxObj =>
  ({ ...base(id, name, layer, pos), kind: 'box', size, color, role, weightKg: 0 })
const checkNum = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
const count = (n: number, max = 500) => Number.isInteger(n) && checkNum(n, 0, max)
export function insideRoom(d: DesignInput, x: number, y: number, margin = 0) {
  if (Math.abs(x) + margin > d.width / 2 + 1e-6 || Math.abs(y) + margin > d.depth / 2 + 1e-6) return false
  return !(d.roomShape === 'L' && x + margin > d.width / 2 - d.notchWidth && y - margin < -d.depth / 2 + d.notchDepth)
}
export function validateDesign(d: DesignInput, c: DesignCatalog): string[] {
  const errors: string[] = []
  if (![d.width,d.depth,d.height,d.stageWidth,d.stageDepth,d.trim,d.spanWidth,d.spanDepth].every(n => checkNum(n,.1,250)) || !checkNum(d.stageHeight,0,20)) errors.push('Enter positive room, stage and structure dimensions (maximum 250 m).')
  if (d.stageWidth > d.width || d.stageDepth + 1 > d.depth || d.stageHeight >= d.height) errors.push('Stage must fit inside the venue, with room in front.')
  if (d.trim > d.height || d.trim <= d.stageHeight && d.structure !== 'house' || d.spanWidth > d.width || d.spanDepth > d.depth) errors.push('Structure must fit within the venue and above the stage.')
  if (!insideRoom(d,d.stageWidth/2,d.depth/2-d.stageDepth-.5)||!insideRoom(d,-d.stageWidth/2,d.depth/2-.5)) errors.push('Stage footprint intersects the room boundary.')
  if (d.roomShape === 'L' && (!checkNum(d.notchWidth,.1,d.width-.1) || !checkNum(d.notchDepth,.1,d.depth-.1))) errors.push('Notch must fit inside the room.')
  if (d.environment === 'outdoor' && ['house','suspended'].includes(d.structure)) errors.push('Choose an outdoor support structure.')
  if (d.truss.length > 80 || d.truss.reduce((n,r)=>n+r.quantity,0)>500 || d.truss.some(r => !count(r.quantity,100) || !checkNum(r.length,.1,30) || !c.trusses.some(t => t.id === r.typeId))) errors.push('Check truss types, quantities and lengths (maximum 500 loose sections).')
  if (d.existing.length > 80 || d.existing.some(t => !c.trusses.some(s => s.id === t.typeId) || !checkNum(t.length,.1,30) || !checkNum(t.z,.1,d.height) || !insideRoom(d,t.x,t.y) || !insideRoom(d,t.x+t.length,t.y))) errors.push('Existing bars must fit within the room (X is the start of the span).')
  if (d.fixtures.some(r => !count(r.quantity) || !c.fixtures.some(f => f.id === r.typeId) || r.watts !== undefined && !checkNum(r.watts,1,100000)) || d.fixtures.reduce((n,r)=>n+r.quantity,0)>500) errors.push('Check fixture models, quantities (maximum 500 total) and watts.')
  if (d.speakers.some(r => !count(r.quantity,100) || !c.speakers.some(t=>t.id===r.typeId && t.kind!=='bumper')) || d.speakers.reduce((n,r)=>n+r.quantity,0)>100 || d.speakers.some(r=>r.trim!==undefined&&!checkNum(r.trim,.1,d.height)||r.frameQuantity!==undefined&&!count(r.frameQuantity,100))) errors.push('Check speaker models and cabinet quantities (maximum 100 total).')
  if ((d.ledInventory??[]).length>20||(d.ledInventory??[]).some(r=>!count(r.quantity,2000)||!Number.isInteger(r.maxRows)||!checkNum(r.maxRows,1,30)||!c.ledPanels?.some(t=>t.id===r.panelId&&t.w>0&&t.h>0&&t.type!=='floor'))) errors.push('Check LED cabinet models, quantities and maximum rows. Floor-only panels require manual layout.')
  if (d.focuses.length > 80 || d.focuses.some(f=>!f.name.trim() || !insideRoom(d,f.x,f.y) || !checkNum(f.z,0,d.height))) errors.push('Check focus names and coordinates; targets must be within the room.')
  if (!count(d.guests,600) || !count(d.tables,100)) errors.push('Check guest and table counts (maximum 600 guests, 100 tables).')
  if (!checkNum(d.voltage,100,277) || !checkNum(d.additionalWatts,0,1000000) || d.feeds.length>50 || d.feeds.some(f=>!f.name.trim() || !checkNum(f.amps,1,630) || !insideRoom(d,f.x,f.y))) errors.push('Check site power voltage, feed names, locations and ratings.')
  if (new Set(d.feeds.map(f=>f.name)).size !== d.feeds.length) errors.push('Power feed names must be unique.')
  if ((d.scenic??[]).some(r=>!r.name.trim()||!count(r.quantity,40)||![r.width,r.depth,r.height].every(v=>checkNum(v,.1,20)))||(d.scenic??[]).reduce((n,r)=>n+r.quantity,0)>80)errors.push('Check scenic inventory sizes and quantities.')
  errors.push(...validateInfrastructure(d.devices??[],d.signals??[],d))
  return errors
}
export function validateInfrastructure(devices:InfrastructureDevice[],links:InfrastructureLink[],d?:DesignInput){
  const errors:string[]=[]
  if(devices.length>80||new Set(devices.map(o=>o.id)).size!==devices.length||devices.some(o=>!o.name.trim()||!o.id||(!Number.isFinite(o.x)||!Number.isFinite(o.y)||!!d&&!insideRoom(d,o.x,o.y,.3))||!checkNum(o.watts,0,100000)||!count(o.channels,128)))errors.push('Check infrastructure device names, coordinates and ratings.')
  if(links.length>160||new Set(links.map(l=>l.id)).size!==links.length||links.some(l=>l.from===l.to||!devices.some(o=>o.id===l.from&&o.ports.split(';').map(x=>x.trim()).includes(l.output))||!devices.some(o=>o.id===l.to&&o.ports.split(';').map(x=>x.trim()).includes(l.input))||!l.output.trim()||!l.input.trim()))errors.push('Signal links must reference existing devices and explicitly entered port labels.')
  const usedPorts=links.flatMap(l=>[JSON.stringify([l.from,l.output]),JSON.stringify([l.to,l.input])])
  if(new Set(usedPorts).size!==usedPorts.length)errors.push('Each signal connection must use a separate port on its device.')
  return errors
}
export function infrastructureDraft(devices:InfrastructureDevice[],links:InfrastructureLink[],d?:DesignInput){
  const errors=validateInfrastructure(devices,links,d);if(errors.length)throw Error(errors.join(' '))
  const objects=devices.map(dev=>{
      const key='auto-design-device-'+dev.id
      const role=dev.kind==='stagebox'||dev.kind==='amp'?'Audio':dev.kind==='processor'?'Video':'Lighting'
      const obj=box(key,dev.name,role,v(dev.x,dev.y,.2),v(.5,.5,.4),'#69798c')
      obj.patchEquipment={kind:'node',preset:'smart-'+dev.kind,ports:dev.ports.split(';').map(x=>x.trim()).filter(Boolean).map(label=>({label,kind:dev.kind==='amp'?'audio':dev.kind==='node'&&/dmx/i.test(label)?'dmx':'data',connector:'User specified / verify'}))}
      if(dev.kind==='stagebox')obj.stageIo={modelId:'custom',outputs:dev.channels}
      if(dev.kind==='amp')obj.ampRack={channels:dev.channels}
      obj.powerW=dev.watts>0?dev.watts:undefined
      obj.notes='Equipment and port labels supplied by designer. Verify physical size, mounting, connectors and power protection.'
      return obj
  })
  return {objects,signals:links.map(l=>({...l,id:'auto-design-signal-'+l.id,from:'auto-design-device-'+l.from,to:'auto-design-device-'+l.to}))}
}
/** Exact, bounded subset sum (centimetres), one truss family per span. Never creates an unlisted part. */
export function takeSpan(rows: TrussRow[], length: number, requiredType?: string): TrussRow[] | undefined {
  const goal = Math.round(length * 100)
  if (goal <= 0 || goal > 25000) return
  const families = [...new Set(rows.filter(r=>r.quantity>0 && (!requiredType || r.typeId===requiredType)).map(r=>r.typeId))]
  for (const typeId of families) {
    const dp = new Map<number, number[]>([[0,[]]])
    for (const [i,r] of rows.entries()) {
      if (r.typeId !== typeId) continue
      const unit = Math.round(r.length*100)
      for (let item=0;item<Math.min(r.quantity,Math.floor(goal/unit));item++) {
        for (const [sum,parts] of [...dp.entries()].sort((a,b)=>b[0]-a[0])) {
          if (sum+unit>goal) continue
          if (!dp.has(sum+unit) || dp.get(sum+unit)!.length>parts.length+1) dp.set(sum+unit,[...parts,i])
        }
      }
    }
    const chosen=dp.get(goal)
    if (chosen) {
      const pieces=chosen.map(i=>({...rows[i],quantity:1}))
      if (Math.abs(pieces.reduce((n,r)=>n+r.length,0)-length)>.005) continue
      for(const i of chosen) rows[i].quantity--
      return pieces
    }
  }
}
export function objectSignature(o: SceneObj) {
  // Ignore metadata pinned by normal native loading; keep designer changes to geometry, target, hardware, names and patch.
  const { equipmentSpec: _spec, locked: _locked, circuit: _circuit, ...editable } = o
  // The native editor pins catalogue items by replacing IDs with snapshot aliases.
  // The alias is not a user geometry/equipment edit; compare against its original model.
  if(editable.kind==='truss'||editable.kind==='speaker')editable.typeId=originalSpecId(editable.typeId)
  if(editable.kind==='speaker'&&editable.bumperId)editable.bumperId=originalSpecId(editable.bumperId)
  if(editable.kind==='box'&&editable.led)editable.led={...editable.led,panelId:originalSpecId(editable.led.panelId),...(editable.led.rigId?{rigId:originalSpecId(editable.led.rigId)}:{})}
  return JSON.stringify(editable)
}
export function generateDesign(seed: Project, input: DesignInput, catalog: DesignCatalog, regenerate?: Regenerate): Project {
  const d=structuredClone(input)
  const errors=validateDesign(d,catalog); if(errors.length) throw new Error(errors.join(' '))
  const p=structuredClone(seed), previous=p.autoDesign
  const warnings: string[] = []
  const generated: AutoDesignRecord['generated']={...(previous?.generated??{})}
  const active=(section: DesignSection)=>!regenerate||regenerate===section
  if(regenerate) {
    p.objects=p.objects.filter(o=>{
      const info=generated[o.id]
      if(!info || info.section!==regenerate || o.id.startsWith('auto-design-device-') || isLocked(p,o) || objectSignature(o)!==info.signature) return true
      delete generated[o.id]; return false
    })
  }
  const add=(section: DesignSection,key:string,o:SceneObj)=>{
    if(!active(section)) return
    if(p.objects.some(x=>x.id===o.id)) return
    p.objects.push(o); generated[o.id]={section,signature:objectSignature(o)}
  }
  const id=(key:string)=>'auto-design-'+key
  const existingDeck=p.objects.find((o):o is BoxObj=>o.kind==='box'&&o.role==='deck')
  const stageY=existingDeck?.pos.y??d.depth/2-d.stageDepth/2-.5, stageFront=stageY-d.stageDepth/2
  if(!regenerate) {
    p.name=d.name.trim()||'Untitled Show'; p.venue=d.venue; p.titleBlock.values.venue=d.venue
    const floor=box(id('room'),'Venue boundary – '+d.environment,'Venue',v(0,0,-.035),v(d.width,d.depth,.07),'#65717d')
    if(d.roomShape==='L') { floor.shape='outline'; floor.outline=[{x:-.5,y:-.5},{x:.5-d.notchWidth/d.width,y:-.5},{x:.5-d.notchWidth/d.width,y:-.5+d.notchDepth/d.depth},{x:.5,y:-.5+d.notchDepth/d.depth},{x:.5,y:.5},{x:-.5,y:.5}] }
    floor.notes='Venue height '+d.height+' m. Boundary only; verify clearances and approved infrastructure.'
    add('venue','room',floor)
    const stage=box(id('stage'),'Stage','Stage',v(0,stageY,d.stageHeight/2),v(d.stageWidth,d.stageDepth,Math.max(.02,d.stageHeight)),'#363c45','deck')
    if(!p.objects.some(o=>o.kind==='box'&&o.role==='deck')) add('venue','stage',stage)
    else warnings.push('Existing venue deck retained. Check entered stage dimensions against the actual deck.')
    d.existing.forEach((t,i)=>{
      const obj:TrussObj={...base(id('house-'+i),'House truss '+(i+1),'Truss',v(t.x,t.y,t.z)),kind:'truss',typeId:t.typeId,length:t.length,locked:true,notes:'Existing infrastructure: capacity and permitted mounting points must be verified.'}
      add('rigging','house-'+i,obj)
    })
    const inventory=structuredClone(d.truss)
    type Span={name:string;x:number;y:number;z:number;length:number;axis:'x'|'y'|'z'}
    const spans=(w:number,dep:number,h:number):Span[]=>{
      const rows:Span[]=[],x=-w/2,y=stageY-dep/2
      const f:Span={name:'Front LX',x,y,z:h,length:w,axis:'x'},r={...f,name:'Rear LX',y:y+dep}
      if(d.structure==='suspended'){
        const offset=d.smart?.style==='asymmetric'?Math.min(w*.12,Math.max(0,(d.width-w)/2-.1)):0
        rows.push({...f,x:x-offset},{...r,x:x+offset})
      }
      if(d.structure==='goalpost')rows.push(f)
      if(d.structure==='ground-support'||d.structure==='roof')rows.push(f,r,{...f,name:'Left span',length:dep,axis:'y'},{...f,name:'Right span',x:-x,length:dep,axis:'y'})
      if(['goalpost','ground-support','roof','uprights'].includes(d.structure)){
        const corners=d.structure==='goalpost'||d.structure==='uprights'?[[x,y],[-x,y]]:[[x,y],[-x,y],[x,y+dep],[-x,y+dep]]
        corners.forEach(([cx,cy],i)=>rows.push({name:'Upright '+(i+1),x:cx,y:cy,z:0,length:h,axis:'z'}))
      }
      return rows
    }
    const allocate=(rows:Span[],stock:TrussRow[],family:string,all=true)=>{
      const used=structuredClone(stock),parts:{span:Span;pieces:TrussRow[];i:number}[]=[]
      for(const [i,r] of rows.entries()){
        const end=v(r.x+(r.axis==='x'?r.length:0),r.y+(r.axis==='y'?r.length:0),r.z+(r.axis==='z'?r.length:0))
        if(!insideRoom(d,r.x,r.y)||!insideRoom(d,end.x,end.y)){if(all)return undefined;continue}
        let pieces:TrussRow[]|undefined
        if(d.joinTruss!==false)pieces=takeSpan(used,r.length,family)
        else{const part=used.find(t=>t.typeId===family&&t.quantity>0&&Math.abs(t.length-r.length)<.005);if(part){pieces=[{...part,quantity:1}];part.quantity--}}
        if(!pieces){if(all)return undefined;continue}
        parts.push({span:r,pieces,i})
      }
      return {parts,used}
    }
    const families=[...new Set(inventory.filter(t=>t.quantity>0).map(t=>t.typeId))]
    const rows=spans(d.spanWidth,d.spanDepth,d.trim)
    let best:ReturnType<typeof allocate>,bestScore=-Infinity
    // Prefer exact requested dimensions; then search nearby lengths available in the
    // entered family. All legs and roof spans must fit together or remain a stock concept.
    for(const family of rows.length?families:[]){
      const stock=inventory.filter(t=>t.typeId===family)
      const max=Math.max(d.spanWidth,d.spanDepth,d.trim)
      const reachable=new Set<number>([0])
      for(const item of stock)for(let n=0;n<Math.min(item.quantity,Math.ceil(max/item.length));n++)
        for(const m of [...reachable]){const next=m+Math.round(item.length*100);if(next<=Math.round(max*100))reachable.add(next)}
      const choices=(target:number,min:number)=>[target,...(d.fitTruss!==false?[...reachable].map(n=>n/100).filter(n=>n>=min&&n<target-.005&&(d.joinTruss!==false||stock.some(t=>Math.abs(t.length-n)<.005))).sort((a,b)=>b-a).slice(0,7):[])]
      const ws=d.structure==='uprights'?[d.spanWidth]:choices(d.spanWidth,Math.min(d.spanWidth,2))
      const ds=['ground-support','roof'].includes(d.structure)?choices(d.spanDepth,Math.min(d.spanDepth,2)):[d.spanDepth]
      const hs=['goalpost','ground-support','roof','uprights'].includes(d.structure)?choices(d.trim,d.stageHeight+.8):[d.trim]
      const candidates=ws.flatMap(w=>ds.flatMap(dep=>hs.map(h=>({w,dep,h,score:w/d.spanWidth+dep/d.spanDepth+h/d.trim})))).sort((a,b)=>b.score-a.score).slice(0,100)
      for(const c of candidates){
        if(c.score<=bestScore)break
        const attempt=allocate(spans(c.w,c.dep,c.h),inventory,family)
        if(attempt){best=attempt;bestScore=c.score;break}
      }
      // Indoor suspended bars can be independent concepts, provided they are
      // explicitly marked as unapproved suspension. Never draw an incomplete roof.
      if(!best&&d.structure==='suspended'&&d.fitTruss!==false){
        for(const w of ws){const partial=allocate(spans(w,d.spanDepth,d.trim),inventory,family,false);if(partial?.parts.length){best=partial;break}}
      }
    }
    if(best&&bestScore<2.9999)warnings.push('Truss geometry adapted to entered stock; review actual span lengths and any missing bars against the requested stage dimensions.')
    if(rows.length&&!best)warnings.push('Inventory shortfall: no complete compatible '+d.structure+' configuration fits the entered stock and dimensions. Available parts are shown as unassembled stock, not load-bearing structure.')
    const stockLeft=best?.used??inventory
    if(best&&stockLeft.some(t=>t.quantity>0))warnings.push(stockLeft.reduce((n,r)=>n+r.quantity,0)+' entered truss sections remain unused; no additional unsupported span was invented.')
    for(const {span:r,pieces,i} of best?.parts??[]){
      let offset=0
      pieces.forEach((t,j)=>{
        const pos=v(r.x+(r.axis==='x'?offset:0),r.y+(r.axis==='y'?offset:0),r.z+(r.axis==='z'?offset:0))
        const tr:TrussObj={...base(id('truss-'+i+'-'+j),r.name+' / '+(j+1),'Truss',pos),kind:'truss',typeId:t.typeId,length:t.length,notes:pieces.length>1?'Joined end-to-end with compatible entered sections. Physical connector hardware and joint/load ratings must be verified.':'Preliminary geometry – confirm joints, support and rated load data.'}
        if(r.axis==='y')tr.rot.z=90
        if(r.axis==='z')tr.rot.y=-90
        add('rigging','truss-'+i+'-'+j,tr);offset+=t.length
      })
    }
    // Incomplete assemblies: make the available truss visible as loose/staged parts.
    // Keep them out of the lighting mount search and never pretend these are supported.
    if((rows.length||d.structure==='house'&&!d.existing.length&&!p.objects.some(o=>o.kind==='truss'))&&!best){
      if(!rows.length&&stockLeft.some(t=>t.quantity>0))warnings.push('House-only mode has no existing trusses. Loose inventory displayed; choose a build type to propose assembled spans.')
      let z=.35,y=stageFront-1.5,k=0
      for(const t of stockLeft)for(let j=0;j<t.quantity;j++){
        if(t.length>d.width-.4||y< -d.depth/2+.5)continue
        const x=-t.length/2
        const tr:TrussObj={...base(id('stock-truss-'+k), 'Unassembled stock '+(++k),'Truss',v(x,y,z)),kind:'truss',typeId:t.typeId,length:t.length,notes:'Loose truss inventory only; no joints, support or hanging positions. Move/assemble manually after verification.'}
        add('rigging','stock-truss-'+(k-1),tr);y-=Math.max(.45,(catalog.trusses.find(s=>s.id===t.typeId)?.depth??.3)+.15)
      }
      if(k<stockLeft.reduce((n,r)=>n+r.quantity,0))warnings.push('Some loose truss sections could not be displayed within the room; check the inventory list.')
    }
    if(rows.length&&d.structure!=='suspended')warnings.push('Structure is a geometry proposal only. Compatible corner hardware, base plates, bracing, anchoring, ballast, roof skin and wind engineering must be checked separately.')
    if(rows.length||d.existing.length) warnings.push('All suspension and rigging capacity must be verified before installation. No hoist or clamp rating has been assumed.')
    // Place only specified decorative scenery on clear stage bays; not load-bearing staging.
    let scenicIndex=0
    for(const row of d.scenic??[])for(let n=0;n<row.quantity;n++){
      const w=row.width,h=row.height,dep=row.depth
      const stageTop=existingDeck?existingDeck.pos.z+existingDeck.size.z/2:d.stageHeight
      let placed=false
      if(stageTop+h<=Math.min(d.height,d.trim-.3)&&w<=d.stageWidth&&dep<=d.stageDepth*.65){
        for(let yy=stageFront+dep/2+.35;yy+dep/2<stageFront+d.stageDepth-1.5&&!placed;yy+=dep+.25){
          for(let xx=-d.stageWidth/2+w/2+.15;xx+w/2<d.stageWidth/2&&!placed;xx+=w+.25){
            const px=d.smart?.style==='asymmetric'?-xx:xx
            if(!insideRoom(d,px,yy,Math.max(w,dep)/2)||p.objects.some(o=>o.kind==='box'&&o.id.startsWith(id('scenic-'))&&Math.abs(o.pos.x-px)<(o.size.x+w)/2+.15&&Math.abs(o.pos.y-yy)<(o.size.y+dep)/2+.15))continue
            const key='scenic-'+scenicIndex++
            const obj=box(id(key),row.name+' '+(n+1),'Stage',v(px,yy,stageTop+h/2),v(w,dep,h),'#707985')
            obj.notes='Decorative scenic volume; not a structural platform. Verify weight, stability, sightlines and access.'
            add('venue',key,obj);placed=true
          }
        }
      }
      if(!placed)warnings.push(row.name+': scenic item '+(n+1)+' did not fit stage clearance.')
    }
    const targets=d.focuses.length?d.focuses:[{name:'Stage left',x:-d.stageWidth/3,y:stageY,z:d.stageHeight+1},{name:'Centre stage',x:0,y:stageY,z:d.stageHeight+1},{name:'Stage right',x:d.stageWidth/3,y:stageY,z:d.stageHeight+1}]
    targets.forEach((f,i)=>add('focus','focus-'+i,{...base(id('focus-'+i),f.name,'Lighting',v(f.x,f.y,Math.min(f.z,d.height))),kind:'focus'}))
    if(d.fixtures.some(r=>r.purpose==='audience')) add('focus','audience-focus',{...base(id('audience-focus'),'Audience','Lighting',v(0,(stageFront-d.depth/2)/2,1.2)),kind:'focus'})
  } else warnings.push(...(previous?.warnings??[]).filter(w=>w.startsWith('Inventory')||w.includes('rigging capacity')||w.includes('structure is a geometry')))
  if(!regenerate){
    const infrastructure=infrastructureDraft(d.devices??[],d.signals??[],d)
    for(const obj of infrastructure.objects)add('power',obj.id,obj)
    if(infrastructure.signals.length)p.preview={...p.preview,signals:[...(p.preview?.signals??[]),...infrastructure.signals.filter(l=>!(p.preview?.signals??[]).some(s=>s.id===l.id))]}
  }
  // LED: exact physical cabinet grids, each model gets its own separate stage bay.
  // Creative variants are separate native walls, not unsupported floating tiles.
  if(active('led')){
    const rows=(d.ledInventory??[]).filter(r=>r.quantity>0)
    const width=d.stageWidth-.6, bay=width/Math.max(1,rows.length)
    const rear=stageFront+d.stageDepth-.45
    const deckTop=existingDeck?existingDeck.pos.z+existingDeck.size.z/2:d.stageHeight
    rows.forEach((r,i)=>{
      const panel=catalog.ledPanels?.find(p=>p.id===r.panelId)
      if(!panel)return
      if(!(panel.maxW>0))warnings.push(panel.name+': unknown maximum cabinet power. Enter a verified figure in LED setup before installation.')
      const x0=-width/2+bay*i, centre=x0+bay/2
      const roofHeight=Math.min(d.height, ...p.objects.filter((o):o is TrussObj=>o.kind==='truss'&&Math.abs(o.rot.y)<.01&&Math.abs(o.pos.y-rear)<1).map(o=>o.pos.z-(catalog.trusses.find(t=>t.id===o.typeId)?.depth??.3)/2-.5))
      const maxRows=Math.max(0,Math.min(r.maxRows,panel.stackMax??r.maxRows,Math.floor((roofHeight-deckTop-.15)/panel.h)))
      let remaining=r.quantity
      const createWall=(key:string,label:string,cx:number,cy:number,space:number,wanted:number,maxR:number,angle:number)=>{
        const colsMax=Math.max(0,Math.floor((space-.08)/panel.w))
        let best={cols:0,rows:0,count:0,score:0}
        for(let nr=1;nr<=Math.min(maxRows,maxR);nr++)for(let nc=1;nc<=colsMax;nc++){
          const n=nc*nr
          if(n>wanted||n>remaining)continue
          const score=n*100+Math.min(5,nr)*.01+nc*.0001
          if(score>best.score)best={cols:nc,rows:nr,count:n,score}
        }
        if(!best.count)return false
        const w=best.cols*panel.w,h=best.rows*panel.h
        const wall=box(id(key),label+' • '+panel.name,'Video',v(cx,cy,deckTop+h/2),v(w,.12,h),'#161b23','screen')
        wall.rot.z=angle;wall.led={panelId:panel.id,panelW:panel.w,panelH:panel.h,processorId:r.processorId,mount:'ground',maxW:panel.maxW,avgW:panel.avgW,kg:panel.kg}
        wall.notes='Preliminary native LED cabinet layout. Verify stage load, compatible ground stack frames, rear bracing, push/pull, processing and power.'
        const rad=angle*Math.PI/180, corners=[[-w/2,-.06],[-w/2,.06],[w/2,-.06],[w/2,.06]].map(([x,y])=>v(cx+x*Math.cos(rad)-y*Math.sin(rad),cy+x*Math.sin(rad)+y*Math.cos(rad),deckTop))
        if(corners.some(q=>!insideRoom(d,q.x,q.y)||Math.abs(q.x)>d.stageWidth/2||q.y<stageFront||q.y>stageFront+d.stageDepth))return false
        const existing=p.objects.find(o=>o.id===wall.id)
        if(existing){if(existing.kind==='box'&&existing.led)remaining-=Math.min(remaining,Math.round(existing.size.x/(existing.led.panelW??panel.w))*Math.round(existing.size.z/(existing.led.panelH??panel.h)));return true}
        const bounds=(w:BoxObj)=>{const angle=w.rot.z*Math.PI/180;return {x:Math.abs(Math.cos(angle))*w.size.x/2+Math.abs(Math.sin(angle))*w.size.y/2,y:Math.abs(Math.sin(angle))*w.size.x/2+Math.abs(Math.cos(angle))*w.size.y/2}}
        const e=bounds(wall)
        // The standalone placement tool has its own existing-object avoidance pass;
        // new walls may never intersect one another, even on different depth planes.
        if(p.objects.some(o=>o.kind==='box'&&o.id.startsWith(id('led-'))&&o.led&&Math.abs(o.pos.x-cx)<bounds(o).x+e.x+.06&&Math.abs(o.pos.y-cy)<bounds(o).y+e.y+.06&&Math.abs(o.pos.z-wall.pos.z)<(o.size.z+h)/2-.01))return false
        add('led',key,wall);remaining-=best.count;return true
      }
      if(!d.creativeLed||bay<2*panel.w+.65){
        createWall('led-'+i+'-0','Main LED '+(i+1),centre,rear,bay-.18,remaining,maxRows,0)
        if(d.creativeLed)warnings.push(panel.name+': bay too narrow for split layout; retained one wall.')
      }else{
        let style=d.smart?.ledConcept??d.ledStyle??'portal'
        if(style==='auto')style=bay>=5*panel.w+1&&r.quantity>=20?'fan':bay>=3*panel.w+1&&r.quantity>=9?'steps':'staggered'
        if(['columns','steps','fan','depth'].includes(style)){
          const count=Math.min(style==='columns'?5:style==='steps'?4:3,Math.max(2,Math.floor(bay/(panel.w+.35))))
          const gap=Math.max(.32,panel.w*.28),space=(bay-gap*(count-1))/count
          for(let j=0;j<count;j++){
            const centreIndex=(count-1)/2,offset=j-centreIndex,edge=Math.abs(offset)
            const cx=x0+space/2+j*(space+gap)
            const depthOffset=style==='depth'?(j%2===0?Math.min(1.2,d.stageDepth*.22):.1):style==='fan'?Math.min(.8,edge*.45):style==='steps'?.13*j:0
            const angle=style==='fan'?-Math.sign(offset)*22:style==='depth'?(j%2?12:-12):0
            const rowLimit=style==='steps'?Math.max(1,maxRows-Math.round(edge)):style==='columns'?maxRows:style==='depth'?Math.max(1,maxRows-(j%2)):maxRows
            const wanted=j===count-1?remaining:Math.ceil(remaining/(count-j))
            createWall('led-'+i+'-'+j,(style==='columns'?'Pixel tower':style==='steps'?'Skyline step':style==='fan'?'Fan plane':'Depth plane')+' '+(j+1),cx,rear-depthOffset,space,wanted,rowLimit,angle)
          }
          warnings.push(panel.name+': '+ledStyles[style]+' concept; verify access behind each independent ground-stack and sightlines.')
        }else{
        const gap=Math.max(.38,panel.w*.65)
        const left=style==='staggered'?(bay-gap)*.62:(bay-gap)/2,right=bay-gap-left
        const first=style==='staggered'?Math.ceil(r.quantity*.65):Math.ceil(r.quantity/2)
        const maxRight=style==='staggered'?Math.max(1,maxRows-1):maxRows
        const wing=style==='wings'
        createWall('led-'+i+'-0',style==='staggered'?'Offset LED A':'Left LED tower',x0+left/2,rear-(wing?.3:0),left,first,maxRows,wing?15:0)
        createWall('led-'+i+'-1',style==='staggered'?'Offset LED B':'Right LED tower',x0+left+gap+right/2,rear-(style==='staggered'?.38:wing?.3:0),right,remaining,maxRight,wing?-15:0)
        }
      }
      if(remaining)warnings.push(panel.name+': '+remaining+' of '+r.quantity+' cabinets not placed; available width, height and creative spacing limit the grid.')
      warnings.push(panel.name+': cabinet geometry is not a certified ground-stack configuration. Verify rig hardware, stage capacity and placement; processing and mains are preliminary.')
    })
  }
  // Candidate stations share the native truss origin convention. Actual chord attachment is resolved by the native editor.
  if(active('lighting')) {
    // Loaded and locked trusses can carry revision-pinned IDs. Resolve the actual
    // stored section rather than guessing a catalogue family or falling back to a generic truss.
    const sectionType=(t:TrussObj)=>t.equipmentSpec?.kind==='truss'?t.equipmentSpec.truss:trussSpecs.get(t.typeId)??catalog.trusses.find(x=>x.id===t.typeId)
    const bars=p.objects.filter((o):o is TrussObj=>o.kind==='truss'&&!o.piece&&Math.abs(o.rot.x)<.01&&Math.abs(o.rot.y)<.01&&!o.id.startsWith(id('stock-truss-'))&&o.pos.z>d.stageHeight+.8).filter(t=>{
      if(sectionType(t))return true
      warnings.push(t.name+': unknown truss section; automatic fixture placement skipped.');return false
    })
    const occupied=p.objects.filter((o):o is FixtureObj=>o.kind==='fixture')
    let fid=Math.max(100,...occupied.map(o=>o.fid)), universe=1,address=1
    const targets=p.objects.filter(o=>o.kind==='focus')
    d.fixtures.forEach((r,i)=>{
      const ft=catalog.fixtures.find(t=>t.id===r.typeId)!;p.fixtureTypes[ft.id]=ft
      const clampless=/pixel\s*(tube|stick)|led\s*(tube|stick|strip)|\btube\b|astera|titan|helios|neon\s*flex/i.test(ft.name)
      if(clampless)warnings.push(ft.name+': mounting accessories must be selected manually; only unmounted concept positions will be attempted.')
      const span=Math.max(.65,ft.dims.w||.65,ft.dims.d||.65,ft.dims.h||.65)+.15
      const ordered=[...bars].sort((a,b)=>r.purpose==='backlight'?b.pos.y-a.pos.y:a.pos.y-b.pos.y)
      for(let j=0;j<r.quantity;j++){
        const key='fixture-'+i+'-'+j
        if(p.objects.some(o=>o.id===id(key))) continue
        const focus=(r.purpose==='audience'?targets.find(o=>o.id===id('audience-focus')):undefined)??targets.filter(o=>o.id!==id('audience-focus'))[j%Math.max(1,targets.filter(o=>o.id!==id('audience-focus')).length)]
        const candidates=(clampless?[]:ordered).flatMap(t=>{
          const chord=defaultChord(t);if(!chord)return []
          return Array.from({length:Math.max(0,Math.floor(t.length/span))},(_,k)=>{
            const station=(k+.5)*span,mount={trussId:t.id,chord:chord.id,station,side:'under' as const,fixing:'clamp' as const,followAngle:false}
            return {t,mount,pos:chordPosition(t,mount)??v(t.pos.x+station,t.pos.y,t.pos.z)}
          })
        }).filter(({pos})=>insideRoom(d,pos.x,pos.y,span/2)&&pos.z-ft.dims.h>d.stageHeight&&occupied.every(o=>Math.hypot(o.pos.x-pos.x,o.pos.y-pos.y,o.pos.z-pos.z)>Math.max(span,(p.fixtureTypes[o.typeId]?.dims.w??.5)+.15)))
        candidates.sort((a,b)=>{
          const score=({t,pos}:typeof a)=>Math.abs(t.pos.y-(ordered[0]?.pos.y??0))*3+Math.abs(pos.x-(focus?.pos.x??0))
          return score(a)-score(b)
        })
        const candidate=candidates[0]
        let pos:Vec3|undefined=candidate?.pos
        if(!pos&&d.floorFallback!==false){
          const margin=Math.max(.35,ft.dims.w/2,ft.dims.d/2)+.1
          const slots:Vec3[]=[]
          for(const y of [stageFront+margin,stageFront+d.stageDepth-margin,stageFront+d.stageDepth*.5])for(let x=-d.stageWidth/2+margin;x<=d.stageWidth/2-margin+.001;x+=span)slots.push(v(x,y,d.stageHeight+ft.dims.h))
          pos=slots.find(q=>insideRoom(d,q.x,q.y,margin)&&q.z<=d.height&&occupied.every(o=>Math.hypot(o.pos.x-q.x,o.pos.y-q.y,o.pos.z-q.z)>span)&&!p.objects.some(o=>o.kind==='box'&&(o.led||o.id.startsWith(id('scenic-')))&&Math.abs(o.pos.x-q.x)<o.size.x/2+margin&&Math.abs(o.pos.y-q.y)<o.size.y/2+margin))
          if(pos)warnings.push(ft.name+' '+(j+1)+': no clear confirmed hanging station; shown as an unmounted floor/stage concept. Choose appropriate mounting and orientation manually.')
        }
        if(!pos){warnings.push('Fixture shortfall: '+ft.name+' '+(j+1)+' has no clear hanging or unmounted concept position.');continue}
        const target=focus?.pos??v(0,stageY,d.stageHeight+1)
        const delta=v(target.x-pos.x,target.y-pos.y,target.z-pos.z)
        const footprint=ft.modes[0]?.footprint??0
        while(footprint>0&&footprint<=512&&occupied.some(o=>o.universe===universe&&o.address>0&&address<o.address+(p.fixtureTypes[o.typeId]?.modes.find(m=>m.name===o.mode)?.footprint??1)&&address+footprint>o.address)){address++;if(address+footprint>513){universe++;address=1}}
        if(address+footprint>513){universe++;address=1}
        const f:FixtureObj={...base(id(key),ft.name+' '+(j+1),'Lighting',pos),kind:'fixture',typeId:ft.id,fid:++fid,unit:1,universe,address:footprint>0&&footprint<=512?address:0,mode:ft.modes[0]?.name??'Default',intensity:1,beamColor:'#ffffff',pan:Math.atan2(-delta.x,delta.y)*180/Math.PI,tilt:Math.atan2(Math.hypot(delta.x,delta.y),-delta.z)*180/Math.PI,zoom:ft.beamAngle??20,focusId:focus?.id,purpose:r.purpose,position:candidate?.t.name??'Unmounted stage concept',clampKg:candidate ? .9 : 0,...(candidate?{clampType:(ft.weightKg>=15?'half-coupler':ft.cls==='moving'?'trigger':'hook') as FixtureObj['clampType'],trussMount:candidate.mount}:{}),powerW:r.watts,notes:candidate?'Suggested clamp category only; verify approved hardware, chord diameter, fixture travel and secondary safety.':'UNMOUNTED CONCEPT — no support or clamp assigned; verify suitable fixture orientation and mounting before use.'}
        add('lighting',key,f); occupied.push(f); address+=Math.max(1,footprint)
      }
    })
  }
  if(active('audio')) {
    planAudio(p,d,catalog.speakers,stageFront,(key,o)=>add('audio',key,o),warnings)
    if(d.speakers.some(r=>{const t=catalog.speakers.find(s=>s.id===r.typeId);return t?.active&&!t.powerW}))warnings.push('One or more active speaker models have unknown mains demand; verify in the power editor.')
    if(d.speakers.some(r=>!catalog.speakers.find(t=>t.id===r.typeId)?.active)&&!d.additionalWatts)warnings.push('Passive PA amplifier mains load is not entered.')
  }
  if(active('audience')&&d.layout!=='none') {
    let seated=0,tableNo=0
    const pitch=d.layout==='theatre'?.85:d.layout==='standing'?1:d.layout==='banquet'?3.5:d.layout==='classroom'?2.4:2.2
    for(let y=stageFront-2;y>-d.depth/2+1&&seated<d.guests;y-=pitch){
      for(let x=-d.width/2+pitch/2;x<d.width/2-pitch/2&&seated<d.guests;x+=pitch){
        if(Math.abs(x)<1||!insideRoom(d,x,y,pitch/2)||p.objects.some(o=>o.kind==='speaker'&&Math.hypot(o.pos.x-x,o.pos.y-y)<pitch/2+.45))continue
        if(d.layout==='standing'){
          const person=box(id('person-'+seated),'Guest '+(seated+1),'Venue',v(x,y,.85),v(.45,.35,1.7),'#768ca0')
          person.venueModel={kind:'presenter'};person.rot.z=180;add('audience','person-'+seated,person);seated++
        }else if(d.layout==='theatre'){
          const chair=box(id('chair-'+seated),'Chair '+(seated+1),'Venue',v(x,y,.465),v(.44,.5,.93),'#333942')
          chair.venueModel={kind:'banquet-chair',frame:'chrome'};chair.rot.z=180;add('audience','chair-'+seated,chair)
          if(d.people){const person=box(id('person-'+seated),'Guest '+(seated+1),'Venue',v(x,y,1),v(.45,.35,1.2),'#768ca0');person.venueModel={kind:'presenter'};person.notes='Indicative seated guest proxy.';add('audience','person-'+seated,person)}
          seated++
        }else if(tableNo<d.tables){
          const n=tableNo++, table=box(id('table-'+n),'Table '+(n+1),'Venue',v(x,y,.375),v(d.layout==='banquet'||d.layout==='classroom'?1.8:.7,d.layout==='banquet'?1.8:.7,.75),'#d9d8cd')
          table.venueModel={kind:d.layout==='banquet'?'round-table':d.layout==='classroom'?'trestle-table':'cocktail-table'};add('audience','table-'+n,table)
          const places=Math.min(d.layout==='banquet'?8:d.layout==='classroom'?3:4,d.guests-seated)
          for(let k=0;k<places;k++){
            const angle=2*Math.PI*k/places,radius=d.layout==='banquet'?1.22:.75,px=d.layout==='classroom'?x+(k-1)*.55:x+Math.cos(angle)*radius,py=d.layout==='classroom'?y-.65:y+Math.sin(angle)*radius
            if(d.layout==='banquet'||d.layout==='classroom'){const ch=box(id('chair-'+seated),'Chair '+(seated+1),'Venue',v(px,py,.465),v(.44,.5,.93),'#333942');ch.venueModel={kind:'banquet-chair'};ch.seatsAt=table.id;ch.rot.z=d.layout==='classroom'?180:angle*180/Math.PI+270;add('audience','chair-'+seated,ch)}
            if(d.people){const person=box(id('person-'+seated),'Guest '+(seated+1),'Venue',v(px,py,.85),v(.45,.35,1.7),'#768ca0');person.venueModel={kind:'presenter'};add('audience','person-'+seated,person)}
            seated++
          }
        }
      }
    }
    if(seated<d.guests)warnings.push('Audience shortfall: '+seated+' of '+d.guests+' requested places fit the preliminary grid.')
    if(tableNo<d.tables&&d.layout!=='theatre'&&d.layout!=='standing')warnings.push('Furniture shortfall: '+tableNo+' of '+d.tables+' requested tables placed.')
    warnings.push('Seating is indicative only. Verify sightlines, occupancy, emergency egress and accessible routes.')
  }
  if(!regenerate||regenerate==='power'){
    d.feeds.forEach((feed,i)=>{
      const key='feed-'+i
      const marker=box(id(key),feed.name,'Venue',v(feed.x,feed.y,.12),v(.32,.25,.24),'#e4a63a')
      marker.notes='Site supply marker: '+feed.amps+' A per phase, '+feed.phase+'; '+feed.connector+'. Verify upstream protection and independent supply.'
      add('power',key,marker)
    })
    p.power={...p.power,voltage:d.voltage,siteFeeds:d.feeds,houseOn:false,distroOn:false,house:[],extraLoads:[...(p.power?.extraLoads??[]).filter(x=>x.id!=='auto-design-extra'),...(d.additionalWatts?[{id:'auto-design-extra',name:'Additional mains demand',group:'Other',quantity:1,watts:d.additionalWatts}]:[])]}
    if(d.feeds.length)warnings.push('Site outlets and distro locations are indicative. Verify source positions and supply independence.')
    if(!d.feeds.length)warnings.push('No site supply specified. All electrical loads are unassigned until verified feeds are entered.')
  }
  const requestedLed = new Map<string,number>()
  for(const row of d.ledInventory??[]) requestedLed.set(row.panelId,(requestedLed.get(row.panelId)??0)+row.quantity)
  for(const [panelId,qty] of requestedLed){
    const panel=catalog.ledPanels?.find(p=>p.id===panelId)
    if(!panel)continue
    const deployed = p.objects.reduce((n,o)=>n+(o.kind==='box'&&o.led&&originalSpecId(o.led.panelId)===panelId?Math.max(0,Math.round(o.size.x/(o.led.panelW??panel.w))*Math.round(o.size.z/(o.led.panelH??panel.h))-(o.led.hidden?.length??0)):0),0)
    if(deployed>qty)warnings.push(panel.name+': retained or manually added LED walls exceed entered stock ('+deployed+' / '+qty+').')
  }
  p.autoDesign={input:d,generated,warnings:[...new Set(warnings)]}
  return p
}

/** Optional fit pass. Use the native power allocation; omit only new, wholly unassigned
 * generated devices and walls. Never silently remove an existing/locked project object. */
export function fitGeneratedPower(p: Project, plan: (p: Project) => PowerPlan, originalIds: ReadonlySet<string> = new Set(), section?: Regenerate): PowerPlan {
  let result=plan(p)
  if(!p.autoDesign?.input.fitPower||!p.autoDesign.input.feeds.length)return result
  // If there is no usable allocation at all (e.g. 32 A sockets without a confirmed
  // matching distro), deleting the whole proposal hides the configuration problem.
  // Preserve the requested draft unpowered and make the reason explicit instead.
  if(!result.distros.length&&p.autoDesign.input.feeds.every(f=>f.phase==='three'||f.connector!=='outlet')){
    p.autoDesign.warnings.push('Power fit deferred: no usable confirmed distro or single-phase outlet. Equipment remains visible and unpowered; verify the hardware or change the available supplies.')
    return result
  }
  const removed:string[]=[], reduced=new Map<string,number>()
  for(let i=0;i<600;i++){
    const unassigned=new Set(result.unassigned.filter(l=>!l.planOnly).map(l=>l.id))
    const candidate=p.objects.find(o=>{
      const info=p.autoDesign!.generated[o.id]
      return unassigned.has(o.id)&&!originalIds.has(o.id)&&!isLocked(p,o)&&info&&(!section||section===info.section)&&
        (o.kind==='fixture'||o.kind==='speaker'||o.kind==='box'&&!!o.led)
    })
    if(!candidate)break
    if(candidate.kind==='box'&&candidate.led?.panelW&&candidate.led.panelH&&!candidate.led.hidden?.length){
      const pw=candidate.led.panelW,ph=candidate.led.panelH,cols=Math.round(candidate.size.x/pw),rows=Math.round(candidate.size.z/ph)
      if(cols>1||rows>1){
        if(cols>1&&(cols>=rows||rows===1)){candidate.size.x-=pw;reduced.set(candidate.name,(reduced.get(candidate.name)??0)+rows)}
        else {candidate.size.z-=ph;candidate.pos.z-=ph/2;reduced.set(candidate.name,(reduced.get(candidate.name)??0)+cols)}
        p.autoDesign.generated[candidate.id].signature=objectSignature(candidate)
        result=plan(p);continue
      }
    }
    removed.push(candidate.name)
    p.objects=p.objects.filter(o=>o.id!==candidate.id)
    delete p.autoDesign.generated[candidate.id]
    result=plan(p)
  }
  if(reduced.size)p.autoDesign.warnings.push('Reduced LED cabinet grids to fit site power: '+[...reduced].map(([name,n])=>name+' (−'+n+' cabinets)').join(', ')+'.')
  if(removed.length)p.autoDesign.warnings.push('Removed '+removed.length+' generated object(s) to fit the known site power budget: '+removed.join(', ')+'. Review reduced lighting / LED / audio coverage.')
  return result
}
