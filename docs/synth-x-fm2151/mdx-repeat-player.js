// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {mdxCommandChunks} from './mdx-encoder.js';

function* repeatedEvents({timeline,start,period,extra}) {
  const events=timeline.events;
  const first=events.findIndex(e=>e.tick>=start);
  const end=events.findIndex(e=>e.tick>=start+period);
  yield* events.slice(0,end);
  for (let pass=1;pass<=extra;pass++) {
    for (let i=first;i<end;i++) yield {...events[i],tick:events[i].tick+pass*period};
  }
  for (let i=end;i<events.length;i++) yield {...events[i],tick:events[i].tick+extra*period};
}

export class MdxRepeatParser extends Ym2612VGM {
  constructor(bytes,plan) {
    super(bytes);
    const timeline={...plan.timeline,events:repeatedEvents(plan),
      lastTick:plan.timeline.lastTick+plan.period*plan.extra};
    this.source=mdxCommandChunks(timeline,plan.frames+1);
    this.source.next(); // The worker already supplied the header and PCM banks.
    this.chunks=[this.bytes];
    this.chunk=0;
  }
  selectChunk(index) {
    this.chunk=index;
    this.bytes=this.chunks[index];
    this.view=new DataView(this.bytes.buffer,this.bytes.byteOffset,this.bytes.byteLength);
  }
  readCommand() {
    if (!this.ended && this.position===this.bytes.length) {
      const next=this.chunk+1;
      if (next===this.chunks.length) {
        const part=this.source.next();
        if (part.done) throw Error('Missing MDX end command.');
        this.chunks.push(part.value);
      }
      this.selectChunk(next);
      this.position=0;
    }
    return super.readCommand();
  }
  reset() {this.selectChunk(0);super.reset();}
  savePlaybackState() {return {...super.savePlaybackState(),chunk:this.chunk};}
  loadPlaybackState(state) {this.selectChunk(state.chunk);super.loadPlaybackState(state);}
}
