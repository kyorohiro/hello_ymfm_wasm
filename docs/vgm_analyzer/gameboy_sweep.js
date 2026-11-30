// SPDX-License-Identifier: BSD-3-Clause
// CH1 sweep state is plain data so playback checkpoints can clone it.
export function createDmgSweep(){
  return {control:0,lo:0,hi:0,frequency:0,shadow:0,count:0,enabled:false,negativeUsed:false};
}

function candidate(s){
  s.negativeUsed=Boolean(s.control&8);
  const delta=s.shadow>>(s.control&7);
  return s.shadow+(s.negativeUsed?-delta:delta);
}

export function writeDmgSweep(s,r,v){
  if(r===0){
    const cut=(s.control&8) && !(v&8) && s.negativeUsed;
    s.control=v;
    if(cut)return 'negate';
  }else if(r===3){
    s.lo=v;
    if(!s.enabled)s.frequency=((s.hi&7)<<8)|v;
  }else if(r===4){
    s.hi=v;
    s.frequency=((v&7)<<8)|s.lo;
    if(v&128){
      s.shadow=s.frequency;
      s.count=(s.control>>4)&7;
      s.negativeUsed=false;
      s.enabled=Boolean(s.count || (s.control&7));
      if((s.control&7) && candidate(s)>2047)return 'overflow';
    }
  }
  return null;
}

// Hardware checks once before committing the new frequency and once afterwards.
export function tickDmgSweep(s,on){
  s.count=(s.count-1)&7;
  if(s.count)return false;
  s.count=(s.control>>4)&7;
  if(!s.enabled || !s.count)return false;
  const next=candidate(s);
  if(next>2047)return true;
  if(on && (s.control&7)){
    s.frequency=s.shadow=next;
    s.lo=next&255;
    s.hi=(s.hi&248)|(next>>8);
  }
  return candidate(s)>2047;
}
