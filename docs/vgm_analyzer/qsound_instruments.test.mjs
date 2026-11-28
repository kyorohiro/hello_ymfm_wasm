import test from 'node:test';
import assert from 'node:assert/strict';
import {demoVgm,adpcmScore,noteWrites} from '../synth-cps2/demo.js';
import {createStoredZipBytes} from './stored_zip.js';
import {scanQSoundInstruments,instrumentWav,downloadInstrumentWav,instrumentBankZip} from './qsound_instruments.js';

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

test('PCM downloads contain only Start to End, even when the loop begins before Start',()=>{
  for(const [offset,repeat,expected] of [[0,0,[0,1,2,3]],[0,2,[0,1,2,3]],[2,4,[2,3]]]){
    const bytes=downloadInstrumentWav({kind:'PCM',sourceRate:24038.46,range:{frames:4,offset,repeat,
      samplesPerSecond:12019,sampleAt:i=>i/128}});
    const data=new DataView(bytes.buffer);
    assert.equal(data.getUint32(24,true),24038);
    assert.equal(Buffer.from(bytes.subarray(36,40)).toString(),'data');
    assert.equal(bytes.length,44+expected.length*2);
    assert.deepEqual(expected.map((_,i)=>data.getInt16(44+i*2,true)),expected.map(i=>256*i));
  }
});

test('ADPCM download decodes both nibbles per byte independently of trigger volume',()=>{
  const [item]=list(demoVgm(adpcmScore()));
  const wav=downloadInstrumentWav(item);
  assert.equal(wav.length,44+(item.end-item.start)*2*2);
  assert.deepEqual(wav,downloadInstrumentWav({...item,hit:{...item.hit,volume:1}}));
});

test('bank export groups identical WAVs and keeps replacements and distinct decodings',()=>{
  const [pcm]=list(demoVgm()),[hit]=list(demoVgm(adpcmScore()));
  const updated={...pcm,range:{...pcm.range,sampleAt:()=>0}};
  const adpcm={...hit,start:pcm.start,end:pcm.end,hit:{...hit.hit,start:pcm.start,end:pcm.end}};
  const items=[pcm,{...pcm,rate:1,loop:12},{...pcm,bank:1},updated,adpcm];
  const samples=[0,3,4].map(i=>({
    file:'qsound-'+items[i].kind.toLowerCase()+'-'+(i+1)+'-bank0000-0000-0100.wav',
    kind:items[i].kind,bank:0,start:0,endExclusive:256
  }));
  const files=samples.map((entry,i)=>({name:entry.file,data:downloadInstrumentWav(items[[0,3,4][i]])}));
  files.push({name:'manifest.json',data:new TextEncoder().encode(JSON.stringify({samples},null,2)+'\n')});
  assert.deepEqual(instrumentBankZip(items,0),createStoredZipBytes(files));
});
