// Runs the actual built Electron app using its existing screenshot smoke harness.
// The renderer steps operate the UI and assert native project state. No production data is used.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync}=require('node:child_process')
const electron=process.env.OPENRIG_TEST_APP||require('electron')
const out=path.resolve(process.env.SMOKE_ARTIFACTS || 'desktop-smoke')
fs.mkdirSync(out,{recursive:true})
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'openrig-smart-smoke-'))
const steps=[
  async function startup(){
    const sleep=ms=>new Promise(r=>setTimeout(r,ms))
    const assert=(ok,msg)=>{if(!ok)throw Error(msg)}
    const wait=async (fn,msg,ms=20000)=>{const end=Date.now()+ms;do{const v=fn();if(v)return v;await sleep(100)}while(Date.now()<end);throw Error(msg)}
    const modal=()=>document.querySelector('.modal')
    const field=(label,i=0)=>{const a=[...modal().querySelectorAll('label.field')].filter(e=>e.querySelector('span')?.textContent.trim()===label);const e=a[i]?.querySelector('input,select,textarea');assert(e,'Missing field '+label+' #'+i);return e}
    const btn=(name,i=0,scope=modal()||document)=>{const a=[...scope.querySelectorAll('button')].filter(e=>e.textContent.trim()===name);assert(a[i],'Missing button '+name+' #'+i+'; body '+scope.textContent.slice(0,200));return a[i]}
    const click=async(name,i=0,scope=modal()||document)=>{const e=btn(name,i,scope);assert(!e.disabled,'Disabled button '+name);e.scrollIntoView({block:'center'});e.click();await sleep(270)}
    const input=async(label,value,i=0)=>{const e=field(label,i);e.scrollIntoView({block:'center'});e.focus();const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,String(value));e.dispatchEvent(new Event('input',{bubbles:true}));await sleep(220);e.dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:null}));e.blur();await sleep(250);assert(field(label,i).value===String(value),'Field refused value '+label+': '+field(label,i).value)}
    const select=async(label,value,i=0)=>{const e=field(label,i);const option=[...e.options].find(o=>o.value===value)||[...e.options].find(o=>o.textContent.trim()===value);assert(option,'Missing option '+label+' '+value);e.scrollIntoView({block:'center'});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,option.value);e.dispatchEvent(new Event('change',{bubbles:true}));await sleep(270);assert(label==='Event preset (optional)'||field(label,i).value===option.value,'Select refused '+label)}
    const choose=async(label,fn,i=0)=>{const e=field(label,i);const o=[...e.options].find(fn);assert(o,'No matching option '+label+': '+[...e.options].map(x=>x.textContent).join(', '));await select(label,o.value,i)}
    const check=async(text,value=true)=>{const label=[...modal().querySelectorAll('label.chk')].find(e=>e.textContent.includes(text));assert(label,'Missing checkbox '+text);const e=label.querySelector('input');if(e.checked!==value){e.click();await sleep(270)}assert(e.checked===value,'Checkbox refused '+text)}
    const noAlert=()=>assert(!modal()?.querySelector('[role=alert],.ad-alert'),'Unexpected alert: '+modal()?.querySelector('[role=alert],.ad-alert')?.textContent)
    const project=()=>window.__store.getState().project
    const stats=name=>{const el=[...modal().querySelectorAll('.ad-stats > div')].find(e=>e.querySelector('span')?.textContent===name);assert(el,'Missing stat '+name);return Number(el.querySelector('b').textContent)}
    window.T={sleep,assert,wait,modal,field,btn,click,input,select,choose,check,noAlert,project,stats}
    await wait(()=>window.__store&&document.querySelector('button[title="Offline Auto Design Wizard"]'),'Desktop boot failed')
    assert(window.api&&typeof window.api.autosaveWrite==='function','Native preload bridge missing')
    window.__store.getState().setUi({theme:'dark'})
    const tile=[...document.querySelectorAll('.wc-tile')].find(e=>e.textContent.includes('Auto Design Wizard'))
    assert(tile,'Startup Quick Start tile missing')
    tile.click()
    await wait(()=>modal()?.textContent.includes('Build a production from your inventory'),'Quick Start modal missing')
    return {pass:'01 startup and native bridge'}
  },
  async function venue(){
    const {input,select,click,check,assert,modal}=window.T
    await input('Project name','Rocky NYE - desktop test')
    await input('Venue name','Test outdoor site')
    await select('Environment','outdoor')
    await input('Room width',20);await input('Room depth',30);await input('Ceiling / site height limit',7)
    await input('Stage width',8);await input('Stage depth',6);await input('Stage height',1.5)
    await select('Event preset (optional)','concert')
    await select('Design direction','festival')
    await check('Generate three design alternatives',true)
    await click('Next')
    assert(modal().textContent.includes('Structure configuration'),'Structure step not reached')
    return {pass:'02 venue and stage'}
  },
  async function structure(){
    const {input,select,click,assert,modal}=window.T
    await select('Build type','ground-support');await input('Trim height',6);await input('Span width',8);await input('Span depth',6)
    await click('Add stock row');await input('Length',2);await input('Quantity',26)
    await click('Next')
    assert(modal().textContent.includes('Lighting inventory'),'Equipment step not reached')
    return {pass:'03 exact 26-piece ground-support inventory'}
  },
  async function equipment(){
    const {input,select,click,choose,assert,modal}=window.T
    await click('Add fixtures');await input('Quantity',12);await input('Watts override (0 = catalogue)',500)
    await click('Add speakers');await input('Cabinets',4);await select('PA mounting','flown');await choose('Flying frame (confirmed model)',o=>o.value!=='');await input('Available flying frames',2);await input('PA trim height',6)
    await click('Add speakers');await choose('Speaker model',o=>o.textContent.includes('KS28'),1);await input('Cabinets',4,1)
    await click('Add LED panels')
    await choose('Panel model',o=>o.textContent.includes('1 × 0.5 m'))
    await input('Cabinets',32,2);await input('Max rows',4)
    await click('Creative LED Design');await select('Creative arrangement','wings')
    await click('Next')
    assert(modal().textContent.includes('Audience & furniture'),'Audience step not reached')
    return {pass:'04 fixture, audio and creative LED inventory'}
  },
  async function audience(){
    const {input,select,click,check,assert,modal}=window.T
    await select('Layout','banquet');await input('Guests',48);await input('Tables',6);await check('Add people as visual proxies',true)
    await click('Next')
    assert(modal().textContent.includes('Available independent site supplies'),'Site power step not reached')
    return {pass:'05 audience and furniture'}
  },
  async function infrastructure(){
    const {input,select,click,choose,assert,field}=window.T
    await click('Add site socket');await input('Feed name','32 A Feed A');await choose('Available distro',o=>o.value!=='')
    await click('Add site socket');await input('Feed name','32 A Feed B',1);await input('X',5,1);await choose('Available distro',o=>o.value!=='',1)
    await input('Other mains demand (amps, video, etc.)',2000)
    await click('Add switch / node / audio / LED device')
    await input('Equipment name','QA stagebox');await select('Device type','stagebox');await input('Known watts (0 = unknown)',100);await input('Port labels','Out 1; Out 2');await input('Audio outputs',2);await input('X (m)',-6);await input('Y (m)',7)
    await click('Add switch / node / audio / LED device')
    await input('Equipment name','QA amp rack',1);await select('Device type','amp',1);await input('Known watts (0 = unknown)',600,1);await input('Port labels','In 1; In 2',1);await input('Amplifier inputs',2);await input('X (m)',-6,1);await input('Y (m)',8,1)
    await click('Add switch / node / audio / LED device')
    await input('Equipment name','QA DMX node',2);await select('Device type','node',2);await input('Known watts (0 = unknown)',40,2);await input('Port labels','DMX 1; Fibre 1',2);await input('X (m)',6,2);await input('Y (m)',8,2)
    await click('Add switch / node / audio / LED device')
    await input('Equipment name','QA switch',3);await select('Device type','switch',3);await input('Known watts (0 = unknown)',50,3);await input('Port labels','Fibre 1',3);await input('X (m)',5,3);await input('Y (m)',-4,3)
    await click('Add physical signal connection')
    await select('Signal type','Fibre');await choose('From device',o=>o.textContent==='QA switch');await select('Output port','Fibre 1');await choose('To device',o=>o.textContent==='QA DMX node');await select('Input port','Fibre 1')
    await choose('Auto-patch stagebox outputs to amp inputs',o=>o.textContent==='QA stagebox')
    await choose('DMX source for fixture chain (optional)',o=>o.textContent==='QA DMX node')
    assert(field('DMX universe').value==='1','Unexpected DMX universe')
    return {pass:'06 two confirmed supplies and explicit infrastructure'}
  },
  async function review(){
    const {click,wait,modal,assert,stats,noAlert}=window.T
    await click('Generate preview')
    await wait(()=>modal()?.querySelector('[aria-label="Generated top-down production plot"]')||modal()?.querySelector('.ad-alert'),'No review generated',30000)
    noAlert()
    assert(modal().querySelectorAll('.sp-option').length===3,'Expected three alternatives')
    assert(stats('Distros')===2,'Expected exactly two available distros, got '+stats('Distros'))
    assert(stats('LED cabinets')>0&&stats('LED cabinets')<=32,'LED stock not respected')
    assert(stats('Objects')>25,'Generated design unexpectedly empty')
    return {pass:'07 compare and constrained power review',objects:stats('Objects'),distros:stats('Distros'),ledCabinets:stats('LED cabinets'),unpowered:stats('Unpowered loads')}
  },
  async function apply(){
    const {click,wait,assert,project,modal}=window.T
    await click('Open editable draft')
    await wait(()=>!modal()&&project().autoDesign,'Native project did not open')
    const p=project(),d=p.autoDesign.input
    assert(p.name==='Rocky NYE - desktop test','Project name lost')
    assert(d.stageWidth===8&&d.stageDepth===6&&d.stageHeight===1.5&&d.environment==='outdoor','Stage dimensions lost')
    assert(p.power.siteFeeds.length===2,'Supply count changed')
    const truss=p.objects.filter(o=>o.kind==='truss'),fixtures=p.objects.filter(o=>o.kind==='fixture'),led=p.objects.filter(o=>o.kind==='box'&&o.led)
    assert(truss.length===26,'Truss inventory geometry mismatch '+truss.length)
    assert(fixtures.length>0&&fixtures.length<=12,'Fixture stock mismatch '+fixtures.length)
    assert(led.length>1,'Creative LED walls missing')
    const flown=p.objects.filter(o=>o.kind==='speaker'&&!o.stack),subs=p.objects.filter(o=>o.kind==='speaker'&&o.role==='sub')
    assert(flown.length===2&&flown.reduce((n,o)=>n+o.count,0)===4,'Flown PA missing or wrong stock')
    assert(subs.length===4,'Automatic subs missing')
    assert(p.settings.audio.audience.y0<-12,'Venue coverage was not calculated')
    assert(p.variants.length===3,'Alternatives not retained')
    assert(p.objects.some(o=>o.kind==='box'&&o.venueModel?.kind==='round-table'),'Banquet furniture missing')
    assert(p.production.audioOuts.length===2,'Native audio patch missing')
    assert(p.production.routes.some(r=>r.type==='fibre'),'Fibre route missing')
    assert(p.production.routes.some(r=>r.type==='dmx'),'DMX chain missing')
    window.T.original=structuredClone(p)
    return {pass:'08 open native editable project',counts:{truss:truss.length,fixtures:fixtures.length,led:led.length,objects:p.objects.length,variants:p.variants.length,routes:p.production.routes.length,audioOuts:p.production.audioOuts.length}}
  },
  async function editAndCompare(){
    const {click,wait,assert,project,modal,check}=window.T
    const st=window.__store.getState()
    const truss=project().objects.find(o=>o.kind==='truss')
    const fx=project().objects.find(o=>o.kind==='fixture')
    st.commit(p=>{p.objects.find(o=>o.id===truss.id).locked=true;p.objects.find(o=>o.id===fx.id).name='QA manual fixture'})
    window.T.lockedId=truss.id;window.T.fixtureId=fx.id
    window.T.oldPosition=JSON.stringify(project().objects.find(o=>o.id===truss.id).pos)
    window.T.variantCount=project().variants.length
    document.querySelector('button[title="Smart Production Design"]').click()
    await wait(()=>modal()?.textContent.includes('Refine an existing production'),'Main editor Smart Design missing')
    await check('Rebuild full stage, truss, scenery and equipment alternatives',true)
    assert(window.T.field('PA mount for alternative').value==='flown','Main editor lost flown PA inventory')
    await check('Join compatible truss stock',true)
    await click('Generate alternatives')
    await wait(()=>modal()?.querySelectorAll('.sp-option').length===3||modal()?.querySelector('.ad-alert'),'Main alternative generation timed out',60000)
    window.T.noAlert()
    assert(modal().querySelectorAll('.sp-option').length===3,'Expected three alternatives')
    assert(window.T.btn('Apply selected').disabled,'Full structural rebuild should be variant only')
    await click('Save alternatives')
    await wait(()=>!modal(),'Saving alternatives did not close modal')
    assert(project().variants.length===window.T.variantCount+3,'Main editor variants not saved')
    assert(project().objects.find(o=>o.id===window.T.lockedId).locked,'Lock lost')
    assert(JSON.stringify(project().objects.find(o=>o.id===window.T.lockedId).pos)===window.T.oldPosition,'Locked geometry changed')
    assert(project().objects.find(o=>o.id===window.T.fixtureId).name==='QA manual fixture','Manual edit lost')
    const variants=project().variants.slice(-3)
    for(const v of variants){assert(v.design.objects.find(o=>o.id===window.T.lockedId)?.locked,'Variant lost locked truss');assert(v.design.objects.find(o=>o.id===window.T.fixtureId)?.name==='QA manual fixture','Variant lost manual fixture edit')}
    return {pass:'09 independent main design variants and locked/manual preservation',variants:project().variants.length}
  },
  async function inventory(){
    const {click,wait,assert,modal,input,field}=window.T
    document.querySelector('button[title="Smart Production Design"]').click()
    await wait(()=>modal()?.textContent.includes('Refine an existing production'),'Smart Design missing')
    await click('Inventory & hire')
    await click('Reserve current design')
    assert(modal().textContent.includes('Cannot reserve'),'Unknown inventory reserved incorrectly')
    await click('Build template from plot')
    const rows=field('Import company stock (spreadsheet saved as CSV)').value.trim().split('\n')
    assert(rows.length>2,'No stock template rows')
    const csv=rows[0]+'\n'+rows.slice(1).map(line=>line.replace(/,[^,]*,[^,]*,[^,]*$/,',1000,0,1')).join('\n')
    await input('Import company stock (spreadsheet saved as CSV)',csv)
    await click('Import / merge stock')
    await click('Reserve current design')
    assert(modal().textContent.includes('1 active reservations'),'Reservation failed: '+modal().textContent.slice(-500))
    await click('Release reservation')
    assert(modal().textContent.includes('0 active reservations'),'Release failed')
    await click('Close',0,modal().querySelector('.modal-f'))
    return {pass:'10 local inventory CSV, unknown-stock safeguard, reserve and release',inventoryLines:rows.length-1}
  },
  async function separateLed(){
    const {click,wait,assert,modal,input,select,choose,stats,project,noAlert}=window.T
    const before=project().objects.length
    document.querySelector('button[title="Smart Production Design"]').click()
    await wait(()=>modal()?.textContent.includes('Refine an existing production'),'Smart Design missing')
    await click('Smart LED Creation…')
    await wait(()=>modal()?.textContent.includes('Design LED around your existing stage'),'Independent LED modal missing')
    await select('Use existing deck','')
    await input('Centre X',0);await input('Centre Y',-12);await input('Mount base Z',0);await input('Width',5);await input('Depth',3);await input('Maximum top Z',6)
    await choose('Cabinet model',o=>o.textContent.includes('1 × 0.5 m'))
    await input('Available quantity',12);await input('Maximum rows',3)
    await input('Describe an LED idea','LED skyline columns')
    await click('Interpret LED idea');assert(window.T.field('Creative arrangement').value==='columns','LED brief not interpreted')
    await click('Preview layout')
    await wait(()=>modal()?.querySelector('[aria-label="Smart LED placement preview"]')||modal()?.querySelector('.ad-alert'),'No LED preview')
    noAlert()
    assert(stats('Walls')>=3,'No multi-column suggested walls')
    assert(stats('Cabinets')<=12,'Standalone LED exceeded inventory')
    const n=stats('Walls')
    await click('Add '+n+' wall(s) to project')
    await wait(()=>!modal(),'Add walls failed')
    assert(project().objects.length===before+n,'Standalone LED modified other geometry')
    return {pass:'11 standalone creative LED creation',newWalls:n}
  },
  async function persist(){
    const {assert,project,wait}=window.T
    const p=project()
    const target=await window.api.autosaveWrite('QA native desktop test',JSON.stringify(p))
    const latest=await window.api.autosaveLatest()
    assert(typeof target==='string'&&target.endsWith('.orig'),'Native autosave failed')
    assert(latest.file===target||latest.name==='QA native desktop test','Native latest recovery failed')
    window.__store.getState().setUi({theme:'light'})
    await wait(()=>document.documentElement.dataset.theme==='light','Light theme did not apply')
    assert(project().objects.find(o=>o.id===window.T.fixtureId).name==='QA manual fixture','Native project lost manual edit')
    return {pass:'12 native autosave IPC and light theme',objects:p.objects.length}
  }
]
const encoded=steps.map((s,i)=>`eval(new TextDecoder().decode(Uint8Array.from(atob('${Buffer.from('(async()=>{if(window.__desktopFailed)return {skipped:'+i+'};try{return await ('+s.toString()+')()}catch(e){window.__desktopFailed=true;throw e}})()').toString('base64')}'), c => c.charCodeAt(0))))`).join('|')
const log=path.join(out,'smoke.log')
if(fs.existsSync(log))fs.unlinkSync(log)
const args=['--user-data-dir='+profile]
if(process.platform==='linux')args.push('--no-sandbox','--disable-gpu-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader')
if(!process.env.OPENRIG_TEST_APP)args.push('.')
let result
try{
  result=spawnSync(electron,args,{env:{...process.env,OPENRIG_SMOKE:out,OPENRIG_SMOKE_STEPS:encoded},encoding:'utf8',timeout:360000,maxBuffer:10*1024*1024})
  fs.writeFileSync(path.join(out,'electron.log'),(result.stdout||'')+'\n'+(result.stderr||''))
  const output=fs.existsSync(log)?fs.readFileSync(log,'utf8'):''
  console.log(output)
  const passes=output.split('\n').filter(l=>l.includes('[smoke] result')&&l.includes('"pass":'))
  const errors=output.split('\n').filter(l=>l.includes('[smoke] result')&&l.includes('ERR ')||l.includes('[renderer gone]')||l.includes('[smoke] failed'))
  console.log('DESKTOP SMOKE: '+passes.length+'/'+steps.length+' steps passed; '+errors.length+' failures.')
  if(result.error||result.status!==0||passes.length!==steps.length||errors.length){
    console.error('Electron exit:',result.status,result.error,errors)
    console.error((result.stderr||'').slice(-2500));process.exitCode=1
  }
}finally{fs.rmSync(profile,{force:true,recursive:true})}
