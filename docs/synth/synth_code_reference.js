// SPDX-License-Identifier: BSD-3-Clause
import {referenceEntries,setupSynthCodeTools} from './synth_code_tools.js';
import {selectSynthCodeDeclarations} from './synth_code_declarations.js';

const intro='Run starts a new session. Apply keeps context and named loops. With Auto apply off, save edits first. Switch tabs to edit the same chips during playback. Stop all sound also stops Code. CH1–CH6 are FM channels 0–5. PSG1–PSG3 are tone channels 0–2.';
const examples={
  ym2612:`const chip = await useSoundChip("ym2612");
chip.noteOn(CH1, "C4");
await beat(1);
chip.noteOff(CH1);`,
  segapsg:`const psg = await useSoundChip("segapsg");
psg.noteOn(PSG1, "A3");
await beat(1);
psg.noteOff(PSG1);`,
  rf5c164:`const pcm = await useSoundChip("rf5c164");
await pcm.noteOn(0, "C4");
await beat(1);
pcm.noteOff(0);`,
  cdda:`// Load a track in CD-DA first.
const cd = await useSoundChip("cdda");
await cd.play();
await beat(2);
await cd.pause();`,
  pwm:`const pwm = await useSoundChip("pwm");
console.log(await pwm.getState());`,
};

export function apiEntries(types){
  return referenceEntries(types,{examples,excluded:{ym2612:['read','readStatus','setClock']},groups:[
    ['ym2612','YM2612','fm',['FMApi','PlaygroundYm2612TimedApi','SynthCodeFm']],
    ['','YM2612 · DAC','fm.dac',['YM2612PcmDac']],
    ['segapsg','Sega PSG','psg',['PSGApi','PlaygroundSegaPsgTimedApi','SynthCodePsg']],
    ['rf5c164','RF5C164','pcm',['PlaygroundRf5c164','SynthCodePcm']],
    ['cdda','CD-DA','cd',['PlaygroundCddaAPI','SynthCodeCdda']],
    ['pwm','32X PWM','pwm',['PlaygroundPWM32X','PlaygroundChipClock']],
  ]});
}
export function setupFmCodeTools(){
  return setupSynthCodeTools(selectSynthCodeDeclarations,{name:'fm2612',intro,examples,apiEntries});
}
