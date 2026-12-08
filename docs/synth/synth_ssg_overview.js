// SPDX-License-Identifier: BSD-3-Clause
export function mountSsgOverview(root, toggle, readState) {
  const doc = root.ownerDocument;
  root.innerHTML = '<table aria-label="All SSG channels"><thead><tr>' +
    '<th>Voice</th><th>Tone period</th><th>Tone</th><th>Noise</th><th>Volume</th>' +
    '</tr></thead><tbody></tbody></table><div class="ssg-shared-settings"></div>';
  const body = root.querySelector('tbody');
  const rows = Array.from({length:3}, (_, channel) => {
    const row = body.insertRow();
    const header = doc.createElement('th');
    header.scope = 'row';
    header.textContent = 'CH' + (channel + 1);
    row.append(header);
    return Array.from({length:4}, () => row.insertCell());
  });
  const shared = root.lastElementChild;
  function update() {
    if (!toggle.checked || root.closest('[hidden]')) return;
    const state = readState();
    state.channels.forEach((voice, i) => {
      const values = [voice.period ?? '—', voice.tone ? 'ON' : 'OFF', voice.noise ? 'ON' : 'OFF',
        voice.envelope ? 'ENV' : voice.level ?? voice.volume];
      values.forEach((value, j) => {
        if (rows[i][j].textContent !== String(value)) rows[i][j].textContent = String(value);
      });
    });
    const text = 'Noise period ' + state.noisePeriod + ' · Envelope period ' + state.envelopePeriod + ' · Shape ' + state.envelopeShape;
    if (shared.textContent !== text) shared.textContent = text;
  }
  toggle.addEventListener('change', () => { root.hidden = !toggle.checked; update(); });
  return update;
}
