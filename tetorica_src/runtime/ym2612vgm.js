/**
 * @file ym2612vgm.js
 * 実行環境: Browser / Node.js
 * 依存: JavaScript のデータ処理。DOM・Web Audio への依存なし。
 */
import {
  createOpnFmWriteTranslator,
  isYm2203FmRegister,
  isYm2610FmRegister,
  isYm2608FmRegister,
} from "./opn_fm_vgm.js";

/**
 * @typedef {Object} Ym2612VgmHeader
 * @property {string} ident
 * @property {number} version
 * @property {number} ym2612Clock
 * @property {number} ay8910Clock
 * @property {number} ay8910Type
 * @property {number} ay8910Flags
 * @property {number} ym3526Clock
 * @property {number} ym3812Clock
 * @property {number} y8950Clock
 * @property {number} ymf278bClock
 * @property {number} ymf262Clock
 * @property {number} ym2151Clock
 * @property {number} ym2413Clock
 * @property {number} ym2203Clock
 * @property {number} ym2608Clock
 * @property {number} rf5c68Clock
 * @property {number} rf5c164Clock
 * @property {number} wonderswanClock
 * @property {number} pokeyClock Raw POKEY clock; bit 30 selects two instances.
 * @property {number} psgClock
 * @property {number} ym2610Clock
 * @property {number} totalSamples
 * @property {number} loopOffset
 * @property {number} loopSamples
 * @property {number} dataOffset
 */

/**
 * @typedef {{type:"ym2151-write",register:number,value:number}} Ym2151WriteEvent
 */

/**
 * @typedef {Object} Ym2612WriteEvent
 * @property {"ym2612-write"} type
 * @property {number} [chipIndex]
 * @property {0|1} port
 * @property {number} register
 * @property {number} value
 */

/**
 * @typedef {Object} Ym2203WriteEvent
 * @property {"ym2203-write"} type
 * @property {number} register
 * @property {number} value
 */

/**
 * @typedef {Object} Ym2608WriteEvent
 * @property {"ym2608-write"} type
 * @property {number} [chipIndex]
 * @property {0|1} port
 * @property {number} register
 * @property {number} value
 */

/** @typedef {{ type: "ym2413-write", register: number, value: number }} Ym2413WriteEvent */
/** @typedef {{ type: "ym2610-write", chipIndex?: number, port: 0|1, register: number, value: number }} Ym2610WriteEvent */
/** @typedef {{ type: "rf5c164-write" | "rf5c68-write", register: number, value: number, chipIndex: number } | { type: "rf5c164-memory-write" | "rf5c68-memory-write", offset: number, value: number, chipIndex: number } | { type: "rf5c164-data" | "rf5c68-data", offset: number, data: Uint8Array, chipIndex: number }} Rf5c164Event */
/** @typedef {{ type: "ym2608-adpcm-b-data", data: Uint8Array, offset: number, memorySize: number, chipIndex: number }} Ym2608AdpcmBDataEvent */
/** @typedef {{ type: "pokey-write", register: number, value: number, chipIndex: number }} PokeyWriteEvent */

/**
 * @typedef {Object} SegaPsgWriteEvent
 * @property {"psg-write"} type
 * @property {number} [chipIndex]
 * @property {number} value
 */

/**
 * @typedef {Object} Ym2612WaitEvent
 * @property {"wait"} type
 * @property {number} samples
 */

/**
 * @typedef {Object} Ym2612EndEvent
 * @property {"end"} type
 */

/**
 * @typedef {{type:"ay8910-write",register:number,value:number,chipIndex:number} | {type:"ym3526-write",register:number,value:number,chipIndex:number} | {type:"ym3812-write",register:number,value:number} | {type:"ymf262-write",register:number,value:number,port:number} | Ym2151WriteEvent | Ym2413WriteEvent | Rf5c164Event | PokeyWriteEvent | Ym2612WriteEvent | Ym2203WriteEvent | Ym2608WriteEvent | Ym2608AdpcmBDataEvent | Ym2610WriteEvent | SegaPsgWriteEvent | Ym2612WaitEvent | Ym2612EndEvent} Ym2612VgmEvent
 */

/**
 * @typedef {Object} Ym2612PcmRamWriteInfo
 * @property {number} type
 * @property {number} readOffset
 * @property {number} writeOffset
 * @property {number} size
 * @property {number} commandOffset
 */

/**
 * @param {DataView} view
 * @param {number} offset
 * @returns {number}
 */
function readUint32LE(view, offset) {
  return view.getUint32(offset, true);
}

/**
 * @param {DataView} view
 * @param {number} offset
 * @returns {number}
 */
function readUint16LE(view, offset) {
  return view.getUint16(offset, true);
}

/**
 * @param {Uint8Array} bytes
 * @param {number} start
 * @param {number} length
 * @returns {string}
 */
function decodeAscii(bytes, start, length) {
  let result = "";
  for (let index = 0; index < length; index += 1) {
    result += String.fromCharCode(bytes[start + index]);
  }
  return result;
}

const YM2612_CHANNEL_NAMES = [
  "CH0",
  "CH1",
  "CH2",
  "CH3",
  "CH4",
  "CH5",
];

const YM2612_KEY_CODE_TO_CHANNEL = new Map([
  [0x00, 0],
  [0x01, 1],
  [0x02, 2],
  [0x04, 3],
  [0x05, 4],
  [0x06, 5],
]);

const YM2612_SLOT_TO_OPERATOR = new Map([
  [0x00, 1],
  [0x04, 3],
  [0x08, 2],
  [0x0c, 4],
]);

const YM2612_CH3_SPECIAL_LOW_TO_OPERATOR = new Map([
  [0xa8, 3],
  [0xa9, 1],
  [0xaa, 2],
]);

const YM2612_CH3_SPECIAL_HIGH_TO_OPERATOR = new Map([
  [0xac, 3],
  [0xad, 1],
  [0xae, 2],
]);

const YM2612_VGM_CLOCK = 7670454;

export class Ym2612VGM {
  /**
   * @param {ArrayBuffer | ArrayBufferView} source
   * @param {{ logger?: Pick<Console, "warn"> | null }} [options]
   */
  constructor(source, options = {}) {
    if (source instanceof ArrayBuffer) {
      /** @type {Uint8Array} */
      this.bytes = new Uint8Array(source);
    } else if (ArrayBuffer.isView(source)) {
      /** @type {Uint8Array} */
      this.bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else {
      throw new Error("Ym2612VGM expects an ArrayBuffer or typed array");
    }

    /** @type {DataView} */
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    /** @type {Ym2612VgmHeader} */
    this.header = this.parseHeader();
    /** @type {number} */
    this.position = this.header.dataOffset;
    /** @type {boolean} */
    this.ended = false;
    /** @type {Pick<Console, "warn"> | null} */
    this.logger = options.logger === undefined ? console : options.logger;
    /** @type {Map<number, Uint8Array>} */
    this.dataBanks = new Map();
    this.bankBlocks = new Map();
    this.decompressionTables = new Map();
    this.bankBlocksSeen = new Set();
    this.rf5c164BlocksSeen = new Set();
    this.pwmBlocks = [];
    this.pwmBlocksSeen = new Set();
    /** @type {Uint8Array[]} */
    this.dataBlocks = [];
    /** @type {Array<{ type: number, size: number, preview: string }>} */
    this.dataBlockInfo = [];
    /** @type {Map<number, {
     *   chipType: number,
     *   port: number,
     *   register: number,
     *   dataBankId: number,
     *   stepSize: number,
     *   stepBase: number,
     *   frequency: number,
     *   active: boolean,
     *   loop: boolean,
     *   data: Uint8Array | null,
     *   dataOffset: number,
     *   dataLength: number,
     *   cursor: number,
     *   sampleRemainder: number
     * }>} */
    this.streams = new Map();
    /** @type {number} */
    this.dataBankCursor = 0;
    /** @type {{ port: number, value: number } | null} */
    this.pendingYm2612DataBankWrite = null;
    /** @type {Ym2612PcmRamWriteInfo[]} */
    this.pcmRamWrites = [];
  }

  /**
   * @returns {Ym2612VgmHeader}
   */
  parseHeader() {
    const ident = decodeAscii(this.bytes, 0x00, 4);
    if (ident !== "Vgm ") {
      throw new Error(`Invalid VGM identifier: ${JSON.stringify(ident)}`);
    }

    const version = readUint32LE(this.view, 0x08);
    const ym2612Clock = readUint32LE(this.view, 0x2c);
    const ym2151Clock = readUint32LE(this.view, 0x30);
    const ym2413Clock = readUint32LE(this.view, 0x10);

    const totalSamples = readUint32LE(this.view, 0x18);
    const loopOffsetRaw = readUint32LE(this.view, 0x1c);
    const loopSamples = readUint32LE(this.view, 0x20);
    const dataOffsetRaw = readUint32LE(this.view, 0x34);

    const dataOffset = version >= 0x00000150
      ? (dataOffsetRaw === 0 ? 0x40 : 0x34 + dataOffsetRaw)
      : 0x40;

    const extendedClock = (offset) => offset + 4 <= dataOffset && offset + 4 <= this.bytes.length
      ? readUint32LE(this.view, offset) : 0;
    const ym2203Clock = extendedClock(0x44);
    const ym2608Clock = extendedClock(0x48);
    const ym2610Clock = extendedClock(0x4c);
    const rf5c68Clock = version >= 0x151 ? extendedClock(0x40) : 0;
    const rf5c164Clock = version >= 0x151 ? extendedClock(0x6c) : 0;
    const pwmClock = version >= 0x151 ? extendedClock(0x70) : 0;
    const ym3526Clock = version >= 0x151 ? extendedClock(0x54) : 0;
    const ym3812Clock = version >= 0x151 ? extendedClock(0x50) : 0;
    const ymf278bClock = version >= 0x151 ? extendedClock(0x60) : 0;
    const ymf262Clock = version >= 0x151 ? extendedClock(0x5c) : 0;
    const segaPcmClock = version >= 0x151 ? extendedClock(0x38) : 0;
    const ay8910Clock = version >= 0x151 ? extendedClock(0x74) : 0;
    const headerByte = offset => offset < dataOffset && offset < this.bytes.length ? this.bytes[offset] : 0;
    // "Sega PCM interface register" (32 bits at 0x3C): only the low byte
    // (bank shift) and the third byte (bank mask) are used by real drivers.
    const segaPcmBankShift = version >= 0x151 ? headerByte(0x3c) : 0;
    const segaPcmBankMask = version >= 0x151 ? headerByte(0x3e) : 0;
    const ay8910Type = version >= 0x151 ? headerByte(0x78) : 0;
    const ay8910Flags = version >= 0x151 ? headerByte(0x79) : 0;
    const y8950Clock = version >= 0x151 ? extendedClock(0x58) : 0;
    const huc6280Clock = version >= 0x161 ? extendedClock(0xa4) : 0;
    const c352Clock = version >= 0x171 ? extendedClock(0xdc) : 0;
    const c352Divider = c352Clock ? this.bytes[0xd6] : 0;
    const c140Clock = version >= 0x161 ? extendedClock(0xa8) : 0;
    const c140Banking = c140Clock ? this.bytes[0x96] : 0;
    const k054539Clock = version >= 0x161 ? extendedClock(0xa0) : 0;
    const k054539Flags = k054539Clock ? this.bytes[0x95] : 0;
    const x1010Clock = version >= 0x171 ? extendedClock(0xd8) : 0;
    const ymz280bClock = version >= 0x151 ? extendedClock(0x68) : 0;
    const upd7759Clock = version >= 0x161 ? extendedClock(0x8c) : 0;
    const k007232Clock = version >= 0x172 ? extendedClock(0xe8) : 0;
    const mikeyClock = version >= 0x172 ? extendedClock(0xe4) : 0;
    const ga20Clock = version >= 0x171 ? extendedClock(0xe0) : 0;
    const multipcmClock = version >= 0x161 ? extendedClock(0x88) : 0;
    const k053260Clock = version >= 0x161 ? extendedClock(0xac) : 0;
    const qsoundClock = version >= 0x161 ? extendedClock(0xb4) : 0;
    const pokeyClock = version >= 0x161 ? extendedClock(0xb0) : 0;
    const wonderswanClock = version >= 0x171 ? extendedClock(0xc0) : 0;
    const msm5205Clock = version >= 0x172 ? extendedClock(0xf0) : 0;
    const msm5205Flags = version >= 0x172 ? headerByte(0xd7) : 0;
    const okim6295Clock = version >= 0x161 ? extendedClock(0x98) : 0;
    const okim6258Clock = version >= 0x161 ? extendedClock(0x90) : 0;
    const okim6258Flags = version >= 0x161 ? headerByte(0x94) : 0;
    const k051649Clock = version >= 0x161 ? extendedClock(0x9c) : 0;
    const nesApuClock = version >= 0x161 ? extendedClock(0x84) : 0;
    const gameBoyDmgClock = version >= 0x161 ? extendedClock(0x80) : 0;
    const psgClock = readUint32LE(this.view, 0x0c);
    const loopOffset = loopOffsetRaw === 0 ? 0 : 0x1c + loopOffsetRaw;

    return {
      ident,
      version,
      ym2612Clock,
      ym2413Clock, ym2151Clock, ym3526Clock, ym3812Clock, ymf262Clock, ymf278bClock, segaPcmClock,
      segaPcmBankShift, segaPcmBankMask,
      ay8910Clock, ay8910Type, ay8910Flags, y8950Clock, k051649Clock, huc6280Clock, c352Clock, c352Divider, c140Clock, c140Banking, k054539Clock, k054539Flags, x1010Clock, ymz280bClock, multipcmClock, upd7759Clock, k007232Clock, mikeyClock, ga20Clock, k053260Clock, qsoundClock, pokeyClock, wonderswanClock, msm5205Clock, msm5205Flags, nesApuClock, gameBoyDmgClock, okim6295Clock, okim6258Clock, okim6258Flags,
      ym2203Clock,
      ym2608Clock,
      ym2610Clock,
      rf5c68Clock, rf5c164Clock,
      pwmClock,
      psgClock,
      totalSamples,
      loopOffset,
      loopSamples,
      dataOffset,
    };
  }

  /**
   * @returns {void}
   */
  // Playback-only state; clone the whole graph at once to retain bank/stream aliases.
  savePlaybackState() {
    return cloneVgmState(Object.fromEntries(PARSER_STATE_KEYS.map(key => [key, this[key]])));
  }
  loadPlaybackState(state) {
    const copy = cloneVgmState(state);
    for (const key of PARSER_STATE_KEYS) this[key] = copy[key];
  }

  reset() {
    this.position = this.header.dataOffset;
    this.ended = false;
    this.dataBanks.clear();
    this.bankBlocks.clear();
    this.decompressionTables.clear();
    this.bankBlocksSeen.clear();
    this.dataBlocks = [];
    this.dataBlockInfo = [];
    this.pwmBlocks = [];
    this.pwmBlocksSeen.clear();
    this.rf5c164BlocksSeen.clear();
    this.dataBankCursor = 0;
    this.pendingYm2612DataBankWrite = null;
    this.streams.clear();
  }

  /**
   * @returns {boolean}
   */
  hasLoop() {
    return this.header.loopOffset !== 0;
  }

  /**
   * @returns {Array<{ type: number, size: number, preview: string, index: number }>}
   */
  dataBlockSummary() {
    /** @type {Array<{ type: number, size: number, preview: string, index: number, offset: number }>} */
    const blocks = [];
    this.#scanRawCommands((command, position) => {
      if (command !== 0x67) {
        return;
      }
      const dataType = this.bytes[position + 2];
      const size = readUint32LE(this.view, position + 3) & 0x7fffffff;
      const dataStart = position + 7;
      const data = this.bytes.slice(dataStart, dataStart + size);
      blocks.push({
        type: dataType,
        size,
        preview: Array.from(data.subarray(0, Math.min(8, data.length)))
          .map((value) => value.toString(16).padStart(2, "0"))
          .join(" "),
        index: blocks.length,
        offset: position,
      });
    });
    return blocks;
  }

  // Some early PWM-only mono stream logs write the interrupt period but omit
  // speaker routing throughout. A later explicit mute must still take effect.
  usesLegacyPwmMonoRouting() {
    if (this.legacyPwmMonoRouting !== undefined) return this.legacyPwmMonoRouting;
    let mono = false, control = false, compatible = this.header.version <= 0x160 &&
      this.header.pwmClock > 0 && !Object.entries(this.header).some(([key,hz]) => key.endsWith('Clock') && key !== 'pwmClock' && hz);
    if (compatible) this.#scanRawCommands((command, pos) => {
      const register = this.bytes[pos+1] >> 4;
      if (command === 0xb2 && register === 0) {
        control = true;
        if (((this.bytes[pos+1] & 15) << 8 | this.bytes[pos+2]) !== 0x300) compatible = false;
      }
      if (command === 0x90 && this.bytes[pos+2] === 0x11) {
        if (this.bytes[pos+4] === 4) mono = true;
        else compatible = false;
      }
      if (command === 0xb2 && (register === 2 || register === 3)) compatible = false;
    });
    this.legacyPwmMonoRouting = compatible && mono && control;
    return this.legacyPwmMonoRouting;
  }

  /**
   * @returns {Map<string, number>}
   */
  analyzeCommandUsage() {
    const counts = new Map();
    this.#scanRawCommands((command) => {
      const key = `0x${command.toString(16).padStart(2, "0")}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }

  /**
   * @returns {Array<string>}
   */
  analyzeSpecialCommands() {
    /** @type {Array<string>} */
    const lines = [];
    this.#scanRawCommands((command, position, index) => {
      if (command === 0x67) {
        const dataType = this.bytes[position + 2];
        const size = readUint32LE(this.view, position + 3) & 0x7fffffff;
        lines.push(
          `${String(index).padStart(4, " ")} @${formatOffset(position)} cmd=0x67 type=0x${dataType.toString(16).padStart(2, "0")} size=${size}`,
        );
      } else if (command === 0x68) {
        const dataType = this.bytes[position + 2];
        const readOffset = readUint24LE(this.bytes, position + 3);
        const writeOffset = readUint24LE(this.bytes, position + 6);
        const size = readUint24LE(this.bytes, position + 9);
        lines.push(
          `${String(index).padStart(4, " ")} @${formatOffset(position)} cmd=0x68 type=0x${dataType.toString(16).padStart(2, "0")} readOffset=${formatHexNumber(readOffset, 6)} writeOffset=${formatHexNumber(writeOffset, 6)} size=${size}`,
        );
      } else if (command >= 0x90 && command <= 0x95) {
        lines.push(this.#describeDacStreamCommand(position, index));
      } else if (command === 0xe0) {
        const seek = readUint32LE(this.view, position + 1);
        lines.push(
          `${String(index).padStart(4, " ")} @${formatOffset(position)} cmd=0xe0 seek=${formatHexNumber(seek, 8)}`,
        );
      }
    });

    if (lines.length === 0) {
      lines.push("No 0x68 / 0x90-0x95 / 0xE0 details were found.");
    }
    return lines;
  }

  /**
   * @returns {Ym2612PcmRamWriteInfo[]}
   */
  pcmRamWriteSummary() {
    return this.pcmRamWrites.slice();
  }

  /**
   * @param {number} targetCommand
   * @param {number} [contextRadius]
   * @returns {Array<string>}
   */
  analyzeCommandContext(targetCommand, contextRadius = 2) {
    /** @type {Array<{ index: number, position: number, command: number, detail: string }>} */
    const entries = [];
    this.#scanRawCommands((command, position, index) => {
      entries.push({
        index,
        position,
        command,
        detail: this.#describeRawCommand(command, position),
      });
    });

    /** @type {Array<string>} */
    const lines = [];
    for (let i = 0; i < entries.length; i += 1) {
      if (entries[i].command !== targetCommand) {
        continue;
      }
      lines.push(`target 0x${targetCommand.toString(16).padStart(2, "0")} around event ${entries[i].index}`);
      const start = Math.max(0, i - contextRadius);
      const end = Math.min(entries.length - 1, i + contextRadius);
      for (let j = start; j <= end; j += 1) {
        const marker = j === i ? ">" : " ";
        const entry = entries[j];
        lines.push(`${marker} ${String(entry.index).padStart(4, " ")} @${formatOffset(entry.position)} ${entry.detail}`);
      }
      lines.push("");
    }

    if (lines.length === 0) {
      lines.push(`No 0x${targetCommand.toString(16).padStart(2, "0")} commands were found.`);
    }
    return lines;
  }

  /**
   * @returns {Ym2612VgmEvent}
   */
  step() {
    let event;
    do {event=this.#readCommand();} while (event===undefined);
    return event;
  }

  #readCommand() {
    if (this.ended) {
      return { type: "end" };
    }
    if (this.position >= this.bytes.length) {
      throw new Error("Unexpected end of VGM data");
    }

    const command = this.bytes[this.position];
    switch (command) {
      case 0x30:
      case 0x50: {
        this.#ensureAvailable(2);
        const value = this.bytes[this.position + 1];
        this.position += 2;
        return command === 0x30 ? {type:"psg-write",value,chipIndex:1} : {type:"psg-write",value};
      }
      case 0xa0: {
        this.#ensureAvailable(3);
        const address = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ay8910-write", register: address & 0x7f, value, chipIndex: address >>> 7 };
      }
      case 0x5c:
      case 0xac: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: 'y8950-write', register, value, chipIndex: command === 0xac ? 1 : 0 };
      }
      case 0xd0: {
        this.#ensureAvailable(4);
        const port = this.bytes[this.position + 1];
        if ((port & 0x7f) > 2) throw new RangeError('Invalid YMF278B port');
        const register = this.bytes[this.position + 2], value = this.bytes[this.position + 3];
        this.position += 4;
        return { type: 'ymf278b-write', port: port & 0x7f, register, value, chipIndex: port >>> 7 };
      }
      case 0x5b:
      case 0xab: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym3526-write", register, value, chipIndex: command === 0xab ? 1 : 0 };
      }
      case 0xe1: {
        this.#ensureAvailable(5);
        const address = this.view.getUint16(this.position+1,false);
        const value = this.view.getUint16(this.position+3,false);
        this.position += 5;
        return {type:'c352-write',register:address&0x7fff,value,chipIndex:address>>>15};
      }
      case 0xd4:
      case 0xd3: {
        this.#ensureAvailable(4);
        const address = this.view.getUint16(this.position+1,false);
        const value = this.bytes[this.position+3];
        this.position += 4;
        return {type:command === 0xd4 ? 'c140-write' : 'k054539-write',register:address & 0x7fff,value,chipIndex:address >>> 15};
      }
      case 0xd2: {
        // 0xD2 pp aa dd: SCC1 port pp, write value dd to register aa (VGM spec).
        // `port` selects the write group (waveform/frequency/volume/keyon/
        // SCC+ waveform/test); see third_party/mame-k051649/README.md.
        this.#ensureAvailable(4);
        const port = this.bytes[this.position + 1];
        const register = this.bytes[this.position + 2], value = this.bytes[this.position + 3];
        this.position += 4;
        return { type: "k051649-write", port: port & 0x7f, register, value, chipIndex: port >>> 7 };
      }
      case 0xc4: {
        this.#ensureAvailable(4);
        const value = this.view.getUint16(this.position + 1, false);
        const register = this.bytes[this.position + 3];
        this.position += 4;
        return {type:'qsound-write', register, value};
      }
      case 0xc0: {
        // 0xC0 aaaa dd: Sega PCM, write value dd to memory offset aaaa (VGM spec).
        // See third_party/mame-segapcm/README.md for the register layout.
        this.#ensureAvailable(4);
        const offset = readUint16LE(this.view, this.position + 1);
        const value = this.bytes[this.position + 3];
        this.position += 4;
        return { type: "segapcm-write", offset, value };
      }
      case 0xb3: {
        // 0xB3 aa dd: GameBoy DMG, write value dd to register aa (VGM spec).
        // `aa` is relative to GB I/O 0xFF10; see third_party/mame-gameboy/README.md.
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "gameboy-dmg-write", register: register & 0x7f, value, chipIndex: register >>> 7 };
      }
      case 0x5a: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym3812-write", register, value };
      }
      case 0x5e:
      case 0x5f: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ymf262-write", port: command - 0x5e, register, value };
      }
      case 0x54: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2151-write", register, value };
      }
      case 0xa1:
      case 0x51: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2413-write", register, value, ...(command === 0xa1 ? {chipIndex:1} : {}) };
      }
      case 0xa2: case 0xa3:
      case 0xa6: case 0xa7:
      case 0xa8: case 0xa9: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        const type = command < 0xa6 ? 'ym2612-write' : command < 0xa8 ? 'ym2608-write' : 'ym2610-write';
        return {type, register, value, port:command & 1, chipIndex:1};
      }
      case 0x52: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2612-write", port: 0, register, value };
      }
      case 0x53: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2612-write", port: 1, register, value };
      }
      case 0x55: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2203-write", register, value };
      }
      case 0x56: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2608-write", port: 0, register, value };
      }
      case 0x57: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2608-write", port: 1, register, value };
      }
      case 0x58:
      case 0x59: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: "ym2610-write", port: command - 0x58, register, value };
      }
      case 0xb2: {
        this.#ensureAvailable(3);
        const packed = this.bytes[this.position + 1];
        const value = ((packed & 15) << 8) | this.bytes[this.position + 2];
        this.position += 3;
        return { type: "pwm-write", register: packed >> 4, value };
      }
      case 0x5d:
      case 0xad: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position+1], value = this.bytes[this.position+2];
        this.position += 3;
        return {type:'ymz280b-write',register,value,chipIndex:Number(command === 0xad)};
      }
      case 0xc8: {
        this.#ensureAvailable(4);
        const high = this.bytes[this.position+1];
        const register = ((high & 127)<<8) | this.bytes[this.position+2];
        const value = this.bytes[this.position+3];
        this.position += 4;
        return {type:'x1010-write',register,value,chipIndex:high>>>7};
      }
      case 0xc3: {
        this.#ensureAvailable(4);
        const select=this.bytes[this.position+1], page=this.view.getUint16(this.position+2,true);
        this.position+=4;
        return {type:'multipcm-bank',mask:select&3,page,chipIndex:select>>>7};
      }
      case 0xb6: {
        if (!this.header.upd7759Clock) break;
        this.#ensureAvailable(3);
        const reg=this.bytes[this.position+1],value=this.bytes[this.position+2];
        this.position+=3;
        return {type:'upd7759-write',register:reg&127,value,chipIndex:reg>>>7};
      }
      case 0x41: {
        if (!this.header.k007232Clock) break;
        this.#ensureAvailable(3);
        const reg=this.bytes[this.position+1],value=this.bytes[this.position+2];
        this.position+=3;
        return {type:'k007232-write',register:reg&127,value,chipIndex:reg>>>7};
      }
      case 0x40:
        if (!this.header.mikeyClock) break; // Reserved before VGM 1.72.
        // Fall through to the common register write format.
      case 0xbf:
      case 0xb5:
      case 0xba: {
        this.#ensureAvailable(3);
        const reg = this.bytes[this.position+1], value = this.bytes[this.position+2];
        this.position += 3;
        return {type:command===0x40?'mikey-write':command===0xbf?'ga20-write':command===0xb5?'multipcm-write':'k053260-write',register:reg & 127,value,chipIndex:reg >>> 7};
      }
      case 0xb0:
      case 0xb1: {
        this.#ensureAvailable(3);
        const register = this.bytes[this.position + 1];
        const value = this.bytes[this.position + 2];
        this.position += 3;
        return { type: command===0xb0?"rf5c68-write":"rf5c164-write", register: register & 0x7f, value, chipIndex: register >>> 7 };
      }
      case 0x32: {
        this.#ensureAvailable(2);
        const data=this.bytes[this.position+1];this.position+=2;
        return {type:'msm5205-write',register:(data>>>4)&7,value:data&15,chipIndex:data>>>7};
      }
      case 0xb9: {
        this.#ensureAvailable(3);
        const r=this.bytes[this.position+1], value=this.bytes[this.position+2];
        this.position+=3;
        return {type:"huc6280-write",register:r&0x7f,value,chipIndex:r>>>7};
      }
      case 0xb8: {
        this.#ensureAvailable(3);
        const r=this.bytes[this.position+1],value=this.bytes[this.position+2];
        this.position+=3;
        return {type:"okim6295-write",register:r&0x7f,value,chipIndex:r>>>7};
      }
      case 0xb7: {
        this.#ensureAvailable(3);
        const r=this.bytes[this.position+1],value=this.bytes[this.position+2];
        this.position+=3;
        return {type:"okim6258-write",register:r&0x7f,value,chipIndex:r>>>7};
      }
      case 0xbb: {
        // VGM 1.61: bit 7 of the register byte selects the second POKEY.
        this.#ensureAvailable(3);
        const address = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return {type:'pokey-write', register:address & 0x7f, value, chipIndex:address >>> 7};
      }
      case 0xbc: {
        // VGM 1.71: relative I/O register; bit 7 selects the second chip.
        this.#ensureAvailable(3);
        const address = this.bytes[this.position + 1], value = this.bytes[this.position + 2];
        this.position += 3;
        return {type:'wonderswan-write', register:address & 0x7f, value, chipIndex:address >>> 7};
      }
      case 0xc6: {
        // Unlike RF5C164, this command's address is big endian. The first
        // address byte carries the second-instance bit (not RAM address bit15).
        this.#ensureAvailable(4);
        const high = this.bytes[this.position + 1], low = this.bytes[this.position + 2];
        const offset = ((high & 0x7f) << 8) | low, value = this.bytes[this.position + 3];
        if (offset >= 0x4000) throw new RangeError('WonderSwan RAM write exceeds 16 KiB');
        this.position += 4;
        return {type:'wonderswan-memory-write', offset, value, chipIndex:high >>> 7};
      }
      case 0xc1:
      case 0xc2: {
        this.#ensureAvailable(4);
        const offset = readUint16LE(this.view, this.position + 1);
        const value = this.bytes[this.position + 3];
        if (offset > 0xfff) throw new RangeError((command === 0xc1 ? "RF5C68" : "RF5C164") + " memory window exceeds 4 KiB");
        this.position += 4;
        return { type: command===0xc1?"rf5c68-memory-write":"rf5c164-memory-write", offset, value, chipIndex: 0 };
      }
      case 0xb4: {
        this.#ensureAvailable(3);
        const register=this.bytes[this.position+1], value=this.bytes[this.position+2];
        this.position+=3;
        return {type:'nes-apu-write',register:register & 0x7f,value,chipIndex:register >>> 7};
      }
      case 0x67: {
        this.#ensureAvailable(7);
        if (this.bytes[this.position + 1] !== 0x66) {
          throw new Error("Invalid VGM data block header");
        }
        const dataType = this.bytes[this.position + 2];
        const rawSize = readUint32LE(this.view, this.position + 3);
        const size = rawSize & 0x7fffffff;
        this.#ensureAvailable(7 + size);
        if (dataType === 0xc2) {
          if (size < 2) throw new Error('Invalid NES RAM block header');
          const offset=readUint16LE(this.view,this.position+7);
          const data=this.bytes.slice(this.position+9,this.position+7+size);
          if (data.length>65536-offset) throw new RangeError('NES RAM block range');
          this.position+=7+size;
          return {type:'nes-apu-data',offset,data,chipIndex:rawSize >>> 31};
        }
        if (dataType === 0xc0 || dataType === 0xc1) {
          const chipName = dataType === 0xc0 ? "RF5C68" : "RF5C164";
          if (size < 2) throw new Error("Invalid " + chipName + " RAM block header");
          const offset = readUint16LE(this.view, this.position + 7);
          const data = this.bytes.slice(this.position + 9, this.position + 7 + size);
          if (data.length > 65536 - offset) throw new RangeError(chipName + " RAM block range");
          this.position += 7 + size;
          return { type: dataType===0xc0?"rf5c68-data":"rf5c164-data", offset, data, chipIndex: rawSize >>> 31 };
        }
        if ((dataType === 1 || dataType === 2) && rawSize >>> 31) {
          this.#warn("Skipping data for unsupported second " + (dataType === 1 ? "RF5C68" : "RF5C164") + " chip");
          this.position += 7 + size;
          return;
        }
        if ([0x84, 0x87, 0x88].includes(dataType)) {
          if (size < 8) throw new Error('Invalid OPL sample block header');
          const memorySize = readUint32LE(this.view, this.position + 7);
          const offset = readUint32LE(this.view, this.position + 11);
          const chip = dataType === 0x88 ? 'y8950' : 'ymf278b';
          if (memorySize > (chip === 'y8950' ? 0x200000 : 0x400000) || offset > memorySize || size - 8 > memorySize - offset)
            throw new RangeError('Invalid OPL sample memory range');
          const data = this.bytes.slice(this.position + 15, this.position + 7 + size);
          this.position += 7 + size;
          return { type: 'opl-sample-data', chip, data, offset, memorySize, chipIndex: rawSize >>> 31 };
        }
        if (dataType === 0x82 || dataType === 0x83) {
          if (size < 8) throw new Error('Invalid YM2610 ROM block header');
          const memorySize = readUint32LE(this.view, this.position + 7);
          const offset = readUint32LE(this.view, this.position + 11);
          if (memorySize > 0x1000000 || offset > memorySize || size-8 > memorySize-offset) throw new RangeError('Invalid YM2610 ROM range');
          const data = this.bytes.slice(this.position+15,this.position+7+size);
          this.position += 7+size;
          return { type:'ym2610-rom-data', romType:dataType-0x82, data, offset, memorySize, chipIndex:rawSize >>> 31 };
        }
        if ((dataType === 0x8a && this.header.upd7759Clock) || (dataType === 0x94 && this.header.k007232Clock) || dataType === 0x93 || dataType === 0x89 || dataType === 0x91 || dataType === 0x86 || dataType === 0x92 || dataType === 0x8d || dataType === 0x8e || dataType === 0x8c) {
          const chip = dataType === 0x8a ? 'upd7759' : dataType === 0x94 ? 'k007232' : dataType === 0x93 ? 'ga20' : dataType === 0x89 ? 'multipcm' : dataType === 0x91 ? 'x1010' : dataType === 0x86 ? 'ymz280b' : dataType === 0x92 ? 'c352' : dataType === 0x8d ? 'c140' : dataType === 0x8c ? 'k054539' : 'k053260';
          if (size < 8) throw new Error('Invalid '+chip.toUpperCase()+' ROM block header');
          const memorySize = readUint32LE(this.view,this.position+7);
          const offset = readUint32LE(this.view,this.position+11);
          if (offset > memorySize || size-8 > memorySize-offset) throw new RangeError('Invalid '+chip.toUpperCase()+' ROM range');
          const data = this.bytes.subarray(this.position+15,this.position+7+size);
          this.position += 7+size;
          return {type:chip+'-rom-data',data,offset,memorySize,chipIndex:rawSize >>> 31};
        }
        if (dataType === 0x8f) {
          if (size < 8 || rawSize >>> 31) throw new Error('Invalid or dual QSound ROM block');
          const memorySize = readUint32LE(this.view,this.position+7);
          const offset = readUint32LE(this.view,this.position+11);
          if (memorySize > 0x1000000 || offset > memorySize || size-8 > memorySize-offset)
            throw new RangeError('Unsupported QSound ROM range (preview limit 16 MiB)');
          const data = this.bytes.subarray(this.position+15,this.position+7+size);
          this.position += 7+size;
          return {type:'qsound-rom-data', data, offset, memorySize};
        }
        if (dataType === 0x8b) {
          if (size < 8) throw new Error('Invalid OKIM6295 ROM block header');
          const memorySize=readUint32LE(this.view,this.position+7);
          const offset=readUint32LE(this.view,this.position+11);
          if (memorySize > 0x4000000 || offset > memorySize || size-8 > memorySize-offset) throw new RangeError('Invalid OKIM6295 ROM block range');
          const data=this.bytes.slice(this.position+15,this.position+7+size);
          this.position+=7+size;
          return {type:'okim6295-rom-data',data,offset,memorySize,chipIndex:rawSize>>>31};
        }
        if (dataType === 0x80) {
          if (size < 8) throw new Error('Invalid Sega PCM ROM block header');
          const memorySize = readUint32LE(this.view, this.position + 7);
          const offset = readUint32LE(this.view, this.position + 11);
          if (memorySize > 0x200000 || offset > memorySize || size - 8 > memorySize - offset) throw new RangeError('Invalid Sega PCM ROM range');
          const data = this.bytes.slice(this.position + 15, this.position + 7 + size);
          this.position += 7 + size;
          return { type: 'segapcm-rom-data', data, offset, memorySize, chipIndex: rawSize >>> 31 };
        }
        if (dataType === 0x81) {
          if (size < 8) throw new Error("Invalid YM2608 ADPCM-B data block: missing memory header");
          const memorySize = readUint32LE(this.view, this.position + 7);
          const offset = readUint32LE(this.view, this.position + 11);
          if (memorySize > 0x200000 || offset > memorySize || size - 8 > memorySize - offset) {
            throw new RangeError("Invalid YM2608 ADPCM-B data block: sample memory range");
          }
          const data = this.bytes.slice(this.position + 15, this.position + 7 + size);
          this.position += 7 + size;
          return { type: "ym2608-adpcm-b-data", data, offset, memorySize, chipIndex: rawSize >>> 31 };
        }
        this.#storeDataBlock(dataType, this.position + 7, size);
        this.position += 7 + size;
        return;
      }
      case 0x61: {
        this.#ensureAvailable(3);
        const samples = readUint16LE(this.view, this.position + 1);
        this.position += 3;
        return { type: "wait", samples };
      }
      case 0x62:
        this.position += 1;
        return { type: "wait", samples: 735 };
      case 0x63:
        this.position += 1;
        return { type: "wait", samples: 882 };
      case 0x66:
        this.position += 1;
        this.ended = true;
        return { type: "end" };
      default:
        break;
    }

    if (command === 0x68) {
      this.#ensureAvailable(12);
      if (this.bytes[this.position + 1] !== 0x66) throw new Error("Invalid PCM RAM write header");
      const dataType = this.bytes[this.position + 2];
      if ([1,2].includes(dataType & 0x7f)) {
        const offset = readUint24LE(this.bytes, this.position + 6);
        const readOffset = readUint24LE(this.bytes, this.position + 3);
        const size = readUint24LE(this.bytes, this.position + 9) || 0x1000000;
        const chipIndex = dataType >>> 7;
        const bank = this.dataBanks.get(dataType & 0x7f);
        if (!chipIndex && (!bank || readOffset > bank.length || size > bank.length - readOffset || offset > 65536 || size > 65536 - offset)) {
          throw new RangeError(((dataType & 127) === 1 ? "RF5C68" : "RF5C164") + " PCM RAM transfer range");
        }
        this.position += 12;
        return { type: (dataType&127)===1?"rf5c68-data":"rf5c164-data", offset, data: chipIndex ? new Uint8Array() : bank.slice(readOffset, readOffset + size), chipIndex };
      }
      this.#storePcmRamWrite(this.position);
      this.position += 12;
      return;
    }

    if (command >= 0x70 && command <= 0x7f) {
      this.position += 1;
      return { type: "wait", samples: (command & 0x0f) + 1 };
    }

    if (command >= 0x80 && command <= 0x8f) {
      this.position += 1;
      this.#writeYm2612DataBankByte(0);
      return { type: "wait", samples: command & 0x0f };
    }

    if (command >= 0x90 && command <= 0x95) {
      this.#handleDacStreamCommand(command);
      return;
    }

    if (command === 0xe0) {
      this.#ensureAvailable(5);
      this.dataBankCursor = readUint32LE(this.view, this.position + 1);
      this.position += 5;
      return;
    }

    const ignoredLength = ignoredCommandLength(command);
    if (ignoredLength !== null) {
      this.#ensureAvailable(ignoredLength);
      this.#warn(`Skipping known unsupported VGM command ${formatHexNumber(command)} (${ignoredLength} bytes)`);
      this.position += ignoredLength;
      return;
    }

    throw new Error(`Unsupported VGM command 0x${command.toString(16).padStart(2, "0")}`);
  }

  /**
   * @param {{
   *   resolveChip?: (type: string, index: number) => { writeRegister(register: number, value: number, port?: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
   *   ym2612?: { writeRegister(register: number, value: number, port?: number): void },
   *   ay8910?: { writeRegister(register: number, value: number): void },
 *   y8950?: { writeRegister(register: number, value: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
 *   ymf278b?: { writeRegister(register: number, value: number, port: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
 *   ym3526?: { writeRegister(register: number, value: number): void },
 *   ym3812?: { writeRegister(register: number, value: number): void },
 *   ymf262?: { writeRegister(register: number, value: number, port: number): void },
 *   ym2151?: { writeRegister(register: number, value: number): void },
 *   ym2413?: { writeRegister(register: number, value: number): void },
 *   ym2203?: { writeRegister(register: number, value: number): void },
   *   ym2608?: { writeRegister(register: number, value: number, port?: number): void, loadAdpcmBMemory?(data: Uint8Array, offset: number, memorySize: number): void },
   *   pokey?: { writeRegister(register: number, value: number): void },
   *   psg?: { write(data: number): void },
   *   writeRegister?: (register: number, value: number, port?: number) => void
   * }} targets
   * @returns {Ym2612VgmEvent}
   */
  playStep(targets) {
    const event = this.step();
    if (event.chipIndex === 1) {
      const chip = {'gameboy-dmg-write':'gameboyDmg','ym2612-write':'ym2612','ym2608-write':'ym2608',
        'ym2610-write':'ym2610','ym2608-adpcm-b-data':'ym2608','ym2610-rom-data':'ym2610'}[event.type];
      if (chip && targets.resolveChip) {
        const target = targets.resolveChip(chip,1);
        if (event.type === 'ym2608-adpcm-b-data') target.loadAdpcmBMemory(event.data,event.offset,event.memorySize);
        else if (event.type === 'ym2610-rom-data') target.loadAdpcmRom(event.romType,event.data,event.offset,event.memorySize);
        else target.writeRegister(event.register,event.value,event.port ?? 0);
        return event;
      }
      if (chip && event.type.endsWith('-write') && chip !== 'gameboyDmg') throw new Error('Second ' + chip + ' requires an independent playback target');
    }
    if (event.type === 'pokey-write') {
      const target = typeof targets.resolveChip === 'function'
        ? targets.resolveChip('pokey', event.chipIndex) : targets.pokey;
      if (!targets.resolveChip && event.chipIndex) throw new Error('Second POKEY chip requires an independent playback target');
      if (!target?.writeRegister) throw new Error('POKEY event requires a playback target');
      target.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === 'wonderswan-write' || event.type === 'wonderswan-memory-write') {
      const target = typeof targets.resolveChip === 'function'
        ? targets.resolveChip('wonderswan', event.chipIndex) : targets.wonderswan;
      if (!targets.resolveChip && event.chipIndex) throw new Error('Second WonderSwan chip: Support coming soon.');
      if (!target) throw new Error('WonderSwan event requires a playback target');
      if (event.type === 'wonderswan-write') target.writeRegister(event.register, event.value);
      else target.writeMemory(event.offset, event.value);
      return event;
    }
    if (typeof targets.resolveChip === 'function') {
      const chip = event.type === 'opl-sample-data' ? event.chip :
        ({'ay8910-write':'ay8910', 'ym2413-write':'ym2413', 'y8950-write':'y8950'})[event.type];
      if (chip) {
        const target = targets.resolveChip(chip, event.chipIndex ?? 0);
        if (event.type === 'opl-sample-data') target.loadSampleMemory(event.data, event.offset, event.memorySize);
        else target.writeRegister(event.register, event.value, event.port ?? 0);
        return event;
      }
    }
    if (event.type === "pwm-write") {
      if (targets.pwm) {
        const legacy = event.register === 0 && event.value === 0x300 &&
          targets.pwm.legacyMonoPlayback && this.usesLegacyPwmMonoRouting();
        targets.pwm.writeRegister(event.register, legacy ? event.value | 5 : event.value);
      }
      else this.#warn("PWM write requires a PWM playback target");
      return event;
    }
    if (event.type.startsWith("rf5c164-") || event.type.startsWith("rf5c68-")) {
      const [chip,action]=event.type.split('-');
      const target=targets[chip];
      if(event.chipIndex)this.#warn('Skipping data for unsupported second '+chip.toUpperCase()+' chip');
      else if(!target)this.#warn(chip.toUpperCase()+' event requires a PCM playback target');
      else if(action==='write')target.writeRegister(event.register,event.value);
      else if(action==='memory')target.writeMemory(event.offset,event.value);
      else target.loadBankedMemory(event.data,event.offset);
    }
    if (event.type === "ym2608-adpcm-b-data") {
      if (event.chipIndex !== 0) {
        this.#warn("Skipping ADPCM-B data for the unsupported second YM2608 chip");
      } else if (typeof targets.ym2608?.loadAdpcmBMemory === "function") {
        targets.ym2608.loadAdpcmBMemory(event.data, event.offset, event.memorySize);
      } else {
        this.#warn("YM2608 ADPCM-B data requires a playback target with sample memory support");
      }
    }
    if (this.pendingYm2612DataBankWrite) {
      const ym2612 = targets.ym2612 || targets;
      if (ym2612 && typeof ym2612.writeRegister === "function") {
        ym2612.writeRegister(0x2a, this.pendingYm2612DataBankWrite.value, this.pendingYm2612DataBankWrite.port);
      }
      this.pendingYm2612DataBankWrite = null;
    }
    if (event.type === "ym2612-write") {
      const ym2612 = targets.ym2612 || targets;
      if (ym2612 && typeof ym2612.writeRegister === "function") {
        ym2612.writeRegister(event.register, event.value, event.port);
      }
    }
    if (event.type === "ay8910-write") {
      if (event.chipIndex) throw new Error('Second AY chip: Support coming soon.');
      targets.ay8910?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "k051649-write") {
      if (event.chipIndex) throw new Error('Second K051649 chip: Support coming soon.');
      targets.k051649?.writeRegister(event.port, event.register, event.value);
      return event;
    }
    if (event.type === "segapcm-write") {
      targets.segapcm?.writeRegister(event.offset, event.value);
      return event;
    }
    if (event.type === 'nes-apu-write' || event.type === 'nes-apu-data') {
      if (event.chipIndex) throw new Error('Second NES APU is not supported');
      if (event.type === 'nes-apu-write') targets.nesApu?.writeRegister(event.register,event.value);
      else targets.nesApu?.loadSampleMemory?.(event.data,event.offset);
      return event;
    }
    if (event.type === "gameboy-dmg-write") {
      if (event.chipIndex) throw new Error('Second Game Boy APU chip: Support coming soon.');
      targets.gameboyDmg?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "segapcm-rom-data") {
      if (event.chipIndex) {
        this.#warn("Skipping ROM data for the unsupported second Sega PCM chip");
      } else if (typeof targets.segapcm?.loadSampleMemory === "function") {
        targets.segapcm.loadSampleMemory(event.data, event.offset, event.memorySize);
      } else {
        this.#warn("Sega PCM ROM data requires a playback target with sample memory support");
      }
      return event;
    }
    if (event.type === 'opl-sample-data') {
      if (event.chipIndex) throw new Error('Second OPL chip: Support coming soon.');
      targets[event.chip]?.loadSampleMemory?.(event.data, event.offset, event.memorySize);
      return event;
    }
    if (event.type === 'y8950-write' || event.type === 'ymf278b-write') {
      if (event.chipIndex) throw new Error('Second OPL chip: Support coming soon.');
      targets[event.type === 'y8950-write' ? 'y8950' : 'ymf278b']?.writeRegister(event.register, event.value, event.port ?? 0);
      return event;
    }
    if (event.type === "ym3526-write") {
      if (event.chipIndex) throw new Error('Second YM3526 chip: Support coming soon.');
      targets.ym3526?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "ym3812-write") {
      targets.ym3812?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "ymf262-write") {
      targets.ymf262?.writeRegister(event.register, event.value, event.port);
      return event;
    }
    if (event.type === 'msm5205-write') {
      if (event.chipIndex) this.#warn('Skipping unsupported second MSM5205 chip');
      else if (!targets.msm5205) this.#warn('MSM5205 playback target unavailable; ADPCM audio omitted');
      else targets.msm5205.writeRegister(event.register,event.value);
      return event;
    }
    if (event.type === "huc6280-write") {
      if (event.chipIndex) this.#warn("Skipping unsupported second HuC6280 chip");
      else if (!targets.huc6280) this.#warn("HuC6280 playback target unavailable; audio omitted");
      else targets.huc6280.writeRegister(event.register,event.value);
      return event;
    }
    if (event.type.startsWith('upd7759-') || event.type.startsWith('k007232-') || event.type==='mikey-write' || event.type.startsWith('ga20-') || event.type.startsWith('multipcm-') || event.type.startsWith('x1010-') || event.type.startsWith('ymz280b-') || event.type.startsWith('c352-') || event.type.startsWith('c140-') || event.type.startsWith('k053260-') || event.type.startsWith('k054539-')) {
      const chip = event.type.split('-',1)[0];
      // ROM-only logs may have no active chip in a mixed configuration.
      const optionalRom=['upd7759-rom-data','k007232-rom-data','ga20-rom-data'].includes(event.type);
      const target = targets.resolveChip ? targets.resolveChip(chip,event.chipIndex,optionalRom)
        : !event.chipIndex && targets[chip];
      if (!target && optionalRom) return event;
      if (!target) throw new Error(chip.toUpperCase()+' playback target unavailable');
      if (event.type==='multipcm-bank') target.setBank(event.mask,event.page);
      else if (event.type.endsWith('-write')) target.writeRegister(event.register,event.value);
      else target.loadSampleMemory(event.data,event.offset,event.memorySize);
      return event;
    }
    if (event.type === 'qsound-write' || event.type === 'qsound-rom-data') {
      if (!targets.qsound) throw new Error('QSound playback target unavailable');
      if (event.type === 'qsound-write') targets.qsound.writeRegister(event.register,event.value);
      else targets.qsound.loadSampleMemory(event.data,event.offset,event.memorySize);
      return event;
    }
    if (event.type === 'okim6295-write' || event.type === 'okim6295-rom-data') {
      if (event.chipIndex) throw new Error('Second OKIM6295 chip is not supported');
      if (!targets.okim6295) this.#warn('OKIM6295 playback target unavailable; ADPCM audio omitted');
      else if (event.type === 'okim6295-write') targets.okim6295.writeRegister(event.register,event.value);
      else targets.okim6295.loadSampleMemory(event.data,event.offset,event.memorySize);
      return event;
    }
    if (event.type === "okim6258-write") {
      const target = event.chipIndex ? targets.resolveChip?.('okim6258',1) : targets.okim6258;
      if (event.chipIndex && !target) this.#warn("Skipping unsupported second OKIM6258 chip");
      else if (!target) this.#warn("OKIM6258 playback target unavailable; ADPCM audio omitted");
      else {
        if (event.register === 0 && (event.value & 4)) this.#warn("OKIM6258 recording is not supported");
        target.writeRegister(event.register,event.value);
      }
      return event;
    }
    if (event.type === "ym2151-write") {
      targets.ym2151?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "ym2413-write") {
      if (event.chipIndex) throw new Error("Second YM2413 chip: Support coming soon.");
      targets.ym2413?.writeRegister(event.register, event.value);
      return event;
    }
    if (event.type === "ym2203-write") {
      const ym2203 = targets.ym2203;
      if (ym2203 && typeof ym2203.writeRegister === "function") {
        ym2203.writeRegister(event.register, event.value);
      }
    }
    if (event.type === "ym2608-write") {
      const ym2608 = targets.ym2608;
      if (ym2608 && typeof ym2608.writeRegister === "function") {
        ym2608.writeRegister(event.register, event.value, event.port);
      }
    }
    if (event.type === 'ym2610-rom-data') {
      if (event.chipIndex) this.#warn('Skipping second YM2610 ROM');
      else if (targets.ym2610?.loadAdpcmRom) targets.ym2610.loadAdpcmRom(event.romType,event.data,event.offset,event.memorySize);
      else this.#warn('YM2610 ROM requires an ADPCM playback target');
    }
    if (event.type === "ym2610-write") {
      const ym2610 = targets.ym2610;
      if (ym2610 && typeof ym2610.writeRegister === "function") {
        ym2610.writeRegister(event.register, event.value, event.port);
      }
    }
    if (event.type === "psg-write") {
      const psg = event.chipIndex ? targets.resolveChip?.('psg',event.chipIndex) : targets.psg;
      if (event.chipIndex && !psg?.write) throw new Error('Second PSG requires an independent playback target');
      if (psg && typeof psg.write === "function") {
        psg.write(event.value);
      }
    }
    return event;
  }

  /**
   * @param {{
   *   resolveChip?: (type: string, index: number) => { writeRegister(register: number, value: number, port?: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
   *   ym2612?: { writeRegister(register: number, value: number, port?: number): void },
   *   pokey?: { writeRegister(register: number, value: number): void },
   *   psg?: { write(data: number): void },
   *   writeRegister?: (register: number, value: number, port?: number) => void
   * }} targets
   * @param {number} vgmSamples
   * @param {(segmentSamples: number) => void} onSegment
   * @returns {void}
   */
  consumeWait(targets, vgmSamples, onSegment) {
    let remaining = vgmSamples;
    while (remaining > 0) {
      const distance = this.#nextStreamWriteDistance();
      const segment = distance === null ? remaining : Math.min(remaining, distance);
      if (segment > 0) {
        onSegment(segment);
        this.#advanceStreams(segment);
        remaining -= segment;
      } else {
        this.#flushDueStreamWrites(targets);
      }
    }
    this.#flushDueStreamWrites(targets);
  }

  /**
   * Export YM2612 writes as Tetorica Playground JavaScript.
   *
   * @param {{
   *   includeHeaderComment?: boolean,
   *   totalLoopSamples?: number | null,
   * }} [options]
   * @returns {string}
   */
  exportPlaygroundJavaScript(options = {}) {
    return exportYm2612VgmToPlaygroundJavaScript(this, options);
  }

  /**
   * @param {number} length
   * @returns {void}
   */
  #ensureAvailable(length) {
    if (this.position + length > this.bytes.length) {
      throw new Error("Unexpected end of VGM command stream");
    }
  }

  /**
   * @param {string} message
   * @returns {void}
   */
  #warn(message) {
    if (this.logger && typeof this.logger.warn === "function") {
      this.logger.warn(message);
    }
  }

  /**
   * @param {number} position
   * @param {number} index
   * @returns {string}
   */
  #describeDacStreamCommand(position, index) {
    const command = this.bytes[position];
    const prefix = `${String(index).padStart(4, " ")} @${formatOffset(position)} cmd=0x${command.toString(16).padStart(2, "0")}`;

    if (command === 0x90) {
      return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} chipType=${formatHexNumber(this.bytes[position + 2])} port=${this.bytes[position + 3]} register=${formatHexNumber(this.bytes[position + 4])}`;
    }
    if (command === 0x91) {
      return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} dataBank=${formatHexNumber(this.bytes[position + 2])} stepSize=${this.bytes[position + 3]} stepBase=${this.bytes[position + 4]}`;
    }
    if (command === 0x92) {
      const frequency = readUint32LE(this.view, position + 2);
      return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} frequency=${frequency}`;
    }
    if (command === 0x93) {
      const start = readUint32LE(this.view, position + 2);
      const mode = this.bytes[position + 6];
      const length = readUint32LE(this.view, position + 7);
      return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} start=${formatHexNumber(start, 8)} mode=${formatHexNumber(mode)} length=${length}`;
    }
    if (command === 0x94) {
      return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} stop`;
    }
    const blockId = readUint16LE(this.view, position + 2);
    const flags = this.bytes[position + 4];
    return `${prefix} stream=${formatHexNumber(this.bytes[position + 1])} blockId=${formatHexNumber(blockId, 4)} flags=${formatHexNumber(flags)}`;
  }

  // Detect PCM-only logs that omit all sample data (e.g. Moonsound's built-in ROM).
  // Embedded sample blocks may still require additional ROM; this is a conservative check.
  requiresYmf278bWaveRom() {
    if (!(this.header.ymf278bClock & 0x3fffffff)) return false;
    const scan = new Ym2612VGM(this.bytes);
    let pcmKeyOn = false;
    while (!scan.ended) {
      const event = scan.step();
      if (event.type === 'opl-sample-data' && event.chip === 'ymf278b' && !event.chipIndex && event.data.length)
        return false;
      if (event.type === 'ymf278b-write' && !event.chipIndex && event.port === 2 &&
          event.register >= 0x68 && event.register <= 0x7f && (event.value & 0x80)) pcmKeyOn = true;
    }
    return pcmKeyOn;
  }

  // Rhythm key-on (register 0x10, bit7 clear) plays the chip's built-in
  // drum samples; without the ADPCM-A ROM loaded, the decoder still runs on
  // an all-zero sample stream, which is audible noise rather than silence.
  requiresYm2608RhythmRom() {
    if (!(this.header.ym2608Clock & 0x3fffffff)) return false;
    const scan = new Ym2612VGM(this.bytes);
    while (!scan.ended) {
      const event = scan.step();
      if (event.type === 'ym2608-write' && event.port === 0 &&
          event.register === 0x10 && !(event.value & 0x80) && (event.value & 0x3f) !== 0) return true;
    }
    return false;
  }

  /**
   * @param {number} command
   * @param {number} position
   * @returns {string}
   */
  describeCommandAt(position) {
    if (!Number.isInteger(position) || position < this.header.dataOffset || position >= this.bytes.length)
      throw new RangeError('Invalid command position');
    const length = rawCommandLength(this.bytes, this.view, position);
    if (position + length > this.bytes.length) throw new RangeError('Truncated command');
    return this.#describeRawCommand(this.bytes[position], position);
  }

  #describeRawCommand(command, position) {
    if (command === 0x32) {
      const data=this.bytes[position+1];
      return `cmd=0x32 msm5205 chip=${data>>>7} register=${formatHexNumber((data>>>4)&7)} value=${formatHexNumber(data&15)}`;
    }
    if (command === 0x50) {
      return `cmd=0x50 psg value=${formatHexNumber(this.bytes[position + 1])}`;
    }
    if (command === 0x52 || command === 0x53) {
      return `cmd=0x${command.toString(16)} ym2612 port=${command === 0x52 ? 0 : 1} register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0xa0) {
      return `cmd=0xa0 ay8910 register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x5b || command === 0xab) {
      return `cmd=${formatHexNumber(command)} ym3526 chip=${command === 0xab ? 1 : 0} register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x5a || command === 0x5e || command === 0x5f) {
      return `cmd=${formatHexNumber(command)} ${command === 0x5a ? 'ym3812' : 'ymf262 port=' + (command - 0x5e)} register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x5c || command === 0xac) {
      return `cmd=${formatHexNumber(command)} y8950 register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0xd0) {
      return `cmd=0xd0 ymf278b port=${this.bytes[position + 1]} register=${formatHexNumber(this.bytes[position + 2])} value=${formatHexNumber(this.bytes[position + 3])}`;
    }
    if (command === 0xd2) {
      return `cmd=0xd2 k051649 port=${this.bytes[position + 1]} register=${formatHexNumber(this.bytes[position + 2])} value=${formatHexNumber(this.bytes[position + 3])}`;
    }
    if (command === 0xc0) {
      return `cmd=0xc0 segapcm offset=${formatHexNumber(readUint16LE(this.view, position + 1), 4)} value=${formatHexNumber(this.bytes[position + 3])}`;
    }
    if (command === 0xb9) {
      return `cmd=0xb9 huc6280 chip=${this.bytes[position+1]>>>7} register=${formatHexNumber(this.bytes[position+1]&0x7f)} value=${formatHexNumber(this.bytes[position+2])}`;
    }
    if (command === 0xbb) {
      return `cmd=0xbb pokey chip=${this.bytes[position+1]>>>7} register=${formatHexNumber(this.bytes[position+1]&0x7f)} value=${formatHexNumber(this.bytes[position+2])}`;
    }
    if (command === 0xbc) {
      return `cmd=0xbc wonderswan chip=${this.bytes[position+1]>>>7} register=${formatHexNumber(this.bytes[position+1]&0x7f)} value=${formatHexNumber(this.bytes[position+2])}`;
    }
    if (command === 0xc6) {
      return `cmd=0xc6 wonderswan chip=${this.bytes[position+1]>>>7} offset=${formatHexNumber(((this.bytes[position+1]&0x7f)<<8)|this.bytes[position+2],4)} value=${formatHexNumber(this.bytes[position+3])}`;
    }
    if (command === 0xb4) {
      return `cmd=0xb4 nes-apu chip=${this.bytes[position + 1] >>> 7} register=${formatHexNumber(this.bytes[position + 1] & 0x7f)} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0xb3) {
      return `cmd=0xb3 gameboy-dmg register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x54) {
      return `cmd=0x54 ym2151 register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x51) {
      return `cmd=0x51 ym2413 register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x55) {
      return `cmd=0x55 ym2203 register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x56 || command === 0x57) {
      return `cmd=0x${command.toString(16)} ym2608 port=${command === 0x56 ? 0 : 1} register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x58 || command === 0x59) {
      return `cmd=0x${command.toString(16)} ym2610 port=${command - 0x58} register=${formatHexNumber(this.bytes[position + 1])} value=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command === 0x61) {
      return `cmd=0x61 wait=${readUint16LE(this.view, position + 1)}`;
    }
    if (command === 0x62 || command === 0x63 || command === 0x66) {
      return `cmd=0x${command.toString(16)} ${command === 0x66 ? 'end' : command === 0x62 ? 'wait=735 (default)' : 'wait=882 (default)'}`;
    }
    if (command === 0x67) {
      return `cmd=0x67 type=${formatHexNumber(this.bytes[position + 2])} size=${readUint32LE(this.view, position + 3)}`;
    }
    if (command === 0x68) {
      return `cmd=0x68 type=${formatHexNumber(this.bytes[position + 2])}`;
    }
    if (command >= 0x70 && command <= 0x7f) {
      return `cmd=0x${command.toString(16)} wait=${(command & 0x0f) + 1}`;
    }
    if (command >= 0x80 && command <= 0x8f) {
      return `cmd=0x${command.toString(16)} dac+wait=${command & 0x0f}`;
    }
    if (command >= 0x90 && command <= 0x95) {
      return this.#describeDacStreamCommand(position, 0).replace(/^0+\s*@?[0-9a-f]*\s*/, "").replace(/^@\S+\s*/, "");
    }
    if (command === 0xe0) {
      return `cmd=0xe0 seek=${formatHexNumber(readUint32LE(this.view, position + 1), 8)}`;
    }
    return `cmd=0x${command.toString(16)}`;
  }

  /**
   * @param {(command: number, position: number, index: number) => void} visitor
   * @returns {void}
   */
  #scanRawCommands(visitor) {
    let position = this.header.dataOffset;
    let index = 0;
    while (position < this.bytes.length) {
      const command = this.bytes[position];
      visitor(command, position, index);
      if (command === 0x66) {
        return;
      }
      position += rawCommandLength(this.bytes, this.view, position);
      index += 1;
    }
  }

  /**
   * @param {number} streamId
   * @returns {{
   *   chipType: number,
   *   port: number,
   *   register: number,
   *   dataBankId: number,
   *   stepSize: number,
   *   stepBase: number,
   *   frequency: number,
   *   active: boolean,
   *   loop: boolean,
   *   data: Uint8Array | null,
   *   dataOffset: number,
   *   dataLength: number,
   *   cursor: number,
   *   sampleRemainder: number
   * }}
   */
  #streamState(streamId) {
    if (!this.streams.has(streamId)) {
      this.streams.set(streamId, {
        chipType: -1,
        port: 0,
        register: 0x2a,
        dataBankId: 0,
        stepSize: 1,
        stepBase: 0,
        frequency: 0,
        active: false,
        loop: false,
        data: null,
        dataOffset: 0,
        dataLength: 0,
        cursor: 0,
        sampleRemainder: 0,
      });
    }
    return this.streams.get(streamId);
  }

  /**
   * @param {number} command
   * @returns {void}
   */
  #handleDacStreamCommand(command) {
    const commandLength = {0x90:5,0x91:5,0x92:6,0x93:11,0x94:2,0x95:5}[command];
    this.#ensureAvailable(commandLength);
    // 0xff is reserved; only 0x94 uses it (stop all).
    if (this.bytes[this.position + 1] === 0xff && command !== 0x94) {
      this.position += commandLength;
      return;
    }
    if (command === 0x90) {
      this.#ensureAvailable(5);
      const stream = this.#streamState(this.bytes[this.position + 1]);
      stream.chipType = this.bytes[this.position + 2];
      // POKEY and WonderSwan resolve their second instances independently.
      stream.disabled = !(stream.chipType === 0x82 && (this.header.ym2612Clock & 0x40000000)) && ![0x00, 0x02, 0x11, 0x17, 0x97, 0x1b, 0x1e, 0x9e, 0x21, 0xa1].includes(stream.chipType);
      stream.active = false;
      if (stream.disabled) {
        const names = {0x00:'PSG',0x01:'YM2413',0x02:'YM2612',0x03:'YM2151',0x09:'YM3812',0x0a:'YM3526',0x0b:'Y8950',0x0c:'YMF262',0x0d:'YMF278B',0x10:'RF5C164',0x11:'PWM',0x12:'AY',0x17:'OKIM6258',0x18:'OKIM6295',0x1b:'HuC6280',0x1e:'POKEY'};
        const type = stream.chipType & 0x7f;
        this.#warn(`Unsupported DAC stream skipped: ${names[type] ?? 'chip'} (${formatHexNumber(type)}), instance=${stream.chipType >>> 7}, stream=${this.bytes[this.position + 1]}. Playback continues without this stream.`);
      }
      stream.port = this.bytes[this.position + 3];
      stream.register = this.bytes[this.position + 4];
      this.position += 5;
      return;
    }
    if (command === 0x91) {
      this.#ensureAvailable(5);
      const stream = this.#streamState(this.bytes[this.position + 1]);
      stream.dataBankId = this.bytes[this.position + 2];
      stream.stepSize = Math.max(1, this.bytes[this.position + 3]);
      stream.stepBase = this.bytes[this.position + 4];
      this.position += 5;
      return;
    }
    if (command === 0x92) {
      this.#ensureAvailable(6);
      const stream = this.#streamState(this.bytes[this.position + 1]);
      stream.frequency = readUint32LE(this.view, this.position + 2);
      this.position += 6;
      return;
    }
    if (command === 0x93) {
      this.#ensureAvailable(11);
      const stream = this.#streamState(this.bytes[this.position + 1]);
      const start = readUint32LE(this.view, this.position + 2);
      const mode = this.bytes[this.position + 6];
      const length = readUint32LE(this.view, this.position + 7);
      const bank = this.dataBanks.get(stream.dataBankId) || null;
      this.#startStream(stream, bank, start, mode, length);
      this.position += 11;
      return;
    }
    if (command === 0x94) {
      this.#ensureAvailable(2);
      if (this.bytes[this.position + 1] === 0xff) {
        for (const stream of this.streams.values()) stream.active = false;
        this.position += 2;
        return;
      }
      const stream = this.#streamState(this.bytes[this.position + 1]);
      stream.active = false;
      this.position += 2;
      return;
    }
    if (command === 0x95) {
      this.#ensureAvailable(5);
      const stream = this.#streamState(this.bytes[this.position + 1]);
      const blockId = readUint16LE(this.view, this.position + 2);
      const flags = this.bytes[this.position + 4];
      const blocks = this.bankBlocks.get(stream.dataBankId) || [];
      const block = blocks[blockId];
      const bank = this.dataBanks.get(stream.dataBankId) || null;
      const offset = blocks.slice(0, blockId).reduce((sum, data) => sum + data.length, 0);
      const width = stream.chipType === 0x11 || (stream.chipType === 0 && !(stream.register & 0x10)) ? 2 : 1;
      const count = block ? Math.max(0, Math.floor((block.length - stream.stepBase * width - width) / (stream.stepSize * width)) + 1) : 0;
      this.#startStream(stream, bank, offset, 1 | ((flags & 1) << 7) | (flags & 0x10), count);
      this.position += 5;
      return;
    }
  }

  /**
   * @param {{
   *   chipType: number,
   *   port: number,
   *   register: number,
   *   dataBankId: number,
   *   stepSize: number,
   *   stepBase: number,
   *   frequency: number,
   *   active: boolean,
   *   loop: boolean,
   *   data: Uint8Array | null,
   *   dataOffset: number,
   *   dataLength: number,
   *   cursor: number,
   *   sampleRemainder: number
   * }} stream
   * @param {Uint8Array | null} data
   * @param {number} start
   * @param {number} mode
   * @param {number} length
   * @returns {void}
   */
  #startStream(stream, data, start, mode, length) {
    if (stream.disabled || ![0x00, 0x02, 0x82, 0x11, 0x17, 0x97, 0x1b, 0x1e, 0x9e, 0x21, 0xa1].includes(stream.chipType)) { stream.active = false; return; }
    if ((stream.chipType & 0x7f) === 0x11) {
      if (start === 0xffffffff) start = stream.pwmStart || 0;
      stream.pwmStart = start;
      const stride = stream.stepSize * 2;
      const offset = start + stream.stepBase * 2;
      const available = data ? Math.max(0, Math.floor((data.length - offset - 2) / stride) + 1) : 0;
      const kind = mode & 15;
      let count = available;
      if (kind === 1) count = Math.min(count, length);
      else if (kind === 2) count = Math.min(count, Math.floor(length * stream.frequency / 1000));
      else if (kind !== 0 && kind !== 3) {
        this.#warn("Unsupported PWM stream length mode"); count = 0;
      }
      stream.data = data;
      stream.dataOffset = offset;
      stream.pwmCount = kind === 0 && stream.pwmCount ? Math.min(count, stream.pwmCount) : count;
      stream.cursor = 0;
      // First write belongs to the start time, before the first wait segment.
      stream.sampleRemainder = 44100;
      stream.loop = Boolean(mode & 0x80);
      stream.pwmReverse = Boolean(mode & 0x10);
      stream.active = stream.chipType === 0x11 && stream.pwmCount > 0 && stream.frequency > 0;
      if (stream.chipType !== 0x11) this.#warn("Second PWM chip is unsupported");
      return;
    }
    // Length counts commands, while the start offset is measured in bytes.
    const width = stream.chipType === 0 && !(stream.register & 0x10) ? 2 : 1;
    const stride = stream.stepSize * width;
    const offset = start === 0xffffffff ? (stream.dataOffset || 0) : start + stream.stepBase * width;
    const available = data ? Math.max(0, Math.floor((data.length - offset - width) / stride) + 1) : 0;
    const kind = mode & 15;
    let count;
    if (kind === 0) count = stream.commandCount || 0;
    else if (kind === 1) count = length;
    else if (kind === 2) count = Math.floor(length * stream.frequency / 1000);
    else if (kind === 3) count = available;
    else { this.#warn('Unsupported DAC stream length mode'); count = 0; }
    stream.commandCount = count;
    stream.data = data;
    stream.dataOffset = offset;
    // Stop at the available data rather than reading outside the bank.
    stream.dataLength = Math.min(count, available);
    stream.cursor = 0;
    stream.sampleRemainder = 44100;
    stream.reverse = Boolean(mode & 0x10);
    stream.loop = Boolean(mode & 0x80);
    stream.active = stream.dataLength > 0 && stream.frequency > 0;
    if (!available) this.#warn('Skipping DAC stream start because no matching data block was loaded');
    if (stream.frequency <= 0) this.#warn('Skipping DAC stream start because frequency was not configured');
  }

  /**
   * @returns {number | null}
   */
  #nextStreamWriteDistance() {
    let distance = null;
    for (const stream of this.streams.values()) {
      if (!stream.active || !stream.data || stream.frequency <= 0) {
        continue;
      }
      const remaining = Math.max(0, 44100 - stream.sampleRemainder);
      const next = Math.max(0, Math.ceil(remaining / stream.frequency));
      if (distance === null || next < distance) {
        distance = next;
      }
    }
    return distance;
  }

  /**
   * @param {number} vgmSamples
   * @returns {void}
   */
  #advanceStreams(vgmSamples) {
    for (const stream of this.streams.values()) {
      if (!stream.active || !stream.data || stream.frequency <= 0) {
        continue;
      }
      stream.sampleRemainder += vgmSamples * stream.frequency;
    }
  }

  /**
   * @param {{
   *   resolveChip?: (type: string, index: number) => { writeRegister(register: number, value: number, port?: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
   *   ym2612?: { writeRegister(register: number, value: number, port?: number): void },
   *   pokey?: { writeRegister(register: number, value: number): void },
   *   psg?: { write(data: number): void },
   *   writeRegister?: (register: number, value: number, port?: number) => void
   * }} targets
   * @returns {void}
   */
  #flushDueStreamWrites(targets) {
    while (true) {
      let flushed = false;
      for (const stream of this.streams.values()) {
        while (stream.active && stream.data && stream.frequency > 0 && stream.sampleRemainder >= 44100) {
          stream.sampleRemainder -= 44100;
          this.#performStreamWrite(stream, targets);
          flushed = true;
        }
      }
      if (!flushed) {
        return;
      }
    }
  }

  /**
   * @param {{
   *   chipType: number,
   *   port: number,
   *   register: number,
   *   dataBankId: number,
   *   stepSize: number,
   *   stepBase: number,
   *   frequency: number,
   *   active: boolean,
   *   loop: boolean,
   *   data: Uint8Array | null,
   *   dataOffset: number,
   *   dataLength: number,
   *   cursor: number,
   *   sampleRemainder: number
   * }} stream
   * @param {{
   *   resolveChip?: (type: string, index: number) => { writeRegister(register: number, value: number, port?: number): void, loadSampleMemory?(data: Uint8Array, offset: number, memorySize: number): void },
   *   ym2612?: { writeRegister(register: number, value: number, port?: number): void },
   *   pokey?: { writeRegister(register: number, value: number): void },
   *   psg?: { write(data: number): void },
   *   writeRegister?: (register: number, value: number, port?: number) => void
   * }} targets
   * @returns {void}
   */
  #performStreamWrite(stream, targets) {
    if (!stream.data || !stream.active || stream.disabled) {
      return;
    }
    if ((stream.chipType & 0x7f) === 0x11) {
      const index = stream.pwmReverse ? stream.pwmCount - 1 - stream.cursor : stream.cursor;
      const offset = stream.dataOffset + index * stream.stepSize * 2;
      const value = (stream.data[offset] | (stream.data[offset + 1] << 8)) & 0xfff;
      if (targets.pwm) targets.pwm.writeRegister(stream.register, value);
      else this.#warn("PWM stream requires a PWM playback target");
      stream.cursor++;
      if (stream.cursor >= stream.pwmCount) {
        if (stream.loop) stream.cursor = 0;
        else stream.active = false;
      }
      return;
    }
    if (stream.cursor >= stream.dataLength) {
      if (stream.loop) {
        stream.cursor = 0;
      } else {
        stream.active = false;
        return;
      }
    }
    const index = stream.reverse ? stream.dataLength - 1 - stream.cursor : stream.cursor;
    const width = stream.chipType === 0 && !(stream.register & 0x10) ? 2 : 1;
    const dataIndex = stream.dataOffset + index * stream.stepSize * width;
    const value = stream.data[dataIndex];
    if ((stream.chipType & 0x7f) === 0x1e) {
      // POKEY DAC streams use one 8-bit byte per register write. The port
      // byte is unused, matching libvgm's DEVID_POKEY DAC stream driver.
      const chipIndex = stream.chipType >>> 7;
      const target = typeof targets.resolveChip === 'function' ? targets.resolveChip('pokey', chipIndex) : targets.pokey;
      if (!targets.resolveChip && chipIndex) throw new Error('Second POKEY stream requires an independent playback target');
      if (!target?.writeRegister) throw new Error('POKEY stream requires a playback target');
      target.writeRegister(stream.register, value);
    } else if ((stream.chipType & 0x7f) === 0x21) {
      const chipIndex = stream.chipType >>> 7;
      const target = typeof targets.resolveChip === 'function' ? targets.resolveChip('wonderswan', chipIndex) : targets.wonderswan;
      if (!targets.resolveChip && chipIndex) throw new Error('Second WonderSwan chip: Support coming soon.');
      if (!target?.writeRegister) throw new Error('WonderSwan stream requires a playback target');
      target.writeRegister(stream.register, value);
    } else if (stream.chipType === 0x1b) {
      if (!targets.huc6280?.writeStream) {stream.active=false;this.#warn("HuC6280 stream requires a playback target");return;}
      targets.huc6280.writeStream(stream.port,stream.register,value);
    } else if ((stream.chipType & 0x7f) === 0x17) {
      const target = stream.chipType & 0x80 ? targets.resolveChip?.('okim6258',1) : targets.okim6258;
      if (!target) {stream.active=false;this.#warn("OKIM6258 stream requires a playback target");return;}
      target.writeRegister(stream.register,value);
    } else if (stream.chipType === 0) {
      if (typeof targets.psg?.write !== 'function') {
        stream.active = false;
        this.#warn('PSG stream requires a PSG playback target');
        return;
      }
      const command = stream.register & 0xf0;
      targets.psg.write(command | (value & 0x0f));
      if (width === 2) targets.psg.write(((stream.data[dataIndex + 1] & 3) << 4) | (value >> 4));
    } else {
      // Never route another chip's stream through YM2612.
      if ((stream.chipType & 0x7f) !== 0x02) { stream.active = false; return; }
      const index = stream.chipType >>> 7;
      if (index && !targets.resolveChip) throw new Error('Second YM2612 stream requires an independent playback target');
      const ym2612 = index ? targets.resolveChip('ym2612',index) : targets.ym2612 || targets;
      if (ym2612 && typeof ym2612.writeRegister === 'function') {
        ym2612.writeRegister(stream.register, value, stream.port);
      }
    }
    stream.cursor++;
    if (stream.cursor >= stream.dataLength && !stream.loop) {
      stream.active = false;
    }
  }

  /**
   * @param {number} port
   * @returns {void}
   */
  #writeYm2612DataBankByte(port) {
    const bank = this.dataBanks.get(0);
    if (!bank || this.dataBankCursor >= bank.length) {
      this.#warn("Skipping YM2612 DAC write because data bank 0 is not available");
      return;
    }
    this.pendingYm2612DataBankWrite = {
      port,
      value: bank[this.dataBankCursor],
    };
    this.dataBankCursor += 1;
  }

  /**
   * @param {number} position
   * @returns {void}
   */
  #storePcmRamWrite(position) {
    const dataType = this.bytes[position + 2];
    const readOffset = readUint24LE(this.bytes, position + 3);
    const writeOffset = readUint24LE(this.bytes, position + 6);
    const size = readUint24LE(this.bytes, position + 9);
    this.pcmRamWrites.push({
      type: dataType,
      readOffset,
      writeOffset,
      size,
      commandOffset: position,
    });
    this.#warn(
      `Parsed VGM PCM RAM write 0x68 (type=${formatHexNumber(dataType)}, readOffset=${formatHexNumber(readOffset, 6)}, writeOffset=${formatHexNumber(writeOffset, 6)}, size=${size}) but playback is not implemented yet`,
    );
  }

  /**
   * @param {number} dataType
   * @param {number} dataOffset
   * @param {number} size
   * @returns {void}
   */
  #storeDataBlock(dataType, dataOffset, size) {
    let data = this.bytes.slice(dataOffset, dataOffset + size);
    if (dataType === 0x7f) {
      if (data.length < 6) throw new Error('Truncated decompression table');
      const [type, subtype, bits, packed] = data;
      const count = data[4] | (data[5] << 8), width = Math.ceil(bits / 8);
      if (type > 1 || (type === 0 ? subtype > 2 : subtype !== 0) || bits < 1 || bits > 16 || packed < 1 || packed > bits || data.length !== 6 + count * width)
        throw new Error('Invalid decompression table');
      const values = Array.from({length:count}, (_,i) => data[6+i*width] | (width === 2 ? data[7+i*width] << 8 : 0));
      this.decompressionTables.set(`${type}:${subtype}`, {bits,packed,values});
      return;
    }
    if (dataType <= 0x7e) {
      if (this.bankBlocksSeen.has(dataOffset)) return;
      if (dataType >= 0x40) data = decodePwmBlock(data, this.decompressionTables);
      const bankId = dataType & 0x3f;
      this.bankBlocksSeen.add(dataOffset);
      const blocks = this.bankBlocks.get(bankId) || [];
      blocks.push(data);
      this.bankBlocks.set(bankId, blocks);
      const old = this.dataBanks.get(bankId) || new Uint8Array();
      const length = old.length + data.length;
      let buffer = old.buffer;
      if (length > buffer.byteLength) {
        const storage = new Uint8Array(Math.max(length, old.length * 2));
        storage.set(old);
        buffer = storage.buffer;
      }
      // Streams and checkpoint readers must only see the bytes loaded so far.
      const joined = new Uint8Array(buffer, 0, length);
      joined.set(data, old.length);
      this.dataBanks.set(bankId, joined);
      // Streams retain their current bank when later blocks extend it.
      for (const stream of this.streams.values()) {
        if (stream.data === old) stream.data = joined;
      }
      if (bankId === 3) this.pwmBlocks = blocks;
      this.dataBlocks.push(data);
      this.dataBlockInfo.push({type: dataType, size,
        preview: Array.from(data.subarray(0, 8)).map(value => value.toString(16).padStart(2, '0')).join(' ')});
      return;
    }
    this.#warn(
      `Skipping unsupported VGM data block 0x${dataType.toString(16).padStart(2, "0")} (size=${size})`,
    );
  }
}

// Original decoder based on the VGM format specification, not emulator code.
// Shared recorded-bank decoder; export name retained for existing callers.
/**
 * Decode a VGM compressed data-bank block (also shared by recorded PWM banks).
 * @param {Uint8Array} data Compressed block contents including its compression header.
 * @param {Map<string, {bits: number, packed: number, values: number[] | Uint16Array}>} [tables] Decompression tables keyed by compression type/subtype.
 * @returns {Uint8Array} Unpacked little-endian sample bytes.
 * @throws {Error} For invalid/unsupported encoding, missing tables or excessive allocation.
 */
export function decodePwmBlock(data, tables = new Map()) {
  if (data.length < 10) throw new Error("Truncated compressed PWM header");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const size = view.getUint32(1, true), bits = data[5], packed = data[6], subtype = data[7];
  const type = data[0];
  if (type > 1 || (type === 0 ? subtype > 2 : subtype !== 0)) throw new Error('Unsupported compressed data format');
  const table = type === 1 || subtype === 2 ? tables.get(`${type}:${subtype}`) : null;
  if ((type === 1 || subtype === 2) && (!table || table.bits !== bits || table.packed !== packed))
    throw new Error('Missing or mismatched decompression table');
  if (bits < 1 || bits > 16 || packed < 1 || packed > bits) throw new Error("Invalid PWM compression bit width");
  const width = Math.ceil(bits / 8), count = size / width;
  if (size > 64 * 1024 * 1024 || !Number.isInteger(count) || count * packed > (data.length - 10) * 8)
    throw new Error("Invalid or oversized compressed PWM data");
  const output = new Uint8Array(size), add = view.getUint16(8, true);
  let bit = 80, state = add;
  for (let i = 0; i < count; i++) {
    let value = 0;
    for (let j = 0; j < packed; j++, bit++) value = (value << 1) | ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
    if (table) {
      if (value >= table.values.length) throw new Error('Decompression table index out of range');
      value = table.values[value];
      if (type === 1) { state = (state + value) & ((1 << bits) - 1); value = state; }
    } else value = (subtype === 1 ? value << (bits - packed) : value) + add;
    value &= (1 << bits) - 1;
    output[i * width] = value & 255;
    if (width === 2) output[i * width + 1] = value >> 8;
  }
  return output;
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint24LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

/**
 * @param {number} value
 * @param {number} [width]
 * @returns {string}
 */
function formatHexNumber(value, width = 2) {
  return `0x${value.toString(16).padStart(width, "0")}`;
}

/**
 * @param {number} value
 * @returns {string}
 */
function formatOffset(value) {
  return value.toString(16).padStart(8, "0");
}

/**
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source
 * @param {{
 *   includeHeaderComment?: boolean,
 *   includeDac?: boolean,
 *   includePsg?: boolean,
 *   dacBase64?: boolean,
 *   scheduled?: boolean,
 *   high?: boolean,
 *   noteish?: boolean,
 *   cleanNoteOnset?: boolean,
 *   compact?: boolean,
 *   totalLoopSamples?: number | null,
 * }} [options]
 * @returns {string}
 */
export function exportYm2612VgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(
    source,
    options,
    "ym2612"
  );
}

/**
 * Export only the YM2608 FM register set as YM2612-compatible Playground
 * writes. SSG, Rhythm, and ADPCM-B registers are intentionally omitted.
 *
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source
 * @param {{
 *   includeHeaderComment?: boolean,
 *   scheduled?: boolean,
 *   totalLoopSamples?: number | null,
 * }} [options]
 * @returns {string}
 */
export function exportYm2608FmVgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(
    source,
    options,
    "ym2608",
    "ym2612"
  );
}

/**
 * Export only the YM2203 FM register set as YM2612-compatible Playground
 * writes. The YM2203 SSG section is intentionally omitted.
 *
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source
 * @param {{
 *   includeHeaderComment?: boolean,
 *   scheduled?: boolean,
 *   totalLoopSamples?: number | null,
 * }} [options]
 * @returns {string}
 */
export function exportYm2203FmVgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(
    source,
    options,
    "ym2203",
    "ym2612"
  );
}

/**
 * Export YM2203 FM writes for a native YM2203 target without changing FNUM.
 */
/**
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source VGM file or parsed source.
 * @param {{includeHeaderComment?: boolean, scheduled?: boolean, totalLoopSamples?: number | null}} [options={}] Source formatting, timed batches and loop expansion.
 * @returns {string} Playground JavaScript source for the selected FM target.
 */
export function exportYm2203VgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(source, options, "ym2203", "ym2203");
}

/**
 * Export YM2608 FM writes for a native YM2608 target without changing FNUM.
 */
/**
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source VGM file or parsed source.
 * @param {{includeHeaderComment?: boolean, scheduled?: boolean, totalLoopSamples?: number | null}} [options={}] Source formatting, timed batches and loop expansion.
 * @returns {string} Playground JavaScript source for the selected FM target.
 */
export function exportYm2608VgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(source, options, "ym2608", "ym2608");
}

/** Export YM2610B FM writes while omitting SSG and ADPCM registers. */
/**
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source VGM file or parsed source.
 * @param {{includeHeaderComment?: boolean, scheduled?: boolean, totalLoopSamples?: number | null}} [options={}] Source formatting, timed batches and loop expansion.
 * @returns {string} Playground JavaScript source for the selected FM target.
 */
export function exportYm2610BVgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(source, options, "ym2610", "ym2610");
}

/** Export Neo Geo FM through the YM2612 compatibility target. */
/**
 * @param {ArrayBuffer | ArrayBufferView | Ym2612VGM} source VGM file or parsed source.
 * @param {{includeHeaderComment?: boolean, scheduled?: boolean, totalLoopSamples?: number | null}} [options={}] Source formatting, timed batches and loop expansion.
 * @returns {string} Playground JavaScript source for the selected FM target.
 */
export function exportYm2610FmVgmToPlaygroundJavaScript(source, options = {}) {
  return exportOpnFmVgmToPlaygroundJavaScript(source, options, "ym2610", "ym2612");
}

function exportOpnFmVgmToPlaygroundJavaScript(source, options, chipKind, targetChip) {
  const parser = source instanceof Ym2612VGM
    ? new Ym2612VGM(source.bytes, { logger: null })
    : new Ym2612VGM(source, { logger: null });
  /** @type {Array<{ name: string, events: Array<{ timeSamples: number, port: 0 | 1, register: number, value: number, comment: string | null }>, currentTime: number }>} */
  const tracks = [
    { name: "global", events: [], currentTime: 0 },
    { name: "ch1", events: [], currentTime: 0 },
    { name: "ch2", events: [], currentTime: 0 },
    { name: "ch3", events: [], currentTime: 0 },
    { name: "ch4", events: [], currentTime: 0 },
    { name: "ch5", events: [], currentTime: 0 },
    { name: "ch6", events: [], currentTime: 0 },
  ];
  const includePsg = chipKind === 'ym2612' && options.includePsg !== false && (parser.header.psgClock & 0x3fffffff) !== 0;
  if (includePsg && (parser.header.psgClock & 0x40000000)) throw new Error('Dual PSG conversion is not supported; disable Include PSG.');
  const psgTrack = {name: 'psg', events: [], currentTime: 0};
  let timeSamples = 0;
  const orderedEvents = [];
  const includeDac =
    chipKind === "ym2612" &&
    options.includeDac !== false;
  const recordWrite = (register, value, port = 0) => {
    if (
      !includeDac &&
      port === 0 &&
      (register === 0x2a || register === 0x2b)
    ) {
      return;
    }
    const target = getYm2612WriteTarget(port, register, value);
    const trackIndex = target.scope === "channel" ? target.channel + 1 : 0;
    const recordedEvent = {
      sequence: orderedEvents.length,
      timeSamples,
      port,
      register,
      value,
      comment: describeYm2612Write(port, register, value),
    };
    tracks[trackIndex].events.push(recordedEvent);
    orderedEvents.push(recordedEvent);
  };
  const convertFrequency = targetChip === "ym2612";
  const writeRegister = chipKind === "ym2608" && convertFrequency
    ? createOpnFmWriteTranslator(
      parser.header.ym2608Clock,
      recordWrite,
      isYm2608FmRegister
    )
    : chipKind === "ym2203" && convertFrequency
      ? createOpnFmWriteTranslator(
        parser.header.ym2203Clock,
        recordWrite,
        isYm2203FmRegister
      )
      : chipKind === "ym2610" && convertFrequency
        ? createOpnFmWriteTranslator(parser.header.ym2610Clock, recordWrite, isYm2610FmRegister)
      : chipKind === "ym2612"
        ? recordWrite
      : (register, value, port = 0) => {
        const isFmRegister = chipKind === "ym2608"
          ? isYm2608FmRegister
          : chipKind === "ym2610" ? isYm2610FmRegister : isYm2203FmRegister;
        if (isFmRegister(port, register)) {
          recordWrite(register, value, port);
        }
      };
  const targets = chipKind === "ym2608"
    ? { ym2608: { writeRegister } }
    : chipKind === "ym2203"
      ? { ym2203: { writeRegister } }
      : chipKind === "ym2610"
        ? { ym2610: { writeRegister } }
      : { writeRegister };

  if (includePsg) targets.psg = {write(value) {
    if (!psgTrack.events.length) tracks.push(psgTrack);
    const event = {type: 'psg', sequence: orderedEvents.length, timeSamples, port: -1, register: -1, value, comment: 'PSG raw write (shared latch order preserved)'};
    psgTrack.events.push(event); orderedEvents.push(event);
  }};

  while (true) {
    const event = parser.playStep(targets);
    if (event.type === "wait") {
      parser.consumeWait(targets, event.samples, (segment) => {
        timeSamples += segment;
      });
      continue;
    }
    if (event.type === "end") {
      break;
    }
  }

  if (chipKind === "ym2203" && targetChip === "ym2612") {
    for (let channel = 0; channel < 3; channel += 1) {
      const panEvent = {
        timeSamples: 0,
        port: 0,
        register: 0xb4 + channel,
        value: 0xc0,
        comment: `CH${channel}: PAN L+R (YM2203 mono)`,
      };
      tracks[channel + 1].events.unshift(panEvent);
      orderedEvents.splice(channel, 0, panEvent);
    }
  }

  if (includePsg && (parser.header.psgClock & 0x3fffffff) !== 3579545) {
    options = {...options, psgWarning: `// PSG source clock ${parser.header.psgClock & 0x3fffffff} Hz; Playground uses 3579545 Hz. Pitch/noise rates may differ.`};
  }
  const totalLoopSamples = options.totalLoopSamples == null
    ? timeSamples
    : Math.max(0, Math.floor(options.totalLoopSamples));
  const highMode = options.high === true || options.compact === true;
  const requestedSplit = highMode ? options.splitChannels === true : options.splitChannels !== false;
  // Keep channel loops independently editable. A low write that resumes after
  // a wait must restore its source high latch before another track can affect it.
  if (requestedSplit && (highMode || !options.scheduled)) annotateSplitFrequencyWrites(orderedEvents);
  if (highMode) {
    if (options.compact) options = { ...options, noteish: true };
    options = { ...options,
      nativeOpn: chipKind !== "ym2612" && targetChip !== "ym2612",
      noteClock: targetChip === "ym2612" ? YM2612_VGM_CLOCK :
        (parser.header[`${chipKind}Clock`] & 0x3fffffff) * (chipKind === "ym2203" ? 2 : 1),
      noteSpecial: orderedEvents.some(e => e.port === 0 && e.register === 0x27 && (e.value & 0xc0)),
      noteDac: orderedEvents.some(e => e.port === 0 && e.register === 0x2b && (e.value & 0x80)) };
    if (options.noteish) {
      const highLatches = [0, 0];
      // Annotate committed pitches before channel splitting or compaction so
      // cross-channel/port latch writes retain their original ordering.
      for (const e of orderedEvents) {
        if ((e.register & 0xf0) !== 0xa0 || (e.register & 3) === 3) continue;
        const latch = (e.register & 8) ? 1 : 0;
        if (e.register & 4) highLatches[latch] = e.value & 0x3f;
        else if (!latch) e.noteCommit = {
          channel: e.port * 3 + (e.register & 3) + 1,
          block: highLatches[0] >> 3,
          fnum: ((highLatches[0] & 7) << 8) | e.value,
        };
      }
    }
    if (options.compact && options.cleanNoteOnset === true) {
      const masks = Array(6).fill(0);
      const pending = Array(6).fill(null);
      for (const e of orderedEvents) {
        if (e.port === 0 && e.register === 0x28 && (e.value & 3) < 3) {
          const ch = (e.value & 3) + ((e.value & 4) ? 3 : 0);
          const mask = e.value >> 4;
          pending[ch] = masks[ch] === 0 && mask === 15 ? e : null;
          masks[ch] = mask;
        } else if (e.noteCommit) {
          const ch = e.noteCommit.channel - 1;
          const onset = pending[ch];
          pending[ch] = null;
          if (!onset || e.timeSamples - onset.timeSamples > 8 ||
              (ch === 2 && options.noteSpecial) || (ch === 5 && options.noteDac)) continue;
          // Emit the first committed pitch immediately before KEY ON.
          // Later high-only writes remain harmless latch writes.
          e.timeSamples = onset.timeSamples;
          e.sequence = onset.sequence - 0.5;
        }
      }
      const byTime = (a, b) => a.timeSamples - b.timeSamples || a.sequence - b.sequence;
      orderedEvents.sort(byTime);
      for (const track of tracks) track.events.sort(byTime);
    }
    const compactEvents = options.compact ? compactHighEvents(orderedEvents) : null;
    const retained = compactEvents ? new Set(compactEvents) : null;
    if (options.splitChannels === true) {
      return tracks.filter((track) => track.events.length > 0).map((track) =>
        `{\n${renderHighPlaygroundEvents(retained ? track.events.filter(e => retained.has(e)) : track.events, totalLoopSamples, options, track.name)}\n}`
      ).join("\n\n");
    }
    return renderHighPlaygroundEvents(compactEvents ?? orderedEvents, totalLoopSamples, options);
  }
  /** @type {string[]} */
  const lines = [];
  if (options.includeHeaderComment !== false) {
    lines.push(
      chipKind === "ym2608"
        ? targetChip === "ym2612"
          ? "// Generated from YM2608 VGM FM registers only (SSG, Rhythm, and ADPCM-B omitted; FNUM converted for YM2612)."
          : "// Generated from YM2608 VGM FM registers only (SSG, Rhythm, and ADPCM-B omitted)."
        : chipKind === "ym2203"
          ? targetChip === "ym2612"
            ? "// Generated from YM2203 VGM FM registers only (SSG omitted; FNUM converted and YM2612 pan initialized to L+R)."
            : "// Generated from YM2203 VGM FM registers only (SSG omitted)."
          : "// Generated by the Tetorica FM2612 VGM Analyzer."
    );
    lines.push(options.scheduled ? "// Register writes are scheduled at VGM sample positions (44100 Hz)." : "// Timing uses VGM sample units at 44100 Hz via sleepSamples().");
    lines.push("");
  }
  if (options.psgWarning) lines.push(options.psgWarning);
  const dacEvents = tracks[0].events.filter((event) => event.port === 0 && event.register === 0x2a);
  const useDacBase64 =
    chipKind === "ym2612" &&
    options.dacBase64 !== false;
  if (useDacBase64 && dacEvents.length > 0) {
    const dacBytes = encodeDacScheduleBytes(dacEvents);
    const dacPath = options.writeDacFile?.(dacBytes);
    const encodedDac = dacPath ? null : JSON.stringify(encodeDacSchedule(dacEvents));
    lines.push('livePrepare("vgm-dac", async () => {');
    lines.push(dacPath
      ? `  await dac.load("vgm-dac", await file(${JSON.stringify(dacPath)}, { type: "arrayBuffer" }));`
      : `  await dac.loadBase64("vgm-dac", ${encodedDac});`);
    lines.push("});");
    lines.push("");
  }

  const chipTracks = chipKind === "ym2203"
    ? tracks.slice(0, 4)
    : tracks;
  const renderOrder = options.splitChannels === false
    ? [{ name: "vgm", events: orderedEvents }]
    : chipTracks[0].events.length > 0
    ? chipTracks
    : chipTracks.slice(1);
  for (let index = 0; index < renderOrder.length; index += 1) {
    const track = renderOrder[index];
    const trackLines = renderPlaygroundTrack(
      track,
      totalLoopSamples,
      options.scheduled === true,
      useDacBase64
    );
    for (const line of trackLines) {
      lines.push(line);
    }
    if (index < renderOrder.length - 1) {
      lines.push("");
    }
  }
  return lines.join("\n");
}

/** Capture the high latch in source order before separating channel loops.
 * Reasserting a high changes only the latch; the original low still commits at
 * its original time. Normal and CH3-special pitches have independent latches.
 */
function annotateSplitFrequencyWrites(events) {
  const track = event => {
    const target = getYm2612WriteTarget(event.port, event.register, event.value);
    return target.scope === 'channel' ? target.channel : 'global';
  };
  for (const first of [0xa0, 0xa8]) {
    const pitches = events.filter(e => e.register >= first && e.register <= first + 6 && (e.register & 3) < 3);
    if (new Set(pitches.map(track)).size < 2) continue;
    const repeatValue = pitches.filter(e => e.register & 4).at(-1)?.value ?? 0;
    let high;
    for (const event of pitches) {
      if (event.register & 4) high = event;
      else if (!high || track(high) !== track(event) || high.timeSamples !== event.timeSamples) {
        event.splitFrequencyHigh = {value:high?.value ?? null, repeatValue};
      }
    }
  }
}

function renderFrequencyLoopStart(name, events) {
  const needsFirstPass = events.some(e => e.splitFrequencyHigh?.value === null);
  const flag = `firstFrequencyPass_${name.replace(/[^a-zA-Z0-9_]/g, '_')}`;
  return [
    ...(needsFirstPass ? [`let ${flag} = true;`] : []),
    `liveLoop(${JSON.stringify(name)}, async () => {`,
    ...(needsFirstPass ? [`  const firstFrequencyPass = ${flag};`, `  ${flag} = false;`] : []),
  ];
}

function renderFrequencyGuard(event) {
  const guard = event.splitFrequencyHigh;
  if (!guard) return [];
  const value = guard.value === null
    ? `(firstFrequencyPass ? 0x00 : ${formatHexNumber(guard.repeatValue)})`
    : formatHexNumber(guard.value);
  return [
    '  // Restore the source high latch immediately before this low write; edit this pair together.',
    `  write(${event.port ? event.port + ', ' : ''}${formatHexNumber(event.register + 4)}, ${value});`,
  ];
}

/**
 * @param {{ name: string, events: Array<{ timeSamples: number, port: 0 | 1, register: number, value: number, comment: string | null }>, currentTime?: number }} track
 * @param {number} totalLoopSamples
 * @returns {string[]}
 */
function decodeHighOperator(event) {
  const { register, value, port } = event;
  const family = register & 0xf0;
  const offset = register & 3;
  if (family < 0x30 || family > 0x90 || offset === 3) return null;
  const masks = { 0x30: 0x7f, 0x40: 0x7f, 0x50: 0xdf, 0x60: 0x9f, 0x70: 0x1f, 0x80: 0xff, 0x90: 0x0f };
  if ((value & masks[family]) !== value) return null;
  const params = family === 0x30 ? { dt: value >> 4, multi: value & 15 }
    : family === 0x40 ? { tl: value }
    : family === 0x50 ? { rs: value >> 6, ar: value & 31 }
    : family === 0x60 ? { am: Boolean(value & 0x80), d1r: value & 31 }
    : family === 0x70 ? { d2r: value }
    : family === 0x80 ? { sl: value >> 4, rr: value & 15 }
    : { ssg: value };
  const operator = [1, 3, 2, 4][(register >> 2) & 3];
  const literal = `{ ${Object.entries(params).map(([name, v]) => `${name}: ${v}`).join(", ")} }`;
  return { channel: port * 3 + offset + 1, operator, literal };
}

function collectHighOperatorGroups(events) {
  const groups = new Map();
  const settings = new Map();
  for (let i = 0; i < events.length; i++) {
    const first = decodeHighOperator(events[i]);
    if (!first) continue;
    const entries = [first];
    let end = i + 1;
    while (end < events.length && events[end].timeSamples === events[i].timeSamples &&
        events[end].sequence === events[end - 1].sequence + 1) {
      const next = decodeHighOperator(events[end]);
      if (!next || next.channel !== first.channel) break;
      entries.push(next);
      end++;
    }
    const literal = `[${entries.map((entry) => `[OP${entry.operator}, ${entry.literal}]`).join(", ")}]`;
    const setting = settings.get(literal) ?? { literal, entries, count: 0, name: null, entryCount: entries.length };
    setting.count++;
    settings.set(literal, setting);
    groups.set(i, { entries, end, setting });
    i = end - 1;
  }
  let serial = 0;
  for (const setting of settings.values()) {
    // Include declaration overhead when deciding whether sharing saves space.
    const name = `operators${String(serial + 1).padStart(3, "0")}`;
    if (setting.entryCount > 4 && setting.count > 1 && (setting.literal.length - name.length) * setting.count >
        setting.literal.length + name.length + 10) {
      setting.name = name;
      serial++;
    }
  }
  return { groups, settings };
}

/** Conservative per-export state tracking; first writes survive every loop iteration. */
function compactHighEvents(events) {
  const retained = [];
  const state = new Map();
  const pitches = new Map();
  // Removing a frequency pair is safe only when no later low write can consume its latch.
  let pairedFrequencyOnly = true;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.port === 0 && e.register === 0x27 && (e.value & 0xc0)) pairedFrequencyOnly = false;
    if (e.register >= 0xa0 && e.register <= 0xaf) {
      const next = events[i + 1];
      if (e.register >= 0xa4 && e.register <= 0xa6 && e.value <= 0x3f &&
          next?.register === e.register - 4 && next.port === e.port &&
          next.timeSamples === e.timeSamples && next.sequence === e.sequence + 1) i++;
      else pairedFrequencyOnly = false;
    }
  }
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const r = e.register;
    if (pairedFrequencyOnly && r >= 0xa4 && r <= 0xa6) {
      const low = events[++i];
      const key = `${e.port}/${r}`;
      const value = e.value * 256 + low.value;
      if (pitches.get(key) !== value) retained.push(e, low);
      pitches.set(key, value);
      continue;
    }
    // Plain operator parameters (not SSG-EG), algorithm/feedback and pan.
    const safe = (r & 3) < 3 && ((r >= 0x30 && r <= 0x8f) ||
      (r >= 0xb0 && r <= 0xb2) || (r >= 0xb4 && r <= 0xb6));
    const key = `${e.port}/${r}`;
    if (safe) {
      if (state.get(key) !== e.value) retained.push(e);
      state.set(key, e.value);
    } else {
      retained.push(e);
      // Frequency/latch writes cannot change operator parameters or pan/algorithm.
      // Retain the writes, but invalidate only pitch knowledge.
      if (r >= 0xa0 && r <= 0xaf) {
        pitches.clear();
      } else if (!(e.port === 0 && (r === 0x28 || r === 0x2a))) {
        state.clear();
        pitches.clear();
      }
    }
  }
  return retained;
}

function renderHighPlaygroundEvents(events, totalLoopSamples, options, loopName = "vgm") {
  const { groups, settings } = collectHighOperatorGroups(events);
  const notePitches = new Map();
  const dacEvents = options.dacBase64 !== false
    ? events.filter((event) => event.port === 0 && event.register === 0x2a)
    : [];
  const lines = [
    options.noteish ? "// Note-ish High: nearest semitone (A4=440 Hz); KEY, patch and timing preserved. CH3 special/DAC channels keep raw pitch." : "// High import: FM register values preserved; timing in 44100 Hz samples.",
  ];
  if (options.psgWarning) lines.push(options.psgWarning);
  for (const setting of settings.values()) {
    if (setting.name && !options.nativeOpn) {
      lines.push("/** @type {Array<[YM2612Operator, YM2612OperatorParams]>} */");
      lines.push(`const ${setting.name} = [`);
      for (const entry of setting.entries) lines.push(`  [OP${entry.operator}, ${entry.literal}],`);
      lines.push("];");
    }
  }
  if (dacEvents.length > 0) {
    const path = options.writeDacFile?.(encodeDacScheduleBytes(dacEvents));
    lines.push('await livePrepare("vgm-dac", async () => {');
    lines.push(path
      ? `  await dac.load("vgm-dac", await file(${JSON.stringify(path)}, { type: "arrayBuffer" }));`
      : `  await dac.loadBase64("vgm-dac", ${JSON.stringify(encodeDacSchedule(dacEvents))});`);
    lines.push('});', '');
  }
  lines.push(...renderFrequencyLoopStart(loopName, events));
  if (dacEvents.length > 0) {
    lines.push('  const dacStart = beginSampleSchedule();');
    lines.push('  dac.playStream("vgm-dac", { atSamples: dacStart });');
  }
  let cursor = 0;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const { port, register, value } = event;
    if (dacEvents.length > 0 && port === 0 && register === 0x2a) continue;
    if (event.timeSamples > cursor) {
      lines.push(`  await sleepSamples(${event.timeSamples - cursor});`);
    }
    cursor = event.timeSamples;
    // Note-ish normal pitches already send their complete high/low pair.
    if (!(options.noteish && event.noteCommit)) lines.push(...renderFrequencyGuard(event));
    const offset = register - 0xa4;
    const next = events[index + 1];
    const group = groups.get(index);
    if (event.type === 'psg') {
      // Canonical latch writes and adjacent latch/data pairs can be represented
      // without adding writes, changing the shared latch, or resetting noise twice.
      if ((value & 0x90) === 0x90) {
        lines.push(`  psg.setAttenuation(${(value >> 5) & 3}, ${value & 15});`);
      } else if ((value & 0xf8) === 0xe0) {
        lines.push(`  psg.setNoise({type: "${value & 4 ? 'white' : 'periodic'}", rate: "${['low','medium','high','tone3'][value & 3]}"});`);
      } else if ((value & 0x90) === 0x80 && ((value >> 5) & 3) < 3 &&
          next?.type === 'psg' && next.value < 0x40 && next.timeSamples === event.timeSamples &&
          next.sequence === event.sequence + 1) {
        lines.push(`  psg.setPeriod(${(value >> 5) & 3}, ${(value & 15) | (next.value << 4)});`);
        index++;
      } else {
        lines.push(`  psg.write(${formatHexNumber(value)}); // Partial/noncanonical write; preserve latch and timing.`);
      }
    } else if (group) {
      const first = group.entries[0];
      if (options.nativeOpn) {
        for (const entry of group.entries) lines.push(`  fm.setOperator(CH${entry.channel}, OP${entry.operator}, ${entry.literal});`);
      } else if (group.entries.length === 1) {
        lines.push(`  fm.setOperator(CH${first.channel}, OP${first.operator}, ${first.literal});`);
      } else if (group.entries.length > 4 && !group.setting.name) {
        lines.push(`  fm.setOperators(CH${first.channel}, [`);
        for (const entry of group.entries) lines.push(`    [OP${entry.operator}, ${entry.literal}],`);
        lines.push("  ]);");
      } else {
        lines.push(`  fm.setOperators(CH${first.channel}, ${group.setting.name ?? group.setting.literal});`);
      }
      index = group.end - 1;
    } else if (register >= 0xb0 && register <= 0xb2 && value <= 0x3f) {
      lines.push(`  fm.setAlgo(CH${port * 3 + register - 0xb0 + 1}, ${value & 7}, ${value >> 3});`);
    } else if (register >= 0xb4 && register <= 0xb6 && (value & 8) === 0) {
      lines.push(`  fm.setPan(CH${port * 3 + register - 0xb4 + 1}, ${Boolean(value & 0x80)}, ${Boolean(value & 0x40)}, ${(value >> 4) & 3}, ${value & 7});`);
    } else if (port === 0 && register === 0x22 && value <= 15) {
      lines.push(`  fm.setLfo(${Boolean(value & 8)}, ${value & 7});`);
    } else if (port === 0 && register === 0x2b && (value === 0 || value === 0x80)) {
      lines.push(`  fm.setDacEnabled(${value === 0x80});`);
    } else if ((options.noteish && event.noteCommit) || (offset >= 0 && offset < 3 && value <= 0x3f &&
        next?.port === port && next.register === 0xa0 + offset &&
        next.timeSamples === event.timeSamples && next.sequence === event.sequence + 1)) {
      const commit = options.noteish ? event.noteCommit : null;
      const channel = commit?.channel ?? port * 3 + offset + 1;
      const block = commit?.block ?? (value >> 3);
      const fnum = commit?.fnum ?? (((value & 7) << 8) | next.value);
      const canNamePitch = options.noteClock > 0 && fnum > 0 &&
          !(channel === 3 && options.noteSpecial) && !(channel === 6 && options.noteDac);
      if (canNamePitch) {
        const hz = fnum * options.noteClock * 2 ** (block - 1) / (144 * 2 ** 20);
        const midiFloat = 69 + 12 * Math.log2(hz / 440);
        const midi = Math.round(midiFloat);
        const name = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
        if (!options.noteish) {
          lines.push(`  fm.setFrequency(CH${channel}, ${block}, ${fnum}); // ${name}`);
          index += commit ? 0 : 1;
          continue;
        }
        let targetBlock = block;
        let targetFnum = fnum * 2 ** ((midi - midiFloat) / 12);
        while (targetFnum > 2047 && targetBlock < 7) { targetFnum /= 2; targetBlock++; }
        if (Math.round(targetFnum) > 2047 || Math.round(targetFnum) < 1) {
          lines.push(`  fm.setFrequency(CH${channel}, ${block}, ${fnum}); // Note-ish out of range`);
        } else {
          const key = `${name}/${targetBlock}`;
          notePitches.set(key, [targetBlock, Math.round(targetFnum)]);
          lines.push(`  // ${name}: original BLOCK=${block} FNUM=${fnum}; rounding ${(100 * (midi - midiFloat)).toFixed(2)} cents`);
          lines.push(`  setNoteFrequency(CH${channel}, ${JSON.stringify(name)}, ${targetBlock});`);
        }
      } else lines.push(`  fm.setFrequency(CH${channel}, ${block}, ${fnum});`);
      index += commit ? 0 : 1;
    } else if (port === 0 && register === 0x28 && (value & 8) === 0 &&
        [0, 1, 2, 4, 5, 6].includes(value & 7)) {
      const code = value & 7;
      const channel = code < 3 ? code + 1 : code;
      const mask = value >> 4;
      const operators = [0, 1, 2, 3].filter((op) => mask & (1 << op));
      lines.push(mask === 0
        ? `  fm.keyOff(CH${channel});`
        : `  fm.keyOn(CH${channel}${mask === 15 ? "" : `, [${operators.map((op) => `OP${op + 1}`).join(", ")}]`});`);
    } else {
      if (event.comment) lines.push(`  // ${event.comment}`);
      lines.push(`  ${formatPlaygroundWrite(port, register, value)};`);
    }
  }
  const tail = Math.max(0, totalLoopSamples - cursor);
  if (tail > 0 || events.length === 0) lines.push(`  await sleepSamples(${Math.max(1, tail)});`);
  lines.push("});");
  if (options.compact) {
    let used = false;
    for (let i = 0; i + 2 < lines.length; i++) {
      const on = /^  fm\.keyOn\((CH[1-6])\);$/.exec(lines[i]);
      const wait = /^  await sleepSamples\((\d+)\);$/.exec(lines[i + 1]);
      if (on && wait && lines[i + 2] === `  fm.keyOff(${on[1]});`) {
        lines.splice(i, 3, `  await keySamples(${on[1]}, ${wait[1]});`);
        used = true;
      }
    }
    if (used) lines.unshift(
      "/** @param {YM2612Channel} channel @param {number} samples */",
      "async function keySamples(channel, samples) {",
      "  fm.keyOn(channel);", "  await sleepSamples(samples);", "  fm.keyOff(channel);", "}", "");
    lines.unshift("// Compact Note-ish: repeated safe state writes removed; original sample positions retained.");
  }
  if (notePitches.size) lines.unshift(
    `// Note-ish pitch table calculated for VGM clock ${options.noteClock} Hz; independent of noteToBlockFnum().`,
    "/** @type {Record<string, [number, number]>} */",
    `const notePitches = ${JSON.stringify(Object.fromEntries(notePitches), null, 2)};`,
    "/** @param {YM2612Channel} channel @param {string} note @param {number} block */",
    "function setNoteFrequency(channel, note, block) {",
    '  const [pitchBlock, fnum] = notePitches[`${note}/${block}`];',
    "  fm.setFrequency(channel, pitchBlock, fnum);",
    "}", "");
  return lines.join("\n");
}

function renderPlaygroundTrack(track, totalLoopSamples, scheduled, useDacBase64) {
  /** @type {string[]} */
  const lines = renderFrequencyLoopStart(track.name, track.events);
  const dacEvents = useDacBase64
    ? track.events.filter((event) => event.port === 0 && event.register === 0x2a)
    : [];
  if (scheduled) {
    lines.push("  const cycleStart = beginSampleSchedule();");
    if (dacEvents.length > 0) {
      lines.push('  dac.playStream("vgm-dac", { atSamples: cycleStart });');
    }
    lines.push("  scheduleWritesSamples(cycleStart, [");
  } else if (dacEvents.length > 0) {
    lines.push("  const dacStart = beginSampleSchedule();");
    lines.push('  dac.playStream("vgm-dac", { atSamples: dacStart });');
  }
  let cursor = 0;
  for (const event of track.events) {
    if (useDacBase64 && event.port === 0 && event.register === 0x2a) continue;
    if (event.comment) {
      lines.push(`  ${scheduled ? "  " : ""}// ${event.comment}`);
    }
    if (scheduled) lines.push(event.type === 'psg'
      ? `    [${event.timeSamples}, "psg", ${formatHexNumber(event.value)}],`
      : `    [${event.timeSamples}, ${event.port}, ${formatHexNumber(event.register)}, ${formatHexNumber(event.value)}],`);
    else {
      const delta = event.timeSamples - cursor;
      if (delta > 0) lines.push(`  await sleepSamples(${delta});`);
      lines.push(...renderFrequencyGuard(event));
      lines.push(event.type === 'psg' ? `  psg.write(${formatHexNumber(event.value)});` : `  ${formatPlaygroundWrite(event.port, event.register, event.value)};`);
      cursor = event.timeSamples;
    }
  }
  if (scheduled) {
    lines.push("  ]);");
    lines.push(`  await sleepSamples(${Math.max(1, totalLoopSamples)});`);
  } else {
    const tail = Math.max(0, totalLoopSamples - cursor);
    if (tail > 0 || track.events.length === 0) lines.push(`  await sleepSamples(${Math.max(1, tail)});`);
  }
  lines.push("});");
  return lines;
}

function encodeDacScheduleBytes(events) {
  const bytes = new Uint8Array(events.length * 5);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const offset = index * 5;
    view.setUint32(offset, event.timeSamples, true);
    bytes[offset + 4] = event.value;
  }
  return bytes;
}

function encodeDacSchedule(events) {
  const bytes = encodeDacScheduleBytes(events);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/**
 * @param {0|1} port
 * @param {number} register
 * @param {number} value
 * @returns {string}
 */
function formatPlaygroundWrite(port, register, value) {
  if (port === 0) {
    return `write(${formatHexNumber(register)}, ${formatHexNumber(value)})`;
  }
  return `write(${port}, ${formatHexNumber(register)}, ${formatHexNumber(value)})`;
}

/**
 * @param {0|1} port
 * @param {number} register
 * @param {number} value
 * @returns {{ scope: "global" } | { scope: "channel", channel: number }}
 */
export function getYm2612WriteTarget(port, register, value) {
  if (register === 0x28) {
    const channel = YM2612_KEY_CODE_TO_CHANNEL.get(value & 0x07);
    return Number.isInteger(channel)
      ? { scope: "channel", channel }
      : { scope: "global" };
  }

  if (
    register === 0x22 ||
    register === 0x27 ||
    register === 0x2a ||
    register === 0x2b
  ) {
    return { scope: "global" };
  }

  const channel = getYm2612RegisterChannel(port, register);
  return Number.isInteger(channel)
    ? { scope: "channel", channel }
    : { scope: "global" };
}

/**
 * @param {0|1} port
 * @param {number} register
 * @param {number} value
 * @returns {string | null}
 */
export function describeYm2612Write(port, register, value) {
  if (register === 0x22) {
    return (value & 0x08) !== 0
      ? `Enable LFO FREQ=${value & 0x07}`
      : "Disable LFO";
  }
  if (register === 0x27) {
    return `Mode / timer control: CH3 special=${bitLabel((value & 0x40) !== 0)}, CSM=${bitLabel((value & 0x80) !== 0)}, TimerA load=${bitLabel((value & 0x01) !== 0)}, TimerB load=${bitLabel((value & 0x02) !== 0)}, TimerA enable=${bitLabel((value & 0x04) !== 0)}, TimerB enable=${bitLabel((value & 0x08) !== 0)}`;
  }
  if (register === 0x28) {
    return describeYm2612KeyWrite(value);
  }
  if (register === 0x2a) {
    return `DAC data=${formatHexNumber(value)}`;
  }
  if (register === 0x2b) {
    return (value & 0x80) !== 0
      ? "Enable DAC"
      : "Disable DAC";
  }

  const channel = getYm2612RegisterChannel(port, register);
  if (!Number.isInteger(channel)) {
    return null;
  }
  const channelName = YM2612_CHANNEL_NAMES[channel];

  if (register >= 0x30 && register <= 0x3f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: DT=${(value >> 4) & 0x07}, MULTI=${value & 0x0f}`;
  }
  if (register >= 0x40 && register <= 0x4f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: TL=${value & 0x7f}`;
  }
  if (register >= 0x50 && register <= 0x5f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: RS=${(value >> 6) & 0x03}, AR=${value & 0x1f}`;
  }
  if (register >= 0x60 && register <= 0x6f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: AM=${(value >> 7) & 0x01}, D1R=${value & 0x1f}`;
  }
  if (register >= 0x70 && register <= 0x7f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: D2R=${value & 0x1f}`;
  }
  if (register >= 0x80 && register <= 0x8f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: SL=${(value >> 4) & 0x0f}, RR=${value & 0x0f}`;
  }
  if (register >= 0x90 && register <= 0x9f) {
    const operator = getYm2612OperatorFromRegister(register);
    return operator === null
      ? null
      : `${channelName} OP${operator}: SSG-EG=${formatHexNumber(value & 0x0f)}`;
  }
  if ((register >= 0xa0 && register <= 0xa2) || (register >= 0xa4 && register <= 0xa6)) {
    if (register >= 0xa4) {
      return `${channelName}: BLOCK=${(value >> 3) & 0x07}, FNUM high=${formatHexNumber(value & 0x07)}`;
    }
    return `${channelName}: FNUM low=${formatHexNumber(value)}`;
  }
  if ((register >= 0xa8 && register <= 0xaa) || (register >= 0xac && register <= 0xae)) {
    const operator = getYm2612Channel3SpecialOperator(register);
    if (operator === null) {
      return null;
    }
    if (register >= 0xac) {
      return `${channelName} OP${operator} special: BLOCK=${(value >> 3) & 0x07}, FNUM high=${formatHexNumber(value & 0x07)}`;
    }
    return `${channelName} OP${operator} special: FNUM low=${formatHexNumber(value)}`;
  }
  if (register >= 0xb0 && register <= 0xb2) {
    return `${channelName}: ALG=${value & 0x07}, FB=${(value >> 3) & 0x07}`;
  }
  if (register >= 0xb4 && register <= 0xb6) {
    return `${channelName}: L=${(value >> 7) & 0x01}, R=${(value >> 6) & 0x01}, AMS=${(value >> 4) & 0x03}, FMS=${value & 0x07}`;
  }

  return null;
}

/**
 * @param {0|1} port
 * @param {number} register
 * @returns {number | null}
 */
function getYm2612RegisterChannel(port, register) {
  if (register >= 0x30 && register <= 0x9f) {
    const channelOffset = register & 0x03;
    if (channelOffset > 2) {
      return null;
    }
    return (port === 0 ? 0 : 3) + channelOffset;
  }
  if (
    (register >= 0xa0 && register <= 0xa2) ||
    (register >= 0xa4 && register <= 0xa6) ||
    (register >= 0xb0 && register <= 0xb2) ||
    (register >= 0xb4 && register <= 0xb6)
  ) {
    return (port === 0 ? 0 : 3) + (register & 0x03);
  }
  if (
    port === 0 &&
    ((register >= 0xa8 && register <= 0xaa) ||
      (register >= 0xac && register <= 0xae))
  ) {
    return 2;
  }
  return null;
}

/**
 * @param {number} register
 * @returns {number | null}
 */
function getYm2612OperatorFromRegister(register) {
  const slotOffset = register & 0x0c;
  return YM2612_SLOT_TO_OPERATOR.get(slotOffset) ?? null;
}

/**
 * @param {number} register
 * @returns {number | null}
 */
function getYm2612Channel3SpecialOperator(register) {
  if (register >= 0xa8 && register <= 0xaa) {
    return YM2612_CH3_SPECIAL_LOW_TO_OPERATOR.get(register) ?? null;
  }
  if (register >= 0xac && register <= 0xae) {
    return YM2612_CH3_SPECIAL_HIGH_TO_OPERATOR.get(register) ?? null;
  }
  return null;
}

/**
 * @param {number} value
 * @returns {string}
 */
function describeYm2612KeyWrite(value) {
  const channel = YM2612_KEY_CODE_TO_CHANNEL.get(value & 0x07);
  const channelName = Number.isInteger(channel)
    ? YM2612_CHANNEL_NAMES[channel]
    : `KEY code ${formatHexNumber(value & 0x07)}`;
  const operators = [];
  if ((value & 0x10) !== 0) {
    operators.push("OP1");
  }
  if ((value & 0x20) !== 0) {
    operators.push("OP2");
  }
  if ((value & 0x40) !== 0) {
    operators.push("OP3");
  }
  if ((value & 0x80) !== 0) {
    operators.push("OP4");
  }
  if (operators.length === 0) {
    return `${channelName}: KEY OFF`;
  }
  const operatorText = operators.length === 4
    ? "OP1-4"
    : operators.join(", ");
  return `${channelName}: KEY ON ${operatorText}`;
}

/**
 * @param {boolean} value
 * @returns {"on" | "off"}
 */
function bitLabel(value) {
  return value ? "on" : "off";
}

/**
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} position
 * @returns {number}
 */
export function rawCommandLength(bytes, view, position) {
  const command = bytes[position];
  if (command === 0x50 || command === 0x30) {
    return 2;
  }
  if ([0xa2,0xa3,0xa6,0xa7,0xa8,0xa9].includes(command)) return 3;
  if (command === 0xa1 || command === 0x5b || command === 0xab || command === 0x5c || command === 0xac || command === 0xa0 || command === 0x5a || command === 0x5e || command === 0x5f || command === 0x54 || command === 0x51 || command === 0x52 || command === 0x53) {
    return 3;
  }
  if (command === 0x55) {
    return 3;
  }
  if (command === 0x56 || command === 0x57 || command === 0x58 || command === 0x59) {
    return 3;
  }
  if (command === 0x61) {
    return 3;
  }
  if (command === 0x62 || command === 0x63 || command === 0x66) {
    return 1;
  }
  if (command === 0x67) {
    return 7 + (readUint32LE(view, position + 3) & 0x7fffffff);
  }
  if (command === 0x68) {
    return 12;
  }
  if (command >= 0x70 && command <= 0x7f) {
    return 1;
  }
  if (command >= 0x80 && command <= 0x8f) {
    return 1;
  }
  if (command === 0x90 || command === 0x91) {
    return 5;
  }
  if (command === 0x92) {
    return 6;
  }
  if (command === 0x93) {
    return 11;
  }
  if (command === 0x94) {
    return 2;
  }
  if (command === 0x95) {
    return 5;
  }
  if (command === 0xe0) {
    return 5;
  }
  const ignoredLength = ignoredCommandLength(command);
  if (ignoredLength !== null) {
    return ignoredLength;
  }
  throw new Error(`Unsupported raw VGM command 0x${command.toString(16).padStart(2, "0")}`);
}

/**
 * @param {number} command
 * @returns {number | null}
 */
function ignoredCommandLength(command) {
  if ((command >= 0x30 && command <= 0x3f) || command === 0x4f) {
    return 2;
  }
  if ((command >= 0x40 && command <= 0x4e) || command === 0x5d || command === 0xad || (command >= 0xb0 && command <= 0xbf)) {
    return 3;
  }
  if ((command >= 0xc0 && command <= 0xcf) || (command >= 0xd0 && command <= 0xdf)) {
    return 4;
  }
  if ((command >= 0xe1 && command <= 0xff)) {
    return 5;
  }
  return null;
}

const PARSER_STATE_KEYS = ['position', 'ended', 'dataBanks', 'bankBlocks', 'decompressionTables',
  'bankBlocksSeen', 'rf5c164BlocksSeen', 'pwmBlocks', 'pwmBlocksSeen', 'dataBlocks', 'dataBlockInfo',
  'streams', 'dataBankCursor', 'pendingYm2612DataBankWrite', 'pcmRamWrites'];

// AudioWorkletGlobalScope may lack structuredClone. Preserve aliases between
// stream views and their data banks when copying a playback checkpoint.
export function cloneVgmState(state) {
  if (typeof structuredClone === 'function') return structuredClone(state);
  const seen = new Map();
  function copy(value) {
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);
    let result;
    if (value instanceof ArrayBuffer) result = value.slice(0);
    else if (ArrayBuffer.isView(value)) {
      const length = value instanceof DataView ? value.byteLength : value.length;
      result = new value.constructor(copy(value.buffer),value.byteOffset,length);
    } else if (value instanceof Map) {
      result = new Map();
      seen.set(value,result);
      for (const [key,item] of value) result.set(copy(key),copy(item));
    } else if (value instanceof Set) {
      result = new Set();
      seen.set(value,result);
      for (const item of value) result.add(copy(item));
    } else {
      result = Array.isArray(value) ? new Array(value.length) : {};
      seen.set(value,result);
      for (const key of Object.keys(value)) result[key] = copy(value[key]);
    }
    seen.set(value,result);
    return result;
  }
  return copy(state);
}
