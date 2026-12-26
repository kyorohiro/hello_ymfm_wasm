// SPDX-License-Identifier: BSD-3-Clause
import {bindMixer,createChannelApu} from './chip_output.js';
import {bindChip} from './chip.js';
import {localProjects} from './project/storage.js';
import {bindTransport,positionLabel,tickLabel} from './transport.js';
import {bindProject} from './project/view.js';
import {bindSequenceView} from './sequencer/view.js';
import {bindGbsListing} from './analyzer/gbs_listing.js';
import {streamPlayer,streamGbs,streamLabel} from './stream_player.js';
import {bindPerformance,createPerformanceKeys} from './keyboard_view.js';
import {bindReference} from './sequencer/reference_view.js';
import {runLegendApu} from './driver/legend_apu.js';
import {auditionNote,streamApu} from './driver/apu.js';
import {createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {registerSnapshot,gbsCursor,renderWindow} from './analyzer/gbs_playback.js';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {flowPlayer} from './flow_player.js';
import {bindSequenceMonitor} from './sequence_monitor.js';
import {GameboyApuAudioEngine} from '../js/gameboyapuaudioengine.js';
import moduleFactory from '../generated/gameboy_apu_wasm.js';

const $=id=>document.getElementById(id);
function createMonitor(id){
  const root=$(id);
  root.append($('channelTemplate').content.cloneNode(true));
  return bindSequenceMonitor(root,id==='gbsMonitor');
}
const hex=(v,n=2)=>v.toString(16).toUpperCase().padStart(n,'0');

let context,generation=0,profile,attacks,playCall;
const engines=[];
let wasm;
function disposeEngines(){
  for(const engine of engines.splice(0))engine?.then(apu=>apu.dispose(),()=>{});
}
const mixer=bindMixer(disposeEngines);
function stop(){
  sequenceView.release();
  generation++;
  resetGbs();
}
async function prepareApu(ticket,current=()=>true,streaming=false){
    if(!context){context=new AudioContext();mixer.connect(context);}
    // Audition resets its engine while a stream may still be in progress.
    const engine=engines[Number(streaming)]??=createChannelApu(()=>
      GameboyApuAudioEngine.create({moduleFactory:options=>wasm??=moduleFactory(options)}),mixer.live);
    const [apu]=await Promise.all([engine,context.resume()]);
    if(generation!==ticket||!current()||engines[Number(streaming)]!==engine)return;
    apu.reset(mixer.muted);
    return apu;
}
async function audio(current,streaming){
  const apu=await prepareApu(generation,current,streaming);
  if(apu)return {apu,context};
}
const shortcuts=createPerformanceKeys();
const chip=bindChip($('gbsChip'),current=>audio(current,2),shortcuts);
const project=bindProject(stop,audio,restoreAnalyzer,await localProjects());
const gbsMonitor=createMonitor('gbsMonitor');
let session,measuredKey,worker,timer,version=0,modelTrace,gbsTrace,gbsPlayer;
const reference=bindReference($('gbsReference'));
const keyboard=bindPerformance($('gbsKeyboard'),{chip,audio,shortcuts,driver(direct){
  if(direct)return {profile};
  const {bytes,track}=session.tracks.get($('track').value);
  return {profile,notes:sequenceView.attacks()??attacks??[],call:playCall,
    channel:sequenceView.channel(),selected:sequenceView.selected(),
    preview:(note,midi)=>['ffl1','ffl3'].includes(profile)?
      runLegendApu(bytes,track,profile,180,{preview:{note,midi}}):
      {ticks:Array.from({length:180},auditionNote(bytes,profile,sequenceView.programs()?.patches,note,midi))}};
}});
const transport=bindTransport($('transport'),'gbs',chip,keyboard);
function resetGbs(){
  keyboard.release();playCall=null;
  gbsPlayer?.stop();
  gbsPlayer=null;
  gbsMonitor.clear();listing.position(null);sequenceView.position(null);
  transport('Stopped');
}
const sequenceView=bindSequenceView(stop,(sequence,bytes,frames)=>{
  const hidden=$('gbsListing').hidden;
  listing.load(sequence,bytes,frames);
  $('gbsListing').hidden=hidden;
},async current=>{
  const apu=await prepareApu(generation,current);
  if(apu)return {apu,context};
},shortcuts);
const listing=bindGbsListing(call=>startGbs(false,call));
const views=Array.from($('views').querySelectorAll('button'));
function showView(id){
  const fromNote=!$('sequenceView').hidden&&sequenceView.selected();
  const fromChip=!$('gbsChip').hidden;
  keyboard.release();
  chip.release();
  sequenceView.release();
  for(const button of views){
    const panel=button.getAttribute('aria-controls');
    button.setAttribute('aria-pressed',String(panel===id));
    $(panel).hidden=panel!==id;
  }
  if(id==='gbsReference')reference(profile,sequenceView.channel());
  if(id==='gbsKeyboard')keyboard.show(fromChip?true:fromNote?false:undefined);
  if(id==='gbsChip')chip.show();
  if(id==='sequenceView')sequenceView.show();
  if(id==='gbsListing')listing.refresh();
}
for(const button of views)button.onclick=()=>showView(button.getAttribute('aria-controls'));
async function startGbs(step,from=0){
  stop();
  const ticket=generation;
  if(!gbsTrace)return;
  transport('Loading','Loading audio…');
  try{
    // Unlock audio within the user gesture, then give the status a paint
    // before compiling a copy or rendering the selected window.
    const unlimited=$('seconds').value==='unlimited';
    const apu=await prepareApu(ticket,undefined,unlimited);
    if(ticket!==generation)return;
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    if(ticket!==generation)return;
    chip.output(context);
    const preview=sequenceView.preview();
    if(unlimited){
      const {bytes,track}=session.tracks.get($('track').value);
      const next=preview||$('driverSource').value==='model'
        ?streamApu(bytes,track,profile,preview?sequenceView.programs():undefined)
        :streamGbs(createGbsDriver(bytes,track));
      const values=[],last=[];
      const player=gbsPlayer=streamPlayer(context,apu,next,
        t=>registerSnapshot(values,t.words,t.call?3:0,last),(state,t)=>{
          const pos=t.call<gbsTrace.frames.length-1?t.call:null;
          playCall=t.call;listing.position(pos);sequenceView.position(pos);
          chip.update(t.view);
          transport(state,streamLabel(state,t));
          gbsMonitor.paint(t.view,t.call,t.call?'PLAY '+t.call:'INIT');
          if(state==='End')gbsPlayer=null;
        },error=>{resetGbs();transport('Error',error.message);});
      if(from)await player.seek(from);
      if(ticket===generation)step?player.step():player.resume();
      return;
    }
    const trace=preview??($('driverSource').value==='model'?modelTrace:gbsTrace);
    const {frames}=trace;
    const buffer=context.createBuffer(apu.outputs,frames.at(-1),44100);
    if(!await renderWindow(trace,apu,buffer,()=>ticket===generation,fraction=>{
      transport('Loading','Rendering audio… '+Math.floor(fraction*100)+'%');
    })||ticket!==generation)return;
    const cursor=gbsCursor(trace);
    gbsPlayer=flowPlayer(context,buffer,frames.length,(state,call)=>{
      const i=call-1;
      const tick=tickLabel(frames,i);
      playCall=i;listing.position(i);sequenceView.position(i);
      const snapshot=cursor(i);
      chip.update(snapshot);gbsMonitor.paint(snapshot,i,tick);
      transport(state,positionLabel(trace,state,i));
      if(state==='End')gbsPlayer=null;
    },i=>frames[i]);
    if(step)gbsPlayer.step();
    else gbsPlayer.resume(from);
  }catch(error){
    if(ticket!==generation)return;
    resetGbs();
    transport('Error',error.message);
  }
}
$('driverSource').onchange=stop;
$('gbsPlay').onclick=()=>startGbs(false);
$('gbsStep').onclick=()=>{keyboard.release();if(gbsPlayer)gbsPlayer.step();else startGbs(true);};
$('gbsPause').onclick=()=>{sequenceView.release();gbsPlayer?.toggle();};
$('gbsStop').onclick=()=>stop();
function clear(){
  if(gbsTrace)stop();
  chip.clear();listing.clear();sequenceView.load(null);
  modelTrace=gbsTrace=null;$('gbsControls').hidden=true;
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
  const key=$('track').value;
  const t=session?.tracks.get(key);
  if(!t)return;
  const w=worker=new Worker(new URL('./analyzer/worker.js',import.meta.url),{type:'module'});
  const entry=session.projects.get(t.bytes);
  const createProject=!entry,unlimited=$('seconds').value==='unlimited';
  const name=key.slice(5).replace(/ #\d+$/,'').split('/').pop();
  $('report').textContent=createProject?'Checking driver and importing tracks…':'Measuring…';
  function finish(message){
    if(worker!==w)return;
    clear();$('report').textContent=message;
  }
  timer=setTimeout(()=>finish('Driver timed out.'),20000);
  w.onerror=()=>finish('Driver failed to load.');
  w.onmessage=({data})=>{
    if(worker!==w)return;
    if(data.error)return finish(data.error);
    profile=data.sequence?.profile;attacks=data.notes;
    finish((unlimited?'Unlimited playback · analysis limited to ':'')+data.seconds+' s · '+data.waveBytes+' Wave RAM byte writes');
    gbsTrace=data.trace;measuredKey=key;
    transport('Ready');
    modelTrace=data.model;
    $('driverChoice').hidden=!modelTrace;
    if(!modelTrace)$('driverSource').value='gbs';
    $('fetchCheck').textContent=data.fetchCheck??'';
    const listingOnly=data.sequence?.listingOnly;
    $('verificationScope').textContent='Tetorica playback is available when command positions and APU writes match for this window.';
    if(data.sequence&&!listingOnly)sequenceView.load({sequence:data.sequence,notes:data.notes,reads:data.reads,digest:data.digest,hasModel:!!modelTrace,frames:gbsTrace.frames,seconds:data.seconds,track:t.track,bytes:t.bytes,end:gbsTrace.frames.length-1});
    listing.load(data.sequence,t.bytes,gbsTrace.frames);
    $('gbsControls').hidden=false;
    for(const button of views){
      const id=button.getAttribute('aria-controls');
      button.hidden=id==='sequenceView'?(!data.sequence||!!listingOnly):
        ['gbsListing','verification','gbsReference'].includes(id)&&!data.sequence;
    }
    showView(listingOnly?'gbsListing':data.sequence?'sequenceView':'channels');
    inspect(data.intervals);
    data.channels.forEach((c,i)=>{
      const row=$('rows').insertRow();
      for(const value of ['CH'+(i+1),c.triggers,c.after,i<2?c.duty:'—',c.levelWrites,i<3?c.pitch:'—',
        c.firstPitch==null?'—':(c.firstPitch/44.1).toFixed(2)+' ms'])row.insertCell().textContent=value;
    });
    $('log').textContent=data.recent.map(e=>(e.frame/44100).toFixed(5)+' s   $'+hex(e.address,4)+'   $'+hex(e.value)).join('\n');
    if(data.project){
      const source={session,key,track:t.track};
      session.projects.set(t.bytes,project.importGbs(data.project,name,source));
    }else if(!data.model){
      $('report').textContent+=' · Analyzer only. Project unchanged.';
    }else if(data.importError){
      $('report').textContent+=' · Import failed: '+data.importError;
    }else if(entry){
      entry.source.key=key;
    }
  };
  w.postMessage({...t,createProject,seconds:unlimited?120:Number($('seconds').value)});
}
function loadTracks(next,key){
  session=next;
  $('track').replaceChildren(...Array.from(session.tracks.keys(),p=>new Option(p.slice(5),p)));
  $('track').value=key;$('track').hidden=false;measure();
}
function restoreAnalyzer(source){
  version++;
  if(source&&source.session===session&&source.key===measuredKey&&gbsTrace)return;
  clear();session=null;$('track').hidden=true;
  $('track').replaceChildren();
  $('report').textContent='Import a GBS or ZIP to inspect the original driver.';
  if(source)loadTracks(source.session,source.key);
}
$('track').onchange=()=>{
  const key=$('track').value;
  const entry=session.projects.get(session.tracks.get(key).bytes);
  if(entry&&entry.id!==$('projectSelect').selectedIndex){
    entry.source.key=key;
    project.activate(entry);
  }else measure();
};
$('seconds').onchange=measure;
$('openGBS').onclick=$('importGBS').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  $('file').value='';
  const ticket=++version;
  project.analyze();clear();session=null;$('track').hidden=true;$('report').textContent='Reading…';
  try{
    const next=await gbsTracks(file);if(ticket!==version)return;
    next.projects=new Map();
    loadTracks(next,next.first);
  }catch(error){if(ticket===version)$('report').textContent=error.message;}
};
window.addEventListener('pagehide',()=>{
  version++;
  project.stop();
  clear();
  disposeEngines();
  context?.close();
  context=null;
});
window.addEventListener('pageshow',event=>{
  if(event.persisted&&session)measure();
});

project.resume();
