// Adapted from digital-sound-antiques/hes-js, revision 9b9d20c. See LICENSE.md (ISC).

const RAM_BANK = 248;
const HARDWARE_BANK = 255;
const PAGE_SIZE = 8192;
const RAM_SIZE = 8192;
const TIMER_PRESCALE = 1024;
const IRQ_TIMER = 4;
const IRQ_VDC = 2;
const IRQ_EXTERNAL = 1;
class HESBus {
  ram = new Uint8Array(RAM_SIZE);

  /** Bank selected by each of the eight mapping registers. */
  mpr = new Uint8Array(8);
  /**
   * The file's image, as 8 KB banks, and a bank read as zero for the ones it
   * never provided.
   *
   * Genuinely private, so a state snapshot walking this object does not carry a
   * copy of the whole file: the image is read-only here - the CPU's writes to
   * it are lost, as they are to the cartridge - so there is nothing in it a
   * snapshot needs.
   */
  #banks = new Array(256).fill(null);
  #voidBank = new Uint8Array(PAGE_SIZE);
  // --- timer ---
  timerReload = 0;
  timerValue = 0;
  timerRunning = false;
  /** Clocks accumulated towards the next tick of the prescaler. */
  timerClocks = 0;
  // HES drivers can assume their host already set up the display.
  // null retains the original periodic IRQ and acknowledge-on-entry fallback.
  vdcRegister = 0;
  vblankEnabled = null;
  // --- interrupt controller ---
  /** 1 = that source is masked off. */
  irqDisable = 0;
  /** Sources currently asking to be taken. */
  irqPending = 0;
  constructor(file, writePsg) {
    this.writePsg = writePsg;
    for (const block of file.blocks) {
      for (let i = 0; i < block.data.length; i++) {
        const physical = block.physicalAddress + i;
        const bank = physical >> 13 & 255;
        let page = this.#banks[bank];
        if (page == null) {
          page = new Uint8Array(PAGE_SIZE);
          this.#banks[bank] = page;
        }
        page[physical & 8191] = block.data[i];
      }
    }
    this.mpr.set(file.mpr);
  }
  reset(mpr) {
    this.ram.fill(0);
    this.mpr.set(mpr);
    this.timerReload = 0;
    this.timerValue = 0;
    this.timerRunning = false;
    this.timerClocks = 0;
    this.vdcRegister = 0;
    this.vblankEnabled = null;
    this.irqDisable = 0;
    this.irqPending = 0;
  }
  // --- HuC6280Bus ---
  setMpr(mask, bank) {
    for (let i = 0; i < 8; i++) if (mask & 1 << i) this.mpr[i] = bank & 255;
  }
  getMpr(mask) {
    for (let i = 0; i < 8; i++) if (mask & 1 << i) return this.mpr[i];
    return 0;
  }
  // Only model CR low bit 3 and the VBlank status bit, not display timing registers.
  writeVdc(port, value) {
    if (port === 0) this.vdcRegister = value & 31;
    if (port === 2 && this.vdcRegister === 5) this.vblankEnabled = !!(value & 8);
  }
  read(addr) {
    const bank = this.mpr[addr >> 13 & 7];
    const offset = addr & 8191;
    if (bank === RAM_BANK) return this.ram[offset];
    if (bank === HARDWARE_BANK) return this.readHardware(offset);
    return (this.#banks[bank] ?? this.#voidBank)[offset];
  }
  write(addr, value) {
    const bank = this.mpr[addr >> 13 & 7];
    const offset = addr & 8191;
    if (bank === RAM_BANK) {
      this.ram[offset] = value & 255;
      return;
    }
    if (bank >= 0xf9 && bank <= 0xfb || bank >= 0x68 && bank <= 0x87) {
      (this.#banks[bank] ??= new Uint8Array(PAGE_SIZE))[offset] = value;
      return;
    }
    if (bank === HARDWARE_BANK) {
      this.writeHardware(offset, value & 255);
      return;
    }
  }
  /**
   * The hardware page. Its regions are decoded by the top bits of the offset:
   * $0000 video, $0800 PSG, $0C00 timer, $1000 pad, $1400 interrupt controller.
   */
  readHardware(offset) {
    if (offset < 1024 && (offset & 3) === 0) {
      const status = this.irqPending & IRQ_VDC ? 0x20 : 0;
      this.acknowledge(IRQ_VDC);
      return status;
    }
    switch (offset & 7168) {
      case 3072:
        return this.timerValue & 127;
      case 4096:
        return 255;
      case 5120:
        switch (offset & 3) {
          case 2:
            return this.irqDisable;
          case 3:
            return this.irqPending;
          default:
            return 0;
        }
      default:
        return 0;
    }
  }
  writeHardware(offset, value) {
    if (offset < 1024) return this.writeVdc(offset & 3, value);
    switch (offset & 7168) {
      case 2048:
        this.writePsg(offset & 15, value);
        break;
      case 3072:
        if ((offset & 1) === 0) {
          this.timerReload = value & 127;
        } else {
          const running = (value & 1) !== 0;
          if (running && !this.timerRunning) {
            this.timerValue = this.timerReload;
            this.timerClocks = 0;
          }
          this.timerRunning = running;
        }
        break;
      case 5120:
        switch (offset & 3) {
          case 2:
            this.irqDisable = value & 7;
            break;
          case 3:
            this.irqPending &= ~IRQ_TIMER;
            break;
        }
        break;
    }
  }
  /** Advance the timer by `clocks` master clocks, raising its interrupt on underflow. */
  advanceTimer(clocks) {
    if (!this.timerRunning) return;
    this.timerClocks += clocks;
    while (this.timerClocks >= TIMER_PRESCALE) {
      this.timerClocks -= TIMER_PRESCALE;
      if (this.timerValue === 0) {
        this.timerValue = this.timerReload;
        this.irqPending |= IRQ_TIMER;
      } else {
        this.timerValue--;
      }
    }
  }
  /** Clocks until the timer next underflows, or Infinity while it is stopped. */
  timerEventIn() {
    if (!this.timerRunning) return Infinity;
    return (this.timerValue + 1) * TIMER_PRESCALE - this.timerClocks;
  }
  /** Raise an interrupt from outside, as the display's vertical blank does. */
  raise(source) {
    this.irqPending |= source;
  }
  acknowledge(source) {
    this.irqPending &= ~source;
  }
  /** True while any unmasked source is asking to be taken. */
  get irqAsserted() {
    return (this.irqPending & ~this.irqDisable & 7) !== 0;
  }
  /**
   * Vector for the highest-priority source currently asking.
   *
   * The chip gives each source a vector of its own: $FFF6 the external line
   * (which BRK also uses), $FFF8 the display, $FFFA the timer. Priority runs
   * the other way from the register's bit order - the external line is taken
   * first.
   */
  get irqVector() {
    const active = this.irqPending & ~this.irqDisable;
    if (active & IRQ_EXTERNAL) return 65526;
    if (active & IRQ_VDC) return 65528;
    return 65530;
  }
}
export {
  HESBus,
  IRQ_EXTERNAL,
  IRQ_TIMER,
  IRQ_VDC
};
