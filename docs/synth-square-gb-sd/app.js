// SPDX-License-Identifier: BSD-3-Clause
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {counterBoundary,traceFlow,stereoWrites} from './flow.js';
import {prepareSequence,renderSequence,sequenceVgm} from './sequence_vgm.js';
import {bindComparison} from './compare_panel.js';
import {bindSequenceMonitor} from './sequence_monitor.js';
import {bindRoll} from './piano_roll.js';
import {flowPlayer,frame} from './flow_player.js';
import {assemble,toSource} from './sequence_text.js';
import {disassemble} from './sequence.js';
import {pulsePreview,previewCommands,pulsePhase} from './timing.js';
import {pulse,tablePulse,tableWave} from './instrument.js';
import {bindTableEditor} from './table_editor.js';
import {bindSequenceFiles} from './sequence_files.js';
import {bindTableFiles} from './table_files.js';
import {bindWaveEditor} from './wave_editor.js';
import {bindKeyboard} from './keyboard.js';
import {GameboyApuAudioEngine} from '../js/gameboyapuaudioengine.js';
import moduleFactory from '../generated/gameboy_apu_wasm.js';

const $=id=>document.getElementById(id);
function createMonitor(id){
  const root=$(id);
  root.append($('channelTemplate').content.cloneNode(true));
  return bindSequenceMonitor(root);
}
const flowMonitor=createMonitor('flowMonitor'),codeMonitor=createMonitor('codeMonitor');
const hex=(v,n=2)=>v.toString(16).toUpperCase().padStart(n,'0');
for(const button of document.querySelectorAll('nav button'))button.onclick=()=>{
  for(const item of document.querySelectorAll('nav button')){
    item.setAttribute('aria-pressed',String(item===button));
    $(item.dataset.panel).hidden=item!==button;
  }
  stop();
  if(button.dataset.panel==='code'){refreshCodeTables();openEditor();}
};
let tracks,worker,timer,version=0;
function clear(){
  worker?.terminate();worker=null;clearTimeout(timer);
  $('intervals').hidden=true;
  $('voice').onchange=$('interval').onchange=null;
  $('rows').replaceChildren();$('log').textContent='';
}
function inspect(intervals){
  const voice=$('voice'),interval=$('interval');
  voice.replaceChildren();
  intervals.forEach((parts,i)=>{if(parts.length)voice.add(new Option('CH'+(i+1),i));});
  if(!voice.length)return;
  $('intervals').hidden=false;
  interval.onchange=()=>{
    const ch=Number(voice.value),part=intervals[ch][interval.selectedIndex];
    $('summary').textContent=part.after+' later writes · '+((part.end-part.frame)/44.1).toFixed(2)+' ms · '+part.reason+(part.truncated?' · display truncated':'');
    $('changes').replaceChildren();
    for(const point of part.changes){
      const row=$('changes').insertRow();
      const hz=point.period==null?'—':((ch===2?65536:131072)/(2048-point.period)).toFixed(2);
      for(const cell of [(point.dt/44.1).toFixed(2)+' ms',point.period??'—',hz,['12.5%','25%','50%','75%'][point.duty]??'—',point.level])
        row.insertCell().textContent=cell;
    }
  };
  voice.onchange=()=>{
    const parts=intervals[voice.value];
    interval.replaceChildren(...parts.map(p=>new Option('#'+p.id+' · '+(p.frame/44100).toFixed(3)+' s')));
    interval.onchange();
  };
  voice.onchange();
}
function measure(){
  clear();
  const t=tracks?.get($('track').value);
  if(!t)return;
  const w=worker=new Worker('./worker.js',{type:'module'});
  $('report').textContent='Measuring…';
  function finish(message){
    if(worker!==w)return;
    clear();$('report').textContent=message;
  }
  timer=setTimeout(()=>finish('Driver timed out.'),20000);
  w.onerror=()=>finish('Driver failed to load.');
  w.onmessage=({data})=>{
    if(worker!==w)return;
    if(data.error)return finish(data.error);
    finish(data.seconds+' s · '+data.waveBytes+' Wave RAM byte writes');
    inspect(data.intervals);
    data.channels.forEach((c,i)=>{
      const row=$('rows').insertRow();
      for(const value of ['CH'+(i+1),c.triggers,c.after,i<2?c.duty:'—',c.levelWrites,i<3?c.pitch:'—',
        c.firstPitch==null?'—':(c.firstPitch/44.1).toFixed(2)+' ms'])row.insertCell().textContent=value;
    });
    $('log').textContent=data.recent.map(e=>(e.frame/44100).toFixed(5)+' s   $'+hex(e.address,4)+'   $'+hex(e.value)).join('\n');
  };
  w.postMessage({...t,seconds:Number($('seconds').value)});
}
$('track').onchange=$('seconds').onchange=measure;
$('file').onchange=async()=>{
  const ticket=++version,file=$('file').files[0];if(!file)return;
  clear();tracks=null;$('track').hidden=true;$('report').textContent='Reading…';
  try{
    const session=await gbsTracks(file);if(ticket!==version)return;
    tracks=session.tracks;
    $('track').replaceChildren(...Array.from(tracks.keys(),p=>new Option(p.slice(5),p)));
    $('track').value=session.first;$('track').hidden=false;measure();
  }catch(error){if(ticket===version)$('report').textContent=error.message;}
};
function readHex(id){
    const words=$(id).value.trim().split(/\s+/);
    if(words.some(w=>!/^([a-f\d]{2})$/i.test(w)))throw Error('Enter space-separated hex bytes.');
    return Uint8Array.from(words,w=>parseInt(w,16));
}
function decode(){
  try{
    const rows=disassemble(readHex('hex'),Number($('channel').value),$('profile').value);
    $('listing').textContent=rows.map(r=>hex(r.pc,4)+'   '+Array.from(r.data,v=>hex(v)).join(' ').padEnd(14)+r.name+' '+r.args.map(v=>'$'+hex(v)).join(' ')).join('\n');
  }catch(error){$('listing').textContent=error.message;}
}
$('hex').oninput=$('channel').onchange=$('profile').onchange=decode;decode();
let context,engine,source,codeSession,generation=0;
const clearComparison=bindComparison(compileEditor);
const roll=bindRoll($('pianoRoll'));
let held=null,transport=null;
let marked=[];
function clearMarks(){
  for(const row of marked)row.removeAttribute('aria-current');
  marked=[];
}
const resetKeys=bindKeyboard($('keys'),()=>!$('tables').hidden,playKey,stop);
function stop(){
  generation++;
  if(codeSession){
    codeSession.stop();
    codeSession=null;
  }
  if(!$('stopCode').disabled)$('codeState').textContent='Stopped';
  $('stopCode').disabled=true;
  flowMonitor.clear();codeMonitor.clear();
  transport?.stop();
  transport=null;
  roll.position(null);
  clearMarks();
  $('flowPause').disabled=true;
  $('flowPause').textContent='Pause';
  $('flowStep').disabled=$('flowPlay').disabled;
  $('flowWrites').textContent=$('flowPC').textContent='';
  source?.stop();source?.disconnect();source=null;
  if(held){
    clearTimeout(held.timer);
    for(const node of held.nodes){node.stop();node.disconnect();}
    held.instrument?.noteOff();
    held=null;
    $('keyStatus').textContent='Ready';
  }
  resetKeys();
  $('sound').textContent=$('flowSound').textContent='';
}
$('stop').onclick=stop;
function values(){$('vol').textContent=$('volume').value;$('pace').textContent=$('decay').value;}
$('volume').oninput=$('decay').oninput=values;values();
async function prepareApu(ticket){
    context??=new AudioContext();
    engine??=GameboyApuAudioEngine.create({moduleFactory,masterVolume:.22});
    const [apu]=await Promise.all([engine,context.resume()]);
    if(generation!==ticket)return;
    apu.reset();
    return apu;
}

// Schedule short, contiguous buffers. Derive every boundary from the total
// PLAY count so rounding to 44.1 kHz cannot accumulate over a long hold.

function readWaveBank(){
  const bytes=readHex('waveBank');
  if(bytes.length%16)throw Error('CH3 · enter 16 bytes per waveform');
  return bytes;
}
const waveSettings=bindWaveEditor(readWaveBank);
const firstStep=channel=>channel===3?2:pulsePhase(channel)||3;
let auditionChannel=2;
const channels=document.querySelectorAll('[data-audition]');
function selectAudition(channel){
  $('waveEditor').hidden=channel!==3;
  $('levelsGraph').hidden=$('pulseVolume').hidden=$('prediction').hidden=channel===3;
  if(channel!==auditionChannel){
    stop();
    auditionChannel=channel;
    $('firstUpdate').textContent='';
  }
  for(const button of channels)button.setAttribute('aria-pressed',String(Number(button.dataset.audition)===channel));
  const first=firstStep(channel);
  $('phaseHint').textContent='Table steps · PLAY '+[first,first+3,first+6].join(', ')+'…';
}
for(const button of channels){
  button.onclick=()=>selectAudition(Number(button.dataset.audition));
}
selectAudition(auditionChannel);

async function playKey(key){
  const channel=auditionChannel;
  const ticket=generation;
  const status=$('keyStatus');
  const session=held={nodes:new Set()};
  status.textContent='Preparing APU…';
  function fail(error){
    if(ticket!==generation)return;
    stop();
    status.textContent=error.message;
  }
  try{
    const settings=channel===3
      ?{...waveSettings(),vibrato:{address:0x5200,bytes:readHex('offsets')}}
      :tableSettings();
    const apu=await prepareApu(ticket);
    if(!apu||ticket!==generation)return;
    const first=firstStep(channel);
    const changes=[];
    let call=-1,when=context.currentTime;
    apu.writeGameboyApu(22,128);
    apu.writeGameboyApu(20,119);
    apu.writeGameboyApu(21,channel===1?0x11:channel===2?0x22:0x44);
    const instrument=session.instrument=(channel===3?tableWave:tablePulse)((reg,value)=>{
      apu.writeGameboyApu(reg,value);
      if(call+1===first)changes.push('NR'+(reg+(channel===1?10:channel===2?15:20))+'='+hex(value));
    },{...settings,channel});
    instrument.noteOn(key);
    call=0;
    function fill(){
      if(ticket!==generation)return;
      try{
        const now=context.currentTime;
        when=Math.max(when,now);
        while(when<now+.08){
          const base=frame(call);
          const buffer=context.createBuffer(2,frame(call+3)-base,44100);
          for(let i=0;i<3;i++,call++){
            instrument.step();
            if(call+1===first)$('firstUpdate').textContent='CH'+channel+' · PLAY '+first+' · '+changes.join(' → ');
            const pcm=apu.processFrames(frame(call+1)-frame(call));
            buffer.copyToChannel(pcm.left,0,frame(call)-base);
            buffer.copyToChannel(pcm.right,1,frame(call)-base);
          }
          const node=context.createBufferSource();
          node.buffer=buffer;
          node.connect(context.destination);
          session.nodes.add(node);
          node.onended=()=>{session.nodes.delete(node);node.disconnect();};
          node.start(when);
          when+=buffer.duration;
        }
        session.timer=setTimeout(fill,20);
      }catch(error){fail(error);}
    }
    status.textContent='Playing · MIDI '+key+' · CH'+channel+(channel===3?' · Wave · one octave below pulse':' · 50% duty');
    fill();
  }catch(error){fail(error);}
}

async function playBuffer(status,render,onReady){
  stop();const ticket=generation;
  try{
    status.textContent='Preparing APU…';
    const apu=await prepareApu(ticket);
    if(!apu||ticket!==generation)return;
    const trace=status===$('sound')?[]:null;
    const write=(r,v)=>{apu.writeGameboyApu(r,v);trace?.push('$'+hex(0xff10+r)+'   $'+hex(v));};
    const buffer=render(apu,write,trace);
    if(onReady)return onReady(buffer);
    source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
    source.onended=()=>{if(ticket===generation){source.disconnect();source=null;status.textContent='Ready';}};
    source.start();status.textContent='Playing';
  }catch(error){if(ticket===generation)status.textContent=error.message;}
}

$('play').onclick=()=>playBuffer($('sound'),(apu,write,trace)=>{
    write(22,128);write(20,119);write(21,34);
    const instrument=pulse(write,{duty:$('duty').selectedIndex,volume:Number($('volume').value),decay:Number($('decay').value)});
    instrument.noteOn($('key').valueAsNumber);
    const buffer=context.createBuffer(2,44100,44100);
    for(let i=0;i<44100;i+=1024){
      const pcm=apu.processFrames(Math.min(1024,44100-i));
      buffer.copyToChannel(pcm.left,0,i);buffer.copyToChannel(pcm.right,1,i);
    }
    instrument.noteOff();
    $('writes').textContent=trace.join('\n');
    return buffer;
});
window.addEventListener('pagehide',()=>{version++;clear();stop();engine?.then(a=>a.dispose(),()=>{});engine=null;context?.close();context=null;});

function tableSettings(){return {
      volume:{address:0x5100,bytes:readHex('levels')},
      vibrato:{address:0x5200,bytes:readHex('offsets')}};}
function preview(){
  clearComparison();
  const rows=$('updates');
  rows.replaceChildren();
  $('pitchSummary').textContent='';
  try{
    const {notes,tempos,changes}=previewCommands(Number($('tempo').value),readHex('fragment'));
    const {events,summary}=pulsePreview(tempos,notes,tableSettings());
    const {end,onset,loop,min,max}=summary;
    const elapsed=calls=>(calls*70224*1000/4194304).toFixed(2)+' ms';
    $('pitchSummary').textContent=[
      'First note + holds · PLAY 1–'+(end-1),
      onset===null?'No pitch shift':'First shift at PLAY '+onset+' (+'+elapsed(onset-1)+')',
      min===null?'No E4 write':'E4 offsets '+min+' to '+max,
      loop===null?'No table repeat':'Table loop '+loop+' PLAY ('+elapsed(loop)+')'
    ].join(' · ');
    let total=0;
    function add(call,label,writes){
      if(++total>256)return;
      const row=rows.insertRow();
      row.insertCell().textContent=call;
      row.insertCell().textContent=elapsed(call-1);
      const dacOff=writes.some(([r,v])=>r===7&&v<8);
      row.insertCell().textContent=dacOff?label+' · DAC off':label;
      row.insertCell().textContent=writes.map(([r,v])=>'NR'+(15+r)+'='+hex(v)).join(' → ')||'—';
    }
    for(const [i,event] of events.entries()){
      if(changes[i]!==undefined)add(event.start,'E7 '+hex(changes[i])+' · Tempo '+changes[i],[]);
      const action={14:'Continue',15:'Rest'}[notes[i]&15]??'Note';
      add(event.start,hex(notes[i])+' · '+action,event.writes);
      for(const {call,writes} of event.updates)add(call,'Table',writes);
    }
    const stalled=events.at(-1).stall;
    if(!stalled)add(events.at(-1).end,'FF · End',[[8,255],[9,7]]);
    $('previewStatus').textContent=(total>256?'First 256 rows · ':'')+
      (stalled?'E7 00 · sequence paused · 512 PLAY preview · '+
        (stalled==='waiting'?'Table updates waiting for next tick. ':'No further sequence commands. '):'')+
      'Prediction · startup writes omitted · NR24 bit 7 retriggers the pulse.';
  }catch(error){
    rows.replaceChildren();
    $('previewStatus').textContent=error.message;
  }
}
for(const id of ['levels','offsets','tempo','fragment'])$(id).oninput=preview;
preview();

function trackEditor(prefix,channel,start){
  const text=$(prefix+'Text'),raw=$(prefix+'Bytes'),button=$(prefix+'Mode');
  const format=bytes=>Array.from(bytes,n=>hex(n)).join(' ');
  text.value=toSource(readHex(raw.id),channel,start());
  function bytes(lines){
    return text.hidden?readHex(raw.id):assemble(text.value,channel,start(),lines);
  }
  function setMode(isHex){
    text.hidden=isHex;
    raw.hidden=!isHex;
    button.textContent=isHex?'Show text':'Show Hex';
  }
  button.onclick=()=>{
    try{
      const base=start();
      if(!Number.isInteger(base))throw Error('Enter a hex start address.');
      const data=bytes();
      if(text.hidden){
        // Preserve comments and user labels across an inspection-only round trip.
        const source=toSource(data,channel,base);
        let prior;
        try{prior=format(assemble(text.value,channel,base));}catch{/* Original labels may now overflow. */}
        if(prior!==format(data))text.value=source;
      }else raw.value=format(data);
      setMode(!text.hidden);
      showFlow();
    }catch(error){$('flowStatus').textContent='CH'+channel+' · '+error.message;}
  };
  raw.oninput=text.oninput=showFlow;
  return {
    bytes,
    snapshot:()=>({text:text.value,hex:text.hidden?raw.value:null}),
    restore(draft){
      text.value=draft.text;
      raw.value=draft.hex??'';
      setMode(draft.hex!==null);
    }
  };
}
const editors={
  1:trackEditor('one',1,()=>0x5300),
  2:trackEditor('flow',2,()=>/^[a-f0-9]{1,4}$/i.test($('base').value)?parseInt($('base').value,16):NaN),
  3:trackEditor('wave',3,()=>0x5400)
};
let currentFlow,flowTimeline;
function showFlow(){
  stop();
  clearComparison();
  currentFlow=null;
  $('exportStatus').textContent='';
  roll.render([]);
  $('flowExport').disabled=$('flowStep').disabled=$('flowPlay').disabled=true;
  const body=$('flowRows');
  body.replaceChildren();
  try{
    const address=$('base').value;
    if(!/^[0-9a-f]{1,4}$/i.test(address))throw Error('Enter a hex start address.');
    const tracks=[];
    function track(channel,base){
      try{
        const lines=new Map();
        const bytes=editors[channel].bytes(lines);
        tracks.push({channel,bytes,base,lines,...traceFlow(bytes,base,channel,$('profile').value)});
      }catch(error){throw Error('CH'+channel+' · '+error.message);}
    }
    track(2,parseInt(address,16));
    if($('pair').checked)track(1,0x5300);
    if($('waveOn').checked)track(3,0x5400);
    const routing=stereoWrites(...[2,1,3].map(ch=>tracks.find(t=>t.channel===ch)));
    const timeline=tracks.flatMap(track=>track.rows.map(row=>({track,row})));
    timeline.sort((a,b)=>a.row.call-b.row.call);
    for(const {track:{channel,bytes,base},row:step} of timeline.slice(0,1024)){
      const {call,pc,size,before,counter,next,period}=step;
      const row=body.insertRow();
      const data=bytes.subarray(pc-base,pc-base+size);
      const label=disassemble(data,channel)[0].name.split(' · ')[0];
      const command=label+' '+Array.from(data,v=>hex(v)).join(' ')+
        (step.op===0xe0&&channel!==3?' · $'+hex(step.volume,4)+(channel===1?' · next note':' · next volume update'):'')+
        (step.op===0xe4?' · $'+hex(step.vibrato,4):'')+
        (step.op===0xe6?' · '+['Mute','Right','Left','L + R'][step.stereo]+' · NR51=$'+hex(routing.get(step)):'');
      for(const value of [call,channel,'$'+hex(pc,4),command,period===null?'—':'$'+hex(period,3),before+' → '+counter,(step.priorSecond??'—')+' → '+(step.second??'—'),next===null?'—':'$'+hex(next,4)])
        row.insertCell().textContent=value;
    }
    roll.render(tracks);
    currentFlow=tracks;
    flowTimeline=timeline;
    $('flowExport').disabled=$('flowStep').disabled=$('flowPlay').disabled=false;
    const boundary=counterBoundary(tracks,$('profile').value);
    const summary=boundary?' · Last END at PLAY '+boundary.end+
      (boundary.resetPlay?' · Counter reset at PLAY '+boundary.resetPlay:' · Counters retained after END')+
      ' · INIT → '+boundary.initial.join(' / '):'';
    $('flowStatus').textContent=tracks.map(t=>'CH'+t.channel+' · '+t.reason+' · '+t.rows.length+' steps').join(' / ')+
      (timeline.length>1024?' · first 1024 shown':'')+summary;
  }catch(error){
    $('flowStatus').textContent=error.message;
  }
}
$('waveOn').onchange=()=>{$('waveTrack').hidden=!$('waveOn').checked;showFlow();};
$('waveBank').oninput=()=>{stop();clearComparison();};
$('waveBank').addEventListener('change',clearComparison);
$('pair').onchange=()=>{$('oneTrack').hidden=!$('pair').checked;showFlow();};
$('profile').addEventListener('change',showFlow);
$('base').oninput=showFlow;
showFlow();

$('flowStop').onclick=stop;
$('loopLab').ontoggle=()=>{if(!$('loopLab').open)stop();};
function monitor(calls,reads){
  const display=flowMonitor.start(currentFlow,calls,reads);
  const positions=new Map();
  let cursor=0;
  const rows=$('flowRows').rows;
  const viewport=$('flowRows').closest('.scroll');
  let latest=0;
  return (state,call)=>{
    display(call);
    roll.position(call);
    const end=state==='End';
    $('flowPause').disabled=end;
    $('flowPause').textContent=state==='Paused'?'Resume':'Pause';
    $('flowStep').disabled=end||state==='Playing';
    $('flowSound').textContent=state+' · PLAY '+call+' / '+(calls.length-1);
    $('flowWrites').textContent=calls[call].map(([r,v])=>'$'+hex(0xff10+r)+'='+hex(v)).join('  ')||'No register writes';
    const root=$('flowRows');
    // Account for every instruction even if animation frames were skipped.
    if(!flowTimeline[cursor]||flowTimeline[cursor].row.call>call){
      root.classList.toggle('waiting',latest!==call);
      return;
    }
    while(cursor<flowTimeline.length&&flowTimeline[cursor].row.call<=call){
      const {track,row}=flowTimeline[cursor];
      if(row.call!==latest){clearMarks();latest=row.call;}
      const element=rows[cursor++];
      if(element){element.setAttribute('aria-current','step');marked.push(element);}
      const line=track.lines.get(row.pc);
      positions.set(track.channel,'CH'+track.channel+' $'+hex(row.pc,4)+
        (line?' L'+line:' +'+(row.pc-track.base))+(row.op===255?' END':''));
    }
    root.classList.toggle('waiting',latest!==call);
    $('flowPC').textContent=[1,2,3].map(ch=>positions.get(ch)).filter(Boolean).join(' · ');
    const first=marked[0];
    if(first){
      const y=first.getBoundingClientRect().top-viewport.getBoundingClientRect().top;
      if(y<0||y+first.offsetHeight*marked.length>viewport.clientHeight)
        viewport.scrollTop+=y-viewport.clientHeight/4;
    }
  };
}
$('flowPlay').onclick=()=>startFlow(false);
$('flowStep').onclick=()=>transport?transport.step():startFlow(true);
$('flowPause').onclick=()=>{
  transport?.toggle();
};
function compileEditor(reads){
  if(!currentFlow)throw Error('Fix the sequence errors before comparing.');
  const settings=tableSettings();
  if(currentFlow.some(t=>t.channel===3))settings.wave={address:0x5500,bytes:readWaveBank()};
  return prepareSequence(currentFlow,settings,reads);
}
$('flowExport').onclick=()=>{
  if(!currentFlow)return;
  try{
    const bytes=sequenceVgm(compileEditor());
    const link=document.createElement('a');
    const name=$('sequenceName').value.trim().replace(/[^- _\p{L}\p{M}\p{N}]/gu,'_');
    link.download=(name||'sequence')+'.vgm';
    link.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    link.click();
    $('exportStatus').textContent=link.download+' · '+bytes.length+' bytes';
  }catch(error){$('exportStatus').textContent=error.message;}
};
function startFlow(singleStep){
  if(!currentFlow)return;
  let calls;
  const reads=[];
  try{calls=compileEditor(reads);}
  catch(error){$('flowSound').textContent=error.message;return;}
  playBuffer($('flowSound'),(apu,write)=>{
    const buffer=context.createBuffer(2,frame(calls.length-2),44100);
    renderSequence(calls,write,(count,offset)=>{
      const pcm=apu.processFrames(count);
      buffer.copyToChannel(pcm.left,0,offset);
      buffer.copyToChannel(pcm.right,1,offset);
    });
    return buffer;
  },buffer=>{
    transport=flowPlayer(context,buffer,calls.length-1,monitor(calls,reads));
    if(singleStep)transport.step();
    else transport.resume();
  });
}

bindTableEditor($('levels'),0x5100,readHex,preview);
bindTableEditor($('offsets'),0x5200,readHex,preview);
const codeFs=createVirtualFileSystem();
const savedTables=bindTableFiles(codeFs);
const savedSongs=bindSequenceFiles(editors,codeFs);

const codeKey='tetorica-square-gb-sd-code-v1/index.js';
const editor=$('codeText'),tableChoice=$('codeTables');
try{editor.value=localStorage.getItem(codeKey)??editor.value;}
catch{$('codeSaved').textContent='Browser storage unavailable';}
codeFs.writeText('/index.js',editor.value);
function refreshCodeTables(){
  const name=tableChoice.value;
  tableChoice.replaceChildren(new Option('Current editors',''),
    ...(savedTables?.names()??[]).map(n=>new Option(n,n)));
  if(name&&savedTables?.names().includes(name))tableChoice.value=name;
  const songs=$('codeSong'),previous=songs.value;
  songs.replaceChildren(...(savedSongs?.names()??[]).map(n=>new Option(n,n)));
  if(savedSongs?.names().includes(previous))songs.value=previous;
  $('codeSongs').hidden=!songs.value;
  updateCodeCall();
}
function loadCodeTables(name){
  if(name===undefined)return {volume:$('levels').value,vibrato:$('offsets').value,wave:$('waveBank').value};
  if(!savedTables?.names().includes(name))throw Error('Unknown table set: '+name);
  return savedTables.load(name);
}
editor.oninput=()=>{
  $('codeSaved').textContent='Unsaved';
};
$('codeSong').onchange=tableChoice.onchange=updateCodeCall;
function updateCodeCall(){
  const arg=tableChoice.value?', { set: '+JSON.stringify(tableChoice.value)+' }':'';
  $('songCall').textContent='await sd.playSequence('+JSON.stringify($('codeSong').value)+arg+');';
  $('codeCall').textContent='sd.instrument(CH2'+arg+')';
};
$('saveCode').onclick=()=>{
  try{
    codeFs.writeText('/index.js',editor.value);
    localStorage.setItem(codeKey,editor.value);
    $('codeSaved').textContent='Saved in this browser';
  }catch{$('codeSaved').textContent='Could not save in this browser';}
};
editor.onkeydown=e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault();
    $('saveCode').click();
  }
};
$('stopCode').onclick=stop;
$('runCode').onclick=async()=>{
  stop();
  const ticket=generation,sourceText=editor.value,selected=tableChoice.value||undefined;
  const status=$('codeState'),log=$('codeLog');
  log.hidden=true;log.textContent='';
  $('stopCode').disabled=false;
  status.textContent='Loading Code and APU…';
  function fail(error){
    if(ticket!==generation)return;
    stop();
    status.textContent=error.message;
  }
  try{
    const [apu,{codeHost}]=await Promise.all([prepareApu(ticket),import('./code_host.js')]);
    if(ticket!==generation)return;
    codeFs.writeText('/index.js',sourceText);
    codeSession=codeHost({apu,context,fs:codeFs,monitor:codeMonitor,load:(name=selected)=>loadCodeTables(name),
      loadSong(name){
        if(!savedSongs?.names().includes(name))throw Error('Unknown saved Sequence: '+name);
        return savedSongs.load(name);
      },
      onError:fail,
      onState:state=>{if(ticket===generation)status.textContent=state.status;},
      onLog:line=>{
        if(ticket!==generation)return;
        log.hidden=false;
        log.textContent=(log.textContent+line+'\n').slice(-8192);
      }
    });
    await codeSession.run(sourceText);
  }catch(error){fail(error);}
};

let codeTools;
async function openEditor(){
  try{
    $('codeNote').textContent='Loading JavaScript editor…';
    $('codeNote').hidden=Boolean($('codeHost').dataset.ready);
    const [{setupSynthMonacoEditor},{initializePlaygroundMonaco}]=await Promise.all([
      import('../synth/synth_monaco_editor.js'),import('../playground/playground_monaco.js?v=fm2610-code-monaco-1')
    ]);
    codeTools??=setupSynthMonacoEditor({
      textarea:editor,editorHost:$('codeHost'),editorNote:$('codeNote'),
      visible:()=>!$('code').hidden,getPath:()=>'/index.js',listFiles:()=>codeFs.list(),
      chip:'square-gb',declarationsOnly:true,onEdit:()=>editor.oninput(),run:()=>$('runCode').click(),
      initialize:options=>initializePlaygroundMonaco({
        ...options,monacoLoaderUrl:new URL('../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url).href,
        declarationFiles:['../synth-square-gb-sd/square-gb'],
        onMonacoEditorReady(info){
          options.onMonacoEditorReady(info);
          const {monaco,monacoEditor}=info;
          monacoEditor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyS,()=>$('saveCode').click());
        }
      })
    });
    if(await codeTools.load())codeTools.layout();
  }catch{
    $('codeNote').hidden=false;
    $('codeNote').textContent='Monaco unavailable. Using plain text.';
  }
}
