# Tetorica MEA8000 Synth

Serve the repository's docs directory over localhost and open /synth-mea8000/.
Hold A–K (or a screen key) to audition a single voice. Select a frame to edit its
target values. Earlier and Later move the selected frame by one position. Duplicate inserts a copy after it, and Delete removes it. Changes take
effect when the renderer next enters that frame. Retrigger to hear an edited onset.
Use Files → Save as… to keep a named voice in this browser. Save updates the
open file. Reloading opens the last selected file. Factory presets keep their
own drafts during the session. Each saved JSON record contains version 1, the
last auditioned initial pitch byte (65 by default), and the ordered array of
four-byte frames. Play saved pitch auditions that byte directly; the A–K keys
choose a new initial pitch. Browser storage is scoped to the site's origin.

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
