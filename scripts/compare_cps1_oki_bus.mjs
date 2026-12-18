// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Oki6295AudioEngine} from '../docs/js/okim6295audioengine.js';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';

// Standard sf2ce board, 1 MHz. Start from idle with a known pin level.
// Status reveals active slots only; phrase and attenuation are command operands.
export function compareOkiBus({bus,timebaseHz},rom,initialPin,onPcm,timing='renderer'){
  // Diagnostics use the same decoder at fixed pin 7, with no PCM resampling.
  const diagnostic=timing!=='renderer';
  if(diagnostic && (!['raw','integer-frame','mame'].includes(timing) || initialPin===undefined || onPcm))
    throw Error('Status diagnostics require a known fixed pin and no PCM callback');
  const divisor=initialPin?132n:165n;
  const hz=1000000n/divisor;
  let lastTime=0n, ticks=0n;
  if(timebaseHz!==44100 || !bus?.length || bus[0].id!==0) throw Error('Expected full 44100 Hz bus capture');
  if(!(rom instanceof Uint8Array)||rom.length!==0x40000) throw Error('Expected 256 KiB OKI image');
  if(initialPin!==undefined && ![0,1].includes(initialPin)) throw Error('Invalid initial pin 7');
  const chip=new Oki6295AudioEngine({clock:1000000,outputSampleRate:timebaseHz});
  chip.loadOki6295Rom(rom);
  const decode=createOkiCommandReader();
  let pin=initialPin, rendered=0, reads=0, mismatches=0, firstMismatch=null, lastCommand=null;
  let starts=0, stops=0, busyRequests=0, targetReads=0, targetMismatches=0;
  if(pin!==undefined) chip.writeOki6295(12,pin);
  for(const {id,port,access,value,sample,z80Pc,targetBit,attoseconds} of bus){
    if(port!=='oki' && port!=='okiPin7') continue;
    if(!Number.isSafeInteger(sample)||sample<rendered||!Number.isInteger(value)||value<0||value>255)
      throw Error('Invalid OKI bus event '+id);
    if(diagnostic){
      if(typeof attoseconds!=='string' || !/^\d+$/.test(attoseconds)) throw Error('Missing raw MAME timestamp');
      const time=BigInt(attoseconds);
      if(time<lastTime || (time*44100n+500000000000000000n)/1000000000000000000n!==BigInt(sample))
        throw Error('Inconsistent MAME timestamp');
      lastTime=time;
      const next=timing==='raw' ? time*1000000n/(divisor*10n**18n) :
        timing==='integer-frame' ? BigInt(sample)*hz/44100n : time*hz/(10n**18n);
      while(ticks<next){chip.tick();ticks++;}
      rendered=sample;
    }
    while(rendered<sample){
      const n=Math.min(65536,sample-rendered);
      const pcm=chip.processFrames(n);
      onPcm?.(pcm.left);
      rendered+=n;
    }
    if(port==='okiPin7'){
      if(access!=='W') throw Error('Unexpected pin read');
      if(diagnostic && (value&1)!==initialPin) throw Error('Pin change in fixed-pin diagnostic');
      pin=value&1;
      chip.writeOki6295(12,pin);
    }else if(access==='R'){
      reads++;
      const expected=value&15, actual=chip.readStatus()&15;
      // Optional annotation for an instrumented read around a single-voice write.
      // Always retain the full mask comparison, including unrelated voices.
      if(targetBit!==undefined){
        if(![1,2,4,8].includes(targetBit)) throw Error('Invalid target voice bit');
        targetReads++;
        if((actual^expected)&targetBit) targetMismatches++;
      }
      if(actual!==expected){
        mismatches++;
        firstMismatch??={id,sample,z80Pc,expected,actual,lastCommand};
      }
    }else if(access==='W'){
      if(pin===undefined) throw Error('Specify initial pin 7 before OKI commands');
      const cmd=decode({type:'okim6295-write',register:0,chipIndex:0,value},sample,id);
      if(cmd){
        const before=chip.readStatus()&15;
        if(cmd.kind==='start-request'){
          starts++;
          busyRequests+=cmd.voices.filter(v=>before&(1<<(v-1))).length;
        }else stops++;
        lastCommand={...cmd,before};
      }
      chip.writeOki6295(0,value);
    }else throw Error('Invalid OKI access');
  }
  if(!reads) throw Error('No OKI status reads');
  return {starts,stops,busyRequests,reads,mismatches,firstMismatch,...(targetReads?{targetReads,targetMismatches}:{})};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [trace,bank,pin,mode]=process.argv.slice(2);
  if(!bank) throw Error('Usage: node scripts/compare_cps1_oki_bus.mjs trace.json bank.rom [initialPin7] [--clocks]');
  const capture=JSON.parse(readFileSync(trace)), image=readFileSync(bank);
  const run=timing=>compareOkiBus(capture,image,pin===undefined?undefined:Number(pin),undefined,timing);
  if(mode && mode!=='--clocks') throw Error('Unknown comparison option');
  const report=mode ? Object.fromEntries(['renderer','raw','integer-frame','mame'].map(key=>[key,run(key)])) : run();
  console.log(JSON.stringify(report,null,2));
  if((mode?report.mame:report).mismatches) process.exitCode=1;
}
