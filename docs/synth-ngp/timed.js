// SPDX-License-Identifier: BSD-3-Clause
import * as validation from '../js/register_plan_validation.js';
import {PERFORMANCE_PATTERN_LIMITS} from '../js/playground_performance_queue.js';
import {SegaPSGSynth} from '../js/segapsgsynth.js';
import {CLOCK} from './t6w28.js';

const limit=PERFORMANCE_PATTERN_LIMITS.maxPatternEntries;
function integer(n,max,label){
  if(!Number.isSafeInteger(n)||n<0||n>max)throw RangeError('Invalid '+label);
  return n;
}
export function pocketPlanTools(currentLevels){
  function validateOperations(plan){
    validation.validateTimedFields(plan,['chip','version','referenceSampleRate','writes'],'T6W28 plan');
    if(plan.chip!=='t6w28'||plan.version!==1||!Array.isArray(plan.writes)||plan.writes.length>limit)throw TypeError('Invalid T6W28 plan');
    const rate=validation.referenceSampleRate(plan.referenceSampleRate);
    let last=0;
    const writes=plan.writes.map(row=>{
      validation.validateTimedFields(row,['offsetSeconds','port','value'],'T6W28 write');
      if(!validation.validOffset(row.offsetSeconds)||row.offsetSeconds<last)throw RangeError('Invalid time offset');
      last=row.offsetSeconds;
      return {offsetSeconds:last,port:integer(row.port,1,'port'),value:integer(row.value,255,'byte')};
    });
    return {chip:'t6w28',version:1,referenceSampleRate:rate,writes};
  }
  function buildOperations(record,options={}){
    validation.validateTimedFields(options,['referenceSampleRate'],'build options');
    const rate=validation.referenceSampleRate(options.referenceSampleRate??48000);
    const writes=[],levels=currentLevels().map(pair=>[...pair]),gates=new Set();
    let offsetSeconds=0,open=true;
    const ports=[0,1].map(port=>new SegaPSGSynth({transport:{clock:CLOCK,write(value){
      if(!open||writes.length>=limit)throw RangeError('Recorder closed or plan full');
      writes.push({offsetSeconds,port,value});
    }}}));
    function volume(ch,left,right){ports[1].setAttenuation(ch,left);ports[0].setAttenuation(ch,right);}
    const b={
      atSeconds(t){
        if(!open||!validation.validOffset(t)||t<offsetSeconds)throw RangeError('Invalid time offset');
        offsetSeconds=t;return b;
      },
      atSample(n){return b.atSeconds(integer(n,Number.MAX_SAFE_INTEGER,'sample offset')/rate);},
      setPeriod(ch,n){ports[1].setPeriod(ch,n);return b;},
      setAttenuation(ch,left,right){
        integer(ch,3,'channel');levels[ch]=[integer(left,15,'left attenuation'),integer(right,15,'right attenuation')];
        if(gates.has(ch))volume(ch,left,right);
        return b;
      },
      setNoise(type,period){
        if(!['white','periodic'].includes(type)||!Number.isInteger(period)||period<1||period>1023)throw RangeError('Invalid noise mode or period');
        ports[0].setPeriod(2,period);
        ports[0].write(0xe3|(type==='white'?4:0));
        return b;
      },
      keyOn(ch){integer(ch,3,'channel');volume(ch,...levels[ch]);gates.add(ch);return b;},
      keyOff(ch){return b.noteOff(ch);},
      noteOn(ch,note){ports[1].setNote(ch,note);return b.keyOn(ch);},
      noteOff(ch){integer(ch,3,'channel');volume(ch,15,15);gates.delete(ch);return b;}
    };
    try{
      const result=record(b);
      if(result?.then){Promise.resolve(result).catch(()=>{});throw TypeError('Use a synchronous build callback');}
      return validateOperations({chip:'t6w28',version:1,referenceSampleRate:rate,writes});
    }finally{open=false;}
  }
  return {...validation,validateOperations,buildOperations};
}
