// Adapted from digital-sound-antiques/hes-js, revision 9b9d20c. See LICENSE.md (ISC).
const BASE_CYCLES = (
  /* prettier-ignore */
  new Uint8Array([
    8,
    7,
    3,
    4,
    6,
    4,
    6,
    7,
    3,
    2,
    2,
    2,
    7,
    5,
    6,
    6,
    // 0x
    2,
    7,
    7,
    4,
    6,
    4,
    6,
    7,
    2,
    5,
    2,
    2,
    7,
    5,
    7,
    6,
    // 1x
    7,
    7,
    3,
    4,
    4,
    4,
    6,
    7,
    4,
    2,
    2,
    2,
    5,
    5,
    6,
    6,
    // 2x
    2,
    7,
    7,
    2,
    4,
    4,
    6,
    7,
    2,
    5,
    2,
    2,
    5,
    5,
    7,
    6,
    // 3x
    7,
    7,
    3,
    5,
    8,
    4,
    6,
    7,
    3,
    2,
    2,
    2,
    4,
    5,
    6,
    6,
    // 4x
    2,
    7,
    7,
    5,
    3,
    4,
    6,
    7,
    2,
    5,
    3,
    2,
    2,
    5,
    7,
    6,
    // 5x
    7,
    7,
    2,
    17,
    4,
    4,
    6,
    7,
    4,
    2,
    2,
    2,
    7,
    5,
    6,
    6,
    // 6x
    2,
    7,
    7,
    17,
    4,
    4,
    6,
    7,
    2,
    5,
    4,
    2,
    7,
    5,
    7,
    6,
    // 7x
    4,
    7,
    2,
    7,
    4,
    4,
    4,
    7,
    2,
    2,
    2,
    2,
    5,
    5,
    5,
    6,
    // 8x
    2,
    7,
    7,
    8,
    4,
    4,
    4,
    7,
    2,
    5,
    2,
    2,
    5,
    5,
    5,
    6,
    // 9x
    2,
    7,
    2,
    7,
    4,
    4,
    4,
    7,
    2,
    2,
    2,
    2,
    5,
    5,
    5,
    6,
    // Ax
    2,
    7,
    7,
    8,
    4,
    4,
    4,
    7,
    2,
    5,
    2,
    2,
    5,
    5,
    5,
    6,
    // Bx
    2,
    7,
    2,
    17,
    4,
    4,
    6,
    7,
    2,
    2,
    2,
    2,
    5,
    5,
    6,
    6,
    // Cx
    2,
    7,
    7,
    17,
    3,
    4,
    6,
    7,
    2,
    5,
    3,
    2,
    2,
    5,
    7,
    6,
    // Dx
    2,
    7,
    2,
    17,
    4,
    4,
    6,
    7,
    2,
    2,
    2,
    2,
    5,
    5,
    6,
    6,
    // Ex
    2,
    7,
    7,
    17,
    2,
    4,
    6,
    7,
    2,
    5,
    4,
    2,
    2,
    5,
    7,
    6
    // Fx
  ])
);
const T_FLAG_CYCLES = 3;
const BLOCK_CYCLES_PER_BYTE = 6;
const ZP_BASE = 8192;
const STACK_BASE = 8448;
class HuC6280 {
  bus;
  a = 0;
  x = 0;
  y = 0;
  /** Stack pointer, low byte of $01xx. */
  s = 253;
  pc = 0;
  // Status bits, each held as 0 or 1.
  fc = 0;
  fz = 0;
  fi = 1;
  fd = 0;
  fv = 0;
  fn = 0;
  /**
   * Clock select. CSH runs the core at a third of the master clock, CSL at a
   * twelfth; the cycle counts this returns are in whichever is current, so the
   * caller converts before advancing anything else.
   */
  fast = true;
  /**
   * Set by SET, consumed by the next arithmetic instruction, which then works
   * on the zero-page byte X points at instead of the accumulator.
   */
  tFlag = false;
  /** Edge-triggered NMI, latched until taken. */
  nmiPending = false;
  /** Level-triggered IRQ: whatever the devices currently assert. */
  irqLine = false;
  /**
   * Vector for the interrupt `irqLine` stands for.
   *
   * This chip gives its three interrupt sources a vector each rather than
   * sharing one, so the controller picks which is being asked for and the CPU
   * takes it. $FFF6 is the external line (and BRK), $FFF8 the display, $FFFA
   * the timer.
   */
  irqVector = 65528;
  /**
   * Set by the step that actually entered an interrupt handler.
   *
   * A request the CPU is masking is not taken, and a caller that clears the
   * source anyway loses that interrupt: the driver never sees it, and its music
   * skips a frame. So the source is cleared on the strength of this rather than
   * on the request having been made.
   */
  irqTaken = false;
  /** Cycles owed to DMA, paid at the start of the next instruction. */
  stallCycles = 0;
  /** Penalty cycles accumulated by the instruction in flight. */
  extra = 0;
  constructor(bus) {
    this.bus = bus;
  }
  reset() {
    this.a = 0;
    this.x = 0;
    this.y = 0;
    this.s = 253;
    this.fc = 0;
    this.fz = 0;
    this.fi = 1;
    this.fd = 0;
    this.fv = 0;
    this.fn = 0;
    this.fast = true;
    this.tFlag = false;
    this.nmiPending = false;
    this.irqLine = false;
    this.stallCycles = 0;
    this.pc = this.rd16(65532);
  }
  /** Steal `n` cycles from the CPU, as the DMC's DMA unit does. */
  stall(n) {
    this.stallCycles += n;
  }
  get p() {
    return this.fc | this.fz << 1 | this.fi << 2 | this.fd << 3 | 32 | this.fv << 6 | this.fn << 7;
  }
  set p(v) {
    this.fc = v & 1;
    this.fz = v >> 1 & 1;
    this.fi = v >> 2 & 1;
    this.fd = v >> 3 & 1;
    this.fv = v >> 6 & 1;
    this.fn = v >> 7 & 1;
  }
  saveState() {
    return {
      a: this.a,
      x: this.x,
      y: this.y,
      s: this.s,
      pc: this.pc,
      p: this.p,
      fast: this.fast,
      tFlag: this.tFlag
    };
  }
  loadState(st) {
    this.a = st.a;
    this.x = st.x;
    this.y = st.y;
    this.s = st.s;
    this.pc = st.pc;
    this.p = st.p;
    this.fast = st.fast;
    this.tFlag = st.tFlag;
  }
  // --- bus helpers -------------------------------------------------------
  rd(addr) {
    return this.bus.read(addr & 65535) & 255;
  }
  wr(addr, value) {
    this.bus.write(addr & 65535, value & 255);
  }
  rd16(addr) {
    return this.rd(addr) | this.rd(addr + 1) << 8;
  }
  fetch() {
    const v = this.rd(this.pc);
    this.pc = this.pc + 1 & 65535;
    return v;
  }
  push(v) {
    this.wr(STACK_BASE | this.s, v);
    this.s = this.s - 1 & 255;
  }
  /** Push a 16-bit value, high byte first, as the interrupt sequence does. */
  push2(value) {
    this.push(value >> 8 & 255);
    this.push(value & 255);
  }
  pop() {
    this.s = this.s + 1 & 255;
    return this.rd(STACK_BASE | this.s);
  }
  // --- addressing --------------------------------------------------------
  zp() {
    return ZP_BASE | this.fetch();
  }
  zpx() {
    return ZP_BASE | this.fetch() + this.x & 255;
  }
  zpy() {
    return ZP_BASE | this.fetch() + this.y & 255;
  }
  abs() {
    return this.fetch() | this.fetch() << 8;
  }
  /** `pen` is set for read-only forms, which pay a cycle when the index
   *  carries into a new page; stores and RMWs pay it unconditionally and have
   *  it folded into BASE_CYCLES. */
  absx(pen) {
    const base = this.abs();
    const addr = base + this.x & 65535;
    if (pen && (base & 65280) !== (addr & 65280)) this.extra++;
    return addr;
  }
  absy(pen) {
    const base = this.abs();
    const addr = base + this.y & 65535;
    if (pen && (base & 65280) !== (addr & 65280)) this.extra++;
    return addr;
  }
  /** (zp,X): the pointer is fetched from the zero page and wraps within it. */
  indx() {
    const p = this.fetch() + this.x & 255;
    return this.rd(ZP_BASE | p) | this.rd(ZP_BASE | p + 1 & 255) << 8;
  }
  /** (zp),Y */
  indy(pen) {
    const p = this.fetch();
    const base = this.rd(ZP_BASE | p) | this.rd(ZP_BASE | p + 1 & 255) << 8;
    const addr = base + this.y & 65535;
    if (pen && (base & 65280) !== (addr & 65280)) this.extra++;
    return addr;
  }
  /** (zp): the 65C02's indirect mode, without an index. */
  ind() {
    const p = this.fetch();
    return this.rd(ZP_BASE | p) | this.rd(ZP_BASE | p + 1 & 255) << 8;
  }
  // --- flag helpers ------------------------------------------------------
  setNZ(v) {
    const b = v & 255;
    this.fz = b === 0 ? 1 : 0;
    this.fn = b >> 7;
    return b;
  }
  branch(take) {
    const off = this.fetch() << 24 >> 24;
    if (!take) return;
    const target = this.pc + off & 65535;
    this.extra += (this.pc & 65280) !== (target & 65280) ? 2 : 1;
    this.pc = target;
  }
  /**
   * The arithmetic instructions, with the T flag honoured: when it is set the
   * left operand is the zero-page byte X points at, and the result goes back
   * there rather than into the accumulator.
   */
  aluOr(t, v) {
    if (!t) {
      this.a = this.setNZ(this.a | v);
      return;
    }
    const addr = ZP_BASE | this.x;
    this.wr(addr, this.setNZ(this.rd(addr) | v));
  }
  aluAnd(t, v) {
    if (!t) {
      this.a = this.setNZ(this.a & v);
      return;
    }
    const addr = ZP_BASE | this.x;
    this.wr(addr, this.setNZ(this.rd(addr) & v));
  }
  aluEor(t, v) {
    if (!t) {
      this.a = this.setNZ(this.a ^ v);
      return;
    }
    const addr = ZP_BASE | this.x;
    this.wr(addr, this.setNZ(this.rd(addr) ^ v));
  }
  /** Borrowing the accumulator keeps the carry and overflow rules in one place. */
  aluAdc(t, v) {
    if (!t) {
      this.adc(v);
      return;
    }
    const addr = ZP_BASE | this.x;
    const save = this.a;
    this.a = this.rd(addr);
    this.adc(v);
    this.wr(addr, this.a);
    this.a = save;
  }
  aluSbc(t, v) {
    if (!t) {
      this.sbc(v);
      return;
    }
    const addr = ZP_BASE | this.x;
    const save = this.a;
    this.a = this.rd(addr);
    this.sbc(v);
    this.wr(addr, this.a);
    this.a = save;
  }
  /**
   * Block transfer: seven bytes of instruction move up to 64 KB with no loop in
   * the program. `srcStep` and `dstStep` are 1 forward, -1 back, 0 fixed, or 2
   * for alternating between two addresses - which is how a word-wide port is
   * fed.
   */
  block(srcStep, dstStep) {
    const src0 = this.fetch() | this.fetch() << 8;
    const dst0 = this.fetch() | this.fetch() << 8;
    let len = this.fetch() | this.fetch() << 8;
    if (len === 0) len = 65536;
    let src = src0;
    let dst = dst0;
    for (let i = 0; i < len; i++) {
      const from = srcStep === 2 ? src0 + (i & 1) & 65535 : src;
      const to = dstStep === 2 ? dst0 + (i & 1) & 65535 : dst;
      this.wr(to, this.rd(from));
      if (srcStep === 1 || srcStep === -1) src = src + srcStep & 65535;
      if (dstStep === 1 || dstStep === -1) dst = dst + dstStep & 65535;
    }
    this.extra += len * BLOCK_CYCLES_PER_BYTE;
  }
  adc(v) {
    if (this.fd) {
      let lo = (this.a & 15) + (v & 15) + this.fc;
      let hi = (this.a >> 4) + (v >> 4);
      if (lo > 9) {
        lo -= 10;
        hi++;
      }
      this.fc = hi > 9 ? 1 : 0;
      if (hi > 9) hi -= 10;
      const r = (hi & 15) << 4 | lo & 15;
      this.fv = 0;
      this.a = this.setNZ(r);
      return;
    }
    const sum = this.a + v + this.fc;
    this.fc = sum > 255 ? 1 : 0;
    this.fv = (~(this.a ^ v) & (this.a ^ sum) & 128) !== 0 ? 1 : 0;
    this.a = this.setNZ(sum);
  }
  sbc(v) {
    if (this.fd) {
      let lo = (this.a & 15) - (v & 15) - (1 - this.fc);
      let hi = (this.a >> 4) - (v >> 4);
      if (lo & 16) {
        lo += 10;
        hi--;
      }
      if (hi & 16) hi += 10;
      const borrow = this.a - v - (1 - this.fc);
      this.fc = borrow >= 0 ? 1 : 0;
      this.fv = 0;
      this.a = this.setNZ((hi & 15) << 4 | lo & 15);
      return;
    }
    this.adc(v ^ 255);
  }
  cmp(reg, v) {
    const d = reg - v;
    this.fc = d >= 0 ? 1 : 0;
    this.setNZ(d);
  }
  aslMem(addr) {
    const v = this.rd(addr);
    this.fc = v >> 7;
    const r = this.setNZ(v << 1);
    this.wr(addr, r);
    return r;
  }
  lsrMem(addr) {
    const v = this.rd(addr);
    this.fc = v & 1;
    const r = this.setNZ(v >> 1);
    this.wr(addr, r);
    return r;
  }
  rolMem(addr) {
    const v = this.rd(addr);
    const c = this.fc;
    this.fc = v >> 7;
    const r = this.setNZ(v << 1 | c);
    this.wr(addr, r);
    return r;
  }
  rorMem(addr) {
    const v = this.rd(addr);
    const c = this.fc;
    this.fc = v & 1;
    const r = this.setNZ(v >> 1 | c << 7);
    this.wr(addr, r);
    return r;
  }
  // --- interrupts --------------------------------------------------------
  interrupt(vector, brk) {
    if (brk) this.pc = this.pc + 1 & 65535;
    this.push(this.pc >> 8);
    this.push(this.pc & 255);
    this.push(brk ? this.p | 16 : this.p);
    this.fi = 1;
    this.fd = 0;
    this.pc = this.rd16(vector);
  }
  /**
   * Execute one instruction, or take a pending interrupt.
   *
   * Returns the cycles consumed, including any DMA stall paid off here. A
   * jammed CPU reports cycles passing without doing anything, so a caller
   * driving the APU by CPU cycles keeps producing sound.
   */
  step() {
    const stall = this.stallCycles;
    this.stallCycles = 0;
    this.irqTaken = false;
    if (this.nmiPending) {
      this.nmiPending = false;
      this.interrupt(65530, false);
      return stall + 7;
    }
    if (this.irqLine && this.fi === 0) {
      this.irqTaken = true;
      this.interrupt(this.irqVector, false);
      return stall + 7;
    }
    this.irqTaken = false;
    this.extra = 0;
    const t = this.tFlag;
    this.tFlag = false;
    const op = this.fetch();
    let addr = 0;
    let v = 0;
    switch (op) {
      // --- load / store ---
      case 169:
        this.a = this.setNZ(this.fetch());
        break;
      // LDA #
      case 165:
        this.a = this.setNZ(this.rd(this.zp()));
        break;
      case 181:
        this.a = this.setNZ(this.rd(this.zpx()));
        break;
      case 173:
        this.a = this.setNZ(this.rd(this.abs()));
        break;
      case 189:
        this.a = this.setNZ(this.rd(this.absx(true)));
        break;
      case 185:
        this.a = this.setNZ(this.rd(this.absy(true)));
        break;
      case 161:
        this.a = this.setNZ(this.rd(this.indx()));
        break;
      case 177:
        this.a = this.setNZ(this.rd(this.indy(true)));
        break;
      case 162:
        this.x = this.setNZ(this.fetch());
        break;
      // LDX #
      case 166:
        this.x = this.setNZ(this.rd(this.zp()));
        break;
      case 182:
        this.x = this.setNZ(this.rd(this.zpy()));
        break;
      case 174:
        this.x = this.setNZ(this.rd(this.abs()));
        break;
      case 190:
        this.x = this.setNZ(this.rd(this.absy(true)));
        break;
      case 160:
        this.y = this.setNZ(this.fetch());
        break;
      // LDY #
      case 164:
        this.y = this.setNZ(this.rd(this.zp()));
        break;
      case 180:
        this.y = this.setNZ(this.rd(this.zpx()));
        break;
      case 172:
        this.y = this.setNZ(this.rd(this.abs()));
        break;
      case 188:
        this.y = this.setNZ(this.rd(this.absx(true)));
        break;
      case 133:
        this.wr(this.zp(), this.a);
        break;
      // STA
      case 149:
        this.wr(this.zpx(), this.a);
        break;
      case 141:
        this.wr(this.abs(), this.a);
        break;
      case 157:
        this.wr(this.absx(false), this.a);
        break;
      case 153:
        this.wr(this.absy(false), this.a);
        break;
      case 129:
        this.wr(this.indx(), this.a);
        break;
      case 145:
        this.wr(this.indy(false), this.a);
        break;
      case 134:
        this.wr(this.zp(), this.x);
        break;
      // STX
      case 150:
        this.wr(this.zpy(), this.x);
        break;
      case 142:
        this.wr(this.abs(), this.x);
        break;
      case 132:
        this.wr(this.zp(), this.y);
        break;
      // STY
      case 148:
        this.wr(this.zpx(), this.y);
        break;
      case 140:
        this.wr(this.abs(), this.y);
        break;
      // --- transfers ---
      case 170:
        this.x = this.setNZ(this.a);
        break;
      // TAX
      case 168:
        this.y = this.setNZ(this.a);
        break;
      // TAY
      case 138:
        this.a = this.setNZ(this.x);
        break;
      // TXA
      case 152:
        this.a = this.setNZ(this.y);
        break;
      // TYA
      case 186:
        this.x = this.setNZ(this.s);
        break;
      // TSX
      case 154:
        this.s = this.x;
        break;
      // TXS
      // --- stack ---
      case 72:
        this.push(this.a);
        break;
      // PHA
      case 104:
        this.a = this.setNZ(this.pop());
        break;
      // PLA
      case 8:
        this.push(this.p | 16);
        break;
      // PHP
      case 40:
        this.p = this.pop();
        break;
      // PLP
      // --- logic ---
      case 41:
        this.aluAnd(t, this.fetch());
        break;
      // AND
      case 37:
        this.aluAnd(t, this.rd(this.zp()));
        break;
      case 53:
        this.aluAnd(t, this.rd(this.zpx()));
        break;
      case 45:
        this.aluAnd(t, this.rd(this.abs()));
        break;
      case 61:
        this.aluAnd(t, this.rd(this.absx(true)));
        break;
      case 57:
        this.aluAnd(t, this.rd(this.absy(true)));
        break;
      case 33:
        this.aluAnd(t, this.rd(this.indx()));
        break;
      case 49:
        this.aluAnd(t, this.rd(this.indy(true)));
        break;
      case 9:
        this.aluOr(t, this.fetch());
        break;
      // ORA
      case 5:
        this.aluOr(t, this.rd(this.zp()));
        break;
      case 21:
        this.aluOr(t, this.rd(this.zpx()));
        break;
      case 13:
        this.aluOr(t, this.rd(this.abs()));
        break;
      case 29:
        this.aluOr(t, this.rd(this.absx(true)));
        break;
      case 25:
        this.aluOr(t, this.rd(this.absy(true)));
        break;
      case 1:
        this.aluOr(t, this.rd(this.indx()));
        break;
      case 17:
        this.aluOr(t, this.rd(this.indy(true)));
        break;
      case 73:
        this.aluEor(t, this.fetch());
        break;
      // EOR
      case 69:
        this.aluEor(t, this.rd(this.zp()));
        break;
      case 85:
        this.aluEor(t, this.rd(this.zpx()));
        break;
      case 77:
        this.aluEor(t, this.rd(this.abs()));
        break;
      case 93:
        this.aluEor(t, this.rd(this.absx(true)));
        break;
      case 89:
        this.aluEor(t, this.rd(this.absy(true)));
        break;
      case 65:
        this.aluEor(t, this.rd(this.indx()));
        break;
      case 81:
        this.aluEor(t, this.rd(this.indy(true)));
        break;
      case 36:
      // BIT
      case 44: {
        v = this.rd(op === 36 ? this.zp() : this.abs());
        this.fz = (this.a & v) === 0 ? 1 : 0;
        this.fn = v >> 7;
        this.fv = v >> 6 & 1;
        break;
      }
      // --- arithmetic ---
      case 105:
        this.aluAdc(t, this.fetch());
        break;
      // ADC
      case 101:
        this.aluAdc(t, this.rd(this.zp()));
        break;
      case 117:
        this.aluAdc(t, this.rd(this.zpx()));
        break;
      case 109:
        this.aluAdc(t, this.rd(this.abs()));
        break;
      case 125:
        this.aluAdc(t, this.rd(this.absx(true)));
        break;
      case 121:
        this.aluAdc(t, this.rd(this.absy(true)));
        break;
      case 97:
        this.aluAdc(t, this.rd(this.indx()));
        break;
      case 113:
        this.aluAdc(t, this.rd(this.indy(true)));
        break;
      case 233:
        this.aluSbc(t, this.fetch());
        break;
      // SBC # (0xEB unofficial)
      case 229:
        this.aluSbc(t, this.rd(this.zp()));
        break;
      case 245:
        this.aluSbc(t, this.rd(this.zpx()));
        break;
      case 237:
        this.aluSbc(t, this.rd(this.abs()));
        break;
      case 253:
        this.aluSbc(t, this.rd(this.absx(true)));
        break;
      case 249:
        this.aluSbc(t, this.rd(this.absy(true)));
        break;
      case 225:
        this.aluSbc(t, this.rd(this.indx()));
        break;
      case 241:
        this.aluSbc(t, this.rd(this.indy(true)));
        break;
      case 201:
        this.cmp(this.a, this.fetch());
        break;
      // CMP
      case 197:
        this.cmp(this.a, this.rd(this.zp()));
        break;
      case 213:
        this.cmp(this.a, this.rd(this.zpx()));
        break;
      case 205:
        this.cmp(this.a, this.rd(this.abs()));
        break;
      case 221:
        this.cmp(this.a, this.rd(this.absx(true)));
        break;
      case 217:
        this.cmp(this.a, this.rd(this.absy(true)));
        break;
      case 193:
        this.cmp(this.a, this.rd(this.indx()));
        break;
      case 209:
        this.cmp(this.a, this.rd(this.indy(true)));
        break;
      case 224:
        this.cmp(this.x, this.fetch());
        break;
      // CPX
      case 228:
        this.cmp(this.x, this.rd(this.zp()));
        break;
      case 236:
        this.cmp(this.x, this.rd(this.abs()));
        break;
      case 192:
        this.cmp(this.y, this.fetch());
        break;
      // CPY
      case 196:
        this.cmp(this.y, this.rd(this.zp()));
        break;
      case 204:
        this.cmp(this.y, this.rd(this.abs()));
        break;
      // --- increment / decrement ---
      case 230:
        addr = this.zp();
        this.wr(addr, this.setNZ(this.rd(addr) + 1));
        break;
      // INC
      case 246:
        addr = this.zpx();
        this.wr(addr, this.setNZ(this.rd(addr) + 1));
        break;
      case 238:
        addr = this.abs();
        this.wr(addr, this.setNZ(this.rd(addr) + 1));
        break;
      case 254:
        addr = this.absx(false);
        this.wr(addr, this.setNZ(this.rd(addr) + 1));
        break;
      case 198:
        addr = this.zp();
        this.wr(addr, this.setNZ(this.rd(addr) - 1));
        break;
      // DEC
      case 214:
        addr = this.zpx();
        this.wr(addr, this.setNZ(this.rd(addr) - 1));
        break;
      case 206:
        addr = this.abs();
        this.wr(addr, this.setNZ(this.rd(addr) - 1));
        break;
      case 222:
        addr = this.absx(false);
        this.wr(addr, this.setNZ(this.rd(addr) - 1));
        break;
      case 232:
        this.x = this.setNZ(this.x + 1);
        break;
      // INX
      case 200:
        this.y = this.setNZ(this.y + 1);
        break;
      // INY
      case 202:
        this.x = this.setNZ(this.x - 1);
        break;
      // DEX
      case 136:
        this.y = this.setNZ(this.y - 1);
        break;
      // DEY
      // --- shifts ---
      case 10:
        this.fc = this.a >> 7;
        this.a = this.setNZ(this.a << 1);
        break;
      // ASL A
      case 6:
        this.aslMem(this.zp());
        break;
      case 22:
        this.aslMem(this.zpx());
        break;
      case 14:
        this.aslMem(this.abs());
        break;
      case 30:
        this.aslMem(this.absx(false));
        break;
      case 74:
        this.fc = this.a & 1;
        this.a = this.setNZ(this.a >> 1);
        break;
      // LSR A
      case 70:
        this.lsrMem(this.zp());
        break;
      case 86:
        this.lsrMem(this.zpx());
        break;
      case 78:
        this.lsrMem(this.abs());
        break;
      case 94:
        this.lsrMem(this.absx(false));
        break;
      case 42: {
        const c = this.fc;
        this.fc = this.a >> 7;
        this.a = this.setNZ(this.a << 1 | c);
        break;
      }
      case 38:
        this.rolMem(this.zp());
        break;
      case 54:
        this.rolMem(this.zpx());
        break;
      case 46:
        this.rolMem(this.abs());
        break;
      case 62:
        this.rolMem(this.absx(false));
        break;
      case 106: {
        const c = this.fc;
        this.fc = this.a & 1;
        this.a = this.setNZ(this.a >> 1 | c << 7);
        break;
      }
      case 102:
        this.rorMem(this.zp());
        break;
      case 118:
        this.rorMem(this.zpx());
        break;
      case 110:
        this.rorMem(this.abs());
        break;
      case 126:
        this.rorMem(this.absx(false));
        break;
      // --- jumps / branches ---
      case 76:
        this.pc = this.abs();
        break;
      // JMP abs
      case 108: {
        const p = this.abs();
        this.pc = this.rd(p) | this.rd(p + 1 & 65535) << 8;
        break;
      }
      case 32: {
        const target = this.abs();
        const ret = this.pc - 1 & 65535;
        this.push(ret >> 8);
        this.push(ret & 255);
        this.pc = target;
        break;
      }
      case 96:
        this.pc = (this.pop() | this.pop() << 8) + 1 & 65535;
        break;
      // RTS
      case 64: {
        this.p = this.pop();
        this.pc = this.pop() | this.pop() << 8;
        break;
      }
      // BRK shares the external line's vector.
      case 0:
        this.interrupt(65526, true);
        break;
      // BRK
      case 16:
        this.branch(this.fn === 0);
        break;
      // BPL
      case 48:
        this.branch(this.fn === 1);
        break;
      // BMI
      case 80:
        this.branch(this.fv === 0);
        break;
      // BVC
      case 112:
        this.branch(this.fv === 1);
        break;
      // BVS
      case 144:
        this.branch(this.fc === 0);
        break;
      // BCC
      case 176:
        this.branch(this.fc === 1);
        break;
      // BCS
      case 208:
        this.branch(this.fz === 0);
        break;
      // BNE
      case 240:
        this.branch(this.fz === 1);
        break;
      // BEQ
      // --- flags ---
      case 24:
        this.fc = 0;
        break;
      // CLC
      case 56:
        this.fc = 1;
        break;
      // SEC
      case 88:
        this.fi = 0;
        break;
      // CLI
      case 120:
        this.fi = 1;
        break;
      // SEI
      case 184:
        this.fv = 0;
        break;
      // CLV
      case 216:
        this.fd = 0;
        break;
      // CLD
      case 248:
        this.fd = 1;
        break;
      // SED
      // --- 65C02 additions ---
      case 234:
        break;
      // NOP
      case 128:
        this.branch(true);
        break;
      // BRA
      case 68: {
        const off = this.fetch() << 24 >> 24;
        const ret = this.pc - 1 & 65535;
        this.push2(ret);
        this.pc = this.pc + off & 65535;
        break;
      }
      case 90:
        this.push(this.y);
        break;
      // PHY
      case 122:
        this.y = this.setNZ(this.pop());
        break;
      // PLY
      case 218:
        this.push(this.x);
        break;
      // PHX
      case 250:
        this.x = this.setNZ(this.pop());
        break;
      // PLX
      case 26:
        this.a = this.setNZ(this.a + 1);
        break;
      // INC A
      case 58:
        this.a = this.setNZ(this.a - 1);
        break;
      // DEC A
      case 100:
        this.wr(this.zp(), 0);
        break;
      // STZ
      case 116:
        this.wr(this.zpx(), 0);
        break;
      case 156:
        this.wr(this.abs(), 0);
        break;
      case 158:
        this.wr(this.absx(false), 0);
        break;
      case 137: {
        v = this.fetch();
        this.fz = (this.a & v) === 0 ? 1 : 0;
        break;
      }
      case 52:
      // BIT zp,X
      case 60: {
        v = this.rd(op === 52 ? this.zpx() : this.absx(true));
        this.fz = (this.a & v) === 0 ? 1 : 0;
        this.fn = v >> 7;
        this.fv = v >> 6 & 1;
        break;
      }
      case 4:
      // TSB
      case 12: {
        addr = op === 4 ? this.zp() : this.abs();
        v = this.rd(addr);
        this.fz = (this.a & v) === 0 ? 1 : 0;
        this.fn = v >> 7;
        this.fv = v >> 6 & 1;
        this.wr(addr, v | this.a);
        break;
      }
      case 20:
      // TRB
      case 28: {
        addr = op === 20 ? this.zp() : this.abs();
        v = this.rd(addr);
        this.fz = (this.a & v) === 0 ? 1 : 0;
        this.fn = v >> 7;
        this.fv = v >> 6 & 1;
        this.wr(addr, v & ~this.a);
        break;
      }
      case 124: {
        const p = this.abs() + this.x & 65535;
        this.pc = this.rd(p) | this.rd(p + 1 & 65535) << 8;
        break;
      }
      // --- 65C02 (zp) indirect, without an index ---
      case 18:
        this.aluOr(t, this.rd(this.ind()));
        break;
      // ORA (zp)
      case 50:
        this.aluAnd(t, this.rd(this.ind()));
        break;
      // AND (zp)
      case 82:
        this.aluEor(t, this.rd(this.ind()));
        break;
      // EOR (zp)
      case 114:
        this.aluAdc(t, this.rd(this.ind()));
        break;
      // ADC (zp)
      case 146:
        this.wr(this.ind(), this.a);
        break;
      // STA (zp)
      case 178:
        this.a = this.setNZ(this.rd(this.ind()));
        break;
      // LDA (zp)
      case 210:
        this.cmp(this.a, this.rd(this.ind()));
        break;
      // CMP (zp)
      case 242:
        this.aluSbc(t, this.rd(this.ind()));
        break;
      // SBC (zp)
      // --- 65C02 bit set/reset and bit branches ---
      case 7:
      case 23:
      case 39:
      case 55:
      // RMBn zp
      case 71:
      case 87:
      case 103:
      case 119: {
        addr = this.zp();
        this.wr(addr, this.rd(addr) & ~(1 << (op >> 4)));
        break;
      }
      case 135:
      case 151:
      case 167:
      case 183:
      // SMBn zp
      case 199:
      case 215:
      case 231:
      case 247: {
        addr = this.zp();
        this.wr(addr, this.rd(addr) | 1 << (op >> 4) - 8);
        break;
      }
      case 15:
      case 31:
      case 47:
      case 63:
      // BBRn zp,rel
      case 79:
      case 95:
      case 111:
      case 127: {
        v = this.rd(this.zp());
        this.branch((v & 1 << (op >> 4)) === 0);
        break;
      }
      case 143:
      case 159:
      case 175:
      case 191:
      // BBSn zp,rel
      case 207:
      case 223:
      case 239:
      case 255: {
        v = this.rd(this.zp());
        this.branch((v & 1 << (op >> 4) - 8) !== 0);
        break;
      }
      // --- Hudson: register swaps and clears, no flags touched ---
      case 2: {
        const tmp = this.x;
        this.x = this.y;
        this.y = tmp;
        break;
      }
      // SXY
      case 34: {
        const tmp = this.a;
        this.a = this.x;
        this.x = tmp;
        break;
      }
      // SAX
      case 66: {
        const tmp = this.a;
        this.a = this.y;
        this.y = tmp;
        break;
      }
      // SAY
      case 98:
        this.a = 0;
        break;
      // CLA
      case 130:
        this.x = 0;
        break;
      // CLX
      case 194:
        this.y = 0;
        break;
      // CLY
      // --- Hudson: the video controller stores ---
      case 3:
        this.bus.writeVdc(0, this.fetch());
        break;
      // ST0
      case 19:
        this.bus.writeVdc(2, this.fetch());
        break;
      // ST1
      case 35:
        this.bus.writeVdc(3, this.fetch());
        break;
      // ST2
      // --- Hudson: the memory mapper ---
      case 83:
        this.bus.setMpr(this.fetch(), this.a);
        break;
      // TAM #mask
      case 67:
        this.a = this.setNZ(this.bus.getMpr(this.fetch()));
        break;
      // TMA #mask
      // --- Hudson: test bits against memory without storing ---
      case 131:
      case 147:
      case 163:
      case 179: {
        const imm = this.fetch();
        addr = op === 131 ? this.zp() : op === 147 ? this.abs() : op === 163 ? this.zpx() : this.absx(true);
        v = this.rd(addr);
        this.fz = (imm & v) === 0 ? 1 : 0;
        this.fn = v >> 7;
        this.fv = v >> 6 & 1;
        break;
      }
      // --- Hudson: clock speed, and the T flag ---
      case 84:
        this.fast = false;
        break;
      // CSL
      case 212:
        this.fast = true;
        break;
      // CSH
      case 244:
        this.tFlag = true;
        break;
      // SET
      // --- Hudson: block transfers ---
      case 115:
        this.block(1, 1);
        break;
      // TII
      case 195:
        this.block(-1, -1);
        break;
      // TDD
      case 211:
        this.block(1, 0);
        break;
      // TIN
      case 227:
        this.block(1, 2);
        break;
      // TIA
      case 243:
        this.block(2, 1);
        break;
      // TAI
      // --- Everything left over does nothing. The CMOS part has no
      //     undocumented opcodes to reproduce, and no state to jam in. ---
      default:
        break;
    }
    if (t) this.extra += T_FLAG_CYCLES;
    return stall + BASE_CYCLES[op] + this.extra;
  }
}
export {
  HuC6280
};
