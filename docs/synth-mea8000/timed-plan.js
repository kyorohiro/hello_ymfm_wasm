// SPDX-License-Identifier: BSD-3-Clause
import * as validation from '../js/register_plan_validation.js';
import { PERFORMANCE_PATTERN_LIMITS } from '../js/playground_performance_queue.js';
import { createSpeechControls } from './speech-controls.js';
import { validatePreset } from './frames.js';

const limit = PERFORMANCE_PATTERN_LIMITS.maxPatternEntries;
function validateOperations(plan) {
  validation.validateTimedFields(plan,['chip','version','referenceSampleRate','writes'],'speech plan');
  if (plan.chip!=='mea8000' || plan.version!==1) throw TypeError('Expected an MEA8000 plan.');
  const rate=validation.referenceSampleRate(plan.referenceSampleRate);
  if (!Array.isArray(plan.writes) || plan.writes.length>limit) throw RangeError('Invalid speech plan length.');
  let previous=0;
  const writes=Array.from(plan.writes,row=>{
    const {offsetSeconds,action}=row;
    if (!validation.validOffset(offsetSeconds) || offsetSeconds<previous) throw RangeError('Invalid speech time offset.');
    previous=offsetSeconds;
    const event={offsetSeconds,action};
    if (['start','frames','preset'].includes(action)) {
      validation.validateTimedFields(row,['offsetSeconds','action','preset'],'speech change');
      const {pitch,frames}=validatePreset(row.preset);
      event.preset={version:1,pitch,frames:frames.map(bytes=>Array.from(bytes))};
    } else {
      validation.validateTimedFields(row,['offsetSeconds','action'],'speech gate');
      if (!['release','cut'].includes(action)) throw TypeError('Unknown speech action.');
    }
    return event;
  });
  return {chip:'mea8000',version:1,referenceSampleRate:rate,writes};
}

export function speechPlanTools(currentPreset) {
  function buildOperations(record,options={}) {
    validation.validateTimedFields(options,['referenceSampleRate'],'speech build options');
    const rate=validation.referenceSampleRate(options.referenceSampleRate??48000);
    let preset=currentPreset(), offsetSeconds=0, active=true;
    const writes=[];
    function append(action,value) {
      if (!active || writes.length>=limit) throw RangeError('Recorder closed or speech plan full.');
      writes.push(value ? {offsetSeconds,action,preset:value} : {offsetSeconds,action});
    }
    const builder={
      atSeconds(time) {
        if (!active || !validation.validOffset(time) || time<offsetSeconds) throw RangeError('Invalid speech time offset.');
        offsetSeconds=time;
        return builder;
      },
      atSample(sample) {
        if (!Number.isSafeInteger(sample)) throw RangeError('Expected an integer sample offset.');
        return builder.atSeconds(sample/rate);
      },
      ...createSpeechControls({
        currentPreset:()=>preset,
        update(next,framesChanged) { preset=next; append(framesChanged?'frames':'preset',preset); },
        start(pitch,frames) { preset={version:1,pitch,frames}; append('start',preset); },
        stop(immediate) { append(immediate?'cut':'release'); },
      })
    };
    try {
      const result=record(builder);
      if (result?.then) { Promise.resolve(result).catch(()=>{}); throw TypeError('Use a synchronous build callback.'); }
      return validateOperations({chip:'mea8000',version:1,referenceSampleRate:rate,writes});
    } finally { active=false; }
  }
  return {...validation,validateOperations,buildOperations};
}
