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

// Plot only the editable offsets, before any driver loop or hold command.
function plotOffsets(canvas,values) {
  const ctx=canvas.getContext('2d'),{width,height}=canvas;
  const center=height/2,step=width/values.length;
  const scale=(center-8)/Math.max(4,...values.map(Math.abs));
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle='#496175';
  ctx.fillRect(0,center,width,1);
  values.forEach((offset,i)=>{
    ctx.fillStyle=offset<0?'#ffbf80':'#81dacb';
    ctx.fillRect(i*step+2,center,step-4,-offset*scale||1);
  });
  canvas.setAttribute('aria-label','Pitch offsets '+values.join(', '));
}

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
    const local=localVoiceCount(draft,folder);
    const items=[];
    for(let i=0;i<local;i++) items.push(['local:'+i,'Song FM · VOICE $'+hex(i)]);
    for(const k of folder.sounds.keys()) {
      if(k.startsWith('dac:')) continue;
      if(k==='mod') {
        for(const {id} of folder.sounds.get(k).runs) items.push(['mod:'+id,'Shared modulation · $'+hex(id)]);
        continue;
      }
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
    shared=folder.sounds.get(kind==='mod'?'mod':key);
    const hint=get('s3Scope');
    hint.textContent=shared?'Shared across songs · Save Project ZIP to keep changes':
      song.path+' · Apply to include in Export S3K';
    if(kind==='local') {
      const copies=[...folder.songs.values()].filter(s=>s.path!==song.path && s.bankId===song.bankId && s.voice===song.voice);
      if(copies.length) hint.textContent+=' · Separate copy in '+copies.map(s=>s.path).join(', ');
    }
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
      hint.textContent='Shared drum $'+hex(id)+' · Other drum IDs keep their samples · Save Project ZIP';
      const sound=shared;
      details.ontoggle=()=>inspect(sound.preview().bytes);
      let data;
      const line=document.createElement('div');
      line.className='line';
      const source=document.createElement('select'),rate=document.createElement('input');
      const upload=document.createElement('input'),info=document.createElement('output');
      source.setAttribute('aria-label','DAC sample');
      rate.setAttribute('aria-label','DAC rate');
      rate.type='number';rate.min=0;rate.max=255;rate.step=1;
      upload.type='file';
      upload.accept='.bin,.dpcm';
      upload.setAttribute('aria-label','Import raw DPCM');
      const speed=document.createElement('input');
      speed.type='range';speed.min=0;speed.max=255;
      speed.setAttribute('aria-label','DAC playback speed');
      line.append('Sample ',source,' Rate ',rate,' Slow ',speed,' Fast ',info);
      const load=document.createElement('label');
      load.append('Replace with raw DPCM ',upload);
      const showRate=()=>{
        stop();
        const delay=sound.draft[1]||256;
        speed.value=256-delay;
        const size=sound.preview().bytes.length;
        // One high + low pair per 271 + 26*delay cycles after startup.
        const pair=271+26*delay;
        const seconds=(size*pair+447)/dacClock;
        info.textContent='$'+hex(sound.draft[1])+' · ≈'+Math.round(2*dacClock/pair)+' Hz · '+seconds.toFixed(3)+' s · '+size+' bytes';
      };
      const update=()=>{
        stop();
        const drum=sound.preview();
        source.replaceChildren(...Array.from(sound.files.values(),i=>new Option(sound.fileName(i),i)));
        if(!sound.draft[0]) source.add(new Option('Custom DPCM',0));
        source.value=sound.draft[0];
        rate.value=drum.rate;
        data=stream(drum);
        draw(canvas,data.values.subarray(1,-1));
        inspect(drum.bytes);
        showRate();
      };
      source.onchange=()=>{upload.value="";sound.assign(Number(source.value));update();refresh();};
      rate.oninput=()=>{
        if(rate.value && rate.validity.valid) {
          sound.draft[1]=rate.valueAsNumber;
          showRate();
          refresh();
        }
      };
      rate.onblur=()=>{rate.value=sound.draft[1];};
      speed.oninput=()=>{
        rate.value=(256-speed.valueAsNumber)&255;
        rate.oninput();
      };
      upload.onchange=async()=>{
        const file=upload.files[0];
        if(!file) return;
        try {
          if(!file.size || file.size>65535 || !/\.(bin|dpcm)$/i.test(file.name))
            throw Error('Choose a raw .bin or .dpcm file of 1–65535 bytes.');
          const bytes=new Uint8Array(await file.arrayBuffer());
          if(!upload.isConnected || upload.files[0]!==file) return;
          sound.replace(bytes);
          update();
          refresh();
        } catch(error) { if(upload.isConnected) refresh(error); }
      };
      const canvas=document.createElement('canvas');
      canvas.width=1024;canvas.height=160;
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
        data=stream(sound.preview());
        const dac={...data,index:0,elapsed:0,active:true};
        button.textContent='Stop sample';
        audio=previewAudio(null,{...options,makeTrack:ym=>({
          play(){},get ended(){return !dac.active;},
          render:(...args)=>renderDrum(dac,ym,...args)
        })},()=>{timer=setTimeout(stop,100+data.times.at(-1)*1000/dacClock);},
        e=>{stop();options.showError(e);});
        audio.play(1);
      };
      update();
      body.append(line,button,' Higher rate values slow playback. 0 is slowest.',canvas,load);
      dispose=Object.assign(stop,{stop});
    } else if(kind==='psg' || kind==='mod') {
      const mod=shared.runs?.find(r=>r.id===id);
      const values=mod?shared.draft.subarray(mod.start,mod.start+mod.length):shared.draft;
      const display=v=>mod?v<<24>>24:v;
      const plot=document.createElement('canvas');
      function redraw(){if(mod) plotOffsets(plot,Array.from(values,display));}
      details.ontoggle=()=>inspect(values);
      const grid=document.createElement('div');
      grid.className='line';
      for(const [i,v] of values.entries()) {
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='number';input.min=mod?-123:0;input.max=127;input.value=display(v);
        input.setAttribute('aria-label','Step '+(i+1));
        input.onchange=()=>{
          if(input.value && input.validity.valid) values[i]=input.valueAsNumber;
          input.value=display(values[i]);
          inspect(values);
          redraw();
          refresh();
          preview?.refresh();
        };
        label.append(String(i+1)+' ',input);
        grid.append(label);
      }
      if(mod) {
        hint.textContent='Apply shared updates the whole modulation table · Save Project ZIP';
        plot.width=800;
        plot.height=160;
        redraw();
        body.append('Signed pitch offsets · fixed control $'+hex(mod.control),plot,grid);
        if(id<=2) body.append('$01 starts at step 2 of $02. Changes to shared steps affect both.');
      } else body.append('Attenuation by update · fixed control $'+hex(shared.control),grid);
      const preview=mod?null:mountPreview(body,null,{...options,psg:{noteCount:(0xb30-0xa88)/2},
        makeTrack:write=>soundPreview(folder,values,write,id)});
      if(preview) dispose=Object.assign(()=>preview.dispose(),{stop:preview.stop});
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
