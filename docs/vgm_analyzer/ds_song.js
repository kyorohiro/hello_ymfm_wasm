// SPDX-License-Identifier: BSD-3-Clause
import {chipMixGains} from '../js/soundchip_mixer.js';
import {exportConsoleWav} from './console_songs.js';
import {createTwoSfPlayer} from '../synth-nitro-ds/2sf-player.js?v=wave-2';

export function createDsSong(song, {getMaster, update, connectOutput, releaseOutput, onEnded}) {
  let muteMask = 0, durationSeconds = 0;
  let channelGains = [1, 1];
  let output, error = '', disposed = false;
  const player = createTwoSfPlayer({
    captureIdle:true,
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
    chip:'NDS', mixerId:'nds', channelCount:16,
    setChipMix({gain, pan, muted}) {
      const settings = {volume:gain, pan, muted};
      player.setOutputMix(settings);
      channelGains = chipMixGains(settings);
    },
    get outputNode() { return output; },
    get muteMask() { return muteMask; },
    setMuteMask(mask) { muteMask = mask & 0xffff; player.setMuteMask(muteMask); },
    get wavDuration() { return durationSeconds || null; },
    exportWav({maxSeconds,onProgress}) {
      return exportConsoleWav({song, mask:muteMask, master:getMaster(), channelGains, maxSeconds}, onProgress);
    },
    seek(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid DS playback position');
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
        message:error || (seekProgress != null ? 'Seeking Nintendo DS · ' + Math.round(seekProgress * 100) + '%' : loading ? 'Loading Nintendo DS song and libraries…' : 'Nintendo DS · ' + phase),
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
