import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { WandSparkles, Plus, Trash2, ChevronLeft, ChevronRight } from 'lucide-react'
import { defaultDesign, generateDesign, fitGeneratedPower, objectSignature, ledStyles, type DesignInput, type Regenerate } from '../engine/autoDesign'
import { circuitNames, planPower, type SiteFeed } from '../engine/power'
import { aimAngles } from '../engine/focusPalettes'
import { syncChordMounts } from '../engine/trussChords'
import { analyse } from '../engine/analysis'
import { cableDraft } from '../engine/autoCable'
import { detectConflicts } from '../engine/conflicts'
import { seatSightlines } from '../engine/sightlines'
import { applyVenue, type VenueTemplate } from '../engine/venueTemplates'
import { newProject, uid, useStore } from '../lib/store'
import type { Project } from '../lib/types'
import { GENERIC_FIXTURES, SPEAKER_TYPES, TRUSS_TYPES } from '../library/builtin'
import { DB_FIXTURES } from '../library/db/fixtures'
import { DISTRO_PROFILES } from '../library/db/powerEquipment'
import { LED_PANELS } from '../library/power'
import { LED_PROCESSORS } from '../library/db/led'
import { ledBuild, elecOf } from '../engine/led'
import { Field, Modal, Num } from './ui'
import { addDesignAlternatives, refineProduction, stockFor, styleNames, type DesignStyle, type CompanyInventory } from '../engine/smartProduction'
import { subLayouts } from '../engine/smartAudio'
import { SmartProductionControls, InventoryPanel, InfrastructureInputs, DesignComparison, preferredOptions, readStock, recordPreference } from './SmartProduction'
import { isLocked } from '../engine/classes'
const STEPS = ['Venue & stage','Structure','Equipment & focus','Audience','Site power','Review']
const sections: {key:Regenerate; label:string; step:number}[] = [{key:'lighting',label:'Lighting',step:2},{key:'audio',label:'Audio',step:2},{key:'led',label:'LED walls',step:2},{key:'audience',label:'Audience',step:3},{key:'power',label:'Site power',step:4}]
const uniqueById = <T extends {id:string}>(rows:T[]) => [...new Map(rows.map(r=>[r.id,r])).values()]
function Row({children,remove}:{children:ReactNode;remove:()=>void}) {
  return <div className="ad-row">{children}<button className="btn small ad-remove" aria-label="Remove row" onClick={remove}><Trash2 size={14}/></button></div>
}
function PlanPreview({project, input}:{project:Project;input:DesignInput}) {
  const width=input.width, depth=input.depth, scale=Math.min(580/width,270/depth)
  const sx=(x:number)=>320+x*scale, sy=(y:number)=>150-y*scale
  const col={stage:'#8295ad',led:'#c06be2',truss:'#e0af56',fixture:'#56b5f0',speaker:'#5cc797',focus:'#f1d879',chair:'#9ba9b7'}
  return <div className="ad-plan">
    <svg viewBox="0 0 640 300" role="img" aria-label="Generated top-down production plot">
      <rect x={sx(-width/2)} y={sy(depth/2)} width={width*scale} height={depth*scale} rx="2" fill="var(--panel)" stroke="var(--line-2)" strokeDasharray="4 3"/>
      {input.roomShape==='L'&&<rect x={sx(width/2-input.notchWidth)} y={sy(-depth/2+input.notchDepth)} width={input.notchWidth*scale} height={input.notchDepth*scale} fill="var(--panel-2)" stroke="var(--line-2)"/>}
      {project.objects.filter(o=>o.kind==='box'&&o.role==='deck').map(o=>o.kind==='box'&&<rect key={o.id} x={sx(o.pos.x-o.size.x/2)} y={sy(o.pos.y+o.size.y/2)} width={o.size.x*scale} height={o.size.y*scale} fill={col.stage} opacity=".55" stroke={col.stage}/>)}
      {project.objects.map(o=>{
        if(o.kind==='truss'){
          const angle=o.rot.z*Math.PI/180,vertical=Math.abs(o.rot.y)>45
          if(vertical)return <circle key={o.id} cx={sx(o.pos.x)} cy={sy(o.pos.y)} r="3" fill={col.truss}/>
          return <line key={o.id} x1={sx(o.pos.x)} y1={sy(o.pos.y)} x2={sx(o.pos.x+o.length*Math.cos(angle))} y2={sy(o.pos.y+o.length*Math.sin(angle))} stroke={col.truss} strokeWidth="2.7"/>
        }
        if(o.kind==='box'&&o.led)return <g key={o.id} transform={`translate(${sx(o.pos.x)} ${sy(o.pos.y)}) rotate(${-o.rot.z})`}><rect x={-o.size.x*scale/2} y="-3" width={o.size.x*scale} height="6" rx="1" fill={col.led}/><title>{o.name}</title></g>
        if(o.kind==='fixture'||o.kind==='speaker'||o.kind==='focus'||o.kind==='box'&&o.venueModel?.kind==='banquet-chair')return <circle key={o.id} cx={sx(o.pos.x)} cy={sy(o.pos.y)} r={o.kind==='speaker'?4:o.kind==='focus'?3:o.kind==='fixture'?2.5:1.5} fill={o.kind==='box'?col.chair:col[o.kind]}/>
        return null
      })}
      <text x="320" y="292" textAnchor="middle" fill="var(--text-dim)" fontSize="10">Audience / front of house</text>
    </svg>
    <div className="ad-plan-key">{Object.entries(col).filter(([k])=>k!=='chair').map(([k,v])=><span key={k}><i style={{background:v}}/>{k==='led'?'LED wall':k}</span>)}</div>
  </div>
}
function Add({children,onClick}:{children:ReactNode;onClick:()=>void}) {return <button className="btn small" onClick={onClick}><Plus size={13}/>{children}</button>}
export function AutoDesignWizard({onClose}:{onClose:()=>void}) {
  const project=useStore(s=>s.project), library=useStore(s=>s.library)
  const [d,setD]=useState<DesignInput>(()=>structuredClone({...defaultDesign(),smart:preferredOptions(),...project.autoDesign?.input}))
  const [step,setStep]=useState(0)
  const [mode,setMode]=useState<Regenerate|''>('')
  const [templates,setTemplates]=useState<VenueTemplate[]>([])
  const [templateId,setTemplateId]=useState('')
  const [draft,setDraft]=useState< {project:Project; source:Project; power:ReturnType<typeof planPower>; checks:string[]; sight:string} >()
  const [error,setError]=useState('')
  const [inventory,setInventory]=useState<CompanyInventory>(readStock)
  const [reservation,setReservation]=useState(project.name)
  const [withStock,setWithStock]=useState(false)
  const [compare,setCompare]=useState(true)
  const [alternatives,setAlternatives]=useState<NonNullable<typeof draft>[]>([])
  const [candidate,setCandidate]=useState(0)
  const [busy,setBusy]=useState(false)
  const catalog=useMemo(()=>({trusses:TRUSS_TYPES,fixtures:uniqueById([...GENERIC_FIXTURES,...DB_FIXTURES,...library.gdtfFiles,...Object.values(project.fixtureTypes)]),speakers:uniqueById([...SPEAKER_TYPES,...library.userSpeakers]),ledPanels:LED_PANELS.filter(p=>p.type!=='floor'&&p.type!=='flex')}),[library,project.fixtureTypes])
  useEffect(()=>{let alive=true;void window.api.libLoad('venue-templates').then(data=>{if(alive&&Array.isArray(data))setTemplates(data)}).catch(()=>{});return()=>{alive=false}},[])
  const set=(patch:Partial<DesignInput>|((previous:DesignInput)=>Partial<DesignInput>))=>{setD(p=>({...p,...(typeof patch==='function'?patch(p):patch)}));setDraft(undefined);setAlternatives([]);setError('')}
  const num=(label:string,key:keyof DesignInput,min=0,max=250,unit='m')=><Field label={label}><Num value={d[key] as number} min={min} max={max} unit={unit} step={unit==='m'?.1:1} onChange={x=>set(p=>({[key]:x,...(key==='stageWidth'&&p.spanWidth===p.stageWidth?{spanWidth:x}:key==='stageDepth'&&p.spanDepth===p.stageDepth?{spanDepth:x}:{})}))}/></Field>
  const inputRow=<K extends 'truss'|'existing'|'fixtures'|'speakers'|'focuses'|'feeds'|'ledInventory'>(key:K,i:number,patch:Partial<NonNullable<DesignInput[K]>[number]>)=>set(p=>({[key]:(p[key]??[]).map((r,j)=>j===i?{...r,...patch}:r)}))
  const removeRow=(key:'truss'|'existing'|'fixtures'|'speakers'|'focuses'|'feeds'|'ledInventory',i:number)=>set(p=>({[key]:(p[key]??[]).filter((_,j)=>j!==i)}))
  const trussSelect=(value:string,change:(v:string)=>void)=><select value={value} onChange={e=>change(e.target.value)}>{catalog.trusses.map(t=><option key={t.id} value={t.id}>{t.maker} {t.model}</option>)}</select>
  const chooseTemplate=(value:string)=>{
    setTemplateId(value);const t=templates.find(t=>t.id===value)
    if(t) set({venue:t.name,...t.designVenue,structure:t.designVenue?.environment==='outdoor'?'ground-support':'house',feeds:structuredClone(t.siteFeeds??[]),voltage:t.voltage??d.voltage})
  }
  const switchMode=(value:Regenerate|'')=>{
    setMode(value);setStep(value?sections.find(s=>s.key===value)!.step:0);setDraft(undefined);setError('')
    if(value&&project.autoDesign)setD(structuredClone({...defaultDesign(),...project.autoDesign.input}))
  }
  const preview=()=>{
    setError('');setBusy(true)
    try{
      const build=(input:DesignInput)=>{
      let seed=mode?project:newProject()
      if(!mode){const t=templates.find(t=>t.id===templateId);if(t)applyVenue(seed,t,uid,false)}
      let result=generateDesign(seed,input,catalog,mode||undefined)
      const before=new Set(seed.objects.map(o=>o.id))
      syncChordMounts(result)
      for(const f of result.objects){
        const info=result.autoDesign?.generated[f.id]
        if(!info||mode&&info.section!==mode||mode&&before.has(f.id)&&seed.objects.some(o=>o.id===f.id && (isLocked(seed,o)||objectSignature(o)!==seed.autoDesign?.generated[o.id]?.signature)))continue
        if(f.kind==='fixture'&&f.focusId){const focus=result.objects.find(o=>o.id===f.focusId);if(focus)Object.assign(f,aimAngles(f,focus.pos))}
        info.signature=objectSignature(f)
      }
      const protectedIds=new Set(seed.objects.filter(o=>!mode||isLocked(seed,o)||!seed.autoDesign?.generated[o.id]||objectSignature(o)!==seed.autoDesign.generated[o.id].signature).map(o=>o.id))
      const fitted=fitGeneratedPower(result,planPower,protectedIds,mode||undefined), names=circuitNames(fitted)
      for(const o of result.objects)if(!protectedIds.has(o.id)&&!isLocked(result,o)&&(o.kind==='fixture'||o.kind==='speaker'))o.circuit=names[o.id]
      if(!mode){
        const options=input.smart??preferredOptions()
        const ids=result.objects.filter(o=>!before.has(o.id)).map(o=>o.id)
        const refined=refineProduction(result,options,library.userSpeakers,uid,ids)
        result=refined.project;result.autoDesign!.warnings.push(...refined.warnings)
        for(const o of result.objects)if(result.autoDesign!.generated[o.id])result.autoDesign!.generated[o.id].signature=objectSignature(o)
        if(withStock)result.production={...result.production,stock:stockFor(inventory,reservation),currency:inventory.currency}
      }
      const power=planPower(result)
      const ledWarnings=result.objects.flatMap(o=>o.kind==='box'&&o.led?ledBuild(o,elecOf(result.power))?.warnings??[]:[])
      result.autoDesign!.warnings.push(...ledWarnings)
      if(!mode) for(const distro of power.distros){
        const marker=result.objects.find(o=>o.id.startsWith('auto-design-feed-')&&o.name===distro.name)
        if(!marker||!distro.circuits.length)continue
        const cables=cableDraft(result,{mode:'power',sourceId:marker.id,distro:distro.name,trussId:'',universe:1,side:'all',firstOut:1,slackM:input.smart?.slackM??2,limitM:0},uid)
        const old=result.production?.routes??[]
        result.production={...result.production,routes:[...old,...cables.routes.filter(r=>!old.some(o=>o.id===r.id||o.autoCable?.key===r.autoCable?.key))]}
        result.autoDesign!.warnings.push(...cables.warnings,'Power cable paths are preliminary length estimates; confirm safe routes, circuit protection and real distribution hardware.')
      }
      const checks=[...new Set([...analyse(result,library.userSpeakers).warnings,...detectConflicts(result)].filter(w=>w.level!=='info').map(w=>w.text))]
      const sight=seatSightlines(result,[],undefined,library.userSpeakers).seats
      return {project:result,source:project,power,checks,sight:sight.length? `${sight.filter(s=>s.state==='clear').length} / ${sight.length} seats with clear preliminary sightlines`:'No seat sightline result'}
      }
      const smart=d.smart??preferredOptions()
      const styles:DesignStyle[]=[smart.style,...(['technical','balanced','asymmetric','festival','corporate'] as DesignStyle[]).filter(s=>s!==smart.style).slice(0,2)]
      const results=!mode&&compare?styles.map((style,i)=>build({...d,smart:{...smart,style},...(d.creativeLed&&i?{ledStyle:style==='asymmetric'?'depth':style==='festival'?'fan':'columns',smart:{...smart,style,ledConcept:undefined}}:{})})): [build(d)]
      setAlternatives(results);setCandidate(0);setDraft(results[0])
      setStep(5)
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
  }
  const apply=()=>{
    if(!draft)return
    const st=useStore.getState()
    if(st.project!==draft.source){setDraft(undefined);setError('The project changed during review. Generate a new preview.');return}
    if(!mode&&st.dirty&&!confirm('Replace the current unsaved project with this new design?'))return
    if(mode)st.commit(p=>Object.assign(p,structuredClone(draft.project)))
    else {const result=structuredClone(draft.project)
      if(alternatives.length>1)addDesignAlternatives(result,alternatives.filter((_,i)=>i!==candidate).map(a=>({name:styleNames[a.project.autoDesign?.input.smart?.style??'technical'],project:a.project})),uid)
      // Open the actual rig, not a distant room-wide acoustic overlay. Native Audio tools
      // can turn the SPL map back on. Ensure template layer/class visibility cannot hide the new rig.
      for(const layer of result.layers)if(['Truss','Rigging','Lighting','Audio','Video','Stage'].includes(layer.name))layer.visible=true
      for(const cls of ['rigging','lighting','audio','video','staging'] as const)if(result.classes?.[cls])result.classes[cls]={...result.classes[cls],visible:true}
      if(result.settings.audio)result.settings.audio.showSpl=false
      st.loadProject(result);recordPreference(result.autoDesign?.input.smart?.style??'technical')
      const deck=result.objects.find(o=>o.kind==='box'&&o.role==='deck')
      const centre=deck?.pos??{x:0,y:0,z:0},size=deck?.kind==='box'?Math.max(deck.size.x,deck.size.y,4):8
      useStore.setState({dirty:true,step:'venue',view:'3d',camView:'persp',renderMode:'shaded',viewLayout:'single',showLabels:true,showBeams:false,camReq:{t:Date.now(),camera:{target:[centre.x,centre.z+Math.min(3,d.trim/2),-centre.y],pos:[centre.x+size*.85,centre.z+size*.75,-centre.y+size*1.7],fov:45}}})}
    useStore.setState({status:'Preliminary auto design — review all warnings and verify before installation.'})
    onClose()
  }
  const footer=<><span className="ad-offline">Runs locally · no online AI</span><div className="spacer"/><button className="btn" onClick={onClose}>Cancel</button>{step>0&&<button className="btn" onClick={()=>{setDraft(undefined);setStep(mode?sections.find(s=>s.key===mode)!.step:step-1)}}><ChevronLeft size={14}/>Back</button>}{step<5&&!mode&&<button className="btn" onClick={()=>setStep(s=>s+1)}>Next<ChevronRight size={14}/></button>}{(mode||step===5||step===4)&&<button className="btn primary" disabled={busy} onClick={draft?apply:preview}>{draft?'Open editable draft':'Generate preview'}</button>}</>
  return <Modal wide title="Auto Design Wizard" footer={footer} onClose={onClose}>
    <div className="ad-intro"><WandSparkles size={27}/><div><h2>Build a production from your inventory</h2><p>Generate a preliminary native OpenRig project and refine it in the original editor.</p></div></div>
    {project.autoDesign&&<Field label="Workflow"><select value={mode} onChange={e=>switchMode(e.target.value as Regenerate|'')}><option value="">New design</option>{sections.map(s=><option key={s.key} value={s.key}>Regenerate {s.label} only</option>)}</select></Field>}
    <nav className="ad-steps" aria-label="Design steps">{STEPS.map((s,i)=><button key={s} className={step===i?'on':''} disabled={!!mode&&i!==sections.find(s=>s.key===mode)?.step&&i!==5} onClick={()=>setStep(i)}>{i+1}. {s}</button>)}</nav>
    {step===0&&<div className="section">
      <h4>Venue</h4><Field label="Event preset (optional)"><select value="" onChange={e=>{
      const type=e.target.value, y=d.depth/2-d.stageDepth/2-.5
      if(type==='conference')set({layout:'theatre',focuses:[{name:'Lectern',x:-d.stageWidth/4,y,z:d.stageHeight+1.2},{name:'Centre stage',x:0,y,z:d.stageHeight+1}]})
      if(type==='gala')set({layout:'banquet',focuses:[{name:'Presenter',x:0,y,z:d.stageHeight+1.2}]})
      if(type==='concert')set({layout:'standing',people:true,focuses:[{name:'Lead performer',x:0,y,z:d.stageHeight+1.4},{name:'Stage left',x:-d.stageWidth/3,y,z:d.stageHeight+1.2},{name:'Stage right',x:d.stageWidth/3,y,z:d.stageHeight+1.2}]})
      if(type==='classroom')set({layout:'classroom',focuses:[{name:'Presentation',x:0,y,z:d.stageHeight+1.2}]})
    }}><option value="">Choose a starting layout</option><option value="conference">Conference</option><option value="gala">Gala dinner</option><option value="concert">Concert</option><option value="classroom">Classroom / training</option></select></Field><div className="ad-fields"><Field label="Project name"><input value={d.name} onChange={e=>set({name:e.target.value})}/></Field><Field label="Venue name"><input value={d.venue} onChange={e=>set({venue:e.target.value})}/></Field><Field label="Saved venue"><select value={templateId} onChange={e=>chooseTemplate(e.target.value)}><option value="">Start from dimensions</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      <Field label="Environment"><select value={d.environment} onChange={e=>set({environment:e.target.value as DesignInput['environment'],structure:e.target.value==='outdoor'?'ground-support':'suspended'})}><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option></select></Field>
      {num('Room width','width',.1)}{num('Room depth','depth',.1)}{num('Ceiling / site height limit','height',.1)}
      <Field label="Room shape"><select value={d.roomShape} onChange={e=>set({roomShape:e.target.value as DesignInput['roomShape']})}><option value="rectangle">Rectangle</option><option value="L">L-shape (front right notch)</option></select></Field>{d.roomShape==='L'&&<>{num('Notch width','notchWidth',.1)}{num('Notch depth','notchDepth',.1)}</>}
      {num('Stage width','stageWidth',.1)}{num('Stage depth','stageDepth',.1)}{num('Stage height','stageHeight',0,20)}</div><p className="hint">Stage is centred near the back of the room. Existing templates keep their native stage, drawings and locked house truss. Confirm their actual measurements.</p>
    </div>}
    {step===0&&<><SmartProductionControls options={d.smart??preferredOptions()} onChange={smart=>set({smart,...(smart.ledConcept?{creativeLed:true,ledStyle:smart.ledConcept}:{})})} onBrief={(input,options)=>set(p=>({...input,...(input.stageWidth!==undefined&&p.spanWidth===p.stageWidth?{spanWidth:input.stageWidth}:{}),...(input.stageDepth!==undefined&&p.spanDepth===p.stageDepth?{spanDepth:input.stageDepth}:{}),smart:{...(p.smart??preferredOptions()),...options},...(options.paMount?{speakers:p.speakers.map(r=>({...r,mount:options.paMount}))}:{})}))} project={project} quick/><label className="chk"><input type="checkbox" checked={compare} onChange={e=>{setCompare(e.target.checked);setDraft(undefined);setAlternatives([])}}/> Generate three design alternatives for comparison</label></>}
    {step===1&&<div className="section"><h4>Structure configuration</h4><div className="ad-fields"><Field label="Build type"><select value={d.structure} onChange={e=>set({structure:e.target.value as DesignInput['structure']})}>{[['house','Existing house truss only'],['suspended','Suspended front/rear spans'],['goalpost','Goalpost'],['ground-support','Four-leg ground support'],['uprights','Individual uprights'],['roof','Roof frame concept']].filter(([v])=>d.environment==='indoor'||!['house','suspended'].includes(v)).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></Field>{num('Trim height','trim',.1)}{num('Span width','spanWidth',.1)}{num('Span depth','spanDepth',.1)}</div><div className="ad-fields"><label className="chk"><input type="checkbox" checked={d.joinTruss!==false} onChange={e=>set({joinTruss:e.target.checked})}/> Join compatible truss sections end-to-end</label><label className="chk"><input type="checkbox" checked={d.fitTruss!==false} onChange={e=>set({fitTruss:e.target.checked})}/> Adapt whole structure to available stock</label></div>
      <h4>Decorative scenic inventory (optional)</h4>{(d.scenic??[]).map((r,i)=><Row key={i} remove={()=>set({scenic:(d.scenic??[]).filter((_,j)=>j!==i)})}><Field label="Scenic item"><input value={r.name} onChange={e=>set({scenic:(d.scenic??[]).map((v,j)=>j===i?{...v,name:e.target.value}:v)})}/></Field>{(['width','depth','height','quantity'] as const).map(k=><Field key={k} label={k}><Num value={r[k]} min={k==='quantity'?0:.1} max={k==='quantity'?40:20} unit={k==='quantity'?'':'m'} onChange={n=>set({scenic:(d.scenic??[]).map((v,j)=>j===i?{...v,[k]:k==='quantity'?Math.round(n):n}:v)})}/></Field>)}</Row>)}<Add onClick={()=>set({scenic:[...(d.scenic??[]),{name:'Scenic piece',width:1,depth:.5,height:2,quantity:2}]})}>Add scenic item</Add><p className="hint">Decorative volumes only; actual stage loading, construction, stability and support require verification.</p><h4>Available truss sections</h4>{d.truss.map((r,i)=><Row key={i} remove={()=>removeRow('truss',i)}><Field label="Series">{trussSelect(r.typeId,x=>inputRow('truss',i,{typeId:x}))}</Field><Field label="Length"><Num value={r.length} min={.1} max={30} unit="m" onChange={length=>inputRow('truss',i,{length})}/></Field><Field label="Quantity"><Num value={r.quantity} min={0} max={100} onChange={quantity=>inputRow('truss',i,{quantity:Math.round(quantity)})}/></Field></Row>)}<Add onClick={()=>set({truss:[...d.truss,{typeId:catalog.trusses[0].id,length:2,quantity:4}]})}>Add stock row</Add>
      <h4>Permanent venue trusses</h4>{d.existing.map((r,i)=><Row key={i} remove={()=>removeRow('existing',i)}><Field label="Series">{trussSelect(r.typeId,x=>inputRow('existing',i,{typeId:x}))}</Field>{(['length','x','y','z'] as const).map(k=><Field key={k} label={k==='x'?'Start X':k.toUpperCase()}><Num value={r[k]} unit="m" onChange={x=>inputRow('existing',i,{[k]:x})}/></Field>)}</Row>)}<Add onClick={()=>set({existing:[...d.existing,{typeId:catalog.trusses[0].id,length:d.stageWidth,x:-d.stageWidth/2,y:d.depth/2-d.stageDepth,z:d.trim}]})}>Add existing truss</Add><p className="hint">Joins use only available same-series sections; dimensions may adapt to stock. Actual connector and corner hardware, support, ballast and ratings require verification. Incomplete assemblies are shown as loose stock, not supported bars.</p></div>}
    {step===2&&<div className="section">{mode!=='audio'&&mode!=='led'&&<><h4>Lighting inventory</h4>{d.fixtures.map((r,i)=><Row key={i} remove={()=>removeRow('fixtures',i)}><Field label="Fixture model"><select value={r.typeId} onChange={e=>inputRow('fixtures',i,{typeId:e.target.value})}>{catalog.fixtures.map(f=><option key={f.id} value={f.id}>{f.manufacturer} {f.name}</option>)}</select></Field><Field label="Quantity"><Num value={r.quantity} min={0} max={500} onChange={quantity=>inputRow('fixtures',i,{quantity:Math.round(quantity)})}/></Field><Field label="Purpose"><select value={r.purpose} onChange={e=>inputRow('fixtures',i,{purpose:e.target.value as typeof r.purpose})}>{['front wash','special','backlight','audience'].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Watts override (0 = catalogue)"><Num value={r.watts??0} min={0} max={100000} onChange={watts=>inputRow('fixtures',i,{watts:watts||undefined})}/></Field></Row>)}<Add onClick={()=>set({fixtures:[...d.fixtures,{typeId:catalog.fixtures[0].id,quantity:6,purpose:'front wash'}]})}>Add fixtures</Add><label className="chk"><input type="checkbox" checked={d.floorFallback!==false} onChange={e=>set({floorFallback:e.target.checked})}/> Show unmounted stage concepts if no hanging positions fit</label>
      {!mode&&<><h4>Focus points (optional)</h4><p className="hint">Enter stage coordinates in metres; if blank, three stage focus points are generated.</p>{d.focuses.map((r,i)=><Row key={i} remove={()=>removeRow('focuses',i)}><Field label="Focus name"><input value={r.name} onChange={e=>inputRow('focuses',i,{name:e.target.value})}/></Field>{(['x','y','z'] as const).map(k=><Field key={k} label={k.toUpperCase()}><Num value={r[k]} unit="m" onChange={x=>inputRow('focuses',i,{[k]:x})}/></Field>)}</Row>)}<Add onClick={()=>set({focuses:[...d.focuses,{name:'Focus '+(d.focuses.length+1),x:0,y:d.depth/2-d.stageDepth/2-.5,z:d.stageHeight+1}]})}>Add focus</Add></>}</>}
      {mode!=='lighting'&&mode!=='led'&&<><h4>Audio inventory</h4><p className="hint">The PA is aimed at the entered listening area. Choose the real cabinet count and whether each system is ground-stacked or flown. Subwoofers use automatic placement unless you override it.</p>
      {d.speakers.map((r,i)=>{
        const t=catalog.speakers.find(s=>s.id===r.typeId),mount=r.mount??d.smart?.paMount??'ground'
        const frames=catalog.speakers.filter(s=>s.kind==='bumper'&&[t?.bumperId,...(t?.bumperIds??[])].includes(s.id))
        return <Row key={i} remove={()=>removeRow('speakers',i)}>
          <Field label="Speaker model"><select value={r.typeId} onChange={e=>inputRow('speakers',i,{typeId:e.target.value,frameId:undefined,frameQuantity:0})}>{catalog.speakers.filter(s=>s.kind!=='bumper').map(t=><option key={t.id} value={t.id}>{t.maker} {t.model}</option>)}</select></Field>
          <Field label="Cabinets"><Num value={r.quantity} min={0} max={100} onChange={quantity=>inputRow('speakers',i,{quantity:Math.round(quantity)})}/></Field>
          {t?.kind!=='sub'&&<Field label="PA mounting"><select value={mount} onChange={e=>inputRow('speakers',i,{mount:e.target.value as 'ground'|'flown'})}><option value="ground">Ground / stack</option><option value="flown">Flown (suspended concept)</option></select></Field>}
          {t?.kind!=='sub'&&mount==='flown'&&<><Field label="Flying frame (confirmed model)"><select value={r.frameId??''} onChange={e=>inputRow('speakers',i,{frameId:e.target.value||undefined})}><option value="">Select compatible frame</option>{frames.map(f=><option key={f.id} value={f.id}>{f.maker} {f.model}</option>)}</select></Field><Field label="Available flying frames"><Num value={r.frameQuantity??0} min={0} max={100} onChange={n=>inputRow('speakers',i,{frameQuantity:Math.round(n)})}/></Field><Field label="PA trim height"><Num value={r.trim??d.smart?.paTrim??d.trim} min={.1} max={d.height} unit="m" onChange={trim=>inputRow('speakers',i,{trim})}/></Field><p className="hint">Concept only: no approved pick, hoist or support is inferred. If no compatible frame is confirmed, the requested flown cabinets are not placed.</p></>}
        </Row>
      })}<Add onClick={()=>set(p=>({speakers:[...p.speakers,{typeId:catalog.speakers.find(t=>t.kind!=='bumper')!.id,quantity:2,mount:p.smart?.paMount??'ground'}]}))}>Add speakers</Add>
      <Field label="Subwoofer arrangement"><select value={d.smart?.subLayout??'auto'} onChange={e=>set(p=>({smart:{...(p.smart??preferredOptions()),subLayout:e.target.value as keyof typeof subLayouts}}))}>{Object.entries(subLayouts).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
      <p className="hint">Automatic placement compares estimated level uniformity across the audience. It is not phase-coherent bass prediction, rigging approval or a manufacturer PA system design.</p></>}
      {(!mode||mode==='led')&&<><h4>LED wall inventory</h4><p className="hint">Select the actual cabinet model, available panels and maximum proposed rows. The wizard builds editable native LED walls, with cabinet counts, pixel dimensions and power from the local catalogue.</p>
      {(d.ledInventory??[]).map((r,i)=><Row key={i} remove={()=>removeRow('ledInventory',i)}><Field label="Panel model"><select value={r.panelId} onChange={e=>inputRow('ledInventory',i,{panelId:e.target.value})}>{catalog.ledPanels.map(p=><option key={p.id} value={p.id}>{p.maker} {p.name} · {p.w} × {p.h} m</option>)}</select></Field><Field label="Cabinets"><Num value={r.quantity} min={0} max={2000} onChange={quantity=>inputRow('ledInventory',i,{quantity:Math.round(quantity)})}/></Field><Field label="Max rows"><Num value={r.maxRows} min={1} max={30} onChange={maxRows=>inputRow('ledInventory',i,{maxRows:Math.round(maxRows)})}/></Field><Field label="Processor"><select value={r.processorId??''} onChange={e=>inputRow('ledInventory',i,{processorId:e.target.value||undefined})}><option value="">Catalogue suggestion (verify)</option>{LED_PROCESSORS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></Row>)}
      <Add onClick={()=>set({ledInventory:[...(d.ledInventory??[]),{panelId:catalog.ledPanels[0].id,quantity:32,maxRows:4}]})}>Add LED panels</Add>
      <div className="ad-led-mode"><button className={'btn '+(!d.creativeLed?'primary':'')} onClick={()=>set(p=>({creativeLed:false,smart:{...(p.smart??preferredOptions()),ledConcept:undefined}}))}>Conventional LED layout</button><button className={'btn '+(d.creativeLed?'primary':'')} onClick={()=>set({creativeLed:true})}><WandSparkles size={15}/>Creative LED Design</button></div>
      {d.creativeLed&&<Field label="Creative arrangement"><select value={d.ledStyle??'portal'} onChange={e=>set(p=>({ledStyle:e.target.value as DesignInput['ledStyle'],smart:{...(p.smart??preferredOptions()),ledConcept:undefined}}))}>{Object.entries(ledStyles).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>}
      <p className="hint">Creative options keep panels on the stage, use complete cabinet grids, and respect the selected size and inventory. Ground stack hardware, sightlines and actual installation still require review.</p></>}</div>}
    {step===3&&<div className="section"><h4>Audience & furniture</h4><div className="ad-fields"><Field label="Layout"><select value={d.layout} onChange={e=>set({layout:e.target.value as DesignInput['layout']})}>{['none','theatre','banquet','cocktail','standing','classroom'].map(x=><option key={x}>{x}</option>)}</select></Field>{num('Guests','guests',0,600,'')}{d.layout!=='theatre'&&d.layout!=='standing'&&num('Tables','tables',0,100,'')}</div><label className="chk"><input type="checkbox" checked={d.people} onChange={e=>set({people:e.target.checked})}/> Add people as visual proxies</label></div>}
    {step===4&&<div className="section"><h4>Available independent site supplies</h4><label className="chk"><input type="checkbox" checked={d.fitPower??true} onChange={e=>set({fitPower:e.target.checked})}/> Fit generated equipment to known site power (omit unassigned new fixtures, speakers or LED walls and report reductions)</label><div className="ad-fields">{num('Phase-to-neutral voltage','voltage',100,277,'V')}{num('Other mains demand (amps, video, etc.)','additionalWatts',0,1000000,'W')}</div>
      {d.feeds.map((r,i)=><Row key={i} remove={()=>removeRow('feeds',i)}><Field label="Feed name"><input value={r.name} onChange={e=>inputRow('feeds',i,{name:e.target.value})}/></Field><Field label="Amps / phase"><Num value={r.amps} unit="A" min={1} max={630} onChange={amps=>inputRow('feeds',i,{amps})}/></Field><Field label="Phase"><select value={r.phase} onChange={e=>inputRow('feeds',i,{phase:e.target.value as SiteFeed['phase']})}>{['L1','L2','L3','three'].map(ph=><option key={ph} value={ph}>{ph==='three'?'3-phase':ph}</option>)}</select></Field><Field label="Connector"><select value={r.connector} onChange={e=>inputRow('feeds',i,{connector:e.target.value as SiteFeed['connector']})}><option value="outlet">Direct outlet</option><option value="iec">IEC 3-phase</option><option value="powerlock">Powerlock</option><option value="other">Other / unverified</option></select></Field>{r.phase==='three'&&<Field label="Available distro"><select value={r.distroProfileId??''} onChange={e=>inputRow('feeds',i,{distroProfileId:(e.target.value||undefined) as SiteFeed['distroProfileId']})}><option value="">None / unverified</option>{DISTRO_PROFILES.filter(p=>p.amps===r.amps&&(p.id.startsWith('ce')?r.connector==='iec':r.connector==='powerlock')).map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>}{(['x','y'] as const).map(k=><Field key={k} label={k.toUpperCase()}><Num value={r[k]} unit="m" onChange={x=>inputRow('feeds',i,{[k]:x})}/></Field>)}</Row>)}
      <Add onClick={()=>set({feeds:[...d.feeds,{name:'Feed '+(d.feeds.length+1),amps:32,phase:'three',connector:'iec',x:0,y:0}]})}>Add site socket</Add><p className="hint">Each row must be an independently verified supply; do not duplicate outlets sharing an upstream breaker. A 3-phase feed only supplies a matching selected distro. No overflow distros are invented. Electrical ratings and protection must be professionally checked.</p></div>}
    {step===4&&!mode&&<><InfrastructureInputs devices={d.devices??[]} links={d.signals??[]} options={d.smart??preferredOptions()} onOptions={smart=>set({smart})} onChange={update=>set(p=>{const next=update({devices:p.devices??[],links:p.signals??[]});return {devices:next.devices,signals:next.links,smart:{...(p.smart??preferredOptions()),infrastructure:true}}})}/><label className="chk"><input type="checkbox" checked={withStock} onChange={e=>{setWithStock(e.target.checked);setDraft(undefined);setAlternatives([])}}/> Compare generated equipment with company stock and reservations</label>{withStock&&<InventoryPanel project={project} user={library.userSpeakers} inventory={inventory} onChange={i=>{setInventory(i);setDraft(undefined);setAlternatives([])}} reservation={reservation} onReservation={s=>{setReservation(s);setDraft(undefined);setAlternatives([])}}/>}</>}
    {step===5&&<div className="section"><h4>Design review</h4>{!draft?<p>Generate a preview to see inventory shortfalls, power allocation and native checks before opening the editor.</p>:<>
      {alternatives.length>1&&<DesignComparison candidates={alternatives.map(a=>({name:styleNames[a.project.autoDesign?.input.smart?.style??'technical'],project:a.project}))} user={library.userSpeakers} active={candidate} onSelect={i=>{setCandidate(i);setDraft(alternatives[i])}}/>}
      {withStock&&!mode&&<InventoryPanel project={draft.project} user={library.userSpeakers} inventory={inventory} onChange={i=>{setInventory(i);setDraft(undefined);setAlternatives([])}} reservation={reservation} onReservation={s=>{setReservation(s);setDraft(undefined);setAlternatives([])}}/>}
      <PlanPreview project={draft.project} input={draft.project.autoDesign!.input}/><div className="ad-stats">{[['Objects',draft.project.objects.length],['Truss sections',draft.project.objects.filter(o=>o.kind==='truss').length],['Fixtures',draft.project.objects.filter(o=>o.kind==='fixture').length],['Hanging fixtures',draft.project.objects.filter(o=>o.kind==='fixture'&&o.trussMount).length],['PA cabinets',draft.project.objects.reduce((n,o)=>n+(o.kind==='speaker'?o.count:0),0)],['Distros',draft.power.distros.length],['Unpowered loads',draft.power.unassigned.length],['Unknown demand',draft.power.unknown.length],['LED cabinets',draft.project.objects.reduce((n,o)=>n+(o.kind==='box'&&o.led?(ledBuild(o,elecOf(draft.project.power))?.n??0):0),0)]].map(([l,n])=><div key={l}><b>{n}</b><span>{l}</span></div>)}</div>
      <p className="hint">Requested: {d.truss.reduce((n,r)=>n+r.quantity,0)} loose truss sections · {d.fixtures.reduce((n,r)=>n+r.quantity,0)} fixtures · {d.speakers.reduce((n,r)=>n+r.quantity,0)} speaker cabinets. Visible counts above include existing infrastructure. Unmounted and unpowered items remain concepts only.</p>
      {d.truss.some(r=>r.quantity>0)&&!draft.project.objects.some(o=>o.kind==='truss')&&<p className="ad-alert">No truss geometry was placed. Review structure stock, room dimensions and build type.</p>}
      {d.fixtures.some(r=>r.quantity>0)&&!draft.project.objects.some(o=>o.kind==='fixture')&&<p className="ad-alert">No fixtures were placed. Review hanging stations, enable unmounted stage concepts, and check power-fit constraints.</p>}
      <p>{Math.round(draft.power.totals.watts).toLocaleString()} W estimated known demand · {draft.sight}</p>
      {draft.power.distros.map(d=><p key={d.name}>{d.name}: {(['L1','L2','L3'] as const).map(ph=>ph+' '+d.phaseA[ph].toFixed(1)+' A').join(' / ')} · {d.capA.toFixed(1)} A planning limit per phase</p>)}
      {draft.power.unassigned.length>0&&<details><summary>Equipment without power allocation</summary><ul className="ad-warnings">{draft.power.unassigned.map((l,i)=><li key={i}>{l.name} · {l.amps.toFixed(1)} A estimated</li>)}</ul></details>}
      {draft.power.unassigned.length>0&&<p className="ad-alert">Power capacity is insufficient. Unassigned equipment remains unpowered in the draft. Reduce equipment demand or revise verified supplies before installation.</p>}
      {d.creativeLed&&<button className="btn" onClick={()=>{setDraft(undefined);setStep(2)}}><WandSparkles size={14}/>Try another creative LED arrangement</button>}
      <h4>Review items (not a safety approval)</h4><ul className="ad-warnings">{[...draft.project.autoDesign!.warnings,...draft.power.warnings,...draft.checks].map((w,i)=><li key={i}>{w}</li>)}</ul>
      <p className="hint">All generated objects are native, editable objects. Locked and manually changed generated objects are retained on selective regeneration. Open the normal plot, power, cable, focus, structural and paperwork tools for detailed review.</p></>}</div>}
    {error&&<p role="alert" className="ad-alert">{error}</p>}
  </Modal>
}
