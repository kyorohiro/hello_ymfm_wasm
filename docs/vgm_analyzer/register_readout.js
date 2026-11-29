// SPDX-License-Identifier: BSD-3-Clause
export function mountRegisterReadout(root, chip, cursor, labels, format) {
  const fields = document.createElement('dl');
  root.classList.add('register-readout');
  root.append(fields);
  const cells = labels.map(label => {
    const term = document.createElement('dt'), value = document.createElement('dd');
    term.textContent = label;
    fields.append(term,value);
    return value;
  });
  const status = document.createElement('p');
  status.hidden = true;
  root.append(status);
  let failed = false;
  return {root, render(position, looping) {
    if (failed) return;
    try {
      const state = cursor.read(Math.max(0,Math.floor(position)),looping);
      status.hidden = Boolean(state);
      if (!state) {status.textContent = 'Reading '+chip+' commands…'; return;}
      const values = format(state);
      cells.forEach((cell,i) => {if (cell.textContent !== values[i]) cell.textContent = values[i];});
    } catch (error) {
      failed = true;
      status.hidden = false;
      status.textContent = error.message;
    }
  }};
}
