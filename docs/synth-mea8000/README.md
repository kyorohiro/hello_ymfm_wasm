# Tetorica MEA8000 Synth

Serve the repository's docs directory over localhost and open /synth-mea8000/.
Keyboard shares the FM2612 Guitar, Bass and Ukulele fretboard. Select strings,
fret position and octave, or use Left/Right for the fret and Up/Down for the
string window. Play using a physical key or pointer. Out-of-range initial pitch
bytes are disabled. One hardware voice is shared by Keyboard and Code; the
most recent trigger takes the voice. Play saved pitch uses the preset byte.

Select a speech frame to edit it. Earlier/Later move it, Duplicate inserts a
copy, and Delete removes it. Retrigger to hear a changed onset.

Files shows presets and JavaScript together. Save preset as… creates a named
copy. + JS creates a script. Right-click a file for Duplicate, Rename and Delete.
Auto apply accepts edits immediately; switching it off keeps a working copy
(marked *) until Save, Save all or Discard. Both layers survive a reload in the
same browser origin. Presets from the earlier prototype appear in /presets/saved/.
A preset stores version 1, its initial pitch byte and an array of four-byte frames.

Synth mode pairs the MEA8000 / Mixer row with a separate Keyboard / Code row.
Code mode puts Code, MEA8000, Mixer and Keyboard in one row. Changing panels
keeps live loops running. Mixer adjusts the chip output from 0 to 480 percent.

The hamburger menu exports a .cassette.zip with the saved presets and scripts
at their Files paths. Import restores the working drafts, Auto apply setting,
selected voice, script and mixer volume. New Cassette resets the project to
the included presets and examples. Import and New stop the current performance.

Code uses the Playground runtime and FM2612 Monaco adapter (textarea fallback).
Run starts the saved script, Apply updates its named live loops, and Stop releases
the Code-owned note. With Auto apply off, save a script before running edits.
The default /index.js plays the current voice. /examples/noise-length.js reads
/presets/さ.json and alternates short and long noise frames. Scripts can read
another saved preset by absolute Files path with speech.readPreset(path).
The editor consumes typing; the physical fretboard works outside text fields.

The initial pitch byte and 32-bit frames follow the nominal-clock Philips format.
The original examples approximate Japanese vowel sounds. The keyboard mapping,
last-frame sustain with stable pitch, and 6 ms release are instrument behavior.
The floating-point filter model, noise source, clipping and output gain have not
been calibrated against hardware. The command/status interface and REQ timing are
outside this prototype. No external speech ROM or recorded phoneme data is used.

References: Philips 1986 IC01 data book, MEA8000, especially “Speech code input
buffer” and the frame tables; MAME mea8000.cpp for comparison of field decoding.

- https://bitsavers.trailing-edge.com/components/philips/_dataBooks/1986_IC01_Philips_Radio_Audio_and_Associated_Systems.pdf#page=44
- https://github.com/mamedev/mame/blob/master/src/devices/sound/mea8000.cpp

Run the model checks with `node --test docs/synth-mea8000/*.test.mjs` from the repository root.

Frame bytes (hex) accepts four bytes with optional spaces. Apply bytes updates
the selected frame. The bit map groups the fields from bit 7 to bit 0 and
underlines the bits changed by the last edit. Undo frame edit restores the
selected frame's previous settings, including a whole vowel-pad drag. Its
history is local to the open voice.
