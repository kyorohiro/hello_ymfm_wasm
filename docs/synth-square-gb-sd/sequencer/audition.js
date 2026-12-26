// SPDX-License-Identifier: BSD-3-Clause
import {chipOutput} from '../chip_output.js';
import {frame} from '../flow_player.js';
import {auditionNote} from '../driver/apu.js';
import {hex} from './tables.js';

export function renderNote(context,apu,ticks){
  const buffer=context.createBuffer(apu.outputs,frame(ticks.length),44100);
  for(let i=0;i<ticks.length;i++){
    for(const word of ticks[i])apu.writeGameboyApu(word>>8,word&255);
    apu.render(buffer,frame(i+1)-frame(i),frame(i));
  }
  return buffer;
}

export function bindAudition(audio,shortcuts,project){
  const $=id=>document.getElementById(id);
  const field=name=>$((project?'project':'sd')+name);
  const box=field('Audition'),choice=field('Occurrence'),status=field('KeyStatus');
  const transport=$(project?'projectTransport':'transport');
  let session,notes=[],data,parts;
  function release(){
    const old=session;
    session=null;
    if(old?.node){
      old.node.onended=null;
      old.node.stop();
      old.node.disconnect();
    }
    reset();
    status.textContent='';
  }
  function close(){
    release();
    box.hidden=true;
    if(project)field('Limit').textContent='';
    notes=[];data=parts=null;
  }
  function describe(){
    release();
    if(project)field('Limit').textContent='';
    const n=notes[choice.selectedIndex];
    if(!n)return;
    if(project)return project.describe(field('Settings'),n);
    const source=n.ch===3?'Wave '+(n.wave===undefined?'—':hex(n.wave))+' · NR32 '+hex(n.volume,2):
      'Duty '+['12.5','25','50','75'][n.duty>>6]+'% · Volume '+hex(n.volume);
    field('Settings').textContent='CH'+n.ch+' '+hex(n.address)+' · '+source+' · Vibrato '+hex(n.vibrato);
  }
  choice.onchange=()=>{
    describe();
    choice.blur();
  };
  field('Close').onclick=close;
  function select(occurrences,call,input,copy){
    close();
    box.hidden=false;
    data=input;parts=copy;notes=occurrences;
    choice.replaceChildren(...notes.map(n=>new Option('PLAY '+n.call)));
    if(project) $('saveInstrument').disabled=!notes.length;
    if(!notes.length){
      field('Settings').textContent='No attack at this line in the selected window.';
      choice.hidden=true;
      return;
    }
    choice.hidden=false;
    choice.selectedIndex=Math.max(0,notes.findLastIndex(n=>n.call<=call));
    describe();
  }
  const visible=()=>!box.closest('[hidden]')&&notes.length&&(project?!$('project').hidden:
    !$('trace').hidden&&!$('sdTables').hidden&&!$('sequenceView').hidden);
  const reset=shortcuts.bind(visible,async midi=>{
    const current=session={};
    try{
      if(['Playing','Loading'].includes(transport.dataset.state))throw Error('Pause or stop playback first.');
      const note=notes[choice.selectedIndex];
      const {ticks,limit}=project?project.preview(note,midi):{
        ticks:Array.from({length:180},auditionNote(data.bytes,data.sequence.profile,parts?.patches,note,midi))
      };
      if(project)field('Limit').textContent=limit?'Preview limited to '+ticks.length+' ticks · '+limit:'';
      const prepared=await audio(()=>session===current);
      if(session!==current||!prepared)return;
      const {context,apu}=prepared;
      // Finite single-note preview. The original score never advances here.
      const buffer=renderNote(context,apu,ticks);
      const node=current.node=context.createBufferSource();
      node.buffer=buffer;
      node.connect(chipOutput(context));
      node.onended=()=>{if(session===current)release();};
      node.start();
      status.textContent='MIDI '+midi;
    }catch(error){
      if(session===current){release();status.textContent=error.message;}
    }
  },release);
  return {select,release,close,selected:()=>notes[choice.selectedIndex]};
}
