import { useState } from 'react'
import { WandSparkles } from 'lucide-react'
import { infrastructureDraft, ledStyles, type DesignInput, type SpeakerInventory, type LedCreativeStyle, type InfrastructureDevice, type InfrastructureLink } from '../engine/autoDesign'
import type { Project, SpeakerType } from '../lib/types'
import { uid, useStore } from '../lib/store'
import { addDesignAlternatives, comparison, emptyInventory, importStockCsv, refineProduction, rebuildProduction, reserveStock, shortageAlternatives, smartDefaults, stockFor, styleNames, type CompanyInventory, type DesignStyle, type SmartOptions } from '../engine/smartProduction'
import { pickList } from '../engine/production'
import { pickListCsv } from '../export/productionReports'
import { clientPreview } from '../export/clientPreview'
import { audioSources } from '../engine/autoCable'
import { interpretBrief } from '../engine/designBrief'
import { subLayouts, type SubLayout } from '../engine/smartAudio'
import { SPL_BANDS } from '../engine/splBands'
import { GENERIC_FIXTURES, SPEAKER_TYPES, TRUSS_TYPES } from '../library/builtin'
import { DB_FIXTURES } from '../library/db/fixtures'
import { LED_PANELS } from '../library/power'
import { Field, Modal, Num } from './ui'

const STOCK_KEY='openrig-company-stock-v1', PREF_KEY='openrig-smart-preferences-v1'
export function readStock():CompanyInventory {
  try {const d=JSON.parse(localStorage.getItem(STOCK_KEY)??'null');return d?.items&&d?.reservations?d:emptyInventory()}catch{return emptyInventory()}
}
const putStock=(d:CompanyInventory)=>localStorage.setItem(STOCK_KEY,JSON.stringify(d))
function readPrefs():{enabled:boolean; styles:Partial<Record<DesignStyle,number>>} {
  try{return JSON.parse(localStorage.getItem(PREF_KEY)??'null')??{enabled:false,styles:{}}}catch{return {enabled:false,styles:{}}}
}
export function preferredOptions():SmartOptions{
  const pref=readPrefs(),style=pref.enabled?Object.entries(pref.styles).sort((a,b)=>b[1]-a[1])[0]?.[0] as DesignStyle|undefined:undefined
  return {...smartDefaults(),style:style??'technical'}
}
export function recordPreference(style:DesignStyle){
  const p=readPrefs();if(p.enabled)localStorage.setItem(PREF_KEY,JSON.stringify({...p,styles:{...p.styles,[style]:(p.styles[style]??0)+1}}))
}
export function SmartProductionControls({options,onChange,project,quick=false,onBrief}:{options:SmartOptions;onChange:(o:SmartOptions)=>void;project:Project;quick?:boolean;onBrief?:(input:Partial<DesignInput>,options:Partial<SmartOptions>)=>void}){
  const [prompt,setPrompt]=useState(''),[message,setMessage]=useState(''),[prefs,setPrefs]=useState(readPrefs)
  const update=(v:Partial<SmartOptions>)=>onChange({...options,...v})
  const check=(key:'lighting'|'audio'|'video'|'infrastructure'|'presentation'|'delays'|'power'|'patch',label:string)=><label className="chk"><input type="checkbox" checked={options[key]} onChange={e=>update({[key]:e.target.checked})}/>{label}</label>
  return <div className="section">
    <h4>Smart production design</h4>
    <Field label="Design direction"><select value={options.style} onChange={e=>update({style:e.target.value as DesignStyle})}>{Object.entries(styleNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></Field>
    <p className="hint">Technical prioritises existing focus positions. Creative modes vary fixture spacing and new suspended-bar geometry, without changing locked or established structural hardware.</p>
    <div className="ad-fields">{check('lighting','Distribute and aim lighting')}{check('audio','Aim PA / calculate array splays')}{check('video','Coordinate unmapped LED sections')}{check('presentation','Create client camera views')}{check('infrastructure','Plan infrastructure and cable routes')}{options.audio&&check('delays',quick?'Allocate spare PA cabinets as delays where the room allows':'Align existing delay speakers')}</div>
    {options.audio&&<div className="ad-fields"><Field label="SPL frequency band"><select value={options.splBand??'broadband'} onChange={e=>update({splBand:e.target.value as SmartOptions['splBand']})}><option value="broadband">Broadband</option><option value="sub">Subwoofer range</option>{SPL_BANDS.map(hz=><option value={hz} key={hz}>{hz} Hz</option>)}</select></Field><Field label="Subwoofer prediction pattern"><select value={options.subModel??'retain'} onChange={e=>update({subModel:e.target.value as SmartOptions['subModel']})}><option value="retain">Keep current / default</option><option value="omni">Omnidirectional concept</option><option value="cardioid">Cardioid concept (simulation only)</option></select></Field></div>}
    {options.audio&&<div className="ad-fields"><Field label="PA mounting preference"><select value={options.paMount??''} onChange={e=>update({paMount:(e.target.value||undefined) as SmartOptions['paMount']})}><option value="">Keep inventory choice</option><option value="ground">Ground / stacked</option><option value="flown">Flown concept (confirmed frame inventory required)</option></select></Field>{options.paMount==='flown'&&<Field label="Preferred PA trim"><Num value={options.paTrim??project.autoDesign?.input.trim??5} min={.1} max={100} unit="m" onChange={paTrim=>update({paTrim})}/></Field>}<Field label="Subwoofer arrangement"><select value={options.subLayout??'auto'} onChange={e=>update({subLayout:e.target.value as SubLayout})}>{Object.entries(subLayouts).map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></Field>{!quick&&<label className="chk"><input type="checkbox" checked={!!options.repositionPA} onChange={e=>update({repositionPA:e.target.checked})}/> Reposition unlocked ground subs using saved venue dimensions</label>}</div>}
    <Field label="Creative LED direction (inventory rebuild)"><select value={options.ledConcept??''} onChange={e=>update({ledConcept:(e.target.value||undefined) as LedCreativeStyle|undefined})}><option value="">Keep layout preference</option>{Object.entries(ledStyles).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></Field>
    {options.video&&<Field label="Verified processors per shared canvas"><Num value={options.processorCount} min={1} max={32} step={1} onChange={n=>update({processorCount:Math.round(n)})}/></Field>}
    {options.infrastructure&&<><div className="ad-fields">{check('patch','Patch unaddressed fixtures only')}{check('power','Plan circuits from existing supplies')}{!quick&&<><Field label="Existing DMX source (optional)"><select value={options.dmxSource} onChange={e=>update({dmxSource:e.target.value})}><option value="">No new DMX source</option>{project.objects.filter(o=>o.kind==='box').map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>{options.dmxSource&&<Field label="DMX universe"><Num value={options.dmxUniverse} min={1} max={64000} step={1} onChange={n=>update({dmxUniverse:Math.round(n)})}/></Field>}<Field label="Stagebox audio output source"><select value={options.audioSource} onChange={e=>update({audioSource:e.target.value})}><option value="">No automatic amp patch</option>{audioSources(project).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></Field></>}<Field label="Cable allowance"><Num value={options.slackM} min={0} max={100} unit="m" onChange={n=>update({slackM:n})}/></Field></div><p className="hint">Existing documented signal links become network, fibre, audio and DMX cable lengths. No hardware, ports or upstream feeds are invented. Add real devices in the native editor.</p></>}
    <Field label="Offline design instruction"><textarea rows={3} placeholder="An outdoor festival with flown PA, central subs and layered LED towers. Keep the stage 8 x 6 m…" value={prompt} onChange={e=>setPrompt(e.target.value)}/></Field>
    <button className="btn small" disabled={!prompt.trim()} onClick={()=>{
      const r=interpretBrief(prompt)
      if(r.understood.length){if(onBrief)onBrief(r.input,r.options);else update(r.options);setMessage('Interpreted: '+r.understood.join(' · ')+(!onBrief&&Object.keys(r.input).some(k=>!['creativeLed','ledStyle'].includes(k))?' · Venue/layout changes require the full Quick Start wizard.':'')+(r.unhandled.length?' · Needs clarification: '+r.unhandled.join('; '):'')+' · Review inventory and generate a preview.')}
      else setMessage('No supported design intent identified. Try describing PA mounting, sub location, room dimensions, lighting style or LED shape. No inventory is invented.')
    }}>Interpret instruction</button>{message&&<p className="hint" role="status">{message}</p>}
    <label className="chk"><input type="checkbox" checked={prefs.enabled} onChange={e=>{const p={...prefs,enabled:e.target.checked};localStorage.setItem(PREF_KEY,JSON.stringify(p));setPrefs(p)}}/> Remember styles I apply on this device</label><button className="btn small" onClick={()=>{const p={enabled:prefs.enabled,styles:{}};localStorage.setItem(PREF_KEY,JSON.stringify(p));setPrefs(p)}}>Clear learned preferences</button>
  </div>
}
type InfrastructureUpdate = (previous:{devices:InfrastructureDevice[];links:InfrastructureLink[]})=>{devices:InfrastructureDevice[];links:InfrastructureLink[]}
export function InfrastructureInputs({devices,links,onChange,options,onOptions}:{devices:InfrastructureDevice[];links:InfrastructureLink[];onChange:(update:InfrastructureUpdate)=>void;options?:SmartOptions;onOptions?:(o:SmartOptions)=>void}){
  const setDevice=(id:string,patch:Partial<InfrastructureDevice>)=>onChange(p=>({...p,devices:p.devices.map(d=>d.id===id?{...d,...patch}:d)}))
  const setLink=(id:string,patch:Partial<InfrastructureLink>)=>onChange(p=>({...p,links:p.links.map(l=>l.id===id?{...l,...patch}:l)}))
  const ports=(id:string)=>devices.find(d=>d.id===id)?.ports.split(';').map(s=>s.trim()).filter(Boolean)??[]
  return <div className="section"><h4>Infrastructure inventory & signal links</h4><p className="hint">Add actual equipment and its measured position. Enter verified port labels separated by semicolons, then connect those endpoints to create cable routes. One row per physical device.</p>
    {devices.map(d=><div className="ad-fields" key={d.id}>
      <Field label="Equipment name"><input value={d.name} onChange={e=>setDevice(d.id,{name:e.target.value})}/></Field>
      <Field label="Device type"><select value={d.kind} onChange={e=>setDevice(d.id,{kind:e.target.value as InfrastructureDevice['kind']})}>{['switch','node','stagebox','amp','processor','console'].map(k=><option key={k}>{k}</option>)}</select></Field>
      <Field label="X (m)"><Num value={d.x} onChange={x=>setDevice(d.id,{x})}/></Field><Field label="Y (m)"><Num value={d.y} onChange={y=>setDevice(d.id,{y})}/></Field>
      <Field label="Known watts (0 = unknown)"><Num value={d.watts} min={0} max={100000} onChange={watts=>setDevice(d.id,{watts})}/></Field>
      <Field label="Port labels"><input value={d.ports} onChange={e=>setDevice(d.id,{ports:e.target.value})} placeholder="RJ45 1; SFP 1"/></Field>
      {(d.kind==='stagebox'||d.kind==='amp')&&<Field label={d.kind==='stagebox'?'Audio outputs':'Amplifier inputs'}><Num value={d.channels} min={0} max={128} onChange={channels=>setDevice(d.id,{channels:Math.round(channels)})}/></Field>}
      <button className="btn small" onClick={()=>onChange(p=>({devices:p.devices.filter(o=>o.id!==d.id),links:p.links.filter(l=>l.from!==d.id&&l.to!==d.id)}))}>Remove device</button>
    </div>)}
    <button className="btn small" onClick={()=>{const id=uid();onChange(p=>({...p,devices:[...p.devices,{id,name:'Device '+(p.devices.length+1),kind:'switch',watts:0,x:0,y:0,ports:'',channels:0}]}))}}>Add switch / node / audio / LED device</button>
    {links.map(l=><div className="ad-fields" key={l.id}>
      <Field label="Signal type"><select value={l.kind} onChange={e=>setLink(l.id,{kind:e.target.value as InfrastructureLink['kind']})}>{['Network','Fibre','Audio','DMX'].map(k=><option key={k}>{k}</option>)}</select></Field>
      <Field label="From device"><select value={l.from} onChange={e=>setLink(l.id,{from:e.target.value,output:''})}><option value="">Choose</option>{devices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Output port"><select value={l.output} onChange={e=>setLink(l.id,{output:e.target.value})}><option value="">Choose</option>{ports(l.from).map((x,i)=><option key={i}>{x}</option>)}</select></Field>
      <Field label="To device"><select value={l.to} onChange={e=>setLink(l.id,{to:e.target.value,input:''})}><option value="">Choose</option>{devices.filter(d=>d.id!==l.from).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Input port"><select value={l.input} onChange={e=>setLink(l.id,{input:e.target.value})}><option value="">Choose</option>{ports(l.to).map((x,i)=><option key={i}>{x}</option>)}</select></Field>
      <label className="chk"><input type="checkbox" checked={l.backup} onChange={e=>setLink(l.id,{backup:e.target.checked})}/> Backup connection</label><button className="btn small" onClick={()=>onChange(p=>({...p,links:p.links.filter(o=>o.id!==l.id)}))}>Remove connection</button>
    </div>)}
    {options&&onOptions&&devices.length>0&&<div className="ad-fields"><Field label="DMX source for fixture chain (optional)"><select value={options.dmxSource} onChange={e=>onOptions({...options,infrastructure:true,dmxSource:e.target.value})}><option value="">No added DMX chain</option>{devices.filter(d=>d.kind==='node'||d.kind==='console').map(d=><option key={d.id} value={'auto-design-device-'+d.id}>{d.name}</option>)}</select></Field>{options.dmxSource&&<Field label="DMX universe"><Num value={options.dmxUniverse} min={1} max={64000} onChange={n=>onOptions({...options,dmxUniverse:Math.round(n)})}/></Field>}<Field label="Auto-patch stagebox outputs to amp inputs"><select value={options.audioSource} onChange={e=>onOptions({...options,infrastructure:true,audioSource:e.target.value})}><option value="">No automatic audio patch</option>{devices.filter(d=>d.kind==='stagebox'&&d.channels>0).map(d=><option key={d.id} value={'auto-design-device-'+d.id}>{d.name}</option>)}</select></Field><p className="hint">Confirm the selected DMX output universe and real stagebox and amp port counts. Avoid duplicating ports already in explicit signal links.</p></div>}
    <button className="btn small" disabled={devices.length<2} onClick={()=>{const id=uid();onChange(p=>({...p,links:[...p.links,{id,from:'',to:'',output:'',input:'',kind:'Network',backup:false}]}))}}>Add physical signal connection</button>
  </div>
}
export function InventoryPanel({project,user,inventory,onChange,reservation,onReservation,allowReserve=false}:{project:Project;user:SpeakerType[];inventory:CompanyInventory;onChange:(i:CompanyInventory)=>void;reservation:string;onReservation:(s:string)=>void;allowReserve?:boolean}){
  const [csv,setCsv]=useState(''),[status,setStatus]=useState('')
  const stock=stockFor(inventory,reservation)
  const p={...project,production:{...project.production,stock,currency:inventory.currency}}
  const lines=pickList(p,user),short=shortageAlternatives(p,user,inventory,reservation),known=lines.reduce((sum,l)=>sum+(l.unitCost??0)*l.total,0)
  const save=(i:CompanyInventory)=>{putStock(i);onChange(i)}
  const run=(f:()=>void)=>{try{f();setStatus('Saved local inventory.')}catch(e){setStatus(String(e))}}
  const quote=(v:string)=>'"'+v.replaceAll('"','""')+'"'
  return <div className="section">
    <h4>Company inventory & hire planning</h4><p className="hint">Local to this workstation. Reserve equipment for active jobs, then release it when returned. Unknown stock is not treated as available; reservations are not shared across devices.</p>
    <div className="ad-fields"><Field label="Production reservation name"><input value={reservation} onChange={e=>onReservation(e.target.value)}/></Field><Field label="Currency"><input maxLength={3} value={inventory.currency} onChange={e=>save({...inventory,currency:e.target.value.toUpperCase()})}/></Field></div>
    <Field label="Import company stock (spreadsheet saved as CSV)"><textarea rows={4} value={csv} placeholder={'group,name,available,spare,unitCost\nLighting,"Fixture model",16,2,25'} onChange={e=>setCsv(e.target.value)}/></Field>
    <div className="btns"><label className="btn small">Open CSV<input type="file" accept=".csv,text/csv" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0];if(f)void f.text().then(setCsv)}}/></label><button className="btn small" disabled={!csv.trim()} onClick={()=>run(()=>save({...inventory,items:{...inventory.items,...importStockCsv(csv)}}))}>Import / merge stock</button><button className="btn small" disabled={!lines.length} onClick={()=>setCsv('id,available,spare,unitCost\n'+lines.map(l=>[quote(l.id),inventory.items[l.id]?.available??'',inventory.items[l.id]?.spare??'',inventory.items[l.id]?.unitCost??''].join(',')).join('\n'))}>Build template from plot</button></div>
    <p>{Object.keys(inventory.items).length} stock records · {Object.keys(inventory.reservations).length} active reservations</p>
    {lines.length>0&&<><div className="ad-stats"><div><b>{short.length}</b><span>Short stock lines</span></div><div><b>{lines.filter(l=>l.available===undefined).length}</b><span>Unknown stock</span></div><div><b>{known.toLocaleString(undefined,{maximumFractionDigits:2})}</b><span>{inventory.currency} known equipment cost</span></div></div><div style={{maxHeight:260,overflow:'auto'}}><table className="sp-table"><thead><tr><th>Equipment</th><th>Need</th><th>Free</th><th>Hire</th><th>Unit cost</th></tr></thead><tbody>{lines.map(l=><tr key={l.id}><td>{l.name}</td><td>{l.total}</td><td>{l.available??'Unknown'}</td><td>{l.shortage??'—'}</td><td>{l.unitCost??'—'}</td></tr>)}</tbody></table></div></>}
    {short.map(({line,candidates})=><p className="hint" key={line.id}>{line.name}: hire {line.shortage}. {candidates.length?'Catalogue-screened alternatives (verify DMX, coverage, power and mounting before substituting): '+candidates.map(c=>c.name+' ×'+c.available).join(', '):'No alternate stock line identified.'}</p>)}
    {allowReserve&&<div className="btns"><button className="btn" disabled={!lines.length} onClick={()=>run(()=>save(reserveStock(inventory,p,user,reservation)))}>Reserve current design</button><button className="btn" disabled={!inventory.reservations[reservation]} onClick={()=>run(()=>{const reservations={...inventory.reservations};delete reservations[reservation];save({...inventory,reservations})})}>Release reservation</button></div>}
    {Object.keys(inventory.reservations).length>0&&<Field label="Existing reservations"><select value="" onChange={e=>onReservation(e.target.value)}><option value="">Choose reservation</option>{Object.keys(inventory.reservations).map(k=><option key={k}>{k}</option>)}</select></Field>}
    <div className="btns"><button className="btn small" disabled={!lines.length} onClick={()=>void window.api.saveFile(project.name+'-pick-list.csv',[{name:'CSV',extensions:['csv']}],pickListCsv(lines,false))}>Export pick list</button><button className="btn small" disabled={!lines.length} onClick={()=>void window.api.saveFile(project.name+'-hire-list.csv',[{name:'CSV',extensions:['csv']}],pickListCsv(lines,true))}>Export hire list</button></div>{status&&<p className="hint">{status}</p>}
  </div>
}

function MiniPlan({p}:{p:Project}){
  const pts=p.objects.filter(o=>o.kind!=='box'||o.role==='deck'||o.led)
  const x=Math.max(2,...pts.map(o=>Math.abs(o.pos.x)+(o.kind==='truss'?o.length:o.kind==='box'?o.size.x/2:0)))
  const y=Math.max(2,...pts.map(o=>Math.abs(o.pos.y)+(o.kind==='box'?o.size.y/2:0)))
  const s=Math.min(140/x,85/y),px=(n:number)=>150+n*s,py=(n:number)=>95-n*s
  return <svg viewBox="0 0 300 190" style={{width:'100%',background:'var(--panel)',borderRadius:4}} role="img" aria-label={p.name+' preview plan'}>{pts.map(o=>{
    if(o.kind==='truss'){const r=o.rot.z*Math.PI/180,l=Math.abs(o.rot.y)>45?0:o.length;return <line key={o.id} x1={px(o.pos.x)} y1={py(o.pos.y)} x2={px(o.pos.x+l*Math.cos(r))} y2={py(o.pos.y+l*Math.sin(r))} stroke="#dcb45f" strokeWidth="2"/>}
    if(o.kind==='box')return <rect key={o.id} x={px(o.pos.x)-o.size.x*s/2} y={py(o.pos.y)-Math.max(3,o.size.y*s)/2} width={o.size.x*s} height={Math.max(3,o.size.y*s)} fill={o.led?'#aa6dd7':'#647589'} transform={'rotate('+(-o.rot.z)+' '+px(o.pos.x)+' '+py(o.pos.y)+')'}/>
    return <circle key={o.id} cx={px(o.pos.x)} cy={py(o.pos.y)} r={o.kind==='speaker'?4:2.5} fill={o.kind==='speaker'?'#52c69b':o.kind==='fixture'?'#62b8ef':'#dfa96c'}/>
  })}</svg>
}
export function DesignComparison({candidates,user,active,onSelect}:{candidates:{name:string;project:Project;warnings?:string[]}[];user:SpeakerType[];active:number;onSelect:(i:number)=>void}){
  return <div className="sp-compare">{candidates.map((c,i)=>{const m=comparison(c.project,user);return <button className={'sp-option '+(i===active?'active':'')} onClick={()=>onSelect(i)} key={i}><b>{c.name}</b><MiniPlan p={c.project}/><span>{m.objects} objects · {m.fixtures} fixtures</span><span>{m.powerKW.toFixed(2)} kW known · {m.unpowered} unassigned · {m.unknownPower} unknown</span><span>{m.knownCost.toFixed(2)} known cost · {m.unpriced} unpriced</span><span>{m.shortage} stock short · {m.unknownStock} unknown stock lines</span><span>{m.routes} cable routes · {m.patchErrors} patch errors</span></button>})}</div>
}
export function SmartProductionModal({onWizard}:{onWizard:()=>void}){
  const project=useStore(s=>s.project),selection=useStore(s=>s.selection),user=useStore(s=>s.library.userSpeakers)
  const library=useStore(s=>s.library)
  const [rebuild,setRebuild]=useState(false)
  const [paRows,setPaRows]=useState<SpeakerInventory[]>(()=>structuredClone(project.autoDesign?.input.speakers??[]))
  const [joinTruss,setJoinTruss]=useState(project.autoDesign?.input.joinTruss!==false),[fitTruss,setFitTruss]=useState(project.autoDesign?.input.fitTruss!==false)
  const editPA=(i:number,patch:Partial<SpeakerInventory>)=>{setPaRows(rows=>rows.map((r,j)=>j===i?{...r,...patch}:r));setDraft(undefined)}
  const [options,setOptions]=useState(()=>({...preferredOptions(),...project.autoDesign?.input.smart})),[only,setOnly]=useState(selection.length>0),[tab,setTab]=useState('design'),[inventory,setInventory]=useState(readStock),[reservation,setReservation]=useState(project.name)
  const [{devices,links},setInfrastructure]=useState<{devices:InfrastructureDevice[];links:InfrastructureLink[]}>({devices:[],links:[]})
  const [withStock,setWithStock]=useState(false),[error,setError]=useState(''),[active,setActive]=useState(0)
  const [draft,setDraft]=useState<{source:Project;candidates:{name:string;style:DesignStyle;project:Project;warnings:string[]}[]}>()
  const close=()=>useStore.getState().set({showSmartProduction:false})
  const change=(o:SmartOptions)=>{setOptions(o);if(o.paMount&&o.paMount!==options.paMount)setPaRows(rows=>rows.map(r=>({...r,mount:o.paMount})));setDraft(undefined)}
  const preview=()=>{
    try{
      const base=structuredClone(project)
      if(rebuild&&base.autoDesign)base.autoDesign.input={...base.autoDesign.input,speakers:structuredClone(paRows),joinTruss,fitTruss}
      if(devices.length||links.length){
        const infra=infrastructureDraft(devices,links,base.autoDesign?.input)
        base.objects.push(...infra.objects);base.preview={...base.preview,signals:[...(base.preview?.signals??[]),...infra.signals]}
      }
      if(withStock)base.production={...base.production,stock:stockFor(inventory,reservation),currency:inventory.currency}
      const styles:DesignStyle[]=[options.style,...(['technical','balanced','asymmetric','festival','corporate'] as DesignStyle[]).filter(s=>s!==options.style).slice(0,2)]
      const catalog={trusses:TRUSS_TYPES,fixtures:[...new Map([...GENERIC_FIXTURES,...DB_FIXTURES,...library.gdtfFiles,...Object.values(base.fixtureTypes)].map(f=>[f.id,f])).values()],speakers:[...SPEAKER_TYPES,...user],ledPanels:LED_PANELS}
      const candidates=styles.map((style,i)=>({name:styleNames[style],style,...(rebuild?rebuildProduction(base,{...options,style,...(i&&options.ledConcept?{ledConcept:undefined}:{})},catalog,user,uid):refineProduction(base,{...options,style},user,uid,only?[...selection,...base.objects.filter(o=>!project.objects.some(p=>p.id===o.id)).map(o=>o.id)]:undefined))}))
      setDraft({source:project,candidates});setActive(0);setError('')
    }catch(e){setError(String(e))}
  }
  const apply=(alternatives:boolean)=>{
    const st=useStore.getState();if(!draft||draft.source!==st.project){setError('Project changed. Refresh the preview.');return}
    if(alternatives)st.commit(p=>addDesignAlternatives(p,draft.candidates,uid),'Save smart design alternatives')
    else {st.commit(p=>Object.assign(p,structuredClone(draft.candidates[active].project)),'Apply smart production design');recordPreference(draft.candidates[active].style)}
    st.set({status:alternatives?'Smart design alternatives saved in native design variants.':'Smart production draft applied. Review planning and safety checks.'});close()
  }
  const openTool=(tool:NonNullable<ReturnType<typeof useStore.getState>['showTools']>)=>{close();useStore.getState().set({showTools:tool})}
  return <Modal wide title="Smart Production Design" onClose={close} footer={<><span className="ad-offline">Offline · editable · preliminary</span><div className="spacer"/><button className="btn" onClick={close}>Close</button>{tab==='design'&&<><button className="btn" disabled={!project.objects.length&&!devices.length} onClick={preview}>Generate alternatives</button><button className="btn" disabled={!draft} onClick={()=>apply(true)}>Save alternatives</button><button className="btn primary" disabled={!draft||rebuild} onClick={()=>apply(false)}>Apply selected</button></>}</>}>
    <div className="ad-intro"><WandSparkles size={25}/><div><h2>Refine an existing production</h2><p>Compare native designs before applying one. For a new stage or structure from inventory, use the full wizard.</p></div></div>
    <nav className="ad-steps">{[['design','Design & compare'],['stock','Inventory & hire'],['tools','Technical & presentation']].map(([id,label])=><button key={id} className={tab===id?'on':''} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    {tab==='design'&&<><div className="btns"><button className="btn" onClick={()=>{close();onWizard()}}>Full Quick Start Wizard…</button><button className="btn" onClick={()=>{close();useStore.getState().set({showSmartLed:true})}}>Smart LED Creation…</button></div>{project.autoDesign&&<label className="chk"><input type="checkbox" checked={rebuild} onChange={e=>{setRebuild(e.target.checked);setDraft(undefined);if(e.target.checked)setOnly(false)}}/> Rebuild full stage, truss, scenery and equipment alternatives from saved Quick Start inventory (save as variants only)</label>}<label className="chk"><input type="checkbox" disabled={!selection.length||rebuild} checked={only} onChange={e=>{setOnly(e.target.checked);setDraft(undefined)}}/> Refine selected objects only ({selection.length}) — global cable and presentation options still work at project level</label><label className="chk"><input type="checkbox" checked={withStock} onChange={e=>{setWithStock(e.target.checked);setDraft(undefined)}}/> Use company stock and availability for this design</label><SmartProductionControls options={options} onChange={change} project={project}/>
      {rebuild&&project.autoDesign&&<div className="section"><h4>Saved inventory controls for alternatives</h4><div className="ad-fields"><label className="chk"><input type="checkbox" checked={joinTruss} onChange={e=>{setJoinTruss(e.target.checked);setDraft(undefined)}}/> Join compatible truss stock</label><label className="chk"><input type="checkbox" checked={fitTruss} onChange={e=>{setFitTruss(e.target.checked);setDraft(undefined)}}/> Fit structure to available stock</label></div>
      {paRows.map((r,i)=>{
        const types=[...SPEAKER_TYPES,...user],t=types.find(t=>t.id===r.typeId),mount=r.mount??options.paMount??'ground',frames=types.filter(f=>f.kind==='bumper'&&[t?.bumperId,...(t?.bumperIds??[])].includes(f.id))
        return <div className="ad-fields" key={i}><Field label="PA cabinet model"><select value={r.typeId} onChange={e=>editPA(i,{typeId:e.target.value,frameId:undefined,frameQuantity:0})}>{types.filter(t=>t.kind!=='bumper').map(t=><option value={t.id} key={t.id}>{t.maker} {t.model}</option>)}</select></Field><Field label="Available PA cabinets"><Num value={r.quantity} min={0} max={100} onChange={n=>editPA(i,{quantity:Math.round(n)})}/></Field>{t?.kind!=='sub'&&<Field label="PA mount for alternative"><select value={mount} onChange={e=>editPA(i,{mount:e.target.value as 'ground'|'flown'})}><option value="ground">Ground / stack</option><option value="flown">Flown concept</option></select></Field>}{t?.kind!=='sub'&&mount==='flown'&&<><Field label="Confirmed frame"><select value={r.frameId??''} onChange={e=>editPA(i,{frameId:e.target.value||undefined})}><option value="">Select frame</option>{frames.map(f=><option value={f.id} key={f.id}>{f.model}</option>)}</select></Field><Field label="Frame quantity"><Num value={r.frameQuantity??0} min={0} max={100} onChange={n=>editPA(i,{frameQuantity:Math.round(n)})}/></Field><Field label="PA trim"><Num value={r.trim??options.paTrim??project.autoDesign!.input.trim} min={.1} max={project.autoDesign!.input.height} unit="m" onChange={trim=>editPA(i,{trim})}/></Field></>}<button className="btn small" onClick={()=>{setPaRows(rows=>rows.filter((_,j)=>j!==i));setDraft(undefined)}}>Remove PA row</button></div>
      })}<button className="btn small" onClick={()=>{setPaRows(rows=>[...rows,{typeId:SPEAKER_TYPES.find(t=>t.kind!=='bumper')!.id,quantity:2,mount:options.paMount??'ground'}]);setDraft(undefined)}}>Add PA inventory row</button><p className="hint">These inventory changes only affect the proposed variants. No approved suspension hardware or support points are inferred.</p></div>}<details><summary>Place new infrastructure and connections</summary><InfrastructureInputs devices={devices} links={links} options={options} onOptions={change} onChange={update=>{setInfrastructure(update);setOptions(p=>({...p,infrastructure:true}));setDraft(undefined)}}/></details>{draft&&<><DesignComparison candidates={draft.candidates} user={user} active={active} onSelect={setActive}/><ul className="ad-warnings">{draft.candidates[active].warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></>}</>}
    {tab==='stock'&&<><InventoryPanel project={project} user={user} inventory={inventory} onChange={i=>{setInventory(i);setDraft(undefined)}} reservation={reservation} onReservation={s=>{setReservation(s);setDraft(undefined)}} allowReserve/><button className="btn primary" onClick={()=>{useStore.getState().commit(p=>{p.production={...p.production,stock:stockFor(inventory,reservation),currency:inventory.currency}});setError('Availability and costs copied into the native project.')}}>Apply stock to project</button></>}
    {tab==='tools'&&<div className="section"><h4>Native tools</h4><div className="ad-fields">{([['audio-patch','Stagebox & amplifier patch'],['signals','Signal topology / network & fibre'],['cables','Detailed cable routes'],['roof-options','Roof & truss alternatives'],['structural-data','Source-backed structural data'],['sightlines','Audience sightlines'],['seating-sections','Furniture and seating'],['variants','Saved design alternatives'],['preview','Client visualisation & storyboard'],['walkthrough','Interactive walkthrough / 3D export'],['drawings','Drawing sheets & documentation'],['preflight','Production preflight']] as const).map(([tool,label])=><button className="btn" key={tool} onClick={()=>openTool(tool)}>{label}…</button>)}</div><button className="btn" onClick={()=>void window.api.saveFile(project.name+'-client-review.html',[{name:'Offline client review',extensions:['html']}],clientPreview(project))}>Export offline client review</button><p className="hint">Use the Audio step for frequency-dependent SPL and subwoofer patterns, LED for mapping/controller review, and Patch & Power for verified source constraints.</p></div>}
    {error&&<p className="ad-alert">{error}</p>}
  </Modal>
}
