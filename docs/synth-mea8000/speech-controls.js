// SPDX-License-Identifier: BSD-3-Clause
import { noteToHz } from '../js/soundchip_pitch.js';

import { patchFrame, validatePreset } from './frames.js';

export function pitchByte(note) {
  const pitch = Math.round(noteToHz(note)/2);
  if (pitch < 1 || pitch > 255)
    throw RangeError('Note exceeds the MEA8000 initial pitch range (2–510 Hz).');
  return pitch;
}

export function createSpeechControls({currentPreset,start,update,stop}) {
  const checkChannel = channel => { if (channel!==0) throw RangeError('MEA8000 uses CH1.'); };
  function copyPreset(preset,pitch=preset.pitch) {
    return {version:1,pitch,frames:Array.from(preset.frames,row=>Array.from(row))};
  }
  const chip = {
    setPreset(channel,preset) {
      checkChannel(channel);
      if (!preset || typeof preset!=='object' || Array.isArray(preset)) throw TypeError('Expected a preset or patch.');
      if ('version' in preset || Array.isArray(preset.frames)) {
        update(copyPreset(validatePreset(preset)),true);
        return;
      }
      const next=copyPreset(currentPreset());
      for(const key of Object.keys(preset)) {
        if(key!=='pitch' && key!=='frames') throw Error('Unknown preset field: '+key);
      }
      if(preset.pitch!==undefined) next.pitch=preset.pitch;
      if(preset.frames!==undefined) {
        if(!preset.frames || typeof preset.frames!=='object') throw TypeError('Expected a frame index map.');
        for(const [key,params] of Object.entries(preset.frames)) {
          const index=Number(key);
          if(!Number.isInteger(index) || index<0 || String(index)!==key || index>=next.frames.length)
            throw RangeError('Frame index outside the configured phrase: '+key);
          next.frames[index]=patchFrame(next.frames[index],params);
        }
      }
      update(validatePreset(next),preset.frames!==undefined);
    },
    setFrame(channel,index,params) {
      if(!Number.isInteger(index)) throw RangeError('Expected a zero-based frame index.');
      chip.setPreset(channel,{frames:{[index]:params}});
    },
    keyOn(channel) {
      checkChannel(channel);
      const preset=currentPreset();
      start(preset.pitch,preset.frames);
    },
    keyOff(channel) { checkChannel(channel); stop(true); },
    noteOn(channel,note,preset=currentPreset()) {
      checkChannel(channel);
      validatePreset(preset);
      const pitch=note===undefined ? preset.pitch : pitchByte(note);
      start(pitch,copyPreset(preset,pitch).frames);
    },
    noteOff(channel) { checkChannel(channel); stop(); },
  };
  return chip;
}
