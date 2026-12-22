// SPDX-License-Identifier: BSD-3-Clause

// 1941 issues this reset per FM track at END. SF2CE also uses the
// sequence on a host fade command, but not on a score END.
export function silenceFmChannel(ch){
  const writes=[];
  for(const [base,value] of [[0x60,127],[0x80,0],[0xa0,0],[0xc0,0],[0xe0,255]])
    for(let i=0;i<4;i++)writes.push({register:base+ch+i*8,value});
  writes.push({register:8,value:120+ch},{register:8,value:ch});
  return writes;
}

// Original audition instrument 0: four independent sine operators, one audible.
// Order describes the demo patch loader; driver instrument timing is still open.
export function auditionPatch(channel, instrument) {
  if (instrument !== 0) return null;
  const writes = [{register:0x20 + channel, value:0xc7}];
  for (let op = 0; op < 4; op++) {
    const offset = channel + op * 8;
    for (const [register, value] of [[0x40,1], [0x60,op ? 127 : 18], [0x80,31],
      [0xa0,0], [0xc0,0], [0xe0,15]]) writes.push({register:register + offset, value});
  }
  return writes;
}

// Fixed-size V4.25 records, indexed directly by INSTR. Accept a table slice,
// not a ROM image (the table address depends on the game).
export function readFm425Table(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length % 40 || bytes.length > 128 * 40)
    throw RangeError('Expected 1–128 complete 40-byte FM instruments');
  const table = [];
  for (let offset = 0; offset < bytes.length; offset += 40) {
    const record = bytes.slice(offset, offset + 40);
    if (!(record[0] || record[1] || record[4] || record[5])) break;
    table.push(record);
  }
  if (!table.length) throw RangeError('No active FM instrument entries');
  return table;
}

export function fm425KeyMask(record) {
  return (record[7] >> 3) & 15;
}

export function fm425Route(channel, record, outputBits) {
  return {register:0x20 + channel, value:outputBits | (record[5] & 63)};
}

// Register slot order. Each threshold is the first algorithm in which
// that slot feeds the output rather than another operator.
export const firstCarrierAlgorithm = [7,5,4,0];

// 3.50 indexes two key response curves by KC bits 1..6.
// Integer fits, including the end stops measured in msword.
function keyScale350(kc, falling) {
  const x=(kc>>1)-6;
  if (!falling) return x===52 ? 254 : Math.min(255,Math.max(0,Math.round(x*256/52)));
  if (x<=0) return 255;
  if (x>52) return 0;
  const curve=n=>Math.round(n*n*128/676);
  return x<=26 ? 255-curve(x) : Math.max(1,curve(52-x)-1);
}

// Magic Sword's music header uses base level 123. Priority effects
// use the wrapped operand directly, without the music adjustment.
export function masterAttenuation350(master,priority) {
  const raw=(127-master)&255;
  return priority ? raw : Math.min(127,4+raw);
}

export function fm350VolumeWrites(channel,record,volume=127,kc=0,bias=127,master=127,priority=0) {
  const position=(bias>>2)&31;
  const distance=position<16 ? 15-position : 16-position;
  const attenuation=((127-volume)&255)+masterAttenuation350(master,priority);
  return firstCarrierAlgorithm.map((threshold,slot)=>{
    const offset=8+slot*3;
    const scale=record[offset+1], weight=record[offset+2];
    const keyLevel=(keyScale350(kc,scale&128)*(scale&15))>>7;
    const adjustment=Math.trunc(distance*((weight>>4)&7)/8);
    const level=record[offset]+(weight&15)+keyLevel+(position<16 ? 16 : 15)+adjustment;
    const carrier=(record[5]&7)>=threshold;
    return {register:0x60+channel+slot*8,value:Math.min(127,level+(carrier?attenuation:0))};
  });
}

// Empirical 4.25 model for SF2CE. See VERIFICATION.md, NOTE levels.
// key is the one-based semitone corresponding to the attack KC.
function slotLevel(record, slot, trackVolume, key, bias, master) {
  const packed = record[10 + slot * 3];
  // SF2CE $19 uses bits 2–6. Both middle positions give zero offset.
  const position = (bias >> 2) & 31;
  const distance = position < 16 ? 15 - position : 16 - position;
  const base = 16 + (packed & 15) + Math.trunc(distance * ((packed >> 4) & 7) / 8)
    + record[8 + slot * 3];
  const step = Math.max(0, Math.floor((key - 10) * 2 / 3));
  const scale = Math.min(255, Math.round(step * 256 / 52));
  const scaled = base + ((scale * (record[9 + slot * 3] & 15)) >> 7);
  if ((record[5] & 7) < firstCarrierAlgorithm[slot]) return scaled & 127;
  // SF2CE $1A changes carrier attenuation on attack. High-bit values mute.
  return master > 127 ? 127 : Math.min(127, scaled + 3 + (127 - trackVolume) + (127 - master));
}

export function fm425VolumeWrites(channel, record, volume = 127, key = 0, bias = 127, master = 127) {
  return firstCarrierAlgorithm.map((_,slot) => ({
    register:0x60 + channel + slot * 8, value:slotLevel(record,slot,volume,key,bias,master)
  }));
}

// Plain preview banks retain the original route-first patch layout. The driver
// also clears sensitivity on INSTR and fade restore for unmodulated voices.
export function driverPatch425(channel, patch) {
  if (patch.writes[0].register !== 0x20+channel) return patch.writes;
  return [{register:0x38+channel,value:0}, ...patch.writes];
}

export function fm425Patch(channel, record, outputBits = 0xc0) {
  const algorithm = record[5] & 7, feedback = (record[5] >> 3) & 7;
  const writes = [];
  // SF2CE +1 bit 7 loads the shared hardware LFO. Bit 1 acts at Key On.
  if (record[1] & 0x80) {
    writes.push({register:0x1b,value:(record[1]>>5)&3}, {register:0x18,value:record[2]},
      {register:0x19,value:0x80|record[3]}, {register:0x19,value:record[4]},
      {register:0x38+channel,value:record[6]});
  }
  writes.push(fm425Route(channel, record, outputBits));
  // Parameter-major. Four TL writes follow at NOTE, even on repeated attacks.
  // Keep the full batch even when the previous instrument shares values.
  for (const [base,index] of [[0x40,20],[0x80,24],[0xa0,28],[0xc0,32],[0xe0,36]]) {
    for (let slot = 0; slot < 4; slot++)
      writes.push({register:base + channel + slot * 8,value:record[index+slot]});
  }
  return {algorithm,feedback,keyMask:fm425KeyMask(record),writes};
}

// Two original records: a single sine carrier and a two-operator FM voice.
export const demoFm425 = Uint8Array.of(
  0,0,0,0,0,7,0,0x78, 2,0,0, 111,0,0, 111,0,0, 111,0,0,
  1,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15,
  0,0,0,0,0,0x24,0,0x78, 0,0,0, 111,0,0, 2,0,0, 111,0,0,
  3,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15
);

// Give the audible carrier a nonzero bias weight in each 3.50 example.
export const demoFm350 = demoFm425.slice();
demoFm350[10]=0x70;
demoFm350[40+16]=0x50;

// The event view must preserve bus order for both slot-major and grouped patches.
export function patchRegisterLines(writes, keyMask=15) {
  const fields=['DT1/MUL','TL','KS/AR','AM/D1R','DT2/D2R','D1L/RR'];
  const hex=n=>'$'+n.toString(16).toUpperCase().padStart(2,'0');
  const slots=[1,3,2,4].map((op,i)=>
    'Slot '+(i+1)+(keyMask & (1<<(op-1)) ? ' On' : ' Off')+' (OP'+op+')');
  const lines=[slots.join(' · ')];
  let previous;
  for(const {register,value} of writes){
    const word=hex(register)+'←'+hex(value);
    if(register<0x40){
      const label = register===27 ? 'LFO waveform' : register===24 ? 'LFO rate' :
        register===25 ? (value&128 ? 'PM depth' : 'AM depth') :
        register>=56 ? 'PMS / AMS' : 'Route / FB / Alg';
      lines.push(label+' · '+word);
      previous=undefined;
      continue;
    }
    const field=fields[(register>>5)-2], slot=((register>>3)&3)+1;
    const label='S'+slot+' '+field+' '+word;
    if(!previous || (previous.field!==field && previous.slot!==slot)) lines.push(label);
    else lines[lines.length-1]+=' · '+label;
    previous={field,slot};
  }
  return lines;
}

// V2.00 (1941). Register slots are ordered OP1, OP3, OP2, OP4.
// Original sine and two-operator examples, independent of game data.
export const demoFm200 = Uint8Array.of(
  120,0,0,0,0,0,0,7, 1,1,1,1,18,127,127,127,
  31,31,31,31,0,0,0,0, 0,0,0,0,15,15,15,15,
  120,0,0,0,0,0,0,4, 2,1,1,1,28,127,18,127,
  31,31,31,31,0,0,0,0, 0,0,0,0,15,15,15,15
);

export function readFm32Table(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length % 32 || bytes.length > 256 * 32)
    throw RangeError('Expected 1–256 complete 32-byte FM instruments');
  return Array.from({length: bytes.length / 32}, (_, i) => new Uint8Array(bytes.subarray(i*32,i*32+32)));
}

export const readFm200Table = readFm32Table;

// 5.00 and 5.02 share the record size with 2.00, but TL comes last.
export const demoFm5 = new Uint8Array(64);
for (const start of [0,32]) {
  const src=demoFm200.subarray(start,start+32);
  demoFm5.set([src[0],0,0,0,0,0,0,192|src[7],...src.slice(8,12),
    ...src.slice(16),...src.slice(12,16)],start);
}

export function demoFmBank(version) {
  if (version==='2.00') return demoFm200;
  if (version==='3.50') return demoFm350;
  if (version==='4.25') return demoFm425;
  if (version==='5.00' || version==='5.02') return demoFm5;
  throw RangeError('Unsupported FM driver version');
}

export function fm5Patch(channel,record) {
  const writes=[];
  if (record[1]) writes.push({register:24,value:record[1]},
    {register:25,value:record[3]},{register:25,value:record[4]},{register:27,value:record[5]});
  writes.push({register:56+channel,value:record[1]?record[6]:0},{register:32+channel,value:record[7]});
  for (let i=0;i<20;i++)
    writes.push({register:64+channel+8*i+(i>=4?32:0),value:record[8+i]});
  return {writes,algorithm:record[7]&7,feedback:(record[7]>>3)&7,keyMask:(record[0]>>3)&15};
}

// BGM with full song gain ($D019 in 5.00 or $D01B in 5.02 = 255), no host fade.
export function fm5Master(master=127) {
  return (((master&127)*2+1)*255)>>8;
}

// FM and OKI use the same BGM high-byte multiply before chip-specific scaling.
export function bgmLevel5(volume,master) {
  return (((volume ? volume+1 : 0)&255)*fm5Master(master))>>8;
}

export function fm5FadeMask(record) {
  return firstCarrierAlgorithm.reduce((mask,threshold,i)=>
    (record[28+i]&128)||(record[7]&7)<threshold ? mask : mask|(1<<i),0);
}

export function fm5Levels(channel,record,volume=0,master,effect=false) {
  const level=effect ? volume : bgmLevel5(volume,master), mask=fm5FadeMask(record);
  return firstCarrierAlgorithm.map((threshold,i)=>{
    const raw=record[28+i];
    const fixed=!(mask&(1<<i));
    const value=fixed ? raw&127 : Math.min(127,raw+(level^127));
    return {register:96+channel+8*i,value};
  });
}

export function fm200Route(channel, previous, operand) {
  return {register:32+channel,value:(previous & 63) | operand};
}

export function fm200Levels(channel, record, volume=127, route=record[7]) {
  return firstCarrierAlgorithm.map((threshold, slot) => {
    const base = record[12+slot];
    // The accumulator wraps before the high-bit saturation check.
    const value = (route&7) < threshold ? base : Math.min(127,(base+127-volume)&255);
    return {register:96+8*slot+channel,value};
  });
}

export function fm200Patch(channel, record, previous=192, volume) {
  const writes = [];
  if (record[1]) {
    writes.push({register:27,value:record[2]}, {register:24,value:record[3]},
      {register:25,value:128|record[4]}, {register:25,value:record[5]});
  }
  writes.push({register:56+channel,value:record[1]?record[6]:0}, {register:32+channel,value:(previous&192)|record[7]});
  for (const offset of [8,16,20,24,28]) {
    for (let i=0;i<4;i++) writes.push({register:offset*8+i*8+channel,value:record[offset+i]});
  }
  writes.push(...fm200Levels(channel,record,volume));
  return {writes,algorithm:record[7]&7, feedback:(record[7]>>3)&7, keyMask:(record[0]>>3)&15};
}

// Keep the original pair's pitches and levels. Enable only PM or only AM.
export function demoLfoBank(version, mode) {
  const late = version==='5.00' || version==='5.02';
  const early = version === '2.00', vibrato = mode === 'vibrato';
  if ((!late && !early && version !== '4.25' && version !== '3.50') || (!vibrato && mode !== 'tremolo'))
    throw RangeError('Expected a 2.00, 3.50 4.25 or 5.x vibrato or tremolo bank');
  const table = demoFmBank(version).slice();
  const rate = 0xc8, pm = vibrato ? 48 : 0, am = vibrato ? 0 : 24;
  for (let start=0;start<table.length;start+=early || late ? 32 : 40) {
    table.set(late ? [rate,2,128|pm,am,2] : early ? [1,2,rate,pm,am] : [0xc0,rate,pm,am], start+1);
    table[start+6] = vibrato ? 0x50 : 3;
    if (!vibrato) for (let op=0;op<4;op++) table[start+(late ? 16 : early ? 20 : 28)+op] |= 128;
  }
  return table;
}
