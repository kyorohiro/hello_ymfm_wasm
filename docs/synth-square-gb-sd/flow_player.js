// SPDX-License-Identifier: BSD-3-Clause
// The final PLAY carries END writes but has no following audio interval.
export const frame=intervals=>Math.round(intervals*70224*44100/4194304);

export function playAt(sample,last){
  let low=1,high=last;
  while(low<high){
    const mid=Math.ceil((low+high)/2);
    if(frame(mid-1)<=sample)low=mid;
    else high=mid-1;
  }
  return low;
}

// Keep one immutable render. Resume from the paused sample, never retrigger the APU.
export function flowPlayer(context,buffer,last,display){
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
    const next=playAt(position(),last);
    if(next!==call){
      call=next;
      display('Playing',call);
    }
    animation=requestAnimationFrame(update);
  }
  function resume(){
    if(node||call===last)return;
    node=context.createBufferSource();
    node.buffer=buffer;
    node.connect(context.destination);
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
    call=playAt(offset,last);
    display(call===last?'End':'Paused',call);
  }
  function step(){
    if(node||call===last)return;
    offset=frame(call++);
    display(call===last?'End':'Paused',call);
  }
  return {toggle:()=>node?pause():resume(),resume,step,stop:detach};
}
