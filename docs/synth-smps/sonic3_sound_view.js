// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {voiceDraft} from './voice.js';
import {mountVoice} from './voice_editor.js';
import {mountPreview,previewAudio} from './voice_preview.js';
import {sequenceText} from './project.js';
import {localVoiceCount,soundPreview} from './sonic3_sounds.js';
import {stream,renderDrum} from './sonic3_player.js';
import {draw} from './dac_editor.js';
import {dacClock} from './dac.js';

const get=id=>document.getElementById(id);
export function mountSounds(song,edit,options,refresh) {
  const folder=song.folder,picker=get('s3Sound'),body=get('s3SoundBody');
  const panel=get('voicePanel'),keys=get('draftKeyboard');
  const home=panel.parentNode,after=panel.nextSibling;
  let dispose,shared;
  function close(){
    dispose?.();
    dispose=null;
    shared=null;
    panel.hidden=true;
    home.insertBefore(panel,after);
    panel.prepend(keys);
    body.replaceChildren();
  }
  function select(key) {
    edit.flushTrack();
    const draft=edit.parse();
    const local=localVoiceCount(draft);
    const items=[];
    for(let i=0;i<local;i++) items.push(['local:'+i,'Song FM · VOICE $'+hex(i)]);
    for(const k of folder.sounds.keys()) {
      const [type,id]=k.split(':');
      items.push([k,(type==='fm'?'Shared FM · VOICE $':'Shared PSG · ENV $')+hex(+id)]);
    }
    for(const [id,d] of folder.drums) items.push(['dac:'+(128+id),'DAC · $'+hex(128+id)+' · '+d.file]);
    key??=picker.value||items[0][0];
    if(!items.some(([k])=>k===key)) throw Error('Sound unavailable for editing · '+key);
    close();
    picker.replaceChildren(...items.map(([k,name])=>new Option(name,k)));
    picker.value=key;
    const [kind,index]=key.split(':'),id=Number(index);
    shared=folder.sounds.get(key);
    const hint=get('s3Scope');
    hint.textContent=shared?'Shared across songs · Save Project ZIP to keep changes':
      kind==='local'?song.path+' · Apply to include in Export S3K':'Sample preview · DAC.ini rate';
    const details=document.createElement('details'),summary=document.createElement('summary');
    const raw=document.createElement('pre');
    summary.textContent='Hex';
    details.append(summary,raw);
    function inspect(bytes) {
      if(!details.open) return;
      raw.textContent=Array.from({length:Math.ceil(bytes.length/16)},(_,i)=>
        hex(i*16,4)+'   '+Array.from(bytes.subarray(i*16,i*16+16),v=>hex(v)).join(' ')).join('\n');
    }
    if(kind==='dac') {
      const drum=folder.drums.get(id&127);
      details.ontoggle=()=>inspect(drum.bytes);
      const data=stream(drum);
      const canvas=document.createElement('canvas');
      canvas.width=1024;canvas.height=160;
      draw(canvas,data.values.subarray(1,-1));
      const button=document.createElement('button');
      let audio,timer;
      function stop(){
        clearTimeout(timer);
        audio?.close();
        audio=null;
        button.textContent='Play sample';
      }
      stop();
      button.onclick=()=>{
        if(audio) return stop();
        const dac={...data,index:0,elapsed:0,active:true};
        button.textContent='Stop sample';
        audio=previewAudio(null,{...options,makeTrack:ym=>({
          play(){},get ended(){return !dac.active;},
          render:(...args)=>renderDrum(dac,ym,...args)
        })},()=>{timer=setTimeout(stop,100+data.times.at(-1)*1000/dacClock);},
        e=>{stop();options.showError(e);});
        audio.play(1);
      };
      body.append(button,' · '+(data.times.at(-1)/dacClock).toFixed(3)+' s',canvas);
      dispose=Object.assign(stop,{stop});
    } else if(kind==='psg') {
      const values=shared.draft;
      details.ontoggle=()=>inspect(values);
      const grid=document.createElement('div');
      grid.className='line';
      for(const [i,v] of values.entries()) {
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='number';input.min=0;input.max=127;input.value=v;
        input.onchange=()=>{
          if(input.value && input.validity.valid) values[i]=input.valueAsNumber;
          input.value=values[i];
          inspect(values);
          refresh();
          preview.refresh();
        };
        label.append(String(i+1)+' ',input);
        grid.append(label);
      }
      body.append('Attenuation by update · fixed control $'+hex(shared.control),grid);
      const preview=mountPreview(body,null,{...options,psg:{noteCount:(0xb30-0xa88)/2},
        makeTrack:write=>soundPreview(folder,values,write,id)});
      dispose=Object.assign(()=>preview.dispose(),{stop:preview.stop});
    } else {
      const start=draft.voice-draft.base+25*id;
      const bytes=shared?.draft??draft.bytes.subarray(start,start+25);
      const voice=voiceDraft(Array.from(bytes,v=>hex(v)).join(' '),true);
      body.append(panel);
      panel.hidden=false;
      details.ontoggle=()=>inspect(bytes);
      function changed(){
        bytes.set(voice.bytes);
        inspect(bytes);
        if(!shared) edit.text=sequenceText(draft.bytes,draft.base);
        refresh();
      }
      dispose=mountVoice(panel,voice,changed,{...options,makeTrack:write=>soundPreview(folder,voice.bytes,write)});
      const flags=document.createElement('div');
      flags.className='line';
      flags.append('Apply track attenuation to');
      for(let i=0;i<4;i++) {
        const label=document.createElement('label'),box=document.createElement('input');
        box.type='checkbox';
        box.checked=!!(bytes[21+i]&128);
        box.onchange=()=>{
          voice.bytes[21+i]=(voice.bytes[21+i]&127)|(box.checked?128:0);
          changed();
        };
        label.append(box,' OP'+(i+1));
        flags.append(label);
      }
      body.append(flags);
    }
    body.append(details);
  }
  picker.onchange=()=>{try {select(picker.value);refresh();}catch(e){options.showError(e);}};
  return {select,close,stop:()=>dispose?.stop(),get shared(){return shared;}};
}
