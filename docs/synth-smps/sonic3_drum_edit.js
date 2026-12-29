// SPDX-License-Identifier: BSD-3-Clause
// Project records contain a source request ID and a DAC.ini delay byte.
// Source zero carries a private raw DPCM payload after these two bytes.
const equal=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);

export function addDrumEdits(sounds,drums) {
  const sources=new Map(drums);
  const files=new Map();
  for(const [id,d] of sources) if(!files.has(d.file.toLowerCase())) files.set(d.file.toLowerCase(),id);
  for(const [id,d] of sources) {
    const original=Uint8Array.of(files.get(d.file.toLowerCase()),d.rate);
    function valid(a) {
      return a[0]===0?a.length>=3 && a.length<=65537:a.length===2 && sources.has(a[0]);
    }
    function resolve(a) {
      if(!valid(a)) throw Error('Invalid DAC assignment');
      const source=a[0]?sources.get(a[0]):{compr:'DPCM',file:'DAC/Custom DPCM',bytes:a.subarray(2)};
      return {...source,rate:a[1]};
    }
    const edit={original,bytes:original.slice(),draft:original.slice(),files,valid,
      fileName:source=>sources.get(source).file,
      preview(){return resolve(this.draft);},
      get dirty(){return !equal(this.bytes,this.draft);},
      get changed(){return !equal(original,this.bytes);},
      apply(){
        // Replace the object so cached streams keep their original timing.
        const next=this.draft.slice();
        drums.set(id,resolve(next));
        this.bytes=next;
      },
      discard(){this.draft=this.bytes.slice();},
      restore(){this.draft=original.slice();},
      assign(source){
        const next=Uint8Array.of(source,this.draft[1]);
        if(!sources.has(source)) throw Error('Missing DAC source');
        this.draft=next;
      },
      replace(data){
        if(!(data instanceof Uint8Array) || !data.length || data.length>65535)
          throw Error('Expected 1–65535 raw DPCM bytes');
        const next=new Uint8Array(data.length+2);
        next[1]=this.draft[1];
        next.set(data,2);
        this.draft=next;
      }
    };
    sounds.set('dac:'+(id|128),edit);
  }
}
