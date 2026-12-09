// Observe the supplied output bus (live + looper + reference songs) without
// routing audio through the canvas monitor or adding another speaker edge.
export function createSynthOutputVisualizer({
  background = '#10191a', grid = '#284642', labels = '#a8bfba', trace = '#7be0d6',
  waveformMinRange = 1, spectrumFloor = -90, spectrumMaxHz = 20000,
} = {}) {
  let analyser = null;
  let sources = [];
  const waveform = new Float32Array(2048);
  const spectrum = new Float32Array(1024);

  const envelopeHistory = [];
  const historyLength = 160;

  function sampleEnvelope() {
    if (!analyser) return;
    analyser.getFloatTimeDomainData(waveform);
    let sum = 0;
    for (const sample of waveform) sum += sample * sample;
    envelopeHistory.push(Math.sqrt(sum / waveform.length));
    if (envelopeHistory.length > historyLength) envelopeHistory.shift();
  }

  function disconnect() {
    envelopeHistory.length = 0;
    for (const source of sources) {
      try { source.disconnect(analyser); } catch {}
    }
    analyser?.disconnect();
    sources = [];
    analyser = null;
  }

  function connect(audioContext, outputBuses) {
    disconnect();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = waveform.length;
    analyser.minDecibels = spectrumFloor;
    analyser.maxDecibels = 0;
    analyser.smoothingTimeConstant = 0.75;
    sources = outputBuses;
    for (const source of sources) source.connect(analyser);
  }

  function draw({width, height}, context, mode, formants = [], input = analyser) {
    const left = 38, right = width - 18, top = 14, bottom = height - 25;
    const w = right - left, h = bottom - top;
    const count = waveform.length / 2;
    let start = 0, waveformRange = 1;
    if (mode === 'waveform') {
      waveform.fill(0);
      input?.getFloatTimeDomainData(waveform);
      if (waveformMinRange < 1) {
        // Show the most recent block so a short PCM attack stays in view.
        start = count;
        let peak = 0;
        for (let i = start; i < waveform.length; i++) peak = Math.max(peak, Math.abs(waveform[i]));
        if (peak > .0001) waveformRange = Math.max(waveformMinRange, Math.min(1, 2 ** Math.ceil(Math.log2(peak))));
      } else {
        // Anchor held notes to a rising zero crossing.
        for (let i = 1; i < count; i++) {
          if (waveform[i - 1] <= 0 && waveform[i] > 0) { start = i; break; }
        }
      }
    }
    context.clearRect(0, 0, width, height);
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    context.font = '11px sans-serif';
    context.lineWidth = 1;
    context.strokeStyle = grid;
    context.fillStyle = labels;
    for (let i = 0; i <= 4; i++) {
      const y = top + h * i / 4;
      context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
      const amplitude = (1 - i / 2) * waveformRange;
      const waveLabel = waveformRange === 1 ? amplitude.toFixed(1) : String(Number(amplitude.toFixed(3)));
      context.fillText(mode === 'waveform' ? waveLabel : String(i * (mode === 'envelope' ? -90 : spectrumFloor) / 4), 2, y + 4);
    }
    context.strokeStyle = trace;
    context.lineWidth = 2;
    context.beginPath();
    if (mode === 'waveform') {
      for (let i = 0; i < count; i++) {
        const x = left + w * i / (count - 1);
        const y = top + h * (1 - Math.max(-1, Math.min(1, waveform[start + i] / waveformRange))) / 2;
        if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.stroke();
      const milliseconds = count / (input?.context.sampleRate ?? 48000) * 1000;
      context.fillText('0 ms', left, height - 6);
      context.fillText(`${milliseconds.toFixed(1)} ms`, right - 55, height - 6);
    } else if (mode === 'envelope') {
      for (let i = 0; i < envelopeHistory.length; i++) {
        const db = Math.max(-90, Math.min(0, 20 * Math.log10(envelopeHistory[i])));
        const x = left + w * i / (historyLength - 1), y = top - h * db / 90;
        if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.stroke();
      context.fillText('dBFS · recent output RMS', left, height - 6);
    } else {
      spectrum.fill(-Infinity);
      input?.getFloatFrequencyData(spectrum);
      const rate = input?.context.sampleRate ?? 48000;
      const maxHz = Math.min(spectrumMaxHz, rate / 2);
      const logRange = Math.log(maxHz / 20);
      let aboveFloor = false;
      for (let pixel = 0; pixel <= Math.ceil(w); pixel++) {
        const hz = 20 * Math.exp(logRange * pixel / w);
        const nextHz = 20 * Math.exp(logRange * (pixel + 1) / w);
        const first = Math.max(1, Math.floor(hz * waveform.length / rate));
        const last = Math.min(spectrum.length - 1, Math.ceil(nextHz * waveform.length / rate));
        let db = spectrumFloor;
        for (let bin = first; bin <= last; bin++) db = Math.max(db, spectrum[bin]);
        if (db > spectrumFloor) aboveFloor = true;
        const y = top + h * (1 - Math.max(0, Math.min(1, (db - spectrumFloor) / -spectrumFloor)));
        if (pixel === 0) context.moveTo(left, y); else context.lineTo(Math.min(right, left + pixel), y);
      }
      context.stroke();
      for (const [index,hz] of formants.entries()) {
        if (hz < 20 || hz > maxHz) continue;
        const x = left + w * Math.log(hz / 20) / logRange;
        context.lineWidth = 1;
        context.strokeStyle = '#b8cabe88';
        context.beginPath(); context.moveTo(x,top); context.lineTo(x,bottom); context.stroke();
        context.fillText('F'+(index+1),x+2,top+11*(index%2));
      }
      for (const hz of [20, 100, 1000, 10000]) {
        if (hz > maxHz) continue;
        const x = left + w * Math.log(hz / 20) / logRange;
        context.fillText(hz >= 1000 ? `${hz / 1000}k Hz` : `${hz} Hz`, x, height - 6);
      }
      return aboveFloor;
    }
  }

  return {connect, disconnect, draw, sampleEnvelope, envelopeHistory};
}
