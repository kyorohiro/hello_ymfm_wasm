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
    audio = folder / machine.find("rom[@region='audiocpu']").attrib['name']
    env = {k:v for k,v in os.environ.items() if not k.startswith('CPS1_')}
    env['SDL_VIDEO_DRIVER']='dummy'
    def run(**probes):
        result = subprocess.run(['mame','sf2ce','-noreadconfig','-rompath',tmp,'-bench','2',
            '-autoboot_delay','0','-autoboot_script',str(scripts / 'capture_cps1_bus.lua')],
            cwd=tmp, env={**env,**probes}, capture_output=True, text=True, timeout=45)
        if result.returncode:
            raise RuntimeError(result.stdout[-1000:] + result.stderr[-1000:])
        return result.stdout

    log = Path(tmp)/'bus.log'
    log.write_text(run())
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

    # Second fixture. IM 1 dispatches to $0038. Keep the score cursor in HL.
    def ym(reg, value):
        return bytes([0x3e,reg,0x32,0x00,0xf0,0x3e,value,0x32,0x01,0xf0])
    data = bytearray(audio.stat().st_size)
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 21 1940 ed56')
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    assert len(boot)<0x38
    data[:len(boot)] = boot
    # Read next opcode. END stops timer B, INSTR consumes an operand,
    # NOTE $2D or $2E selects a KC. Only the synthetic score is accepted.
    note = bytes.fromhex('d62d 87 c60e 47 3e28 3200f0 78 3201f0 1802')
    resume = ym(0x14,0x2a) + bytes.fromhex('fb ed4d')
    body = bytes([0xfe,8,0x28,len(note)]) + note + bytes.fromhex('7e23') + resume
    handler = (bytes.fromhex('7e 23 fe17 28') + bytes([len(body)]) + body
               + ym(0x14,0x20) + bytes.fromhex('ed4d'))
    data[0x38:0x38+len(handler)] = handler
    song = subprocess.check_output(['node','--input-type=module','-e',r'''
        import {assembleSong} from './docs/synth-cps1/sequencer/assembler.js';
        const source = 'TRACK FM1\nINSTR 0\nNOTE 13, 1\nNOTE 14, 1\nEND';
        process.stdout.write(assembleSong(source,{version:'4.25',base:0x4000}));
    '''],cwd=scripts.parent)
    assert song[25:] == bytes.fromhex('08 00 2d 2e 17')
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='401D'))
    timer = json.loads(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    vectors = [e for e in timer['bus'] if e['port']=='vectorRead']
    reads = [e for e in timer['bus'] if e['port']=='scoreRead']
    assert len(vectors)==4 and all(e['address']==e['z80Pc']==0x38 for e in vectors)
    assert [e['address'] for e in reads]==list(range(0x4019,0x401e))
    assert bytes(e['value'] for e in reads)==song[25:]
    assert [e['vectorEvent'] for e in reads]==[vectors[i]['id'] for i in (0,0,1,2,3)]
    assert [(e['register'],e['value'],e.get('lastScoreAddress')) for e in timer['writes']]==[
        (0x12,200,None),(0x14,10,None),(0x14,42,0x401a),(0x28,14,0x401b),
        (0x14,42,0x401b),(0x28,16,0x401c),(0x14,42,0x401c),(0x14,32,0x401d)]
    times = [int(e['attoseconds']) for e in vectors]
    intervals = [(b-a)/10**15 for a,b in zip(times,times[1:])]
    assert all(15.9 < dt < 16.1 for dt in intervals)
    print('Synthetic timer B vector intervals (ms)',[round(dt,6) for dt in intervals],
          'score reads',len(reads),'matched writes',len(timer['writes']))

    # Third fixture. B/C count wait/gate, DE holds the 8.8 tempo increment,
    # HL walks the score. Only the two encoded durations and half gate below.
    source = 'TRACK FM1\nTEMPO 256\nGATE 128\nNOTE 13, 1\nTEMPO 128\nNOTE 14, 2\nEND'
    song = subprocess.check_output(['node','--input-type=module','-e',"""
        import {assembleSong} from './docs/synth-cps1/sequencer/assembler.js';
        process.stdout.write(assembleSong(process.argv[1],{version:'4.25',base:0x4000}));
    """,source],cwd=scripts.parent)
    assert song[25:] == bytes.fromhex('05 0100 06 80 2d 05 0080 4e 17')
    data = bytearray(audio.stat().st_size)
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 21 1940 ed56')
            + bytes.fromhex('11 0001 af 3205d0')  # DE=256, clear fractional carry
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    assert len(boot)<0x38
    data[:len(boot)] = boot
    # Write fields then mark tick completion at D004. END also publishes zeroes.
    publish = bytes.fromhex('78 3200d0 79 3201d0 ed5302d0 af 3204d0')
    end = publish + ym(0x14,0x20) + bytes.fromhex('ed4d')
    # Parse TEMPO, skip the known GATE 128 if present, decode 3 or 6 ticks.
    decode = bytes.fromhex('5623 5e23 7e23 fe06 2004 7e23 7e23 fe2d 0603 2802 0606 48 cb39')
    # Jump to END if the next opcode was $17.
    load = bytes.fromhex('7e23 fe17 28') + bytes([len(decode+publish+resume)]) + decode
    # Decrement nonzero gate. Fetch if wait was zero or reaches zero.
    count = bytes.fromhex('79 b7 2801 0d 78 b7 2803 05') + bytes([0x20,len(load)])
    # With DE=128 only every second IRQ produces carry and advances the track.
    tick = count + load + publish
    handler = (bytes.fromhex('7a b7 2009 3a05d0 83 3205d0') + bytes([0x30,len(tick)])
               + tick + resume + end)
    data[0x38:0x38+len(handler)] = handler
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D005',
                       CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='4023'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    bus = json.loads(trace.read_bytes())['bus']
    vectors = [e['id'] for e in bus if e['port']=='vectorRead']
    ticks = [vectors.index(e['vectorEvent']) for e in bus if e['address']==0xd004]
    assert len(vectors)==16 and ticks==[0,1,2,3,5,7,9,11,13,15], ticks[:20]
    assert bytes(e['value'] for e in bus if e['port']=='scoreRead')==song[25:]
    ram = dict(slot='FM1',compareVectors=True,boundary=0xd004,wait=[0xd000],gate=[0xd001],tempo=[0xd002,0xd003])
    config.write_text(json.dumps(dict(source=source,ticks=10,ramMap=ram)))
    report = json.loads(subprocess.check_output(['node',scripts/'compare_cps1_sequence.mjs',trace,config]))
    assert report['matchedTicks']==10 and report['firstMismatch'] is None
    print('Synthetic RAM',len(vectors),'vectors, matched wait/gate/tempo ticks',report['matchedTicks'])
