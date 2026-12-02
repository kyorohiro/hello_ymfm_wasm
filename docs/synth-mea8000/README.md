# Tetorica MEA8000 Synth

Serve the repository's docs directory over localhost and open /synth-mea8000/.
Hold A–K (or a screen key) to audition a single voice. Select a frame to edit its
target values. Duplicate and delete change their order and timing. Changes take
effect when the renderer next enters that frame. Retrigger to hear an edited onset.
Each preset keeps its own edits until the page reloads.

The initial pitch byte and 32-bit frames follow the nominal-clock Philips format.
The original examples approximate Japanese vowel sounds. The eight keyboard notes,
last-frame sustain with stable pitch, and 6 ms release are instrument behavior.
The floating-point filter model, noise source, clipping and output gain have not
been calibrated against hardware. The command/status interface and REQ timing are
outside this prototype. No external speech ROM or recorded phoneme data is used.

References: Philips 1986 IC01 data book, MEA8000, especially “Speech code input
buffer” and the frame tables; MAME mea8000.cpp for comparison of field decoding.

- https://bitsavers.trailing-edge.com/components/philips/_dataBooks/1986_IC01_Philips_Radio_Audio_and_Associated_Systems.pdf#page=44
- https://github.com/mamedev/mame/blob/master/src/devices/sound/mea8000.cpp

Run the model checks with `node --test docs/synth-mea8000/voice.test.mjs` from the repository root.
