import test from 'node:test';
import assert from 'node:assert/strict';
import {demoVgm,adpcmScore,noteWrites} from '../synth-cps2/demo.js';
import {scanQSoundInstruments,instrumentWav} from './qsound_instruments.js';

function list(bytes){
  const scan=scanQSoundInstruments(bytes);
  while(!scan.step()){}
  return scan.items;
}

test('PCM duet and ADPCM trio expose distinct playable ranges before transport starts',()=>{
  for(const [bytes,kind,times] of [[demoVgm(),'PCM',[0,16537]],[demoVgm(adpcmScore()),'ADPCM',[0,11025,22050]]]){
    const items=list(bytes);
    assert.deepEqual(items.map(item=>item.time),times);
    for(const item of items){
      assert.equal(item.kind,kind);
      assert(instrumentWav(item).subarray(44).some(byte=>byte!==0));
    }
  }
});

test('PCM ignores silent setup and coalesces pitch and channel changes',()=>{
  const writes=(ch,rate,volume)=>noteWrites(ch,60,0,16,volume,rate);
  const items=list(demoVgm([{t:0,writes:writes(0,0,1000)},
    {t:100,writes:writes(0,4096,1000)},{t:200,writes:writes(1,8192,1000)},{t:300,writes:[]}]));
  assert.deepEqual(items.map(i=>[i.rate,i.time]),[[4096,100]]);
});
