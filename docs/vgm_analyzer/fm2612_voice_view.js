import {ym2151Routing} from '../playground/playground_ym2151_voice_panel.js';
import {createOperatorEnvelopeView} from '../synth/synth_operator_envelope.js';

import {createChannelOverview} from '../synth/synth_channel_overview.js';

const routes = [
  'OP1 → OP2 → OP3 → OP4 → OUT',
  '(OP1 + OP2) → OP3 → OP4 → OUT',
  '(OP1 + (OP2 → OP3)) → OP4 → OUT',
  '((OP1 → OP2) + OP3) → OP4 → OUT',
  '(OP1 → OP2) + (OP3 → OP4) → OUT',
  '(OP1 → OP2) + (OP1 → OP3) + (OP1 → OP4) → OUT',
  '(OP1 → OP2) + OP3 + OP4 → OUT',
  'OP1 + OP2 + OP3 + OP4 → OUT',
];

// Bits 0–3 identify the operators mixed directly into the channel output.
const carrierMasks = [8, 8, 8, 8, 10, 14, 14, 15];
const parameters = ['dt', 'multi', 'tl', 'rs', 'ar', 'am', 'd1r', 'd2r', 'sl', 'rr', 'ssg'];

function operatorPitch(channel, index) {
  return index < 3 && (channel.specialMode || channel.csm) ? channel.specialFrequencies[index+1] : channel;
}

export function mountFm2612VoiceView(root, openInstrument) {
  const selector = root.querySelector('[data-fm-channels]');
  const routing = root.querySelector('[data-fm-routing]');
  const feedback = root.querySelector('[data-fm-feedback]');
  const open = root.querySelector('[data-fm-open]');
  const details = root.querySelector('details');
  const table = root.querySelector('table');
  const status = root.querySelector('[data-fm-status]');
  const dacMonitor = root.querySelector('[data-dac-monitor]');
  const readouts = new Map();
  function showStatus(label, value, highlight) {
    let span = readouts.get(label);
    if (!span) {
      span = document.createElement('span');
      span.className = 'channel-chip';
      status.append(span);
      readouts.set(label, span);
    }
    span.hidden = value === null;
    if (!span.hidden) paint(span, label + ' ' + value, highlight);
  }
  let channels = [];
  let chip;
  const overview = root.querySelector('.fm-overview');
  const overviewLabel = root.querySelector('[data-fm-overview-toggle]');
  const toggle = overviewLabel.querySelector('input');
  const renderOverview = createChannelOverview(overview, routes);
  let dacFigure;
  function updateOverview() {
    const supported = ['ym2612','ym3438','ym2608','ym2610','ym2203'].includes(chip);
    if (overviewLabel.hidden === supported) overviewLabel.hidden = !supported;
    if (dacFigure && chip !== 'ym2612') {
      dacFigure.remove();
      dacFigure = null;
    }
    const hidden = !supported || !toggle.checked;
    if (overview.hidden !== hidden) overview.hidden = hidden;
    if (overview.hidden || !channels.length || root.closest('[hidden]')) return;
    renderOverview(chip === 'ym2203' ? 'ym2203' : 'ym2612', {
      csmEnabled: channels[2]?.csm,
      physicalChannels: chip === 'ym2610' ? channels.filter(ch => !ch.unavailable).map(ch => ch.channel) : undefined,
      dacEnabled: ['ym2612','ym3438'].includes(chip) && channels[5]?.dacEnabled,
      channels: channels.map((ch,i) => ({
        gate: ch.keyOn, writtenKeyMask: ch.keyMask, block: ch.block, fnum: ch.fnum,
        operatorPitches: i === 2 && (ch.specialMode || ch.csm) ? [0,1,2,3].map(op => operatorPitch(ch, op)) : null,
        preset: {
          algorithm: ch.algorithm, feedback: ch.feedback,
          pan: {left: ch.panLeft, right: ch.panRight},
          // Analyzer updates the operator registers in place between snapshots.
          operators: {...ch.operators},
        },
      })),
    });
    if (!dacFigure && chip === 'ym2612') {
      dacFigure = document.createElement('figure');
      dacFigure.className = 'overview-dac';
      dacFigure.hidden = true;
      dacFigure.innerHTML = '<figcaption>DAC · last 100 ms</figcaption><canvas width="384" height="64" aria-label="CH6 DAC waveform overview"></canvas>';
      overview.querySelector('[aria-label="CH6"]').append(dacFigure);
    }
  }
  toggle.onchange = updateOverview;
  let previousChannel;
  function paint(node, value, highlight) {
    const text = String(value);
    if (node.textContent === text) return;
    node.textContent = text;
    if (highlight && !root.closest('[hidden]')) {
      for (const animation of node.getAnimations()) animation.cancel();
      node.animate([{backgroundColor:'#ffcb79'}, {backgroundColor:'transparent'}], 750);
    }
  }
  let index = 0;
  const view = createOperatorEnvelopeView({root:details, getOperators:() => channels[index].operators});
  const buttons = Array.from({length:6}, (_, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'CH' + (i + 1);
    button.onclick = () => {index = i; refresh();};
    selector.append(button);
    return button;
  });
  const header = table.createTHead().insertRow();
  const columns = ['OP', ...parameters, 'Key', 'Role', 'Block', 'FNUM'];
  for (const name of columns) {
    const th = document.createElement('th');
    th.scope = 'col'; th.textContent = name.toUpperCase(); header.append(th);
  }
  const body = table.createTBody();
  const rows = [1,2,3,4].map(op => {
    const row = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row'; th.textContent = 'OP' + op; row.append(th);
    return columns.slice(1).map(() => row.insertCell());
  });
  function refresh() {
    const channel = channels[index];
    root.hidden = !channel;
    view.setVisible(Boolean(channel));
    if (!channel) {previousChannel = null; return;}
    const highlight = channel === previousChannel;
    previousChannel = channel;
    for (const [i, button] of buttons.entries()) {
      const ch = channels[i];
      button.hidden = !ch || ch.unavailable;
      button.setAttribute('aria-pressed', String(i === index));
      button.classList.toggle('is-key-on', Boolean(ch?.keyOn));
      button.title = ch?.keyOn ? 'Key on' : 'Key off';
    }
    paint(routing, `ALGO ${channel.algorithm} ${routes[channel.algorithm]}`, highlight);
    paint(feedback, 'Feedback ' + channel.feedback, highlight);
    const stereo = chip !== 'ym2203';
    const dacChannel = ['ym2612','ym3438'].includes(chip) && index === 5;
    const ch3 = index === 2;
    const mode = [channel.specialMode && '3-slot', channel.csm && 'CSM'].filter(Boolean).join(' + ') || 'Normal';
    const pan = (channel.panLeft ? 'L' : '–') + (channel.panRight ? 'R' : '–');
    showStatus('Block', channel.block, highlight);
    showStatus('FNUM', channel.fnum, highlight);
    showStatus('Pan', stereo ? pan : null, highlight);
    showStatus('AMS', stereo ? (channel.b4Value >> 4) & 3 : null, highlight);
    showStatus('PMS', stereo ? channel.b4Value & 7 : null, highlight);
    showStatus('LFO', stereo ? (channel.lfo & 8 ? 'On' : 'Off') : null, highlight);
    showStatus('LFO rate', stereo ? channel.lfo & 7 : null, highlight);
    showStatus('CH3 mode', ch3 ? mode : null, highlight);
    if (dacMonitor) dacMonitor.hidden = chip !== 'ym2612' || index !== 5;
    showStatus('DAC', dacChannel && chip !== 'ym2612' ? (channel.dacEnabled ? 'On' : 'Off') : null, highlight);
    open.disabled = dacChannel && channel.dacEnabled;
    open.title = open.disabled ? 'CH6 is playing DAC samples' : '';
    const pitchColumns = columns.length - 2;
    for (let j = 0; j < columns.length; j++) {
      header.cells[j].hidden = (j >= pitchColumns && !ch3) || (columns[j] === 'am' && !stereo);
    }
    const carriers = carrierMasks[channel.algorithm];
    for (const [i, cells] of rows.entries()) {
      const op = channel.operators[i+1];
      const pitch = operatorPitch(channel, i);
      const opValues = [...parameters.map(key => op[key]), channel.keyMask & (1 << i) ? 'On' : 'Off',
        carriers & (1 << i) ? 'Carrier' : 'Modulator', pitch.block, pitch.fnum];
      cells.forEach((cell,j) => {
        cell.hidden = header.cells[j+1].hidden;
        if (!cell.hidden) paint(cell, opValues[j], highlight);
      });
    }
    updateOverview();
    view.invalidate();
  }
  open.onclick = () => {if (channels[index] && !open.disabled) openInstrument(channels[index]);};
  return {
    update(next, kind) {
      channels = next;
      chip = kind;
      if (!channels[index] || channels[index].unavailable) index = Math.max(0, channels.findIndex(ch => !ch.unavailable));
      refresh();
    },
    dispose() {view.dispose();},
  };
}

// OPM register slots are M1/C1/M2/C2, while the envelope legend uses OP1–4.
export function mountOpmEnvelope(root) {
  const details = document.createElement('details');
  details.open = false;
  details.innerHTML = '<summary>Envelope</summary><canvas data-operator-envelope height="128" role="img" aria-label="Relative YM2151 envelope settings for OP1 through OP4"></canvas>';
  root.append(details);
  const routing=document.createElement('p');root.append(routing);
  let current;
  const view = createOperatorEnvelopeView({root:details, getOperators() {
    return Object.fromEntries([0,2,1,3].map((slot,i) => {
      const op = current.operators[slot];
      return [i+1,{dt:op.dt1, tl:op.tl, ar:op.ar, d1r:op.d1r, d2r:op.d2r, sl:op.d1l, rr:op.rr}];
    }));
  }});
  return {
    update(channel) {
      current=channel;
      const route = ym2151Routing(channel.algorithm);
      if (routing.textContent !== route) routing.textContent = route;
      view.setVisible(true);
      view.invalidate();
    },
    dispose() {view.dispose();},
  };
}
