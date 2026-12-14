// SPDX-License-Identifier: BSD-3-Clause
export const isPsgPreset=name=>/\.psg\.json$/i.test(name);

export function readPsgPreset(text) {
  const preset=JSON.parse(text);
  const {channel,shared}=preset ?? {};
  const inRange=(v,max)=>Number.isInteger(v) && v>=0 && v<=max;
  if (preset?.format!=='tetorica-x1-psg' || preset.version!==1 ||
      !['tone','noise','envelope'].every(k=>typeof channel?.[k]==='boolean') ||
      !inRange(channel.volume,15) || !inRange(shared?.noisePeriod,31) ||
      !inRange(shared.envelopePeriod,65535) || !inRange(shared.envelopeShape,15))
    throw Error('Invalid X1 PSG preset.');
  const {tone,noise,volume,envelope}=channel;
  const {noisePeriod,envelopePeriod,envelopeShape}=shared;
  return {channel:{tone,noise,volume,envelope},shared:{noisePeriod,envelopePeriod,envelopeShape}};
}
