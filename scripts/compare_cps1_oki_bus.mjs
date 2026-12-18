// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Oki6295AudioEngine} from '../docs/js/okim6295audioengine.js';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';

// Standard sf2ce board, 1 MHz. Start from idle with a known pin level.
// Status reveals active slots only; phrase and attenuation are command operands.
export function compareOkiBus({bus,timebaseHz},rom,initialPin,onPcm){
  if(timebaseHz!==44100 || !bus?.length || bus[0].id!==0) throw Error('Expected full 44100 Hz bus capture');
  if(!(rom instanceof Uint8Array)||rom.length!==0x40000) throw Error('Expected 256 KiB OKI image');
  if(initialPin!==undefined && ![0,1].includes(initialPin)) throw Error('Invalid initial pin 7');
  const chip=new Oki6295AudioEngine({clock:1000000,outputSampleRate:timebaseHz});
  chip.loadOki6295Rom(rom);
  const decode=createOkiCommandReader();
  let pin=initialPin, rendered=0, reads=0, mismatches=0, firstMismatch=null, lastCommand=null;
  let starts=0, stops=0, busyRequests=0, targetReads=0, targetMismatches=0;
  if(pin!==undefined) chip.writeOki6295(12,pin);
  for(const {id,port,access,value,sample,z80Pc,targetBit} of bus){
    if(port!=='oki' && port!=='okiPin7') continue;
    if(!Number.isSafeInteger(sample)||sample<rendered||!Number.isInteger(value)||value<0||value>255)
      throw Error('Invalid OKI bus event '+id);
    while(rendered<sample){
      const n=Math.min(65536,sample-rendered);
      const pcm=chip.processFrames(n);
      onPcm?.(pcm.left);
      rendered+=n;
    }
    if(port==='okiPin7'){
      if(access!=='W') throw Error('Unexpected pin read');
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
  const [trace,bank,pin]=process.argv.slice(2);
  if(!bank) throw Error('Usage: node scripts/compare_cps1_oki_bus.mjs trace.json bank.rom [initialPin7]');
  const report=compareOkiBus(JSON.parse(readFileSync(trace)),readFileSync(bank),pin===undefined?undefined:Number(pin));
  console.log(JSON.stringify(report,null,2));
  if(report.mismatches) process.exitCode=1;
}
