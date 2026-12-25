import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewValues} from './channel_overview.js';
import {createGameboyChannelBank} from './channel_bank.js';
import {createDefaultPreset} from './preset.js';

test('Synth shows individual voices before audio starts without inventing pitch',()=>{
  const bank=createGameboyChannelBank(createDefaultPreset());
  bank[1].pulse.duty=.125;
  assert.equal(overviewValues(0,null,bank,'Synth').Duty,'50%');
  assert.equal(overviewValues(1,null,bank,'Synth').Duty,'12.5%');
  assert.equal(overviewValues(2,null,bank,'Synth').pitch,undefined);
  assert.deepEqual(overviewValues(2,null,bank,'Code'),{});
});
test('one snapshot supplies both pulses, wave samples, noise and routing',()=>{
  const registers=Array(48).fill(0),voice=Array(48).fill(0);
  registers[21]=0x12;registers[32]=0x7f;registers[3]=0;registers[4]=6;
  voice[0]=0x2b;voice[2]=0xb9;voice[6]=192;voice[18]=0x5d;
  const view=ch=>overviewValues(ch,{registers,voice},null,'VGM');
  assert.deepEqual(view(0),{pitch:'256.0 Hz',Period:'1536',routing:'L',Duty:'12.5%','Initial vol':'11',Envelope:'↑ 1',Sweep:'↓ 2 / 3'});
  assert.equal(view(1).routing,'R');assert.equal(view(1).Duty,'75%');
  assert.equal(view(1).Sweep,undefined);
  assert.match(view(2).samples,/^7,15,0,/);assert.equal(view(2).samples.split(',').length,32);
  assert.equal(view(3).LFSR,'7 bit');assert.equal(view(3).Divisor,'5');assert.equal(view(3).Shift,'5');
  assert.equal(view(3).pitch,undefined);
  registers[12]=128;
  assert.equal(overviewValues(2,{registers,voice:registers},null,'GSF').Level,'75%');
});
