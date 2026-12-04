// SPDX-License-Identifier: BSD-3-Clause
// Decode at the source rate. AudioContext.decodeAudioData would resample.
export function decodeWav(buffer) {
  const view = new DataView(buffer);
  const tag = offset => String.fromCharCode(...new Uint8Array(buffer,offset,4));
  if (buffer.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw Error('Expected a RIFF WAVE file');
  const end = view.getUint32(4,true)+8;
  if (end > buffer.byteLength) throw Error('Truncated RIFF file');
  let fmt, data, size;
  for (let i=12;i+8<=end;) {
    const name=tag(i), n=view.getUint32(i+4,true), start=i+8;
    if (start+n>end) throw Error('Truncated WAV chunk');
    if (name==='fmt ' && n>=16) fmt=start;
    if (name==='data') {data=start; size=n;}
    i=start+n+(n%2);
  }
  if (!fmt || !size) throw Error('Missing WAV format or samples');
  const format=view.getUint16(fmt,true), channels=view.getUint16(fmt+2,true);
  const rate=view.getUint32(fmt+4,true), stride=view.getUint16(fmt+12,true), bits=view.getUint16(fmt+14,true);
  if (!channels || !rate || stride!==channels*bits/8 || size%stride ||
      !(format===1 && [8,16,24,32].includes(bits) || format===3 && bits===32)) throw Error('Use integer PCM or 32-bit float WAV');
  const length=size/stride;
  const samples=new Int8Array(length+1);
  for (let i=0;i<length;i++) {
    let sum=0;
    for (let c=0;c<channels;c++) {
      const p=data+i*stride+c*(bits/8);
      if (format===3) sum+=view.getFloat32(p,true)*128;
      else if (bits===8) sum+=view.getUint8(p)-128;
      else if (bits===16) sum+=view.getInt16(p,true)/256;
      else if (bits===24) sum+=(view.getInt8(p+2)+view.getUint16(p,true)/65536);
      else sum+=view.getInt32(p,true)/16777216;
    }
    samples[i]=Math.max(-128,Math.min(127,Math.round(sum/channels)));
  }
  // A WAV has no physical guard byte. Pad with silence for interpolation.
  return {samples,rate};
}
