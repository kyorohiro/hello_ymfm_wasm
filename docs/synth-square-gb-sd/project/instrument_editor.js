// SPDX-License-Identifier: BSD-3-Clause
import {instrumentObject} from './instruments.js';
import {bindKeyboardTables} from './keyboard_tables.js';
import {hex} from '../sequencer/tables.js';
import {macroAddress,legendSymbols} from './legend_tables.js';

// The original attack also contains timing and cursor state. Change only the
// selected field. Never write to the linked bank or the occurrence in the score.
export function instrumentFields(note,{profile,notes,tables}){
  const first=profile==='ffl1',third=profile==='ffl3',wave=note.ch===3,noise=note.ch===4;
  const fields=[];
  const named=first||third?[...legendSymbols(tables,profile).values()]:[];
  function add(label,key,values,format=String,mask=255){
    const macro=typeof key==='number';
    const value=macro?note.macros[key]:(note[key]??0)&mask;
    const choices=[...new Set([value,...values])].filter(Number.isInteger).sort((a,b)=>a-b);
    fields.push({label,value,choices:choices.map(id=>[id,format(id)]),set(n,id){
      if(!choices.includes(id))throw Error('Unknown '+label);
      if(macro){
        const macros=n.macros.slice();
        macros[key]=id;
        return {...n,macros};
      }
      return {...n,[key]:((n[key]??0)&~mask)|id};
    }});
  }
  function table(label,key,kind){
    // Include named tables before the first note in the score uses them.
    // Keep observed references into unnamed or shared data.
    const macro=typeof key==='number';
    const refs=first||third?notes.filter(n=>key!=='wave'||n.ch===3).map(n=>macro?n.macros[key]:n[key]):
      tables.files.filter(f=>f.kind===kind).map(f=>f.base);
    const role=macro?['volume','vibrato','duty'][key]:kind;
    for(const s of named)if(s?.role===role&&s.value!==undefined)
      refs.push(macro?s.value&63:s.base);
    add(label,key,refs,id=>{
      let address=id;
      if(macro){
        try{address=macroAddress(tables,key*64+id);}
        catch{return '#'+id+' · missing pointer';}
      }
      const file=tables.find(first||third?'driver':kind,address);
      return (macro?'#'+id+' · ':'')+hex(address)+(file?' · '+file.path.split('/').pop():'');
    });
  }
  if(first){
    add('Level','level',Array.from({length:16},(_,i)=>i));
    if(!wave)table('Duty macro',2);
    table('Volume macro',0);
    table('Vibrato macro',1);
  }else{
    if(!wave&&!noise)add('Duty','duty',[0,64,128,192],v=>['12.5%','25%','50%','75%'][v>>6],192);
    if(wave)add('Wave level',third?'level':'volume',[0,32,64,96],v=>['Off','100%','50%','25%'][v>>5],96);
    else table('Volume',third?'env':'volume','volume');
    if(noise)add('Noise key','key',Array.from({length:12},(_,i)=>i));
    else table('Vibrato',third?'mod':'vibrato','vibrato');
    add('Output','pan',third?[0,1,16,17]:[0,1,2,3],v=>v===0?'Off':v===1?'R':v===2||v===16?'L':'L + R');
  }
  if(wave)table('Wave','wave','wave');
  return fields;
}

// Sample the driver's register writes, not the APU's internal envelope.
export function traceAttack(voice,ch,midi=60){
  const r=ch*5-3,regs=new Uint8Array(48),pitch=[],level=[];
  const result={pitch,level};
  for(let t=0;t<96;t++){
    let writes;
    try{writes=t?voice.tick():voice.noteOn(midi);}
    catch(error){
      if(!t)throw error;
      return {...result,warning:'Preview ends after '+t+' PLAY calls · '+error.message};
    }
    for(const word of writes)regs[word>>8]=word&255;
    if(ch===3&&!t)result.wave=Array.from(regs.slice(32),v=>[v>>4,v&15]).flat();
    pitch.push(ch===4?regs[r+1]:regs[r+1]|(regs[r+2]&7)<<8);
    level.push(ch===3?[0,15,7.5,3.75][regs[r]>>5&3]:regs[r]>>4);
  }
  return result;
}

export function bindInstrumentEditor(root,save,change){
  let original,draft,data;
  const controls=root.querySelector('.settings'),graphs=root.querySelector('.graphs');
  const message=root.querySelector('[role=status]'),reset=root.querySelector('.reset');
  const apply=root.querySelector('.applyTables'),saveAs=root.querySelector('.save');
  const tables=bindKeyboardTables(root.querySelector('.editTables'),()=>{
    update();
    change(draft);
  });
  const instrument=()=>data.instrument(tables.copy?.attack??draft,tables.tables);
  function update(){
    apply.hidden=!tables.dirty||tables.resized;
    reset.disabled=draft===original&&!tables.dirty;
    saveAs.disabled=tables.dirty&&!tables.copy;
    for(const select of controls.querySelectorAll('select'))select.disabled=tables.dirty;
    message.textContent=tables.copy?'Preview · Save as… creates new tables and an instrument':tables.dirty?'Preview · apply shared changes or reset':draft===original?'':'Preview · play the next key or save a copy';
    draw();
  }
  apply.onclick=()=>{
    try{
      if(tables.apply()){render();change(draft);}
    }catch(e){message.textContent=e.message;}
  };
  function draw(){
    graphs.replaceChildren();
    try{
      const {pitch,level,wave,warning}=traceAttack(instrument(),draft.ch);
      if(warning)message.textContent=warning;
      function plot(name,values,min,max){
        const line=document.createElement('div');
        const lo=Math.min(...values),hi=Math.max(...values);
        line.textContent=name+' '+lo+(hi===lo?'':'–'+hi);
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 190 32');
        svg.setAttribute('preserveAspectRatio','none');
        const path=document.createElementNS(ns,'path');
        const points=values.map((v,i)=>'H'+(i*2)+'V'+(max===min?16:30-28*(v-min)/(max-min)));
        path.setAttribute('d','M0 '+points[0].split('V')[1]+points.join('')+'h2');
        svg.append(path);line.append(svg);graphs.append(line);
      }
      if(wave)plot('Wave RAM',wave.flatMap(v=>[v,v,v]),0,15);
      plot(draft.ch===4?'NR43':'Period',pitch,Math.min(...pitch),Math.max(...pitch));
      plot(draft.ch===3?'Wave level %':'Initial volume',draft.ch===3?level.map(v=>Math.round(v*100/15)):level,0,draft.ch===3?100:15);
    }catch(e){saveAs.disabled=true;message.textContent=e.message;}
  }
  function render(){
    controls.replaceChildren();graphs.replaceChildren();message.textContent='';
    tables.load(draft,data);
    if(!draft)return;
    try{
      let playable=true;
      try{data.instrument(draft).noteOn(60);}catch{playable=false;}

      for(const field of instrumentFields(draft,data)){
        const label=document.createElement('label'),select=document.createElement('select');
        label.append(field.label,select);
        for(const [id,text] of field.choices){
          const option=new Option(text,id);
          if(playable&&id!==field.value&&(['Volume','Vibrato','Wave'].includes(field.label)||field.label.endsWith(' macro'))){
            try{data.instrument(field.set(draft,id)).noteOn(60);}
            catch(e){
              option.title=e.message;
              option.text+=' · unavailable';
              option.disabled=true;
            }
          }
          select.add(option);
        }
        select.value=String(field.value);
        select.onchange=()=>{
          draft=field.set(draft,Number(select.value));
          select.blur();
          render();
          change(draft);
        };
        controls.append(label);
      }
      update();
    }catch(e){message.textContent=e.message;}
  }
  reset.onclick=()=>{draft=original;render();change(draft);};
  root.querySelector('.save').onclick=()=>{
    try{save(tables.copy?.attack??draft,tables.copy?.files);}catch(e){message.textContent=e.message;}
  };
  return {object(){
    return instrumentObject(data.profile,tables.copy?.attack??draft,tables.snapshot());
  },performance(){
    const monitor=tables.monitor();
    const voice=data.instrument(tables.copy?.attack??draft,{...tables.tables,onTableStep:monitor.onTableStep});
    return {voice,monitor};
  },get dirty(){return tables.dirty;},select(note,context){
    root.hidden=!note;
    original=draft=note;data=context;
    render();
  },get note(){return draft;}};
}
