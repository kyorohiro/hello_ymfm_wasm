// SPDX-License-Identifier: BSD-3-Clause
// Passive SSF observer schema. Frequency is hardware sample playback rate.
export const SCSP_SSF_SNAPSHOT_WORDS = 1040;
export const SCSP_SSF_DSP_SNAPSHOT_WORDS = 632;
export const SCSP_SSF_RAM_BYTES = 512 * 1024;
const RATE = 44100;

/** Detached raw DSP observation. This does not restrict instructions to the
 * Synth assembler execution profile or claim sampled outputs are audio meters. */
export function decodeScspSsfDspSnapshot(words,frame){
	if(!(words instanceof Uint32Array)||words.length!==SCSP_SSF_DSP_SNAPSHOT_WORDS||
		words[0]!==0x53445031||words[1]!==1||words[4]!==512||words[5]!==64||words[6]!==32||words[7]!==16)
		throw new TypeError('Invalid SSF DSP observation words');
	const observed=words[2]+words[3]*4294967296;
	if(!Number.isSafeInteger(observed)||(frame!==undefined&&observed!==frame))
		throw new RangeError('SSF DSP observation frame differs from the slot snapshot');
	for(let index=8;index<words.length;index++)if(words[index]>(index>=520&&index<584?0x1fff:0xffff))
		throw new RangeError('Invalid SSF DSP observation register value');
	return {frame:observed,program:Uint16Array.from(words.subarray(8,520)),
		coefficients:Int16Array.from(words.subarray(520,584),value=>value&0x1000?value-0x2000:value),
		addresses:Uint16Array.from(words.subarray(584,616)),
		outputs:Int16Array.from(words.subarray(616,632),value=>value&0x8000?value-0x10000:value)};
}

export function decodeScspSlotRegisters(r, {mamePitch = false} = {}) {
	const sourceMode = (r[0] >> 7) & 3;
	const bits = r[0] & 16 ? 8 : 16;
	const rawOctave = (r[8] >> 11) & 15;
	const octave = rawOctave >= 8 ? rawOctave - 16 : rawOctave;
	// The Analyzer's MAME renderer ignores pitch bit 10; the Synth's
	// Mednafen live snapshot retains its native zero-rate behavior.
	const step = mamePitch ? 1024 + (r[8] & 1023) : 1024 ^ (r[8] & 2047);
	const frequencyHz = RATE * (step / 1024) * 2 ** octave;
	const voice = {
		frequencyHz,
		totalLevel: r[6] & 255,
		directLevel: (r[11] >> 13) & 7,
		pan: (r[11] >> 8) & 31,
		envelope: {
			attackRate: r[4] & 31,
			decay1Rate: (r[4] >> 6) & 31,
			decay2Rate: (r[4] >> 11) & 31,
			decayLevel: (r[5] >> 5) & 31,
			releaseRate: r[5] & 31,
			keyRateScaling: (r[5] >> 10) & 15,
			loopLink: Boolean(r[5] & 0x4000),
		},
		lfo: {
			frequencyCode: (r[9] >> 10) & 31,
			pitchWave: (r[9] >> 8) & 3,
			pitchDepth: (r[9] >> 5) & 7,
			amplitudeWave: (r[9] >> 3) & 3,
			amplitudeDepth: r[9] & 7,
			reset: Boolean(r[9] & 0x8000),
		},
		modulation: {
			depth: (r[7] >> 12) & 15,
			xOffset: (r[7] >> 6) & 63,
			yOffset: r[7] & 63,
			writeInhibit: Boolean(r[6] & 0x200),
		},
	};
	return {voice,
		sample: {
			bits,
			startAddress: (r[0] & 15) * 65536 + r[1],
			loopStart: r[2],
			loopEnd: r[3],
			loopMode: (r[0] >> 5) & 3,
			sourceMode,
			sourceBitControl: (r[0] >> 9) & 3,
		},
	};
}

export function decodeScspSsfSnapshot(words, ram) {
	if (
		!(words instanceof Uint32Array) ||
		words.length !== SCSP_SSF_SNAPSHOT_WORDS ||
		words[0] !== 0x53534632
	)
		throw new TypeError('Invalid SSF observation words');
	if (!(ram instanceof Uint8Array) || ram.length !== SCSP_SSF_RAM_BYTES)
		throw new TypeError('Invalid SSF observation RAM');
	const frame = words[1] + words[2] * 4294967296;
	const slots = Array.from({ length: 32 }, (_, index) => {
		const at = 16 + index * 32;
		const registers = Uint16Array.from(words.subarray(at, at + 16));
		const r = registers;
		const {voice, sample} = decodeScspSlotRegisters(r);
		const {sourceMode} = sample;
		const attenuation = words[at + 17];
		const effectiveAttenuation = words[at + 28];
		const waveAccess = Boolean(words[at + 21]);
		const active =
			sourceMode === 0 ? waveAccess : sourceMode === 1 && effectiveAttenuation < 960;
		return {
			index,
			active,
			gate: Boolean(words[at + 16]),
			envelopeLevel: (1023 - Math.min(1023, attenuation)) / 1023,
			effectiveEnvelopeLevel: (1023 - Math.min(1023, effectiveAttenuation)) / 1023,
			envelopeAttenuation: attenuation,
			envelopePhase: words[at + 18],
			currentAddress: words[at + 19],
			fractionalPhase: words[at + 20],
			waveAccess,
			inLoop: Boolean(words[at + 22]),
			reverse: Boolean(words[at + 23]),
			lfoCounter: words[at + 26],
			lfoTimeCounter: words[at + 27],
			voice,
			sample,
			flags: {
				attackHold: Boolean(r[4] & 32),
				loopLink: Boolean(r[5] & 0x4000),
				envelopeBypass: Boolean(r[5] & 0x8000),
				soundDirect: Boolean(r[6] & 0x100),
			},
			dsp: {
				input: (r[10] >> 3) & 15,
				send: r[10] & 7,
				returnLevel: (r[11] >> 5) & 7,
				pan: r[11] & 31,
			},
			registers,
		};
	});
	return {
		frame,
		nativeFrame: frame,
		slots,
		ram,
		globals: {
			masterVolume: words[3],
			memory512KiB: Boolean(words[4]),
			dac18Bit: Boolean(words[5]),
			ringBase: words[6],
			ringLength: words[7],
			counter: words[8],
			monitorSlot: words[9],
			monitorData: words[10],
			keyExecute: Boolean(words[11]),
		},
	};
}

/** Bounded prefix of the raw programmed RAM waveform at the snapshot time.
 * SCSP interpolation, FM addressing, source-bit operations and EG are later.
 */
export function readScspSsfPcmPreview(snapshot, slot, { maxSamples = 256 } = {}) {
	if (!Number.isInteger(slot) || slot < 0 || slot >= 32 || !snapshot?.slots?.[slot])
		throw new RangeError('Choose an SSF slot from 0 to 31');
	if (!Number.isInteger(maxSamples) || maxSamples < 1 || maxSamples > 4096)
		throw new RangeError('SSF preview length must be 1 to 4096 samples');
	const sample = snapshot.slots[slot].sample;
	const empty = (reason) => ({
		pcm: sample.bits === 8 ? new Int8Array() : new Int16Array(),
		sample,
		reason,
	});
	if (sample.sourceMode !== 0)
		return empty(
			['RAM PCM', 'Noise generator', 'Zero source', 'Undefined source'][sample.sourceMode],
		);
	if (!(snapshot.ram instanceof Uint8Array) || snapshot.ram.length !== SCSP_SSF_RAM_BYTES)
		return empty('RAM snapshot unavailable');
	const start = sample.bits === 16 ? sample.startAddress & ~1 : sample.startAddress;
	const bytesPerSample = sample.bits / 8;
	const count = Math.min(maxSamples, Math.max(1, sample.loopEnd));
	// The pinned Mednafen core masks oscillator addresses to 20 bits and uses
	// a zero-filled dummy half above its physical 512 KiB RAM. Its stored MEM4B
	// flag does not change these reads. Match that native behavior, including
	// wrap at 1 MiB and PCM16's ignored low address bit.
	const byteAt = (address) => {
		const physical = address & 0xfffff;
		return physical < snapshot.ram.length ? snapshot.ram[physical] : 0;
	};
	let pcm;
	if (sample.bits === 8)
		pcm = Int8Array.from({ length: count }, (_, index) => byteAt(start + index));
	else {
		pcm = Int16Array.from({ length: count }, (_, index) => {
			const address = start + index * bytesPerSample;
			return (byteAt(address) << 8) | byteAt(address + 1);
		});
	}
	return { pcm, sample, reason: '' };
}

// Capture only the beginning of each configured PCM range, in sound RAM byte order.
export function captureScspSlotWaves(registers, readRam) {
	const ranges = new Map();
	return Array.from({length:32}, (_,slot) => {
		const offset = slot * 16, control = registers[offset];
		if (control & 0x180) return null;
		const end = registers[offset+3];
		if (!end && !control && !registers[offset+1] && !registers[offset+2]) return null;
		const frames = Math.min(96, Math.max(1, end));
		// This renderer mirrors 512 KiB RAM and accepts unaligned big-endian words.
		const address = ((control & 7) << 16) | registers[offset+1];
		const size = frames * (control & 16 ? 1 : 2);
		const key = address * 256 + size;
		if (!ranges.has(key)) {
			const first = Math.min(size, SCSP_SSF_RAM_BYTES-address);
			let bytes = readRam(address, first);
			if (first < size) {
				const wrapped = new Uint8Array(size);
				wrapped.set(bytes);
				wrapped.set(readRam(0, size-first), first);
				bytes = wrapped;
			}
			ranges.set(key, bytes);
		}
		return ranges.get(key);
	});
}
