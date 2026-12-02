// Original twelve-second VGM. Each two-second phrase uses a different signal path.
// Waits use VGM's 44.1 kHz timebase; the same 7.35 kHz drum is sent to both chips.
export function addDacPwmDemo(project) {
  const commands = [];
  let elapsed = 0;
  function wait(frames) {
    commands.push(0x61, frames & 255, frames >> 8);
    elapsed += frames;
  }
  const fm = (register, value) => commands.push(0x53, register, value); // CH6 is on port 1.
  const global = (register, value) => commands.push(0x52, register, value);
  const pwm = (register, value) => commands.push(0xb2, register << 4 | value >> 8, value & 255);

  fm(0xb2, 7);
  fm(0xb6, 0xc0);
  for (const slot of [0, 4, 8, 12]) {
    const operator = 2 + slot;
    fm(0x30 + operator, slot === 12 ? 2 : 1);
    fm(0x40 + operator, slot === 0 ? 24 : slot === 12 ? 40 : 127);
    fm(0x50 + operator, 31);
    fm(0x60 + operator, 9);
    fm(0x70 + operator, 4);
    fm(0x80 + operator, 0x3f);
  }
  function bassPhrase(pitches) {
    for (const fnum of pitches) {
      fm(0xa6, (2 << 3) | (fnum >> 8));
      fm(0xa2, fnum & 255);
      global(0x28, 0xf6);
      wait(15435);
      global(0x28, 6);
      wait(6615);
    }
  }

  const sampleStep = 6;
  const drum = Int8Array.from({length:1470}, (_, i) => {
    const t = i / 7350;
    const phase = 2 * Math.PI * (78 * t + 2 * (1 - Math.exp(-40 * t)));
    return Math.round(82 * Math.sin(phase) * Math.exp(-27 * t));
  });
  function drumPhrase(writeSample) {
    for (let beat = 0; beat < 4; beat++) {
      for (const sample of drum) {
        writeSample(sample);
        wait(sampleStep);
      }
      writeSample(0);
      wait(22050 - drum.length * sampleStep);
    }
  }

  bassPhrase([620, 620, 737, 827]);
  global(0x2a, 128);
  global(0x2b, 128);
  drumPhrase(sample => global(0x2a, 128 + sample));
  global(0x2b, 0);
  bassPhrase([827, 737, 696, 620]);

  const cycle = 2048;
  pwm(1, cycle);
  pwm(0, 5); // Left FIFO to left, right FIFO to right.
  pwm(4, cycle / 2);
  for (const fifo of [2, 3, 4]) {
    drumPhrase(sample => pwm(fifo, cycle / 2 + sample * 8));
  }
  commands.push(0x66);

  const bytes = new Uint8Array(0x100 + commands.length);
  bytes.set([0x56, 0x67, 0x6d, 0x20]);
  const header = new DataView(bytes.buffer);
  header.setUint32(4, bytes.length - 4, true);
  header.setUint32(8, 0x171, true);
  header.setUint32(0x18, elapsed, true);
  header.setUint32(0x2c, 7670454, true);
  header.setUint32(0x34, 0x100 - 0x34, true);
  header.setUint32(0x70, 23011361, true);
  bytes.set(commands, 0x100);
  project.fs.writeBinary('/vgm/CH6 Relay - FM DAC and Stereo PWM.vgm', bytes);
}
