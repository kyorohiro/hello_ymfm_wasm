// SPDX-License-Identifier: BSD-3-Clause
// One octave of divisors measured at keys 36..47 in the Klonoa fixture.
const divisors=[2004,1891,1785,1685,1591,1501,1417,1337,1262,1192,1125,1062];
export const pulseWidths=[0.125,0.25,0.5,0.75];
// Integer endpoints observed in Klonoa Title. 24..27 write 0x800
// before the PSG masks the period to 11 bits.
function pitchEndpoint(key) {
  if (key<2) return 2016;
  if (key<5) return 1922;
  if (key<12 || key===89 || key>=94) return 44;
  if (key>=24 && key<28) return 2048;
  const steps=key<24 ? key-12 : key<36 ? key-16 : key-36;
  return 2048-Math.ceil(divisors[steps%12]/2**Math.floor(steps/12));
}

export function squareFrequency(pitch) {
  const bounded=Math.max(0,Math.min(127,pitch));
  const key=Math.floor(bounded);
  const start=pitchEndpoint(key);
  // The interval below key 36 approaches the divisor for key 56.
  const end=pitchEndpoint(key===35 ? 56 : key+1);
  const register=Math.floor(start+(end-start)*(bounded-key))&2047;
  return 131072/(2048-register);
}

export const squareAdsr=Object.freeze({attack:0,decay:0,sustain:15,release:0});
export const squareLimits=Object.freeze({attack:7,decay:7,sustain:15,release:7});

export function validSquareAdsr(value) {
  return value && Object.entries(squareLimits).every(([key,max])=>
    Number.isInteger(value[key]) && value[key]>=0 && value[key]<=max);
}

// The driver tracks a software level. At stage boundaries it reloads NR12
// and triggers the PSG, whose own 64 Hz timer then changes the audible level.
export class SquareEnvelope {
  constructor(params=squareAdsr,peak=15) {
    this.peak=peak;
    this.params=params;
    if (params.attack) this.enter('attack',0,params.attack);
    else this.decay();
  }
  enter(stage,level,period) {
    Object.assign(this,{stage,level,period,remaining:period});
    this.register=(level<<4)|(stage==='attack'||stage==='sustain'||stage==='idle' ? 8 : 0)|period;
  }
  decay() {
    if (this.params.decay) this.enter('decay',this.peak,this.params.decay);
    else this.sustain();
  }
  sustain() {
    const level=this.sustainLevel;
    this.enter(this.params.sustain?'sustain':'idle',level,0);
  }
  get sustainLevel() { return (this.peak*this.params.sustain+15)>>4; }
  release() {
    if (this.stage==='release' || this.stage==='idle') return;
    if (this.params.release && this.level) this.enter('release',this.level,this.params.release);
    else this.enter('idle',0,0);
  }
  edit(params) {
    const previous=this.params;
    this.params=params;
    if (this.stage==='sustain') this.sustain();
    else if (this.period && previous[this.stage]!==params[this.stage]) {
      const period=params[this.stage];
      if (period) this.enter(this.stage,this.level,period);
      else if (this.stage==='attack') this.decay();
      else if (this.stage==='decay') this.sustain();
      else this.enter('idle',0,0);
    }
  }
  tick() {
    if (!this.period || --this.remaining>0) return;
    this.remaining=this.period;
    if (this.stage==='attack') {
      if (++this.level>=this.peak) this.decay();
    } else if (this.stage==='decay') {
      if (--this.level<=this.sustainLevel) this.sustain();
    } else if (--this.level===0) this.enter('idle',0,0);
  }
}

// PSG hardware amplitude timer shared by the square and noise channels.
export class PsgAmplitude {
  envelopeClock=0;
  level=0;
  updateAmplitude(voice,rate) {
    this.envelopeClock+=64;
    const tick=this.envelopeClock>=rate;
    if (tick) this.envelopeClock-=rate;
    if (!voice) {this.voice=null;this.level=0;return false;}
    const reg=voice.register ?? voice.env?.register ?? 0xf8;
    const trigger=!this.voice || voice.id!==this.voice.id || reg!==this.register || voice.trigger!==this.voice.trigger;
    if (trigger) {this.register=reg;this.level=reg>>4;this.timer=1;}
    this.voice=voice;
    if (tick && (reg&7) && --this.timer===0) {
      this.timer=reg&7;
      this.level=Math.max(0,Math.min(15,this.level+((reg&8)?1:-1)));
    }
    return trigger;
  }
}

// Integrate the rectangular wave over each host sample's phase interval.
export class SquareOutput extends PsgAmplitude {
  phase=0;
  sweepPhase=0.25;
  next(voice,rate) {
    this.sweepPhase+=128/rate;
    const sweepTick=this.sweepPhase>=1;
    if (sweepTick) this.sweepPhase-=1;
    const changedPitch=voice && (voice.hz!==this.voice?.hz || voice.pitchWrite!==this.voice?.pitchWrite);
    const trigger=this.updateAmplitude(voice,rate);
    if (!voice) return 0;
    const sweep=voice.sweep ?? 0;
    if (trigger || changedPitch) this.frequency=2048-Math.round(131072/voice.hz);
    if (trigger) {
      this.phase=0;
      this.sweepTimer=sweep>>4;
      this.sweepMuted=false;
      if ((sweep>>4) && (sweep&7) && !(sweep&8))
        this.sweepMuted=this.frequency+(this.frequency>>(sweep&7))>2047;
    }
    if (sweepTick && !this.sweepMuted && (sweep>>4) && (sweep&7) && --this.sweepTimer===0) {
      this.sweepTimer=sweep>>4;
      const shift=sweep&7;
      const delta=this.frequency>>shift;
      this.frequency+=(sweep&8) ? -delta : delta;
      if (!(sweep&8)) this.sweepMuted=this.frequency+(this.frequency>>shift)>2047;
    }
    if (this.sweepMuted) {this.level=0;return 0;}
    const width=pulseWidths[voice.duty],step=131072/(2048-this.frequency)/rate;
    const end=this.phase+step,whole=Math.floor(end),fraction=end-whole;
    const low=whole*width+Math.min(fraction,width)-Math.min(this.phase,width);
    this.phase=fraction;
    return (1-2*low/step)*this.level/15;
  }
}
