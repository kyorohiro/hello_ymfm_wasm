// SPDX-License-Identifier: BSD-3-Clause
import { openTwoSfRenderer } from './2sf-renderer.js?v=wave-2';

let renderer;
self.onmessage = async ({ data }) => {
	const { id, method } = data;
	try {
		if (method === 'open') {
			renderer = await openTwoSfRenderer(data.path, data.files, data.captureIdle);
			const { totalFrames, monitorSupported, auditionSupported, waveformSupported, editSupported } = renderer;
			self.postMessage({ id, value: { totalFrames, monitorSupported, auditionSupported, waveformSupported, editSupported } });
		} else if (method === 'capture' && renderer) {
			const value = renderer.capture(data.frame, data.channel);
			self.postMessage({ id, value }, value.bytes ? [value.bytes.buffer] : []);
		} else if (method === 'waveform' && renderer) {
			const value = renderer.waveform(data.frame, data.channel, data.mode, data.knownRevision, data.includeSample);
			const transfer = value.waveform ? [value.waveform.peaks.buffer] : [];
			if (value.sample) transfer.push(value.sample.buffer);
			self.postMessage({ id, value }, transfer);
		} else if (method === 'edit' && renderer) {
			self.postMessage({ id, value: renderer.edit(data.writes) });
		} else if (method === 'skip' && renderer) {
			self.postMessage({ id, value: renderer.skip(data.frames, data.muteMask) });
		} else if (method === 'render' && renderer) {
			const block = renderer.process(data.muteMask ?? 0);
			const transfer = [block.left.buffer, block.right.buffer];
			if (block.snapshots) transfer.push(block.snapshots.buffer);
			self.postMessage({ id, value: block }, transfer);
		} else throw new Error('Invalid 2SF renderer request.');
	} catch (error) {
		self.postMessage({ id, error: error.message });
	}
};
