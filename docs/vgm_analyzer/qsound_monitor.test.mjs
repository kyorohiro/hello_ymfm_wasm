import assert from 'node:assert/strict';
import test from 'node:test';
import {demoVgm,demoRom,noteWrites,adpcmScore} from '../synth-cps2/demo.js';
import {createQSoundCursor,decodeQSoundHit,pcmAuditionRange} from './qsound_monitor.js';

test('PCM inspection follows the audible tick and maps the wrapped CH1 bank register',()=>{
  const bytes=demoVgm([{t:0,writes:noteWrites(0,60,0,16,1000)},
    {t:100,writes:noteWrites(0,60,0,16,1000,4096,0x8020,16,2,0x8000)},
    {t:200,writes:[]}]);
  const cursor=createQSoundCursor(bytes),voice=cursor.chip.voices[0];
  assert(cursor.seek(99,false));assert.equal(voice.end,256);
  assert.deepEqual(cursor.chip.rom,demoRom());
  assert(cursor.seek(100,false));
  assert.deepEqual([voice.bank,voice.address&65535,voice.end&65535,voice.loop],[2,0x8000,0x8020,16]);
  assert(cursor.seek(100,false));assert.equal(voice.address&65535,0x8000);
});

test('ADPCM trio retains the last triggered sample on each voice after register edits',()=>{
  const score=adpcmScore();
  score.push({t:70000,writes:[[0xca,0],[0xcb,1],[0xcd,0],[0xd6,0]]});
  const cursor=createQSoundCursor(demoVgm(score));
  cursor.seek(11024,false);
  assert.equal(cursor.hits[1],null);
  cursor.seek(70000,false);
  const waves=cursor.hits.map((hit,i)=>{
    assert.equal(hit.bank,0);assert.equal(hit.start,512*(i+1));
    assert.equal(hit.end,hit.start+512);
    const {pcm}=decodeQSoundHit(hit);
    assert.equal(pcm.length,1024);assert(pcm.some(n=>n!==0));
    return pcm;
  });
  assert.notDeepEqual(waves[0],waves[1]);assert.notDeepEqual(waves[1],waves[2]);
  assert.equal(decodeQSoundHit({...cursor.hits[0],ranges:[]}),null);
});

test('PCM audition preserves pitch, a loop before Start, and wrapped bank addresses',()=>{
  const rom=new Uint8Array(65536);
  rom.set([0x80,0xff],65534);rom.set([1,127]);
  const v={address:0,end:2,loop:4,bank:0,rate:2048};
  const cursor={chip:{voices:[v],rom},pcmTickRate:24000,romRanges:[[0,2],[65534,65536]]};
  const range=pcmAuditionRange(cursor,0);
  assert.deepEqual([range.frames,range.offset,range.repeat,range.samplesPerSecond],[4,2,4,12000]);
  assert.deepEqual([0,1,2,3].map(range.sampleAt),[-1,-1/128,1/128,127/128]);
  cursor.romRanges=[[0,2]];
  assert.equal(pcmAuditionRange(cursor,0),null);
  v.loop=0;
  assert.equal(pcmAuditionRange(cursor,0).frames,2);
  v.rate=0;
  assert.equal(pcmAuditionRange(cursor,0),null);
});
