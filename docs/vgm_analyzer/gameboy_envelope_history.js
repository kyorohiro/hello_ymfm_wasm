import {useContinuousDriver} from './continuous_driver.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {mountChannelLevelHistory} from './channel_level_history.js';

const envelopeRegs=[2,7,17],triggerRegs=[4,9,19];
export function createDmgEnvelopeCursor(buffer,chipIndex=0) {
  const rings=envelopeRegs.map(()=>new Float32Array(4410));
  const levels=new Uint8Array(3),config=new Uint8Array(3),counts=new Uint8Array(3),running=new Uint8Array(3);
  let clock,powered,tickRemaining,untilEnvelope;
  function envelopeTick(){
    for(let ch=0;ch<3;ch++){
      if(!running[ch])continue;
      counts[ch]=(counts[ch]-1)&7;
      if(counts[ch])continue;
      counts[ch]=config[ch]&7;
      if(!counts[ch])continue;
      const next=levels[ch]+(config[ch]&8?1:-1);
      if(next<0 || next>15)running[ch]=0;
      else levels[ch]=next;
    }
  }
  return createStreamMonitorCursor(buffer,{
    configureParser:useContinuousDriver, targets:{},
    reset(header){
      clock=header.gameBoyDmgClock&0x3fffffff;
      powered=false;tickRemaining=0;untilEnvelope=7*8192;
      levels.fill(0);config.fill(0);counts.fill(0);running.fill(0);
      rings.forEach(r=>r.fill(-1));
    },
    onEvent(event){
      if(event.type!=='gameboy-dmg-write' || event.chipIndex!==chipIndex)return;
      const {register,value}=event;
      if(register===0x16){
        powered=Boolean(value&128);
        // NR52 clears the envelope registers and pauses the frame sequencer.
        if(!powered){levels.fill(0);config.fill(0);}
      }else if(powered){
        const env=envelopeRegs.indexOf(register),trigger=triggerRegs.indexOf(register);
        if(env>=0){config[env]=value;levels[env]=value>>>4;}
        if(trigger>=0 && (value&128)){
          levels[trigger]=config[trigger]>>>4;
          counts[trigger]=config[trigger]&7;running[trigger]=1;
        }
      }
    },
    advance(frames,end){
      for(let i=end-frames;i<end;i++){
        const ticks=Math.max(0,Math.ceil((clock-tickRemaining)/44100));
        tickRemaining+=ticks*44100-clock;
        if(powered){
          untilEnvelope-=ticks;
          if(untilEnvelope<=0){envelopeTick();untilEnvelope+=8*8192;}
        }
        for(let ch=0;ch<3;ch++)rings[ch][i%4410]=2*levels[ch]/15-1;
      }
    },
    snapshot:end=>({rings,end,levels}),
  });
}

export function mountDmgEnvelopeHistory(root,buffer,chipIndex=0) {
  return mountChannelLevelHistory(root,['CH1 Pulse','CH2 Pulse','CH4 Noise'],
    'Show envelope history','Envelope',()=>createDmgEnvelopeCursor(buffer,chipIndex));
}
