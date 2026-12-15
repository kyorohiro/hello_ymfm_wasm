# CPS1 Sound Driver / Sequencer V2

Design and source survey. The existing Synth plays YM2151 and MSM6295 through JavaScript and imports VGM. The proposed Sequencer adds a score interpreter alongside those paths.

Select **Synth | Sequencer | Code**. The Sequencer design follows Tetorica MP2K's text editor: one instruction per line, comma-separated operands, labels ending in a colon and comments starting with two semicolons. The score assembles to CPS1 bytes. JavaScript remains available in Code.

Proposed notation for one FM phrase (illustrative, not yet executable):

```text
TRACK FM1
phrase:
    INSTR $00
    NOTE  $01, 3  ;; pitch code 1, duration selector 3
    REST  3
    END
```

`TRACK` selects a slot for the song header. Labels and comments occupy no track bytes. In this example the intended track bytes are `08 00 61 60 17`. NOTE and REST each encode one byte. Selector 3 indexes the active duration table. The gate factor determines how long the FM note sounds within that interval.

VGMTrans dispatches versions 2.00, 3.50, 4.25, 5.00 and 5.02 through its V2 track reader. The first implementation target will be one identified sound ROM revision. The V2 header reader consumes a flags byte and twelve big-endian track pointers (eight FM, four OKI slots). Zero denotes an unused slot. Through 4.25 pointers use the program address space; 5.00 and 5.02 add the song base. A sliced score therefore needs version and address context. The meaning of header flag bit 7 remains open.

Instruction stepping should show the track PC, consumed bytes and generated writes. Update stepping should show all tracks, waits, gates and register changes during a driver update, including updates with no instruction fetch.

## Disassemble a track

Run the CLI on a raw track slice with its driver version and Z80 address. It lists the entire supplied slice in physical byte order, including bytes following END or GOTO. Extract the track from its song header before using this command.

```sh
node scripts/disassemble_cps1_track.mjs 5.00 0x4000 track.bin
```

For input bytes `0E 02 03 17`, version 5.00 produces:

```text
$4000  0E 02 03     LOOP 0, $02, $4000
$4003  17           END
```

In version 4.25 the same four bytes form one loop instruction with absolute destination `$0317`. Unknown instructions retain their bytes as `DB`. A truncated tail is printed with its PC and makes the CLI exit with status 1. The [JavaScript reader](disassembler.js) returns the raw bytes, PC, display operands, resolved 16-bit target and decode status of each row. Targets outside the supplied slice are displayed without following them.

[Opcode survey](OPCODES.md) · [Verification procedure](VERIFICATION.md) · [Work list](TODO.md) · [Sources](../REFERENCES.md)
