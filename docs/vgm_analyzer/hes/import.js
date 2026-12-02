// SPDX-License-Identifier: BSD-3-Clause
export function prepareHes(buffer, track, seconds, fadeSeconds) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), {type:'module'});
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(null, 'HES driver exceeded the capture time limit'), 30000);
    function finish(result, error) {
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(new Error(error));
      else resolve(result);
    }
    worker.onerror = event => finish(null, event.message || 'Could not load HES driver');
    worker.onmessage = ({data}) => finish(data, data.error);
    worker.postMessage({buffer, track, seconds, fadeSeconds});
  });
}
