// SPDX-License-Identifier: BSD-3-Clause
import {chipOutput} from './chip_output.js';
// The final PLAY carries END writes but has no following audio interval.
export const frame=intervals=>Math.round(intervals*70224*44100/4194304);

export function playAt(sample,last,boundary=frame){
  let low=1,high=last;
  while(low<high){
    const mid=Math.ceil((low+high)/2);
    if(boundary(mid-1)<=sample)low=mid;
    else high=mid-1;
  }
  return low;
}

// Keep one immutable render. Resume from the paused sample, never retrigger the APU.
export function flowPlayer(context,buffer,last,display,boundary=frame){
  let node,animation,start,offset=0,call=0;
  function detach(){
    cancelAnimationFrame(animation);
    if(!node)return;
    node.onended=null;
    node.stop();
    node.disconnect();
    node=null;
  }
  function position(){
    const elapsed=Math.round((context.currentTime-start)*buffer.sampleRate);
    return Math.min(buffer.length,offset+Math.max(0,elapsed));
  }
  function update(){
    const next=playAt(position(),last,boundary);
    if(next!==call){
      call=next;
      display('Playing',call);
    }
    animation=requestAnimationFrame(update);
  }
  function resume(from){
    if(node||call===last)return;
    if(from!==undefined)offset=boundary(from);
    node=context.createBufferSource();
    node.buffer=buffer;
    node.connect(chipOutput(context));
    node.onended=()=>{
      cancelAnimationFrame(animation);
      node.disconnect();
      node=null;
      call=last;
      display('End',call);
    };
    start=context.currentTime;
    node.start(start,offset/buffer.sampleRate);
    call=0;
    update();
  }
  function pause(){
    if(!node)return;
    offset=position();
    detach();
    call=playAt(offset,last,boundary);
    display(call===last?'End':'Paused',call);
  }
  function step(){
    if(node||call===last)return;
    offset=boundary(call++);
    display(call===last?'End':'Paused',call);
  }
  return {toggle:()=>node?pause():resume(),resume,step,stop:detach};
}
