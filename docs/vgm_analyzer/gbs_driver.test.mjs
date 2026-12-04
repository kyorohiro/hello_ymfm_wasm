import test from 'node:test';
import assert from 'node:assert/strict';
import {captureGbs,readGbsHeader} from './gbs/driver.js';
import {extractSamples} from './sample_core.js';
import {createPlaybackEngine,createPlaybackPlayer} from './playback_core.js';
import {renderVgmToWav} from './vgm_wav.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {getNodePlaybackFactory} from '../../tetorica_src/cli/render.js';
import {readHesPlaylists} from './hes/subtunes.js';

function song() {
  const bytes=new Uint8Array(112+64);
  bytes.set([71,66,83,1,2,1,0,64,0,64,63,64,0,208,0,0]);
  // A selects the waveform. Program all 16 wave bytes, then trigger CH3.
  bytes.set([0x21,0x30,0xff,0x06,16,0x22,0x3c,0x05,0x20,0xfb,
    0x3e,0x80,0xe0,0x1a,0x3e,0x20,0xe0,0x1c,0x3e,0xff,0xe0,0x1d,
    0x3e,0x83,0xe0,0x1e,0xc9],112);
  bytes[175]=0xc9;
  return bytes;
}
test('GBS subtunes change CH3 wave RAM and output PCM, and CH3 mute removes the difference',async()=>{
  async function render(track,mute){
    const {buffer}=captureGbs(song(),track,.1);
    const waves=await extractSamples(new Uint8Array(buffer));
    assert.equal(waves.samples[0].waveform[1],track-1);
    const engine=await createPlaybackEngine(new Ym2612VGM(buffer),{getFactory:getNodePlaybackFactory});
    try {
      const player=createPlaybackPlayer(engine,buffer);
      engine.setChannelMuted(2,mute);player.play();
      return (await renderVgmToWav(player,{maxSeconds:.1})).bytes.subarray(44);
    }finally{engine.dispose();}
  }
  assert.notDeepEqual(await render(1,false),await render(2,false));
  assert.deepEqual(await render(1,true),await render(2,true));
});
test('GBS M3U decimal zero selects the first song and timer-driver limits report errors',async()=>{
  const sample=new File([song()],'music.gbs');
  const list=new File([Buffer.from('music.gbs::GBS,0,Opening ©1991,0:30,,5','latin1')],'01.m3u');
  assert.deepEqual((await readHesPlaylists([list,sample],[sample])).get(sample),[{id:1,title:'Opening ©1991',seconds:30,fadeSeconds:5}]);
  const bad=song();bad[15]=0x40;assert.throws(()=>readGbsHeader(bad),/interrupt/);
});
