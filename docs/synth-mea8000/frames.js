// SPDX-License-Identifier: BSD-3-Clause
// MEA8000 speech-frame fields and quantization values (Philips data book).
export const frequencies = [
  [150,162,174,188,202,217,233,250,267,286,305,325,346,368,391,415,440,466,494,523,554,587,622,659,698,740,784,830,880,932,988,1047],
  [440,466,494,523,554,587,622,659,698,740,784,830,880,932,988,1047,1100,1179,1254,1337,1428,1528,1639,1761,1897,2047,2214,2400,2609,2842,3105,3400],
  [1179,1337,1528,1761,2047,2400,2842,3400],
  [3500]
];
export const bandwidths = [726,309,125,50];
export const levels = [0,8,11,16,22,31,44,62,88,125,177,250,354,500,707,1000];
export const durations = [8,16,32,64];

export function pack(f) {
  return [
    f.bw.reduce((byte, value) => byte * 4 + value, 0),
    f.f3 * 32 + f.f2,
    f.f1 * 8 + (f.amp >> 1),
    (f.amp % 2) * 128 + f.duration * 32 + (f.noise ? 16 : f.delta & 31)
  ];
}

export function editableFrame([b, formants, amplitude, last]) {
  const pi = last & 31;
  return {
    bw: [6,4,2,0].map(shift => (b >> shift) & 3),
    f1: amplitude >> 3, f2: formants & 31, f3: formants >> 5,
    amp: (amplitude & 7) * 2 + (last >> 7),
    noise: pi === 16, delta: pi === 16 ? 0 : pi > 16 ? pi - 32 : pi,
    duration: (last >> 5) & 3
  };
}

// Patch decoded chip fields, then repack shared bytes without changing their neighbours.
export function patchFrame(bytes,params) {
  if(!params || typeof params!=='object' || Array.isArray(params)) throw TypeError('Expected frame parameters.');
  const frame=editableFrame(bytes);
  for(const [key,value] of Object.entries(params)) {
    const formant=/^f([1-3])Hz$/.exec(key);
    const width=/^bw([1-4])Hz$/.exec(key);
    if(formant || width || key==='durationMs') {
      const table=formant?frequencies[Number(formant[1])-1]:width?bandwidths:durations;
      const index=table.indexOf(value);
      if(index<0) throw RangeError(key+' must be one of '+table.join(', '));
      if(formant) frame['f'+formant[1]]=index;
      else if(width) frame.bw[Number(width[1])-1]=index;
      else frame.duration=index;
    } else if(key==='amp' || key==='delta') {
      if(!Number.isInteger(value) || value<(key==='amp'?0:-15) || value>15) throw RangeError('Invalid '+key);
      frame[key]=value;
    } else if(key==='noise' && typeof value==='boolean') frame.noise=value;
    else throw TypeError('Invalid frame parameter: '+key);
  }
  if(frame.noise && params.delta!==undefined) throw Error('Pitch delta requires voiced excitation.');
  return pack(frame);
}

export function unpack(bytes) {
  const f = editableFrame(bytes);
  return {
    bw: f.bw.map(index => bandwidths[index]),
    hz: [frequencies[0][f.f1], frequencies[1][f.f2], frequencies[2][f.f3], 3500],
    amp: levels[f.amp] / 1000, noise: f.noise, delta: f.delta, ms: durations[f.duration]
  };
}

const a = { f1:25, f2:17, f3:5, amp:12, duration:3, delta:0, noise:false, bw:[2,2,1,1] };
const i = { ...a, f1:9, f2:27, f3:6 };
const s = { ...i, noise:true, amp:4, duration:2, f1:19, f2:24, f3:6, bw:[0,0,0,0] };
export const presets = { 'あ': [a], 'あ → い': [a,i].map(frame=>({...frame, amp:9, f3:a.f3})), 'さ': [s,a] };

export function validatePreset(data) {
  const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
  if (data?.version !== 1 || !byte(data.pitch) || !Array.isArray(data.frames) ||
      !data.frames.length || !data.frames.every(row => Array.isArray(row) && row.length === 4 && row.every(byte)))
    throw Error('Expected a version 1 MEA8000 preset with an initial pitch byte and four bytes per frame.');
  return data;
}
