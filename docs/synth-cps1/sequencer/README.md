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

[Opcode survey](OPCODES.md) · [Verification procedure](VERIFICATION.md) · [Work list](TODO.md) · [Sources](../REFERENCES.md)
