import test from 'node:test';
import assert from 'node:assert/strict';
import {soundLinks} from './sound_links.js';

test('sound references follow explicit draft commands and their original positions',()=>{
  const text='; VOICE 1\nintro: voice 10 ; sound\n NOTE C4, 8\n PSG_ENV $02\n DRUM $81, 4\n PSG_ENV 0';
  const links=soundLinks(text,true);
  assert.deepEqual(links.map(x=>[x.line,x.path]),[[2,'fm/0A.hex'],[4,'psg/02.hex'],[5,'dac/81.hex'],[6,null]]);
  for(const link of links) assert.equal(text.slice(link.start,link.end),text.split('\n')[link.line-1]);
});

test('fixed addresses, repeated references and incomplete commands',()=>{
  const links=soundLinks('$010A  VOICE $00\n$0110 VOICE 0\n$0112 DRUM $80\n$0114 PSG_ENV $\n$0116 VOICE 256',false);
  assert.deepEqual(links.map(x=>x.command),['VOICE $00','VOICE $00']);
});
