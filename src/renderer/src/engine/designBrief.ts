// Local, compositional intent parser; no external model or guessed equipment inventory.
// Interpret supported clauses independently and expose unhandled ideas for user review.
import type { DesignInput, LedCreativeStyle } from './autoDesign'
import type { SmartOptions } from './smartProduction'
export interface BriefInterpretation { options:Partial<SmartOptions>; input:Partial<DesignInput>; understood:string[]; unhandled:string[] }
export function interpretBrief(raw:string):BriefInterpretation {
  const options:Partial<SmartOptions>={},input:Partial<DesignInput>={},understood:string[]=[],unhandled:string[]=[]
  const clauses=raw.toLowerCase().replace(/[×]/g,'x').split(/\n|[;!?]+|\.(?=\s|$)|,\s*(?!\d)|\s+(?:and then|also|and)\s+/).map(x=>x.trim()).filter(Boolean)
  const set=(s:string)=>{understood.push(s)}
  const led=(style:LedCreativeStyle)=>{options.ledConcept=style;options.video=true;input.creativeLed=true;input.ledStyle=style;set('LED: '+style)}
  for(const clause of clauses){
    const before=understood.length
    // Negated requests should not be silently flipped into positive generation.
    if(/\b(?:don't|dont|do not|never|avoid|no)\b/.test(clause)){
      if(/\b(?:don't|dont|do not|no)\s+(?:fly|flown|flying|hang)\b.*\b(?:pa|speaker|array|sound)\b/.test(clause)){options.paMount='ground';options.audio=true;set('Ground PA (not flown)')}
      else if(/\b(?:don't|dont|do not|no)\s+(?:move|change|reposition)\b.*\b(?:pa|audio|speaker|subs)\b/.test(clause)){options.repositionPA=false;set('Keep existing audio positions')}
      else unhandled.push(clause)
      continue
    }
    const dims=clause.match(/\b(room|venue|site|stage)\b[^\d]{0,28}(\d+(?:\.\d+)?)\s*(?:m\s*)?x\s*(\d+(?:\.\d+)?)\s*(?:m\s*)?(?:x\s*(\d+(?:\.\d+)?)\s*m?)?/)
    if(dims){
      const [,kind,w,d,h]=dims
      if(kind==='stage'){input.stageWidth=Number(w);input.stageDepth=Number(d);if(h)input.stageHeight=Number(h)}
      else{input.width=Number(w);input.depth=Number(d);if(h)input.height=Number(h)}
      set(kind+' dimensions '+[w,d,...(h?[h]:[])].join(' × ')+' m')
    }
    const ceiling=clause.match(/\b(?:ceiling|room height|venue height|site height)\s*(?:is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*m\b/)
    if(ceiling){input.height=Number(ceiling[1]);set('Venue height '+ceiling[1]+' m')}
    if(/\b(outdoors?|open air|open-air)\b/.test(clause)){input.environment='outdoor';input.structure='ground-support';set('Outdoor concept')}
    if(/\bindoors?\b/.test(clause)){input.environment='indoor';set('Indoor concept')}
    if(/\b(?:ground support|ground-support)\b/.test(clause)){input.structure='ground-support';set('Ground-support concept')}
    if(/\b(?:house truss|existing roof truss|existing trussing)\b/.test(clause)){input.structure='house';set('Existing house structure')}
    if(/\b(?:theatre|theater|banquet|cocktail|classroom|standing)\b/.test(clause)){input.layout=clause.match(/\b(theatre|theater|banquet|cocktail|classroom|standing)\b/)![1].replace('theater','theatre') as DesignInput['layout'];set('Audience layout: '+input.layout)}
    const guests=clause.match(/\b(\d+)\s*(?:guests|people|attendees|seats)\b/)
    if(guests){input.guests=Number(guests[1]);set('Audience count: '+guests[1])}
    const tables=clause.match(/\b(\d+)\s*tables\b/);if(tables){input.tables=Number(tables[1]);set('Table count: '+tables[1])}
    if(/\b(?:asymmetr(?:ic|ical)|offset|off.centre|uneven|unbalanced)\b/.test(clause)&&!/(?:led|screen|wall)/.test(clause)){options.style='asymmetric';options.lighting=true;set('Asymmetric design')}
    else if(/\b(?:symmetr(?:ic|ical)|balanced|spread (?:the )?lights)\b/.test(clause)){options.style='balanced';options.lighting=true;set('Balanced lighting')}
    else if(/\b(?:corporate|gala|conference|clean|minimal)\b/.test(clause)){options.style='corporate';options.lighting=true;set('Corporate / clean')}
    else if(/\b(?:festival|concert|rave|club|wide stage)\b/.test(clause)){options.style='festival';options.lighting=true;set('Festival / concert')}
    else if(/\b(?:technical|focused|conventional)\b/.test(clause)){options.style='technical';options.lighting=true;set('Technical design')}
    if(/\b(?:pa|speakers?|line arrays?|sound system|audio)\b/.test(clause)){
      if(/\b(?:flown|fly|flying|hang|suspend(?:ed)?)\b/.test(clause)){options.paMount='flown';options.audio=true;set('Flown PA requested — confirm frames, trim and support in inventory')}
      else if(/\b(?:ground|stack(?:ed)?)\b/.test(clause)){options.paMount='ground';options.audio=true;set('Ground PA')}
      if(/\b(?:aim|cover|coverage|calculate|optimi[sz]|position|spread|move|even)\w*\b/.test(clause)){options.audio=true;options.repositionPA=true;set('Optimise PA coverage')}
    }
    if(/\b(?:delay|delays|delay speakers|delay towers)\b/.test(clause)){options.audio=true;options.delays=true;set('Delay coverage / alignment')}
    if(/\b(?:sub|subs|subwoofers?|bass)\b/.test(clause)){
      options.audio=true;options.repositionPA=true
      options.subLayout=/\b(?:centre|center|cluster|central)\b/.test(clause)?'centre':/\b(?:spread|distributed|across|line)\b/.test(clause)?'distributed':/\b(?:left.?right|either side|both sides)\b/.test(clause)?'left-right':'auto'
      set('Sub placement: '+options.subLayout)
    }
    if(/\b(?:led|video walls?|screens?|video panels?)\b/.test(clause)){
      if(/\b(?:link|shared|canvas|map)\b/.test(clause)){options.video=true;set('Shared LED mapping')}
      if(/\b(?:columns?|towers?|pillars?|totems?)\b/.test(clause))led('columns')
      else if(/\b(?:steps?|stepped|skyline|staircase|graduated)\b/.test(clause))led('steps')
      else if(/\b(?:fan|satellites?|splayed|wraparound|wrap around)\b/.test(clause))led('fan')
      else if(/\b(?:layered|depth|multi.?plane|staggered planes)\b/.test(clause))led('depth')
      else if(/\b(?:asymmetr\w*|offset|staggered|off.centre)\b/.test(clause))led('staggered')
      else if(/\b(?:angled|wings|side screens)\b/.test(clause))led('wings')
      else if(/\b(?:portal|split|gap|negative space)\b/.test(clause))led('portal')
      else if(/\b(?:creative|unusual|different|outside the box|sculptural|interesting|design)\b/.test(clause))led('auto')
      else if(/\b(?:normal|conventional|single|standard)\b/.test(clause)){input.creativeLed=false;options.ledConcept=undefined;set('Conventional LED')}
    }
    if(/\b(?:client views|camera shots|camera views|presentation views)\b/.test(clause)){options.presentation=true;set('Client camera views')}
    if(/\b(?:join|connect|combine)\b.*\btruss\b|\btruss\b.*\b(?:join|connect|combine)\b/.test(clause)){input.joinTruss=true;input.fitTruss=true;set('Join compatible truss stock and fit spans')}
    if(before===understood.length)unhandled.push(clause)
  }
  return {options,input,understood:[...new Set(understood)],unhandled}
}
