// SPDX-License-Identifier: BSD-3-Clause
export function prepareHes(buffer, track, seconds, fadeSeconds, signal, maxCommands) {
  return prepareDriverTrace(new URL('./worker.js', import.meta.url), 'HES', buffer, track, seconds, fadeSeconds, signal, maxCommands);
}

export function prepareDriverTrace(url, format, buffer, track, seconds, fadeSeconds, signal, maxCommands) {
  signal?.throwIfAborted();
  const worker = new Worker(url, {type:'module'});
  return new Promise((resolve, reject) => {
    const abort=()=>finish(null,signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
    const timeout = setTimeout(() => finish(null, format + ' driver exceeded the capture time limit'), 30000);
    function finish(result, error) {
      signal?.removeEventListener('abort',abort);
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(error instanceof Error ? error : new Error(error));
      else resolve(result);
    }
    worker.onerror = event => finish(null, event.message || 'Could not load ' + format + ' driver');
    worker.onmessage = ({data}) => finish(data, data.error);
    worker.postMessage({buffer, track, seconds, fadeSeconds, maxCommands});
  });
}
