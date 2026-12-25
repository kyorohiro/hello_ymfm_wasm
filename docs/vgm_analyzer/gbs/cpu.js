// SPDX-License-Identifier: BSD-3-Clause
// SM83 instructions used by subroutine-style GBS drivers. The host owns the bus.
export function createCpu(read, write, stack, rstBase, song) {
  const r = new Uint8Array(8); // B C D E H L (HL) A
  const Z=128, N=64, H=32, C=16;
  let f=0, sp=stack, pc=0;
  r[7]=song;
  const pair = i => i===3 ? sp : (r[2*i]<<8)|r[2*i+1];
  function setPair(i,v) {
    if(i===3) sp=v&65535;
    else {r[2*i]=v>>8;r[2*i+1]=v;}
  }
  const get = i => i===6 ? read(pair(2)) : r[i];
  function put(i,v) {if(i===6) write(pair(2),v&255); else r[i]=v;}
  function byte() {const v=read(pc);pc=(pc+1)&65535;return v;}
  const word = () => byte() | (byte()<<8);
  const signed = v => v<128?v:v-256;
  function push(v) {sp=(sp-1)&65535;write(sp,v>>8);sp=(sp-1)&65535;write(sp,v&255);}
  function pop() {const v=read(sp)|(read((sp+1)&65535)<<8);sp=(sp+2)&65535;return v;}
  const condition = i => Boolean(f & (i<2?Z:C)) === Boolean(i&1);
  function alu(op,v) {
    const a=r[7], carry=Number(Boolean(f&C));
    let n;
    if(op<2) {
      const k=op===1?carry:0;
      n=a+v+k;f=((a&15)+(v&15)+k>15?H:0)|(n>255?C:0);
    } else if(op===2||op===3||op===7) {
      const k=op===3?carry:0;
      n=a-v-k;f=N|((a&15)<(v&15)+k?H:0)|(n<0?C:0);
    } else {
      n=op===4?a&v:op===5?a^v:a|v;f=op===4?H:0;
    }
    if(!(n&255)) f|=Z;
    if(op!==7) r[7]=n;
  }
  function rotate(op,v) {
    const carry=Number(Boolean(f&C));
    const out=op===6?0:op===0||op===2||op===4?v>>7:v&1;
    const values=[v*2+out,(v>>1)+(out<<7),v*2+carry,(v>>1)+(carry<<7),
      v*2,(v>>1)|(v&128),(v>>4)|(v<<4),v>>1];
    const result=values[op]&255;
    f=(result?0:Z)|(out?C:0);return result;
  }
  function step(op) {
    const y=(op>>3)&7,z=op&7,p=y>>1;
    if(op<0x40) {
      switch(z) {
        case 0:
          if(op===0) return;
          if(op===8){const a=word();write(a,sp&255);write((a+1)&65535,sp>>8);return;}
          if(op===0x10) break;
          {const d=signed(byte());if(y===3||condition(y-4))pc=(pc+d)&65535;return;}
        case 1:
          if(!(y&1)) setPair(p,word());
          else {const a=pair(2),b=pair(p);f=(f&Z)|((a&4095)+(b&4095)>4095?H:0)|(a+b>65535?C:0);setPair(2,a+b);}
          return;
        case 2: {
          const a=pair(Math.min(p,2));
          if(y&1)r[7]=read(a);else write(a,r[7]);
          if(p>=2)setPair(2,a+(p===2?1:-1));return;
        }
        case 3:setPair(p,pair(p)+(y&1?-1:1));return;
        case 4:case 5:{
          const v=get(y),dec=z===5,n=(v+(dec?-1:1))&255;
          f=(f&C)|(dec?N:0)|((v&15)===(dec?0:15)?H:0)|(n?0:Z);put(y,n);return;
        }
        case 6:put(y,byte());return;
        case 7:
          if(y<4){r[7]=rotate(y,r[7]);f&=~Z;return;}
          if(y===4){
            let adjust=0,carry=f&C;
            if((f&H)||(!(f&N)&&(r[7]&15)>9))adjust|=6;
            if(carry||(!(f&N)&&r[7]>0x99)){adjust|=0x60;carry=C;}
            r[7]+=(f&N)?-adjust:adjust;f=(f&N)|carry|(r[7]?0:Z);
          }else if(y===5){r[7]^=255;f|=N|H;}
          else f=(f&Z)|(y===6?C:(f&C)^C);
          return;
      }
    } else if(op<0x80) {if(op!==0x76){put(y,get(z));return;}}
    else if(op<0xc0){alu(y,get(z));return;}
    else {
      switch(z){
        case 0:
          if(y<4){if(condition(y))pc=pop();return;}
          if(y===4){write(0xff00+byte(),r[7]);return;}
          if(y===6){r[7]=read(0xff00+byte());return;}
          {const v=byte(),n=sp+signed(v);f=((sp&15)+(v&15)>15?H:0)|((sp&255)+v>255?C:0);setPair(y===5?3:2,n);return;}
        case 1:
          if(!(y&1)){const v=pop();if(p===3){r[7]=v>>8;f=v&0xf0;}else setPair(p,v);}
          else if(p<2)pc=pop();else if(p===2)pc=pair(2);else sp=pair(2);
          return;
        case 2:
          if(y<4){const a=word();if(condition(y))pc=a;}
          else {const a=y&1?word():0xff00+r[1];if(y<6)write(a,r[7]);else r[7]=read(a);}
          return;
        case 3:
          if(y===0){pc=word();return;}
          if(y===1){
            const cb=byte(),i=cb&7,bit=(cb>>3)&7,v=get(i);
            switch(cb>>6){
              case 0:put(i,rotate(bit,v));break;
              case 1:f=(f&C)|H|(v&(1<<bit)?0:Z);break;
              case 2:put(i,v&~(1<<bit));break;
              case 3:put(i,v|(1<<bit));break;
            }return;
          }
          if(y>=6)return; // EI/DI; the host invokes PLAY directly
          break;
        case 4:
          if(y<4){const a=word();if(condition(y)){push(pc);pc=a;}return;}break;
        case 5:
          if(!(y&1)){push(p===3?(r[7]<<8)|f:pair(p));return;}
          if(p===0){const a=word();push(pc);pc=a;return;}break;
        case 6:alu(y,byte());return;
        case 7:push(pc);pc=(rstBase+y*8)&65535;return;
      }
    }
    throw Error('Unsupported GBS instruction 0x'+op.toString(16)+' at 0x'+((pc-1)&65535).toString(16));
  }
  function call(address) {
    const before=sp;
    push(0xffff);pc=address;
    for(let budget=100000;budget>0;budget--){
      step(byte());
      if(pc===0xffff && sp===before)return;
    }
    throw Error('GBS driver did not return within its instruction budget');
  }
  // Private checkpoints between complete host calls. No external state files.
  call.save=()=>({registers:r.slice(),f,sp,pc});
  call.restore=state=>{r.set(state.registers);({f,sp,pc}=state);};
  return call;
}
