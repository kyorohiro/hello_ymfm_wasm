# CPS1 Synth references

## Driver and score format

Source inspection used VGMTrans commit `cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802`. These links credit the VGMTrans project and lead to each file's history. The format reader interprets events for export. Register timing needs a separate observation of the Z80.

| Source | What it establishes for this investigation |
| --- | --- |
| [VGMTrans contributors, mame_roms.json](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/bin/mame_roms.json) | Candidate game revisions and audio members. Check the program version string separately. The local mercs program reports 2.00 despite its 3.50 catalogue label. See [Z80 measurements](sequencer/VERIFICATION.md#upper-control-tables-in-350-500-and-502). |
| [VGMTrans contributors, CPS1Scanner.cpp](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Scanner.cpp) | Driver revision names, program and OKI ROM regions, per-version table discovery. |
| [CPS1Seq.cpp](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Seq.cpp) | Track slots, empty pointers, byte order and pointer base. |
| [CPS1TrackV2.cpp](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1TrackV2.cpp) and [CPSCommon.h](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPSCommon.h) | Opcode boundaries, duration tables, control flow, revision differences and explicitly uncertain labels. Track source credits VGMTrans under zlib. |
| [CPS1Instr.h](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Instr.h) | V4.25 FM instrument record fields and static attenuation conversion. |
| [CPS1Instr.cpp](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Instr.cpp) | Revision-dependent OPM instrument records, OKI instrument/sample mappings and sample pointer reader. |

## Board, chips and timing

- [Fabien Sanglard, Street Fighter II, Sound System internals](https://fabiensanglard.net/sf2_sound_system/index.html) describes the Z80, the YM timer interrupt and music playback for Street Fighter II. Measure the selected ROM's interrupt period independently.
- [MAME contributors, CPS1 machine driver](https://github.com/mamedev/mame/blob/701cae983fdc844788fb9f6b2a2a85100128d927/src/mame/capcom/cps1.cpp) is the board and memory-map reference for a debugger capture. Record the actual emulator revision with each result.
- [OKI MSM6295 datasheet](https://consolemods.org/wiki/images/1/1b/MSM6295.pdf) describes command bytes, phrase selection, attenuation and status. [Tetorica's OKI renderer](../js/okim6295audioengine.js) contains the existing implementation credits. The [Synth README](README.md) describes slot zero and its whole-image bank loader.
- [MAME's CPS1 bootleg PIC driver](https://github.com/mamedev/mame/blob/701cae983fdc844788fb9f6b2a2a85100128d927/src/mame/capcom/cps1bl_pic.cpp) is a board-specific example of sample banking. Establish the selected board's mapping before interpreting any write as an OKI bank change.

Ben Torkington’s [sf2ua tune extractor](https://github.com/bentorkington/cps1-sound-extract/blob/e09d19fc226aa9e7f588e477ead1b50706b2c545/bin/extract-tune.js) also accounts for an instrument pitch offset when interpreting notes. The current neutral-instrument preview assumes that offset is zero. See the [preview comparison](sequencer/VERIFICATION.md#fm-note-register-preview).

For the FM volume investigation, [Fabien Sanglard's board overview](https://fabiensanglard.net/sf2_sound_system/) and the [cps2recomp CPS1 sound board at ae5a4268](https://github.com/tmcleroy/cps2recomp/blob/ae5a4268869d8530a2d5d19fe750c41b66d5203b/machine/cps1_sound.cpp) provide board-level context. The operand and static patch references used by the audition are identified separately in the [volume verification notes](sequencer/VERIFICATION.md#v425-track-volume-audition).

For [OKI slot reuse](sequencer/VERIFICATION.md#previous-phrase-slot-versus-idle-priority), the [cps2recomp board change](https://github.com/tmcleroy/cps2recomp/pull/298), [sound driver discussion](https://github.com/tmcleroy/cps2recomp/issues/312) and [driver source inspected at f62ac98f](https://github.com/tmcleroy/cps2recomp/blob/f62ac98ff40db26ff3b826c2cff088ca980e9d9c/sound/driver.cpp) were checked for context. No code was imported. The reported counts come from local VGM replay, without an attribution to a logical Z80 track.

## FM modulation

- [Aaron Giles, ymfm OPM register map, 7c14828549bcfc0fde5347aa32518eb25386d68b](https://github.com/aaronsgiles/ymfm/blob/7c14828549bcfc0fde5347aa32518eb25386d68b/src/ymfm_opm.h#L49-L99). Register fields for the [capture survey](sequencer/VERIFICATION.md#fm-modulation-survey). Playback uses the existing repository WASM build.
- [VGMTrans CPS1TrackV2, cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1TrackV2.cpp#L416-L434). The labels for $1B–$1E are tentative. No decoder code was imported.

## External MAME capture

- [MAME contributors, CPS1 machine and sound map at tag mame0289](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/capcom/cps1.cpp). Tag commit `f34f02505e32c1993c6a782b6814232cbfc74e36`. The local Homebrew binary reported 0.289 with an unknown build hash.
- MAME 0.289 [bank and pin handlers](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/capcom/cps1.cpp#L292-L300), [standard Z80 map](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/capcom/cps1.cpp#L632-L641), [audio bank configuration](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/capcom/cps1.cpp#L3901) and [MSM6295 clock](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/capcom/cps1.cpp#L3946) for the [pin 7 and bank controls](sequencer/VERIFICATION.md#msm6295-pin-7-and-z80-program-bank).
- MAME contributors, [MSM6295 stream rate at startup](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/devices/sound/okim6295.cpp#L110-L111) and [clock changes](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/devices/sound/okim6295.cpp#L155-L156), same mame0289 commit. Integer division informs the [status timing diagnostic](sequencer/VERIFICATION.md#oki-short-phrase-end-timing). No MAME code is bundled.
- [MAME Lua memory taps](https://docs.mamedev.org/luascript/ref-mem.html) and [machine API](https://docs.mamedev.org/luascript/ref-core.html). The [capture procedure](sequencer/VERIFICATION.md#external-mame-bus-capture) uses independent scripts and an external executable.
