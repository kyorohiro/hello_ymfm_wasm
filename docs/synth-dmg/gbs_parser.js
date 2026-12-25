// SPDX-License-Identifier: BSD-3-Clause
import {createGbsDriver} from '../vgm_analyzer/gbs/driver.js';

// VgmPlayer splits waits and keeps the remaining samples in its own cache.
// Only the current driver call's unconsumed writes belong to this parser.
export function createGbsParser({bytes,track}){
  let next,batch,index;
  return {
    header:{totalSamples:0,gameBoyDmgClock:4194304},
    reset(){next=createGbsDriver(bytes,track);batch=[];index=0;},
    playStep(targets){
      if(index===batch.length){batch=next();index=0;}
      const event=batch[index++];
      if(event.type==='gameboy-dmg-write')targets.gameboyDmg.writeRegister(event.register,event.value);
      return event;
    },
    consumeWait(_targets,samples,render){render(samples);},
    savePlaybackState(){return {driver:next.save(),pending:batch.slice(index)};},
    loadPlaybackState(state){next.restore(state.driver);batch=state.pending;index=0;},
  };
}
