# SPDX-License-Identifier: BSD-3-Clause
"""Run an original Z80 I/O fixture in MAME with temporary blank ROM regions."""
import subprocess
import json
import os
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

scripts = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp) / 'sf2ce'
    folder.mkdir()
    xml = subprocess.check_output(['mame', 'sf2ce', '-listxml'], cwd=tmp)
    machine = ET.fromstring(xml).find("./machine[@name='sf2ce']")
    for rom in machine.findall('rom'):
        data = bytearray(int(rom.attrib['size']))
        region = rom.attrib['region']
        if region == 'maincpu' and rom.attrib['offset'] == '0':
            # Big-endian stack, reset vector and BRA.S self, word-swapped.
            data[:10] = bytes.fromhex('ff00 00ff 0000 0800 fe60')
        if region == 'audiocpu':
            # Disable interrupts, leave time for Lua setup, then write the bus.
            program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb')
            # Independent bus script for the two original Tetorica demo voices.
            # Load the first twice, switch to the second, then start FM and OKI.
            io = [(0xf004,1),(0xf006,1)]
            addresses = [0x20] + [base+8*slot for base in (64,128,160,192,224,96)
                                  for slot in range(4)]
            common = [31]*4 + [0]*8 + [15]*4
            first = [199,1,1,1,1] + common + [18,127,127,127]
            second = [228,3,1,1,1] + common + [16,127,18,127]
            for patch in (first,first,second):
                for reg, value in zip(addresses,patch,strict=True):
                    io.extend([(0xf000,reg),(0xf001,value)])
            io.extend([(0xf000,0x28),(0xf001,0x0e),(0xf000,0x30),(0xf001,0),
                       (0xf000,8),(0xf001,120),(0xf002,0x81),(0xf002,0x11)])
            for address, value in io:
                program.extend([0x3e,value,0x32,address & 255,0xf0])
            program.extend(bytes.fromhex('3a 02f0 76'))
            data[:len(program)] = program
        (folder / rom.attrib['name']).write_bytes(data)
    result = subprocess.run(['mame','sf2ce','-noreadconfig','-rompath',tmp,'-bench','2',
        '-autoboot_delay','0','-autoboot_script',str(scripts / 'capture_cps1_bus.lua')],
        cwd=tmp, env={**os.environ,"SDL_VIDEO_DRIVER":"dummy"}, capture_output=True, text=True, timeout=45)
    if result.returncode:
        raise RuntimeError(result.stdout[-1000:] + result.stderr[-1000:])
    log = Path(tmp)/'bus.log'
    log.write_text(result.stdout)
    trace = Path(tmp)/'trace.json'
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    capture = json.loads(trace.read_bytes())
    bus = capture['bus']
    assert [(e['address'],e['value']) for e in bus[:-1]] == io
    assert all(e['access']=='W' for e in bus[:-1])
    assert bus[-1]['access']=='R' and bus[-1]['address']==0xf002
    assert len(capture['writes'])==80
    config = Path(tmp)/'score.json'
    source = 'TRACK FM1\nINSTR 0\nINSTR 0\nINSTR 1\nNOTE 13, 1\nEND\nTRACK OKI1\nINSTR 0\nNOTE 12, 1\nEND'
    config.write_text(json.dumps(dict(source=source,ticks=1)))
    compare = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                             capture_output=True,text=True)
    if compare.returncode!=1 or not compare.stdout:
        raise RuntimeError(compare.stderr)
    report = json.loads(compare.stdout)
    assert report['matchedPrefix']==80 and report['firstWriteMismatch'] is None
    assert report['firstTimingMismatch'] and report['maxPrefixDeltaSamples']>0
    print('Synthetic MAME',capture['mame'],'bus events',len(bus),'matched writes',
          report['matchedPrefix'],'max delta samples',report['maxPrefixDeltaSamples'])
