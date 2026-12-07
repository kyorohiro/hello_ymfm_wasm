# SPDX-License-Identifier: BSD-3-Clause
"""Build an emulator ROM or supply a local boot-logo header for a flashcart."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
parser.add_argument("--header-from", type=Path)
args = parser.parse_args()
with tempfile.TemporaryDirectory() as temp:
    objects = []
    for name in ("start.s", "probe.c"):
        obj = str(Path(temp) / (name + ".o"))
        flags = ["-O2", "-ffreestanding"] if name.endswith(".c") else []
        subprocess.run([os.environ.get("CLANG", "clang"), "--target=arm-none-eabi",
                        "-mcpu=arm7tdmi", "-marm", *flags, "-c",
                        str(here / name), "-o", obj], check=True)
        objects.append(obj)
    raw = Path(temp) / "probe.bin"
    subprocess.run([os.environ.get("LD_LLD", "ld.lld"), "-T", str(here / "probe.ld"),
                    "--oformat=binary", *objects, "-o", str(raw)], check=True)
    rom = bytearray(raw.read_bytes())
if args.header_from:
    with args.header_from.open("rb") as source:
        header = source.read(192)
    if (len(header) != 192 or header[178] != 0x96 or not any(header[4:160])
            or (sum(header[160:190]) + 0x19) & 255):
        parser.error("invalid source cartridge header")
    rom[4:160] = header[4:160]
rom[160:178] = b"TETORICA LABT8ST00"
rom[178] = 0x96
rom[189] = (-sum(rom[160:189]) - 0x19) & 255
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_bytes(rom)
