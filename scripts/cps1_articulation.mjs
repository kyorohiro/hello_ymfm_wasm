// SPDX-License-Identifier: BSD-3-Clause
// Detect runs before inspecting key writes, so re-articulation is observable.
export function observeArticulation(consume,onRelease){
  const channels=Array.from({length:8},()=>({keys:0,offs:0,mask:0,points:[]}));
  function adjacent(a,b){
    return b.time>a.time && b.time-a.time<=900;
  }
  function finish(c,time){
    const a=c.points;
    for(let i=0;i+4<a.length;){
      const step=a[i+1].pitch-a[i].pitch;
      if(Math.abs(step)<64 || !adjacent(a[i],a[i+1])){i++;continue;}
      let j=i+1;
      while(j+1<a.length && adjacent(a[j],a[j+1]) && a[j+1].pitch-a[j].pitch===step) j++;
      if(j-i>=4){
        const first=a[i], last=a[j], next=a[j+1];
        const tail=next && next.pitch-last.pitch;
        const shortened=next && tail*step>0 && Math.abs(tail)<Math.abs(step) && adjacent(last,next);
        const end=shortened?next:last;
        const quietUntil=Math.min(end.nextKey??time,end.nextPitch??time,time);
        let fullAfterOff=0;
        for(let k=j;k>i && a[k].offs>first.offs;k--) fullAfterOff++;
        consume({first,end,last,fullAfterOff,step,steps:j-i,shortened:!!shortened,
          keys:end.keys-first.keys,offs:end.offs-first.offs,stable:quietUntil-end.time});
      }
      i=j;
    }
    // Select releases from the prefix alone, including runs with no later KF.
    if(onRelease) scanReleases(a,time);
    c.points=[];
  }
  function scanReleases(a,time){
    for(let i=4;i<a.length;i++){
      const at=a[i];
      if(at.release===undefined || at.release-at.time>900 || !at.mask ||
         at.keys!==a[i-4].keys) continue;
      const step=at.pitch-a[i-1].pitch;
      if(Math.abs(step)<64) continue;
      let start=i;
      while(start>i-4 && adjacent(a[start-1],a[start]) &&
            a[start].pitch-a[start-1].pitch===step) start--;
      if(start>i-4) continue;
      let full=0, shortened=false, other=false;
      for(let k=i+1;k<a.length && a[k].keys===at.keys+1 && adjacent(a[k-1],a[k]);k++){
        const delta=a[k].pitch-a[k-1].pitch;
        if(delta===step){ full++; continue; }
        shortened=delta*step>0 && Math.abs(delta)<Math.abs(step);
        other=!shortened;
        break;
      }
      onRelease({at,step,full,shortened,other,observed:time-at.release});
    }
  }
  return (reg,value,time)=>{
    if(reg===null){
      for(const c of channels) finish(c,time);
      return;
    }
    const ch=(reg===8?value:reg)&7, c=channels[ch];
    if(reg===8){
      c.keys++;
      c.mask=value&120;
      if(c.mask){
        c.attackPitch=c.key!==undefined && (c.key&3)!==3 && c.fraction!==undefined
          ? (c.key-(c.key>>2))*256+c.fraction : undefined;
        for(let i=c.points.length-1;i>=0 && c.points[i].nextOn===undefined;i--)
          c.points[i].nextOn=time;
      }
      if(!c.mask){
        c.offs++;
        const at=c.points.at(-1);
        if(at && at.keys===c.keys-1) at.release=time;
      }
      for(let i=c.points.length-1;i>=0 && c.points[i].nextKey===undefined;i--)
        c.points[i].nextKey=time;
      return;
    }
    if(reg<0x28 || reg>=0x38) return;
    const kc=reg<0x30;
    const changed=kc?c.key!==(value&127):c.fraction!==value;
    if(changed){
      for(let i=c.points.length-1;i>=0 && c.points[i].nextPitch===undefined;i--)
        c.points[i].nextPitch=time;
    }
    if(kc){
      c.key=value&127;
      if((c.key&3)===3) finish(c,time);
      return;
    }
    c.fraction=value;
    if(c.key===undefined || (c.key&3)===3) return;
    c.points.push({channel:ch+1,time,pitch:(c.key-(c.key>>2))*256+value,
      keys:c.keys,offs:c.offs,mask:c.mask,attackPitch:c.attackPitch});
  };
}

// Next strictly directional semitone at a specified fine offset.
// The caller supplies the last full step, so this does not predict stop time.
export function nextBoundary(pitch,step,offset=0){
  const relative=(pitch-offset)/256;
  return offset+256*(step>0?Math.floor(relative)+1:Math.ceil(relative)-1);
}
