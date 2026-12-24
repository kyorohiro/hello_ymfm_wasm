// SPDX-License-Identifier: BSD-3-Clause
import {counter} from '../docs/synth-huc6280/hes_test_fixture.mjs';
import {captureHes} from '../docs/vgm_analyzer/hes/capture.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const cwd=mkdtempSync(join(tmpdir(),'hes-pce-'));
console.log(cwd);
const run=(...args)=>execFileSync('mame',args,{cwd,encoding:'utf8',timeout:30000});
console.log(run('-version').trim());
const lua=`
local cpu=manager.machine.devices[":maincpu"]
local file=assert(io.open("dac.csv","w"))
local status=assert(io.open("vdc.csv","w"))
local function log(addr,data)
  status:write(manager.machine.time:as_ticks(7159090),",",addr,",",data,"\\n")
  status:flush()
end
cr=cpu.spaces["program"]:install_write_tap(0x1fe002,0x1fe002,"control",log)
sr=cpu.spaces["program"]:install_read_tap(0x1fe000,0x1fe000,"status",log)
tap=cpu.spaces["program"]:install_write_tap(0x1fe806,0x1fe806,"dac",function(addr,data)
  file:write(manager.machine.time:as_ticks(7159090),",",data,"\\n")
  file:flush()
end)
`;
writeFileSync(join(cwd,'trace.lua'),lua);
function cartridge(image) {
  const rom=new Uint8Array(32768);
  rom.set(image.subarray(32));
  // Bootstrap at $e100. Mirror page zero into $4000, map I/O and stack RAM.
  rom.set([0x78,0xd4,0xa9,255,0x53,1,0xa9,248,0x53,2,0xa9,0,0x53,4,
    0xa2,255,0x9a,0x20,0,0x40,0x58,0x80,0xfe],0x100);
  rom.set([0,0xe1],0x1ffe);
  return rom;
}
function measure(image,seconds){
  writeFileSync(join(cwd,'probe.pce'),cartridge(image));
  writeFileSync(join(cwd,'dac.csv'),'');
  run('pce','-cart','probe.pce','-noreadconfig','-skip_gameinfo','-video','none','-sound','none','-nothrottle','-seconds_to_run',String(seconds),'-autoboot_delay','0','-autoboot_script','trace.lua');
  const rows=readFileSync(join(cwd,'dac.csv'),'utf8').trim().split('\n').map(line=>line.split(',').map(Number));
  return rows;
}
for(const reload of [0,1,127,null]){
  const image=counter(reload);
  const rows=measure(image,2);
  const label=reload===null?'VBlank':'Timer '+reload;
  const period=reload===null?119665:(reload+1)*1024;
  const {buffer}=captureHes(image,{seconds:2});
  const parser=new Ym2612VGM(new Uint8Array(buffer),{logger:null});
  const trace=[];
  let frame=0;
  const targets={huc6280:{writeRegister(reg,value){
    if(reg===6)trace.push([frame,value]);
  }}};
  for(;;){
    const event=parser.playStep(targets);
    if(event.type==='end')break;
    if(event.type==='wait')frame+=event.samples;
  }
  assert.equal(frame,88200);
  assert(rows.length>=trace.length && trace.length>100,label+' incomplete capture');
  // Skip only the initial DAC set and first IRQ for steady-state timing.
  // VDC power-up can produce an extra early IRQ. Keep all value checks.
  const origin=2;
  let min=Infinity,max=0,phase=0,frameError=0;
  for(let i=0;i<trace.length;i++){
    assert.equal(rows[i][1],i&255,label+' MAME counter '+i);
    assert.equal(trace[i][1],rows[i][1],label+' DAC '+i);
    if(i<=origin)continue;
    const interval=rows[i][0]-rows[i-1][0];
    min=Math.min(min,interval);
    max=Math.max(max,interval);
    const ticks=rows[i][0]-rows[origin][0];
    phase=Math.max(phase,Math.abs(ticks-(i-origin)*period));
    frameError=Math.max(frameError,Math.abs(trace[i][0]-trace[origin][0]-Math.round(ticks*44100/7159090)));
  }
  // MAME finishes on a video frame boundary. Compare the common two seconds
  // from the initial DAC write rather than including the final partial frame.
  const window=rows.filter(([tick])=>tick-rows[0][0]<2*7159090);
  const startupFrames=trace[1][0]-Math.round((rows[1][0]-rows[0][0])*44100/7159090);
  console.log({label,writes:trace.length,mameWrites:window.length,startupFrames,min,max,phase,frameError});
  assert.equal(window.length,trace.length,label+' two-second write count');
  if(reload!==null)assert(Math.abs(startupFrames)<=1,label+' first timer IRQ');
  assert(phase<=4,label+' accumulated clock error');
  assert(frameError<=1,label+' VGM frame error');
}

// Keep interrupts masked until RTS. Vary only the VDC control write and
// status read around the first display event, with an identical handler.
function startup(mode){
  const image=counter(null);
  image.set([0x4c,0,0x42],32+40); // JMP $4200
  const delay=new Array(1000).fill(0xea);
  const read=[0xad,0,0];
  image.set([
    ...(mode==='late'?delay:[]),
    0xa9,5,0x8d,0,0,0xa9,mode==='disabled'?0:8,0x8d,2,0,
    ...(mode==='earlyRead'?read:[]),
    ...(['pending','clear'].includes(mode)?delay:[]),
    ...(mode==='clear'?read:[]),
    0xa9,0,0x60
  ],32+0x200);
  return image;
}
for(const mode of ['early','earlyRead','late','pending','clear','disabled']){
  const image=startup(mode);
  const rows=measure(image,1);
  const log=readFileSync(join(cwd,'vdc.csv'),'utf8').trim().split('\n').map(line=>line.split(',').map(Number));
  const enabled=mode!=='disabled';
  const early=['early','earlyRead','pending'].includes(mode);
  assert.equal(log[0][2],enabled?8:0,mode+' CR');
  assert.equal(rows.length,enabled?(early?61:60):1,mode+' MAME count');
  if(mode==='clear'||mode==='earlyRead')assert.equal(log[1][2],mode==='clear'?32:0);
  if(enabled){
    assert.equal(rows[1][0]<3000,early,mode+' first IRQ');
    assert.equal(log.at(-1)[2],32,mode+' VBlank status');
  }
  const {sourceHeader}=captureHes(image,{seconds:1});
  const synthWrites=sourceHeader.psgWrites-4; // exclude channel, balances and DDA enable
  assert.equal(synthWrites,enabled?60:1,mode+' HES count');
  console.log(mode,{mameWrites:rows.length,synthWrites,firstIrq:rows[1]?.[0]});
}
