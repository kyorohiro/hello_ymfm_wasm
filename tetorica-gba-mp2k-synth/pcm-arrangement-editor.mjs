// SPDX-License-Identifier: BSD-3-Clause

// The two range controls describe one backward jump between pattern calls.
// Leave complex hand-written control flow intact when editing other steps.
function loopPair(order) {
  const jumps=order.flatMap((step,i)=>Object.hasOwn(step,'jump')?[i]:[]);
  if (!jumps.length) return null;
  const end=jumps[0],start=order.findIndex(step=>step.label===order[end].jump);
  if (jumps.length!==1 || start<0 || start>=end || !order[start+1]?.call || !order[end-1]?.call) return undefined;
  return {start,end};
}
export function setupArrangementEditor(commit,showError) {
  const el=id=>document.getElementById('arr-'+id);
  const pattern=el('pattern'),order=el('order'),from=el('from'),to=el('to');
  let song;
  function options(select,items,value) {
    select.replaceChildren(...items.map(([key,label])=>new Option(label,String(key))));
    if (items.some(([key])=>String(key)===String(value))) select.value=value;
  }
  function selection() {
    const i=order.selectedIndex,step=song.order[i],call=step && Object.hasOwn(step,'call');
    el('repeat').value=step?.repeat ?? 1;
    el('repeat').disabled=el('count').disabled=el('remove').disabled=!call;
    el('up').disabled=!call || !song.order[i-1]?.call;
    el('down').disabled=!call || !song.order[i+1]?.call;
  }
  const phrase=data=>data.order ? data.patterns[pattern.value] : data;
  function tempoFields() {
    const entry=phrase(song)?.tempos?.[el('tempo').value];
    el('tempo-tick').value=entry?.tick ?? 0;
    el('tempo-bpm').value=entry?.bpm ?? song.bpm ?? 120;
    el('set-tempo').textContent=entry?'Update':'Add';
    el('del-tempo').disabled=!entry;
  }
  function loadTiming(selected='') {
    const part=phrase(song);
    el('timing').disabled=!part;
    el('timing-name').textContent=song.order?'Pattern timing · '+pattern.value:'Song timing';
    el('end').value=part?.endTick ?? '';
    const rows=(part?.tempos ?? []).map(({tick,bpm},i)=>[i,tick+' · '+bpm+' BPM']);
    options(el('tempo'),[['','New change…'],...rows],selected);
    tempoFields();
  }
  function editTiming(action) {
    const draft=structuredClone(song),part=phrase(draft);
    let selected=el('tempo').value;
    if (action==='bpm') draft.bpm=el('bpm').valueAsNumber;
    else if (action==='set-end') {
      if (el('end').validity.badInput) throw Error('Enter a whole end tick or leave it blank for Auto.');
      if (el('end').value==='') delete part.endTick;
      else part.endTick=el('end').valueAsNumber;
    } else {
      const tempos=part.tempos ??= [];
      if (action==='del-tempo') {tempos.splice(Number(selected),1);selected='';}
      else {
        const entry={tick:el('tempo-tick').valueAsNumber,bpm:el('tempo-bpm').valueAsNumber};
        if (tempos.some((e,i)=>String(i)!==selected && e.tick===entry.tick))
          throw Error('A tempo change already exists at this tick.');
        if (selected==='') tempos.push(entry);
        else tempos[Number(selected)]=entry;
        tempos.sort((a,b)=>a.tick-b.tick);
        selected=tempos.indexOf(entry);
      }
    }
    commit(draft,pattern.value);
    song=draft;
    loadTiming(selected);
  }
  for (const action of ['bpm','set-end','set-tempo','del-tempo']) {
    const apply=()=>{try {editTiming(action);} catch(error) {
      if (action==='bpm') el('bpm').value=song.bpm ?? 120;
      showError(error.message);
    }};
    if (action==='bpm') el(action).onchange=apply;
    else el(action).onclick=apply;
  }
  el('tempo').onchange=tempoFields;
  pattern.onchange=()=>loadTiming();
  function load(data,preferred=pattern.value,index=order.selectedIndex) {
    song=data;
    el('fields').disabled=!song;
    el('order-controls').hidden=!song?.order;
    el('bpm').disabled=!song;
    el('bpm').value=song ? song.bpm ?? 120 : '';
    if (!song) return;
    if (!song.order) {loadTiming();return;}
    options(pattern,Object.keys(song.patterns).map(name=>[name,name]),preferred);
    loadTiming();
    el('add').disabled=!pattern.options.length;
    const calls=[];
    const steps=song.order.map((step,i)=>{
      if (Object.hasOwn(step,'call')) {
        const label=(i+1)+'. '+step.call+(step.repeat>1?' ×'+step.repeat:'');
        calls.push([i,label]);
        return [i,label];
      }
      return [i,(i+1)+'. '+(step.end?'End':step.label?'Label '+step.label:'Jump '+step.jump)];
    });
    options(order,steps,index);
    const pair=loopPair(song.order);
    options(from,calls,pair ? pair.start+1 : calls[0]?.[0]);
    options(to,calls,pair ? pair.end-1 : calls.at(-1)?.[0]);
    el('clear').disabled=!pair;
    from.disabled=to.disabled=el('loop').disabled=!calls.length || pair===undefined;
    selection();
  }
  order.onchange=selection;
  function change(action) {
    const draft=structuredClone(song);
    let name=pattern.value,i=order.selectedIndex;
    if (action==='new') {
      name=el('name').value.trim();
      if (!name) throw Error('Enter a pattern name.');
      if (!draft.order) {
        const original=name==='Main'?'Original':'Main';
        const first={};
        for (const key of ['tracks','tempos','endTick']) {
          if (Object.hasOwn(draft,key)) {first[key]=draft[key];delete draft[key];}
        }
        draft.patterns={[original]:first};draft.order=[{call:original}];
      }
      if (Object.hasOwn(draft.patterns,name)) throw Error('Pattern name already exists.');
      const source=draft.patterns[pattern.value] ?? Object.values(draft.patterns)[0];
      const tracks=source?.tracks.map(({channel,bank,program})=>({channel,bank,program,notes:[]})) ?? [];
      draft.patterns={...draft.patterns,[name]:{tracks:tracks.length?tracks:[{channel:0,notes:[]}]}};
    } else if (action==='add') {
      i=i<0?0:i+(draft.order[i].end || draft.order[i].jump ? 0:1);
      draft.order.splice(i,0,{call:name});
    } else if (action==='up' || action==='down') {
      const target=i+(action==='up'?-1:1);
      [draft.order[i],draft.order[target]]=[draft.order[target],draft.order[i]];
      i=target;
    } else if (action==='remove') {
      draft.order.splice(i,1);
      i=Math.min(i,draft.order.length-1);
    } else if (action==='count') {
      draft.order[i].repeat=el('repeat').valueAsNumber;
    } else {
      const pair=loopPair(draft.order);
      const first=draft.order[Number(from.value)],last=draft.order[Number(to.value)];
      if (action==='loop' && Number(from.value)>Number(to.value)) throw Error('Loop start must precede or equal its end.');
      const label=pair ? draft.order[pair.start].label : null;
      if (pair) {draft.order.splice(pair.end,1);draft.order.splice(pair.start,1);}
      if (action==='loop') {
        let next=label ?? 'loop',suffix=1;
        while (draft.order.some(step=>step.label===next)) next='loop'+suffix++;
        const lastIndex=draft.order.indexOf(last);
        if (draft.order.some((step,j)=>step.end && j<=lastIndex)) throw Error('Loop range must come before End.');
        draft.order.splice(draft.order.indexOf(first),0,{label:next});
        draft.order.splice(draft.order.indexOf(last)+1,0,{jump:next});
      }
    }
    commit(draft,action==='new'?name:undefined);
    load(draft,name,i);
    if (action==='new') el('name').value='';
  }
  for (const action of ['new','add','up','down','remove','count','loop','clear']) {
    el(action).onclick=()=>{try {change(action);} catch(error) {showError(error.message);}};
  }
  return load;
}
