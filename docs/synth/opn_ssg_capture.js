// SPDX-License-Identifier: BSD-3-Clause
export const SSG_CHANNEL_FORMAT = 'tetorica-opn-ssg-channel';

function integer(value, max, field) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new RangeError('Invalid SSG ' + field);
  return value;
}

export function readSsgChannel(value) {
  if (value?.format !== SSG_CHANNEL_FORMAT || value.version !== 1) throw new Error('Unsupported SSG channel preset');
  const channel = integer(value.channel, 2, 'channel');
  const voice = {};
  for (const flag of ['tone','noise','envelope']) {
    if (typeof value.voice?.[flag] !== 'boolean') throw new TypeError('Invalid SSG ' + flag);
    voice[flag] = value.voice[flag];
  }
  voice.level = integer(value.voice.level, 15, 'level');
  voice.period = integer(value.voice.period, 4095, 'tone period');
  const preset = {format:SSG_CHANNEL_FORMAT,version:1,channel,voice};
  if (voice.noise) preset.noisePeriod = integer(value.noisePeriod, 31, 'noise period');
  if (voice.envelope) {
    preset.envelopePeriod = integer(value.envelopePeriod, 65535, 'envelope period');
    preset.envelopeShape = integer(value.envelopeShape, 15, 'envelope shape');
  }
  return preset;
}

export function captureSsgChannel(state,channel) {
  const voice = state.channels[channel];
  return readSsgChannel({...state,format:SSG_CHANNEL_FORMAT,version:1,channel,
    voice:{...voice,level:voice.level ?? voice.volume,period:voice.period ?? 0}});
}

export function applySsgChannel(state,preset,levelKey = 'level') {
  const {channel,voice,...shared} = readSsgChannel(preset);
  const next = structuredClone(state);
  const {level,...tone} = voice;
  next.channels[channel] = {...tone,[levelKey]:level};
  for (const key of ['noisePeriod','envelopePeriod','envelopeShape']) if (key in shared) next[key] = shared[key];
  return next;
}

export function ssgCaptureFile(preset,occupied) {
  const stem = '/presets/SSG CH' + (preset.channel + 1);
  let path = stem + '.ssg.json';
  for (let n = 2; occupied(path); n++) path = stem + ' (' + n + ').ssg.json';
  return {path,data:JSON.stringify(readSsgChannel(preset),null,2)+'\n'};
}
