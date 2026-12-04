// SPDX-License-Identifier: BSD-3-Clause
import {T6W28} from '../synth-ngp/t6w28.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

// Sample the written attenuation every 10 ms of VGM time.
const stride = 441, points = 200;

export function createPocketCursor(buffer, historyEnabled) {
  const history = historyEnabled ? Array.from({length:8}, () => new Uint8Array(points)) : null;
  let chip;
  return createStreamMonitorCursor(buffer, {
    targets: {},
    reset() { chip = new T6W28(44100); },
    onEvent(event) {
      if (event.type === 'psg-write') chip.write(event.chipIndex ? 0 : 1, event.value);
    },
    advance: history && ((count,end) => {
      for (let tick=Math.ceil((end-count)/stride); tick*stride<end; tick++) {
        for (let ch=0; ch<4; ch++) {
          history[ch*2][tick % points] = chip.reg[1][ch*2+1];
          history[ch*2+1][tick % points] = chip.reg[0][ch*2+1];
        }
      }
    }),
    snapshot: end => ({regs:chip.reg, history, ticks:Math.ceil(end/stride)}),
  });
}

function drawHistory(canvas, history, ch, ticks) {
  const ctx = canvas.getContext('2d');
  const {width,height} = canvas;
  ctx.clearRect(0,0,width,height);
  for (const side of [0,1]) {
    ctx.strokeStyle = side ? '#a33a20' : '#23588a';
    ctx.lineWidth = side ? 1.5 : 2;
    ctx.setLineDash(side ? [3,3] : []);
    ctx.beginPath();
    const first = Math.max(0,ticks-points);
    for (let t=first; t<ticks; t++) {
      const x = (t-ticks+points)*(width-1)/(points-1);
      const y = 2 + history[2*ch+side][t%points]*(height-4)/15;
      if (t === first) ctx.moveTo(x,y);
      else ctx.lineTo(x,y);
    }
    ctx.stroke();
  }
}

export function mountPocketMonitor(root, buffer) {
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  const label = document.createElement('label');
  label.append(toggle, ' Show L/R history');
  const table = document.createElement('table');
  table.createCaption().textContent = 'T6W28 · Neo Geo Pocket';
  const header = table.createTHead().insertRow();
  for (const label of ['Voice', 'Period / clock', 'Noise mode', 'L att.', 'R att.']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.append(th);
  }
  const graphHeading = document.createElement('th');
  graphHeading.scope = 'col';
  graphHeading.textContent = 'Last 2 s · L solid / R dashed';
  header.append(graphHeading);
  const graphs = [];
  const body = table.createTBody();
  const cells = ['CH1','CH2','CH3','Noise'].map(label => {
    const row = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    row.append(th);
    const values = Array.from({length:4}, () => row.insertCell());
    const plot = document.createElement('canvas');
    plot.width = 240;
    plot.height = 28;
    plot.style.maxWidth = '100%';
    plot.setAttribute('aria-label', label+' left and right attenuation over the last two seconds');
    row.insertCell().append(plot);
    graphs.push(plot);
    return values;
  });
  root.append(label,table);
  let cursor, drawn;
  function configure() {
    cursor = createPocketCursor(buffer,toggle.checked);
    drawn = -1;
    graphHeading.hidden = !toggle.checked;
    for (const graph of graphs) graph.parentElement.hidden = !toggle.checked;
    if (toggle.checked) for (const graph of graphs) graph.getContext('2d').clearRect(0,0,graph.width,graph.height);
  }
  toggle.onchange = configure;
  configure();
  return {root, render(time, looping) {
    const result = cursor.read(Math.max(0, Math.floor(time)), looping);
    if (!result) return;
    const {regs,history,ticks} = result;
    if (history && drawn !== ticks) {
      graphs.forEach((graph,ch) => drawHistory(graph,history,ch,ticks));
      drawn = ticks;
    }
    const [right,left] = regs, clock = right[6] & 3;
    cells.forEach((row,ch) => {
      const period = ch < 3 ? left[ch*2] : clock === 3 ? 'Variable · ' + right[4] : 'CLK / ' + (512 << clock);
      const values = [period,ch < 3 ? '—' : right[6] & 4 ? 'White' : 'Periodic', left[2*ch+1], right[2*ch+1]];
      row.forEach((cell,i) => {
        const value = String(values[i]);
        if (cell.textContent !== value) cell.textContent = value;
      });
    });
  }};
}
