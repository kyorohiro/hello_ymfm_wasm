// Genesis GYM command logs, optionally prefixed by a 428-byte GYMX header.
// Header layout: https://github.com/ValleyBell/libvgm/blob/master/player/gymplayer.hpp
const headerSize = 428;
const samplesPerFrame = 735; // 44,100 Hz / 60 frames per second
const commandSizes = [1, 3, 3, 2];

export function isGymFile(bytes, filename = '') {
  const prefix = new Uint8Array(bytes instanceof Uint8Array ? bytes.subarray(0, 4) : bytes.slice(0, 4));
  return String.fromCharCode(...prefix) === 'GYMX' || /\.gym$/i.test(filename);
}

async function unpack(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 64 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Expanded GYM exceeds 64 MiB');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function convertGymToVgm(source) {
  let bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const sourceHeader = {format: 'GYM', framesPerSecond: 60};
  let loopFrame = 0;
  if (isGymFile(bytes)) {
    if (bytes.length < headerSize) throw new Error('Incomplete GYMX header');
    const header = new DataView(bytes.buffer, bytes.byteOffset, headerSize);
    const text = (offset, size) => new TextDecoder().decode(bytes.subarray(offset, offset + size)).split('\0')[0];
    loopFrame = header.getUint32(420, true);
    const packed = header.getUint32(424, true);
    Object.assign(sourceHeader, {format: 'GYMX', title: text(4, 32), game: text(36, 32),
      publisher: text(68, 32), emulator: text(100, 32), creator: text(132, 32),
      comment: text(164, 256), loopFrame, compressed: Boolean(packed)});
    bytes = bytes.subarray(headerSize);
    if (packed) bytes = await unpack(bytes);
  }
  if (!bytes.length) throw new Error('Empty GYM command stream');

  const output = new Uint8Array(65 + bytes.length * 2);
  const header = new DataView(output.buffer);
  const field = (offset, value) => header.setUint32(offset, value, true);
  output.set([0x56, 0x67, 0x6d, 0x20]);
  field(8, 0x150);
  field(0x34, 0x40 - 0x34);
  let cursor = 64, frames = 0, loopOffset = 0;
  function wait(samples) {
    if (samples === 735) output[cursor++] = 0x62;
    else if (samples > 0 && samples <= 16) output[cursor++] = 0x70 + samples - 1;
    else if (samples > 0) {
      output[cursor++] = 0x61;
      output[cursor++] = samples & 255;
      output[cursor++] = samples >> 8;
    }
  }
  for (let start = 0; start < bytes.length;) {
    if (loopFrame && frames === loopFrame) loopOffset = cursor;
    let end = start, dacCount = 0;
    while (end < bytes.length && bytes[end] !== 0) {
      const size = commandSizes[bytes[end]];
      if (!size || end + size > bytes.length) throw new Error('Invalid GYM command at byte ' + end);
      if (bytes[end] === 1 && bytes[end + 1] === 0x2a) dacCount++;
      end += size;
    }
    let elapsed = 0, dacIndex = 0;
    for (let i = start; i < end; i += commandSizes[bytes[i]]) {
      const command = bytes[i];
      if (command === 3) {
        field(0x0c, 3579545);
        output[cursor++] = 0x50;
        output[cursor++] = bytes[i + 1];
      } else {
        field(0x2c, 7670454);
        if (command === 1 && bytes[i + 1] === 0x2a && end < bytes.length) {
          // GYM retains write order but omits sub-frame DAC timestamps.
          const time = Math.floor(dacIndex++ * samplesPerFrame / dacCount);
          wait(time - elapsed);
          elapsed = time;
        }
        output[cursor++] = command === 1 ? 0x52 : 0x53;
        output[cursor++] = bytes[i + 1];
        output[cursor++] = bytes[i + 2];
      }
    }
    if (end < bytes.length) {
      wait(samplesPerFrame - elapsed);
      frames++;
    }
    start = end + 1;
  }
  if (frames * samplesPerFrame > 0xffffffff) throw new Error('GYM duration exceeds VGM limit');
  output[cursor++] = 0x66;
  field(4, cursor - 4);
  field(0x18, frames * samplesPerFrame);
  if (loopOffset && loopFrame < frames) {
    field(0x1c, loopOffset - 0x1c);
    field(0x20, (frames - loopFrame) * samplesPerFrame);
  }
  return {buffer: output.buffer.slice(0, cursor), sourceHeader};
}
