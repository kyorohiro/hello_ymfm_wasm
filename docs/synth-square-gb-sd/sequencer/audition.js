// SPDX-License-Identifier: BSD-3-Clause
import {bindKeyboard} from '../keyboard.js';
import {frame} from '../flow_player.js';
import {auditionNote} from '../driver/apu.js';
import {hex} from './tables.js';

export function bindAudition(audio){
  const $=id=>document.getElementById(id);
  const box=$('sdAudition'),choice=$('sdOccurrence'),status=$('sdKeyStatus');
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
    notes=[];data=parts=null;
  }
  function describe(){
    release();
    const n=notes[choice.selectedIndex];
    if(!n)return;
    const source=n.ch===3?'Wave '+(n.wave===undefined?'—':hex(n.wave))+' · NR32 '+hex(n.volume,2):
      'Duty '+['12.5','25','50','75'][n.duty>>6]+'% · Volume '+hex(n.volume);
    $('sdSettings').textContent='CH'+n.ch+' '+hex(n.address)+' · '+source+' · Vibrato '+hex(n.vibrato);
  }
  choice.onchange=describe;
  $('sdClose').onclick=close;
  function select(input,copy,occurrences,call){
    close();
    box.hidden=false;
    data=input;parts=copy;notes=occurrences;
    choice.replaceChildren(...notes.map(n=>new Option('PLAY '+n.call)));
    if(!notes.length){
      $('sdSettings').textContent='No attack at this line in the selected window.';
      choice.hidden=$('keys').hidden=true;
      return;
    }
    choice.hidden=$('keys').hidden=false;
    choice.selectedIndex=Math.max(0,notes.findLastIndex(n=>n.call<=call));
    describe();
  }
  const reset=bindKeyboard($('keys'),()=>!box.hidden&&!$('sdTables').hidden&&!$('sequenceView').hidden&&notes.length,async midi=>{
    const current=session={};
    try{
      if(['Playing','Loading'].includes($('transport').dataset.state))throw Error('Pause or stop playback first.');
      const note=notes[choice.selectedIndex];
      const step=auditionNote(data.bytes,data.sequence.profile,parts?.patches,note,midi);
      const prepared=await audio(()=>session===current);
      if(session!==current||!prepared)return;
      const {context,apu}=prepared;
      // Finite single-note preview. The original score never advances here.
      const buffer=context.createBuffer(2,frame(180),44100);
      for(let i=0;i<180;i++){
        for(const word of step())apu.writeGameboyApu(word>>8,word&255);
        const pcm=apu.processFrames(frame(i+1)-frame(i));
        buffer.copyToChannel(pcm.left,0,frame(i));
        buffer.copyToChannel(pcm.right,1,frame(i));
      }
      const node=current.node=context.createBufferSource();
      node.buffer=buffer;
      node.connect(context.destination);
      node.onended=()=>{if(session===current)release();};
      node.start();
      status.textContent='MIDI '+midi;
    }catch(error){
      if(session===current){release();status.textContent=error.message;}
    }
  },release);
  return {select,release,close};
}
