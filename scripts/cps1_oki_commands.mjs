// SPDX-License-Identifier: BSD-3-Clause

// Scan before the requested window too: the select and start bytes can be
// separated by waits or by writes to unrelated registers.
export function createOkiCommandReader() {
  const pending = new Map();
  return function read(event, sample, offset) {
    if (event.type !== 'okim6295-write' || event.register !== 0) return null;
    const {chipIndex, value} = event;
    const previous = pending.get(chipIndex);
    if (previous) pending.delete(chipIndex);
    else if (value & 0x80) {
      pending.set(chipIndex, {phrase:value & 127, selectSample:sample, selectOffset:offset});
      return null;
    }
    const mask = previous ? value >> 4 : (value >> 3) & 15;
    const voices = [1, 2, 3, 4].filter(voice => mask & (1 << (voice - 1)));
    const location = {sample, offset, chipIndex};
    if (previous) return {...location, kind:'start-request', ...previous, voices, attenuation:value & 15};
    return {...location, kind:'stop-request', voices};
  };
}

// Adjacency in the decoded command stream, independent of playback status.
// The 16-sample window is a survey threshold, not a driver rule.
export function createOkiSurveyReader(){
  const read=createOkiCommandReader(), last=new Map();
  return (event,sample,offset)=>{
    const cmd=read(event,sample,offset);
    if(!cmd) return null;
    const prev=last.get(cmd.chipIndex);
    if(cmd.kind==='start-request'){
      cmd.startByte=event.value;
      cmd.afterStop=prev?.kind==='stop-request' && cmd.voices.length>0 &&
        prev.voices.join()===cmd.voices.join() && cmd.selectSample-prev.sample<=16;
      cmd.repeat=prev?.kind==='start-request' && prev.startByte===cmd.startByte &&
        prev.phrase===cmd.phrase && sample-prev.sample<=16;
      cmd.repeatAfterStop=cmd.repeat && prev.afterStop;
    }
    last.set(cmd.chipIndex,cmd);
    return cmd;
  };
}
