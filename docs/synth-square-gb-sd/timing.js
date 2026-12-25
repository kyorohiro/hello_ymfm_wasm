// SPDX-License-Identifier: BSD-3-Clause
// Narrow model of the synthetic CH2 experiments in PROBES.md.
// Units are host PLAY calls, not BPM or APU clocks.
const lengths = [96,72,48,32,36,24,16,18,12,8,6,4,3];
export function lengthUnits(code){
  if(!Number.isInteger(code)||code<0||code>=lengths.length)throw RangeError('Unknown length code');
  return lengths[code];
}

export function markerCalls(tempo,codes){
  if(!Number.isInteger(tempo)||tempo<1||tempo>255)throw RangeError('Expected E7 value 1–255');
  let units=0;
  return [1,...codes.map(code=>{
    units+=lengthUnits(code);
    return 1+Math.ceil((Math.floor(units/2)*256-59)/tempo);
  })];
}

// Each table uses its own countdown. A zero length denotes a LE16 jump.
// Refuse untested formats (chained jumps, out of range pointers).
export function readTable(bytes,address,kind){
  if(!['volume','vibrato'].includes(kind)||!(bytes instanceof Uint8Array)||
     !Number.isInteger(address)||address<0||address+bytes.length>65536)throw Error('Invalid table');
  let cursor=0,remaining=0;
  return function step(){
    if(remaining){remaining--;return null;}
    if(bytes[cursor]===0){
      if(cursor+2>=bytes.length)throw Error('Truncated table jump');
      cursor=(bytes[cursor+1]|bytes[cursor+2]<<8)-address;
    }
    if(!bytes[cursor]||cursor+1>=bytes.length)throw Error('Invalid or unsupported table entry');
    remaining=bytes[cursor]-1;
    const raw=bytes[cursor+1];
    cursor+=2;
    return kind==='vibrato'&&raw>=128?raw-256:raw;
  };
}

export function createPulseUpdates({period,volume,vibrato}){
  if(!Number.isInteger(period)||period<0||period>2047)throw RangeError('Invalid Pulse period');
  const level=readTable(volume.bytes,volume.address,'volume');
  const pitch=readTable(vibrato.bytes,vibrato.address,'vibrato');
  let call=0;
  return function advance(){
    const writes=[];
    if(++call%3===0){
      const offset=pitch(),nr22=level();
      if(offset!==null){
        const p=period+offset;
        if(p<0||p>2047)throw RangeError('Period overflow is unverified');
        writes.push([8,p&255],[9,p>>8]);
      }
      // Observed CH2 retrigger uses the base high byte, even across a pitch carry.
      if(nr22!==null)writes.push([7,nr22],[9,128|(period>>8)]);
    }
    return writes;
  };
}
