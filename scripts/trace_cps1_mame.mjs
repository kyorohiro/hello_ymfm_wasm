// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const second=10n**18n;
const ports=new Map([[0xf000,'ymAddress'],[0xf001,'ymData'],[0xf002,'oki'],
  [0xf004,'programBank'],[0xf006,'okiPin7'],[0xf008,'command0'],[0xf00a,'command1']]);

// Keep the entire selected bus window, including reads. Only resolved chip
// writes go to compare_cps1_sequence. Resolve address latches before slicing.
export function parseMameBus(log,first=0,until=Infinity){
  if(!Number.isSafeInteger(first)||first<0||until<=first||
     (until!==Infinity&&!Number.isSafeInteger(until))) throw Error('Invalid bus window');
  const bus=[], writes=[];
  let header, latch, vectorEvent, lastScoreReadEvent, lastScoreAddress, index=0, previous=-1n;
  for(const raw of log.split(/\r?\n/)){
    const line=raw.trim();
    if(!line.startsWith('CPS1')) continue;
    const meta=/^CPS1CAP (\S+) (\S+)$/.exec(line);
    if(meta){
      if(header) throw Error('Multiple MAME sessions');
      header={mame:meta[1],machine:meta[2]};
      continue;
    }
    const fields=/^CPS1BUS (\d+) (\d{18}) ([0-9A-F]{4}) ([RWVS]) ([0-9A-F]{4}) ([0-9A-F]{2})$/.exec(line);
    if(!fields||!header) throw Error('Invalid MAME trace at bus event '+index);
    const [,sec,frac,pc,access,addr,byte]=fields;
    const time=BigInt(sec)*second+BigInt(frac);
    if(time<previous) throw Error('MAME time moved backwards at bus event '+index);
    previous=time;
    const address=parseInt(addr,16),value=parseInt(byte,16),z80Pc=parseInt(pc,16);
    const probe=access==='V'||access==='S';
    const ram=access==='W' && address>=0xd000 && address<=0xd7ff;
    const port=ram ? 'workRam' : probe ? (address<0x8000 && (access==='V'?'vectorRead':'scoreRead')) : ports.get(address);
    if(!port || (address>0xf002 && (access==='W')!==(address<=0xf006)))
      throw Error('Unexpected CPS1 port at bus event '+index);
    const sample=Number((time*44100n+second/2n)/second);
    if(!Number.isSafeInteger(sample)) throw Error('Invalid MAME time');
    const id=index++;
    if(access==='W' && address===0xf000) latch={register:value,addressEvent:id};
    if(access==='V'){
      vectorEvent=id;
      lastScoreReadEvent=lastScoreAddress=undefined;
    }else if(access==='S'){
      lastScoreReadEvent=id;
      lastScoreAddress=address;
    }
    if(id<first || id>=until) continue;
    // Temporal context only. A score read can be an operand or a lookahead.
    const context={};
    if(vectorEvent!==undefined) context.vectorEvent=vectorEvent;
    if(lastScoreReadEvent!==undefined) Object.assign(context,{lastScoreReadEvent,lastScoreAddress});
    bus.push({id,attoseconds:String(time),sample,z80Pc,access:probe?'R':access,address,port,value,...context});
    if(ram || access!=='W') continue;
    const origin={busEvent:id,sample,z80Pc,value,...context};
    if(address===0xf001){
      if(!latch) throw Error('YM2151 data without address at bus event '+id);
      Object.assign(bus.at(-1),latch);
      writes.push({...origin,chip:'YM2151',...latch});
    }else if(address===0xf002) writes.push({...origin,chip:'MSM6295',register:0});
  }
  if(!bus.length || (until!==Infinity && until>index)) throw Error('Empty or incomplete bus window');
  return {...header,timebaseHz:44100,logSha256:createHash('sha256').update(log).digest('hex'),bus,writes};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [path,...bounds]=process.argv.slice(2);
  if(!path || bounds.length>2) throw Error('Usage: node scripts/trace_cps1_mame.mjs bus.log [first [endExclusive]]');
  console.log(JSON.stringify(parseMameBus(readFileSync(path,'utf8'),...bounds.map(Number))));
}
