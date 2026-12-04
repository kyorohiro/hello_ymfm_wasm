// SPDX-License-Identifier: BSD-3-Clause
import {chipMixGains} from '../js/soundchip_mixer.js';
import {exportConsoleWav} from './console_songs.js';
import {createTwoSfPlayer} from '../synth-nitro-ds/2sf-player.js?v=wave-2';

export function createDsSong(song, {getMaster, update, connectOutput, releaseOutput, onEnded}) {
  const gba = song.format === 'GSF';
  const system = gba ? 'Game Boy Advance' : 'Nintendo DS';
  const mixerId = gba ? 'gba' : 'nds';
  let muteMask = 0, durationSeconds = 0;
  let channelGains = [1, 1];
  let output, error = '', disposed = false;
  const player = createTwoSfPlayer({
    mixerId,
    workerUrl:gba ? new URL('./gsf/worker.js', import.meta.url) : undefined,
    captureIdle:!gba,
    connectOutput(node) { output = node; connectOutput(); },
    onError(cause) { error = cause.message; },
    onChange(state) {
      if (disposed) return;
      if (state.duration) durationSeconds = state.duration;
      update();
      if (!state.pending && state.phase === 'ended') onEnded();
    },
  });
  return {
    chip:gba ? 'GBA' : 'NDS', channelCount:gba ? 6 : 16,
    channelLabels:gba ? ['Pulse 1','Pulse 2','Wave','Noise','Direct Sound A','Direct Sound B'] : undefined,
    setMuteMask(mask) { muteMask = mask & (gba ? 0x3f : 0xffff); player.setMuteMask(muteMask); },
    setWaveCapture:gba ? player.setWaveCapture : undefined,
    readDirectSoundWaves:gba ? player.readDirectSoundWaves : undefined,
    readLevels:gba ? player.getLevels : undefined,
    get muteMask() { return muteMask; },
    get wavDuration() { return durationSeconds || null; },
    mixerId,
    setChipMix({gain, pan, muted}) {
      const settings = {volume:gain, pan, muted};
      player.setOutputMix(settings);
      channelGains = chipMixGains(settings);
    },
    exportWav({maxSeconds,onProgress}) {
      return exportConsoleWav({song, mask:muteMask, master:getMaster(), channelGains, maxSeconds}, onProgress);
    },
    get outputNode() { return output; },
    seek(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid playback position');
      error = '';
      player.setVolume(getMaster());
      return player.play(song.path, song.set, {startSeconds:seconds, paused:player.getState().phase !== 'playing', seeking:true});
    },
    readWaveform:player.readLiveWaveform,
    snapshot:() => player.getMonitorState().snapshot,
    setVolume:value => player.setVolume(value),
    read() {
      const {phase, pending, switching, position, seekProgress} = player.getState();
      const loading = Boolean(pending);
      const paused = phase === 'paused';
      return {
        canPlay:!loading && ['ended','error','stopped'].includes(phase),
        canStop:loading || paused || phase === 'playing',
        canPause:!switching && phase === 'playing', canResume:!switching && paused,
        paused, positionSeconds:position, seekMax:durationSeconds, canSeek:durationSeconds > 0 && !loading && !switching, seeking:seekProgress != null, loading, error,
        message:error || (seekProgress != null ? 'Seeking ' + system + ' · ' + Math.round(seekProgress * 100) + '%' : loading ? 'Loading ' + system + ' song and libraries…' : system + ' · ' + phase),
      };
    },
    play() { error = ''; player.setVolume(getMaster()); return player.play(song.path, song.set); },
    pause:player.togglePause, resume:player.togglePause,
    stop() { error = ''; player.stop(); },
    dispose() {
      disposed = true;
      if (output) releaseOutput(output.context);
      player.dispose();
    },
  };
}
